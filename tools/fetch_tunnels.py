#!/usr/bin/env python3
"""道路トンネルの分離データ data/tunnels/ を作る（調査 TUNNEL_CROSSING_RESEARCH §1.5）。

中心線・坑口・名前・種別は OSM 実データ（Overpass、ODbL）。
分類 A(山岳)/B(浅い覆蓋)/C(短いアンダーパス)・内空高・土被りは推定として
estimated フィールドに分ける。土被りは既存 data/city の DEM（10m格子）と
坑口両端DEM直線補間の路面推定との差の中央値（目安）。
対象は車で通れる種別のみ（歩道・地下通路・proposed・busway・access=no/private 除外）。
cityデータは再生成しない。生データは data/raw/tunnel_crossing/ にキャッシュ。
"""
import base64, json, math, os, struct, sys, urllib.parse, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fetch_city import to_xz

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'data', 'raw', 'tunnel_crossing')
CAR = {'motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link',
       'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'unclassified',
       'residential', 'living_street', 'service'}


def load_raw(city, rel):
    path = os.path.join(RAW, f'{city}_tunnel_ways_2026-12-30.json')
    if os.path.exists(path):
        return json.load(open(path))
    q = (f'[out:json][timeout:240];rel({rel});map_to_area->.a;'
         '(way["highway"]["tunnel"](area.a);way["railway"]["tunnel"](area.a););out geom;')
    req = urllib.request.Request('https://overpass-api.de/api/interpreter',
        data=urllib.parse.urlencode({'data': q}).encode(),
        headers={'User-Agent': 'kyoto-real-openworld-rebuild tunnels (personal, free data)'})
    with urllib.request.urlopen(req, timeout=300) as r:
        body = r.read()
    os.makedirs(RAW, exist_ok=True)
    open(path, 'wb').write(body)
    return json.loads(body)


class Dem:
    """data/city supertile DEM（10m格子、int16 dm、原点 sx*2500-250）。"""
    def __init__(self):
        man = json.load(open(os.path.join(ROOT, 'data', 'city_manifest.json')))
        self.files = {(s['sx'], s['sz']): s['file'] for s in man['supers']}
        self.cache = {}

    def _super(self, sx, sz):
        if (sx, sz) not in self.cache:
            f = self.files.get((sx, sz))
            if not f:
                self.cache[(sx, sz)] = None
            else:
                d = json.load(open(os.path.join(ROOT, 'data', 'city', f)))
                raw = base64.b64decode(d['dem']['b64'])
                self.cache[(sx, sz)] = (struct.unpack(f'<{len(raw)//2}h', raw), d['dem']['n'])
        return self.cache[(sx, sz)]

    def at(self, x, z):
        sx, sz = math.floor((x + 250) / 2500), math.floor((z + 250) / 2500)
        sup = self._super(sx, sz)
        if not sup:
            return None
        vals, n = sup
        i = round((x - (sx * 2500 - 250)) / 10)
        j = round((z - (sz * 2500 - 250)) / 10)
        i = max(0, min(n - 1, i)); j = max(0, min(n - 1, j))
        return vals[j * n + i] / 10


