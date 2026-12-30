#!/usr/bin/env python3
"""踏切の分離データ data/crossings/ を作る（調査 TUNNEL_CROSSING_RESEARCH §2）。

実データ部: railway=level_crossing ノード座標・タグ、交差する道路/線路ウェイの
向き・種別（OSM、ODbL）。推定部: 遮断機・警報機の配置（中心ノード実位置＋
道路/線路方向から算出、estimated フィールドに分離・根拠明記）。
複線ノードは20m近接で束ねて「か所」にする。light_rail のみのか所は線路自体が
現行マップに無いため設備を置かず理由を数える（no_track_in_map）。
列車は入れない前提で遮断桿は上げ固定・警報灯消灯として描く（src/crossing.js）。
"""
import json, math, os, sys, urllib.parse, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fetch_city import to_xz

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'data', 'raw', 'tunnel_crossing')
ROAD_W = {'motorway': 14, 'trunk': 12, 'primary': 10, 'secondary': 8, 'tertiary': 7,
          'unclassified': 5.5, 'residential': 5, 'service': 3.5, 'living_street': 4,
          'pedestrian': 4, 'footway': 2, 'path': 1.8, 'cycleway': 2, 'steps': 2, 'track': 3}
CAR = {'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified',
       'residential', 'living_street', 'service'}


def load_raw(city, rel):
    path = os.path.join(RAW, f'{city}_level_crossings_2026-12-30.json')
    if os.path.exists(path):
        return json.load(open(path))
    q = (f'[out:json][timeout:240];rel({rel});map_to_area->.a;'
         'node["railway"="level_crossing"](area.a)->.x;'
         '(.x;way(bn.x)["highway"];way(bn.x)["railway"];'
         'way["railway"="level_crossing"](area.a););out geom;')
    req = urllib.request.Request('https://overpass-api.de/api/interpreter',
        data=urllib.parse.urlencode({'data': q}).encode(),
        headers={'User-Agent': 'kyoto-real-openworld-rebuild crossings (personal, free data)'})
    with urllib.request.urlopen(req, timeout=300) as r:
        body = r.read()
    os.makedirs(RAW, exist_ok=True)
    open(path, 'wb').write(body)
    return json.loads(body)


def direction_at(geom, node_id, nodes_seq):
    """ノード位置でのウェイ方向（前後セグメント平均、単位ベクトル）。"""
    idx = [i for i, nid in enumerate(nodes_seq) if nid == node_id]
    if not idx:
        return None
    i = idx[0]
    pts = [to_xz(g['lat'], g['lon']) for g in geom]
    dx = dz = 0
    if i > 0:
        dx += pts[i][0] - pts[i-1][0]; dz += pts[i][1] - pts[i-1][1]
    if i < len(pts) - 1:
        dx += pts[i+1][0] - pts[i][0]; dz += pts[i+1][1] - pts[i][1]
    l = math.hypot(dx, dz)
    return (dx / l, dz / l) if l else None


