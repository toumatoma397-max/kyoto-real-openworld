#!/usr/bin/env python3
"""観光名所の補助実位置データ（千本鳥居の参道線・平安神宮大鳥居・銀沙灘/向月台）。

現行 data/city は name タグを落としているため、名前で特定する要素だけを
分離データ data/landmarks.json へ保存する。位置は OSM 実データ、
鳥居の基数は OSM note タグ（survey）の値。寸法の推定は src/landmarks.js 側。

Sources: OpenStreetMap via Overpass API (ODbL, (c) OpenStreetMap contributors)
"""
import json, os, sys, urllib.parse, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fetch_city import to_xz  # EPSG:6674 由来、原点=亀岡駅南口、X東+ / Z南+

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
QUERY = ('[out:json][timeout:60];('
         'way(260121328);way(377968455);way(100398421);'
         'node(3591616520);node(3591683146););out geom;')


def main():
    req = urllib.request.Request(
        'https://overpass-api.de/api/interpreter',
        data=urllib.parse.urlencode({'data': QUERY}).encode(),
        headers={'User-Agent': 'kyoto-real-openworld-rebuild landmarks (personal, free data)'})
    with urllib.request.urlopen(req, timeout=120) as r:
        d = json.loads(r.read())
    out = {'source': 'OpenStreetMap (Overpass API), ODbL, (c) OpenStreetMap contributors',
           'toriiPaths': [], 'heianTorii': None, 'ginkakuSand': {}}
    # 千本鳥居の基数は OSM note（survey 2014）: 382 / 396+3
    counts = {260121328: 382, 377968455: 399}
    for e in d['elements']:
        if e['type'] == 'way':
            pts = [[round(x, 1), round(z, 1)] for x, z in
                   (to_xz(g['lat'], g['lon']) for g in e['geometry'])]
            if e['id'] in counts:
                out['toriiPaths'].append({'id': f"way/{e['id']}", 'pts': pts,
                                          'count': counts[e['id']]})
            elif e['id'] == 100398421:
                out['heianTorii'] = {'id': 'way/100398421', 'pts': pts,
                                     'height': float(e['tags'].get('height', 24.4))}
        elif e['type'] == 'node':
            x, z = to_xz(e['lat'], e['lon'])
            key = 'kogetsudai' if e['id'] == 3591616520 else 'ginshadan'
            out['ginkakuSand'][key] = [round(x, 1), round(z, 1)]
    path = os.path.join(ROOT, 'data', 'landmarks.json')
    with open(path, 'w') as fh:
        json.dump(out, fh, ensure_ascii=False, indent=1)
    print(path, json.dumps({k: (len(v) if isinstance(v, list) else v)
                             for k, v in out.items()}, ensure_ascii=False))


if __name__ == '__main__':
    main()