TILE_SET = set()
def main():
    global TILE_SET
    man = json.load(open(os.path.join(ROOT, 'data', 'city_manifest.json')))
    TILE_SET = {tuple(map(int, t.split(','))) for t in man['tiles']}
    dem = Dem()
    ways, stats = {}, {'total': 0, 'car': 0, 'skipped': {}}
    for city, rel in [('kameoka', 357785), ('kyoto', 357794), ('nantan', 357246), ('kyotanba', 357247)]:
        for e in load_raw(city, rel)['elements']:
            t = e.get('tags', {})
            if e['type'] != 'way' or 'highway' not in t or t.get('tunnel') in (None, 'no'):
                continue
            if e['id'] in ways:
                continue
            stats['total'] += 1
            hw = t['highway']
            reason = None
            if t.get('tunnel') == 'building_passage':
                reason = 'building_passage'
            elif hw not in CAR:
                reason = f'highway={hw}'
            elif t.get('access') in ('no', 'private'):
                reason = f"access={t['access']}"
            if reason:
                stats['skipped'][reason] = stats['skipped'].get(reason, 0) + 1
                continue
            pts = [to_xz(g['lat'], g['lon']) for g in e['geometry']]
            # 北部拡張段階切り: マップタイル近傍に無いトンネルは入れない
            if not any((math.floor((x+250)/500)+dx, math.floor((z+250)/500)+dz) in TILE_SET
                       for x, z in pts for dx in (-1,0,1) for dz in (-1,0,1)):
                stats['skipped']['outside_map'] = stats['skipped'].get('outside_map', 0) + 1
                continue
            length = sum(math.hypot(pts[i][0] - pts[i-1][0], pts[i][1] - pts[i-1][1])
                         for i in range(1, len(pts)))
            # 土被り目安: 10m間隔サンプル、路面は坑口両端DEMの直線補間
            y0, y1 = dem.at(*pts[0]), dem.at(*pts[-1])
            covers, acc = [], 0
            if y0 is not None and y1 is not None:
                for i in range(1, len(pts)):
                    seg = math.hypot(pts[i][0]-pts[i-1][0], pts[i][1]-pts[i-1][1])
                    steps = max(1, int(seg // 10))
                    for s in range(steps + 1):
                        d = acc + seg * s / steps
                        x = pts[i-1][0] + (pts[i][0]-pts[i-1][0]) * s / steps
                        z = pts[i-1][1] + (pts[i][1]-pts[i-1][1]) * s / steps
                        g = dem.at(x, z)
                        if g is not None and length:
                            covers.append(g - (y0 + (y1 - y0) * d / length))
                    acc += seg
            covers.sort()
            cover_med = round(covers[len(covers)//2], 1) if covers else None
            cls = 'C' if length < 100 else ('A' if (cover_med or 0) >= 10 else 'B')
            try:
                maxh = float(str(t.get('maxheight', '')).replace('m', '').strip())
            except ValueError:
                maxh = None
            clearance = maxh or (5.2 if hw in ('motorway', 'motorway_link', 'trunk', 'trunk_link')
                                 else 4.8 if cls in 'AB' else 4.0)
            ways[e['id']] = {
                'id': f"way/{e['id']}", 'highway': hw,
                'name': t.get('tunnel:name') or t.get('name'),
                'ref': t.get('ref'), 'layer': int(t.get('layer', -1) or -1),
                'pts': [[round(x, 1), round(z, 1)] for x, z in pts],
                'len': round(length, 1),
                'estimated': {'cls': cls, 'clearance': clearance, 'coverMedian': cover_med,
                              'basis': 'cover=DEM-roadLinearInterp median; clearance=maxheight or by class'},
            }
            stats['car'] += 1
    # 坑口: 端点を共有する他トンネルが無い端だけが坑口（鎖の端）
    ends = {}
    for w in ways.values():
        for end in (0, 1):
            p = w['pts'][0] if end == 0 else w['pts'][-1]
            ends.setdefault((round(p[0]), round(p[1])), []).append(w['id'])
    for w in ways.values():
        w['portals'] = [len(ends[(round(w['pts'][0][0]), round(w['pts'][0][1]))]) == 1,
                        len(ends[(round(w['pts'][-1][0]), round(w['pts'][-1][1]))]) == 1]
    for c in 'ABC':
        stats[f'cls{c}'] = sum(1 for w in ways.values() if w['estimated']['cls'] == c)
    # 2.5km supertile へ振り分け（bboxが触れる全て。読込側でid重複排除）
    supers = {}
    for w in ways.values():
        xs = [p[0] for p in w['pts']]; zs = [p[1] for p in w['pts']]
        for sx in range(math.floor((min(xs)+250)/2500), math.floor((max(xs)+250)/2500) + 1):
            for sz in range(math.floor((min(zs)+250)/2500), math.floor((max(zs)+250)/2500) + 1):
                supers.setdefault((sx, sz), []).append(w)
    outdir = os.path.join(ROOT, 'data', 'tunnels')
    os.makedirs(outdir, exist_ok=True)
    fmt = lambda v: ('m' + str(-v)) if v < 0 else ('p' + str(v))
    manifest = {'source': 'OpenStreetMap (Overpass API), ODbL, (c) OpenStreetMap contributors',
                'spec': 'car tunnel ways per 2.5km supertile; cls/clearance/cover are estimated',
                'stats': stats, 'supers': []}
    for (sx, sz), lst in sorted(supers.items()):
        fn = f'super_{fmt(sx)}_{fmt(sz)}.json'
        json.dump({'tunnels': lst}, open(os.path.join(outdir, fn), 'w'),
                  ensure_ascii=False, separators=(',', ':'))
        manifest['supers'].append({'file': fn, 'sx': sx, 'sz': sz, 'count': len(lst)})
    json.dump(manifest, open(os.path.join(outdir, 'manifest.json'), 'w'),
              ensure_ascii=False, indent=1)
    print(json.dumps(stats, ensure_ascii=False), 'supers', len(supers))


if __name__ == '__main__':
    main()