def main():
    nodes, ways = {}, {}
    for city, rel in [('kameoka', 357785), ('kyoto', 357794), ('nantan', 357246), ('kyotanba', 357247)]:
        for e in load_raw(city, rel)['elements']:
            if e['type'] == 'node' and e.get('tags', {}).get('railway') == 'level_crossing':
                nodes[e['id']] = e
            elif e['type'] == 'way':
                ways[e['id']] = e
    # ノードごとの交差ウェイ
    recs = []
    man = json.load(open(os.path.join(ROOT, 'data', 'city_manifest.json')))
    tile_set = {tuple(map(int, t.split(','))) for t in man['tiles']}
    for nid, n in list(nodes.items()):
        x, z = to_xz(n['lat'], n['lon'])
        if not any((math.floor((x+250)/500)+dx, math.floor((z+250)/500)+dz) in tile_set
                   for dx in (-1,0,1) for dz in (-1,0,1)):
            del nodes[nid]
    for nid, n in nodes.items():
        x, z = to_xz(n['lat'], n['lon'])
        roads, rails = [], []
        for wid, w in ways.items():
            if nid not in w.get('nodes', []):
                continue
            t = w.get('tags', {})
            d = direction_at(w['geometry'], nid, w['nodes'])
            if not d:
                continue
            if 'highway' in t:
                roads.append({'id': f'way/{wid}', 'highway': t['highway'], 'dir': d,
                              'layer': t.get('layer'), 'bridge': t.get('bridge'),
                              'tunnel': t.get('tunnel')})
            if 'railway' in t:
                rails.append({'id': f'way/{wid}', 'railway': t['railway'], 'dir': d,
                              'layer': t.get('layer'), 'bridge': t.get('bridge'),
                              'tunnel': t.get('tunnel')})
        recs.append({'node': nid, 'x': x, 'z': z, 'tags': n.get('tags', {}),
                     'roads': roads, 'rails': rails})
    # 20m近接で束ねる（union-find）
    parent = list(range(len(recs)))
    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]; a = parent[a]
        return a
    for i in range(len(recs)):
        for j in range(i + 1, len(recs)):
            if math.hypot(recs[i]['x']-recs[j]['x'], recs[i]['z']-recs[j]['z']) <= 20:
                parent[find(i)] = find(j)
    groups = {}
    for i, r in enumerate(recs):
        groups.setdefault(find(i), []).append(r)

    sites, stats = [], {'nodes': len(recs), 'sites': 0, 'equipmentSites': 0,
                        'equipmentUnits': 0, 'skipped': {}}
    for group in groups.values():
        cx = sum(r['x'] for r in group) / len(group)
        cz = sum(r['z'] for r in group) / len(group)
        roads = [rd for r in group for rd in r['roads']]
        rails = [rl for r in group for rl in r['rails']]
        rail_types = {rl['railway'] for rl in rails}
        car_roads = [rd for rd in roads if rd['highway'] in CAR]
        road = max(car_roads or roads, key=lambda rd: ROAD_W.get(rd['highway'], 5), default=None)
        rail = next((rl for rl in rails if rl['railway'] == 'rail'), rails[0] if rails else None)
        barrier = next((r['tags']['crossing:barrier'] for r in group
                        if 'crossing:barrier' in r['tags']), None)
        name = next((r['tags']['name'] for r in group if 'name' in r['tags']), None)
        spread = max((math.hypot(a['x']-b['x'], a['z']-b['z'])
                      for a in group for b in group), default=0)
        site = {'id': 'crossing/' + '-'.join(str(r['node']) for r in group),
                'center': [round(cx, 1), round(cz, 1)],
                'nodes': [r['node'] for r in group], 'name': name,
                'road': {'id': road['id'], 'highway': road['highway'],
                         'dir': [round(road['dir'][0], 3), round(road['dir'][1], 3)]} if road else None,
                'rail': {'id': rail['id'], 'railway': rail['railway'],
                         'dir': [round(rail['dir'][0], 3), round(rail['dir'][1], 3)]} if rail else None,
                'railTypes': sorted(rail_types), 'barrierTag': barrier,
                'trackSpread': round(spread, 1)}
        # 推定配置
        reason = None
        if 'rail' not in rail_types:
            reason = 'no_track_in_map'  # light_rail等は線路自体がマップに無い
        elif not car_roads:
            reason = 'pedestrian_only'
        elif not road or not rail:
            reason = 'missing_way'
        elif road.get('bridge') or road.get('tunnel') or rail.get('bridge') or rail.get('tunnel') \
                or (road.get('layer') not in (None, '0')) or (rail.get('layer') not in (None, '0')):
            reason = 'grade_separated'
        equipment = []
        angle = None
        if road and rail:
            dot = abs(road['dir'][0]*rail['dir'][0] + road['dir'][1]*rail['dir'][1])
            angle = round(math.degrees(math.acos(min(1, dot))), 1)
            if reason is None and angle < 25:
                reason = 'acute_angle'
        if reason is None:
            ur, ut = road['dir'], rail['dir']
            sin_t = max(0.42, math.sin(math.radians(angle)))
            a = spread / 2 + 2.3          # 線路占有半幅（推定）
            b = ROAD_W.get(road['highway'], 5) / 2  # 道路半幅（種別推定）
            along = a / sin_t + 1.5
            form = barrier or 'double_half'  # タグ無しは車道×railでdouble_half推定
            sides = [(1, 'entry'), (-1, 'entry')]
            if form == 'double_half':
                sides += [(1, 'exit'), (-1, 'exit')]
            for s, kind in sides:
                travel = (-s * ur[0], -s * ur[1])  # s側から中心へ向かう進入方向
                left = (travel[1], -travel[0])  # 進行方向の左（左側通行）
                # 進入側は左手、退出側は同じ沿い位置の反対側（4隅配置）
                side_sign = 1 if kind == 'entry' else -1
                ex = cx + s * ur[0] * along + left[0] * side_sign * (b + 0.8)
                ez = cz + s * ur[1] * along + left[1] * side_sign * (b + 0.8)
                arm = 0 if form == 'no' else (2 * b if form == 'full' else b + 0.5)
                face = (s * ur[0], s * ur[1]) if kind == 'entry' else (-s * ur[0], -s * ur[1])
                equipment.append({'x': round(ex, 1), 'z': round(ez, 1),
                                  'face': [round(face[0], 3), round(face[1], 3)],
                                  'kind': kind, 'armLength': round(arm, 1)})
            stats['equipmentSites'] += 1
            stats['equipmentUnits'] += len(equipment)
        else:
            stats['skipped'][reason] = stats['skipped'].get(reason, 0) + 1
        site['estimated'] = {'angleDeg': angle, 'equipment': equipment,
                             'skipReason': reason,
                             'basis': 'center node + road/rail direction; left-hand traffic; '
                                      'barrier form from tag or double_half assumed'}
        sites.append(site)
        stats['sites'] += 1

    supers = {}
    for site in sites:
        sx = math.floor((site['center'][0] + 250) / 2500)
        sz = math.floor((site['center'][1] + 250) / 2500)
        supers.setdefault((sx, sz), []).append(site)
    outdir = os.path.join(ROOT, 'data', 'crossings')
    os.makedirs(outdir, exist_ok=True)
    fmt = lambda v: ('m' + str(-v)) if v < 0 else ('p' + str(v))
    manifest = {'source': 'OpenStreetMap (Overpass API), ODbL, (c) OpenStreetMap contributors',
                'spec': 'level crossing sites per 2.5km supertile; equipment placement is estimated',
                'stats': stats, 'supers': []}
    for (sx, sz), lst in sorted(supers.items()):
        fn = f'super_{fmt(sx)}_{fmt(sz)}.json'
        json.dump({'crossings': lst}, open(os.path.join(outdir, fn), 'w'),
                  ensure_ascii=False, separators=(',', ':'))
        manifest['supers'].append({'file': fn, 'sx': sx, 'sz': sz, 'count': len(lst)})
    json.dump(manifest, open(os.path.join(outdir, 'manifest.json'), 'w'),
              ensure_ascii=False, indent=1)
    print(json.dumps(stats, ensure_ascii=False), 'supers', len(supers))


if __name__ == '__main__':
    main()
