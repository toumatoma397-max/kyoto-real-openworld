#!/usr/bin/env python3
"""KYOTO TREE FINAL v8 全置換用LOD生成（treeleaf1、2026-12-30）。

treeall1の頂点クラスタリングは、葉の小塊1000個・枝の細管80本という
元モデルの構造を無視して頂点を平均統合したため、離れた塊同士を
大きな三角形でつなぎ、白い破片・伸びた幹になった（透摩実機スクショ）。
treefix1では構造を保って減面する:
- 葉: 小塊の重心をボクセルでまとめ、各セルを不規則な二十面体クラスタ
  （20三角形、頂点半径ジッタ＋縦つぶし＋3D回転）にする。treefix1の
  六角両錐は遠距離で菱形に見えた（透摩実機評価）ため廃止。半径を
  セルより大きくして隣と重ね、スカスカ感をなくす。
- 幹・枝: 管コンポーネントごとに主軸方向の角柱へ置き換える。
  遠LODでは細い枝から間引く。幹は全段で残す。
座標はY-up化（GLBはZ-up格納: (x,y,z)->(x,z,-y)）、原点=幹元。
形式: base64バイナリ。頂点= int16xyz(mm) + uint8rgb + int8normal*3、
続けて uint16 indices。JS側 trees.js の decodeTreeLod が読む。
"""
import base64, json, math, os, struct

SRC = os.path.join(os.path.dirname(__file__), '..', 'assets-candidates', 'kyoto-tree-v8')
DST = os.path.join(os.path.dirname(__file__), '..', 'src', 'tree-lod-data.js')

# LOD段: (葉ボクセルm, 枝の保持本数, 角柱の面数, 枝の最小半径m)
LODS = [(0.68, 58, 3, 0.030), (1.18, 30, 3, 0.038), (1.85, 12, 3, 0.048), (2.60, 4, 3, 0.060)]
SPECIES = ['zelkova', 'cherry', 'ginkgo', 'maple']
VARIANTS = {sp: ['summer', 'autumn'] for sp in SPECIES}
VARIANTS['cherry'].append('spring')
BARK = (0.36, 0.28, 0.20)

CT = {5120: ('b', 1), 5121: ('B', 1), 5122: ('h', 2), 5123: ('H', 2),
      5125: ('I', 4), 5126: ('f', 4)}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def load_glb(path):
    d = open(path, 'rb').read()
    jl = struct.unpack('<I', d[12:16])[0]
    g = json.loads(d[20:20 + jl])
    off = 20 + jl
    blen = struct.unpack('<I', d[off:off + 4])[0]
    buf = d[off + 8:off + 8 + blen]

    def accessor(i):
        a = g['accessors'][i]
        bv = g['bufferViews'][a['bufferView']]
        fmt, size = CT[a['componentType']]
        n = NC[a['type']]
        start = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        stride = bv.get('byteStride', size * n)
        out = []
        for k in range(a['count']):
            vals = struct.unpack_from('<' + fmt * n, buf, start + k * stride)
            if a.get('normalized'):
                mx = float(2 ** (size * 8 - 1) - 1) if fmt.islower() else float(2 ** (size * 8) - 1)
                vals = tuple(v / mx for v in vals)
            out.append(vals if n > 1 else vals[0])
        return out

    parts = {}
    for node in g['nodes']:
        if 'mesh' not in node:
            continue
        prim = g['meshes'][node['mesh']]['primitives'][0]
        pos = [(x, z, -y) for x, y, z in accessor(prim['attributes']['POSITION'])]
        if 'COLOR_0' in prim['attributes']:
            col = [tuple(c[:3]) for c in accessor(prim['attributes']['COLOR_0'])]
        else:
            col = [BARK] * len(pos)
        idx = accessor(prim['indices'])
        parts[node['name']] = (pos, col, idx)
    return parts


def components(pos, idx):
    parent = list(range(len(pos)))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for t in range(0, len(idx), 3):
        a, b, c = idx[t:t + 3]
        for x, y in ((a, b), (b, c)):
            ra, rb = find(x), find(y)
            if ra != rb:
                parent[ra] = rb
    groups = {}
    for i in range(len(pos)):
        groups.setdefault(find(i), []).append(i)
    return list(groups.values())


def centroid(pos, ids):
    return tuple(sum(pos[i][k] for i in ids) / len(ids) for k in range(3))


def avg_color(col, ids):
    return tuple(sum(col[i][k] for i in ids) / len(ids) for k in range(3))


# ---- 葉: 小塊重心のボクセル統合 -> 不規則二十面体クラスタ ----
# 六角両錐（上下に尖る）は遠距離で菱形に見えるため使わない。
# 二十面体をランダム回転＋頂点半径ジッタ＋縦つぶしで崩し、半径は
# セルより大きく取って隣同士を重ね、樹冠の隙間を埋める。
_PHI = (1 + math.sqrt(5)) / 2
_ICO_V = []
for _a, _b in ((-1, -_PHI), (1, -_PHI), (-1, _PHI), (1, _PHI)):
    _ICO_V.append((0, _a, _b))
for _a, _b in ((-1, -_PHI), (1, -_PHI), (-1, _PHI), (1, _PHI)):
    _ICO_V.append((_a, _b, 0))
for _a, _b in ((-1, -_PHI), (1, -_PHI), (-1, _PHI), (1, _PHI)):
    _ICO_V.append((_b, 0, _a))
_ICO_V = [tuple(c / math.hypot(*v) for c in v) for v in _ICO_V]
_ICO_F = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11),
          (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8),
          (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9),
          (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]


def _hash01(n):
    n = (n * 2654435761) & 0xffffffff
    n ^= n >> 13
    n = (n * 1274126177) & 0xffffffff
    return ((n ^ (n >> 16)) & 0xffff) / 65535.0


def vivid(c, lod):
    # 遠LODほど彩度・明度を上げ、霧・距離で色が抜けて灰色に見えないようにする
    sat = (1.24, 1.32, 1.44, 1.58)[min(lod, 3)]
    lift = (1.10, 1.14, 1.20, 1.27)[min(lod, 3)]
    avg = sum(c) / 3
    out = [(avg + (v - avg) * sat) * lift + 0.025 for v in c]
    if c[0] > c[1] and c[0] > c[2]:  # 桜ピンク・紅葉は赤を立てる
        out[0] *= 1.12; out[1] *= 0.94
    return tuple(min(1.0, max(0.0, v)) for v in out)


def leaf_blobs(pos, col, idx, cell, lod=0):
    lo = [min(q[k] for q in pos) for k in range(3)]
    hi = [max(q[k] for q in pos) for k in range(3)]
    cells = {}
    for ids in components(pos, idx):
        c = centroid(pos, ids)
        key = tuple(math.floor(c[k] / cell) for k in range(3))
        cells.setdefault(key, []).append((c, avg_color(col, ids)))
    npos, ncol, nnor, nidx = [], [], [], []
    for n, (key, items) in enumerate(sorted(cells.items())):
        cx = sum(i[0][0] for i in items) / len(items)
        cy = sum(i[0][1] for i in items) / len(items)
        cz = sum(i[0][2] for i in items) / len(items)
        base_col = vivid(tuple(sum(i[1][k] for i in items) / len(items) for k in range(3)), lod)
        seed = (key[0] * 73856093 ^ key[1] * 19349663 ^ key[2] * 83492791) & 0xffffffff
        # 隣と重なる半径で隙間を埋める（密度感）。縦はつぶして尖らせない
        r = min(cell * 0.68, 1.15) * (0.90 + _hash01(seed) * 0.28)
        squash = 0.72 + _hash01(seed ^ 0x9e37) * 0.22
        stretch = 0.88 + _hash01(seed ^ 0x51f7) * 0.30
        cx = min(max(cx, lo[0] + r * 0.35), hi[0] - r * 0.35)
        cz = min(max(cz, lo[2] + r * 0.35), hi[2] - r * 0.35)
        cy = min(max(cy, lo[1] + r * squash * 0.35), hi[1] - r * squash * 0.35)
        shade = 0.84 + _hash01(seed ^ 0xabcd) * 0.34
        # クラスタごとに色味を振る（黄寄り/深緑寄り）単色ベタ塗り回避
        hue_jit = tuple(1 + (_hash01(seed ^ (0x1234 + k * 977)) - 0.5) * 0.20 for k in range(3))
        # ランダム3D回転（軸角）
        ax = (_hash01(seed ^ 11) - 0.5, _hash01(seed ^ 23) - 0.5, _hash01(seed ^ 37) - 0.5)
        al = math.hypot(*ax) or 1.0
        ax = tuple(a / al for a in ax)
        ang = _hash01(seed ^ 53) * math.pi * 2
        ca, sa = math.cos(ang), math.sin(ang)
        base = len(npos)
        for vi, v in enumerate(_ICO_V):
            # Rodrigues回転
            dot = sum(ax[k] * v[k] for k in range(3))
            cross = (ax[1] * v[2] - ax[2] * v[1], ax[2] * v[0] - ax[0] * v[2],
                     ax[0] * v[1] - ax[1] * v[0])
            rv = tuple(v[k] * ca + cross[k] * sa + ax[k] * dot * (1 - ca) for k in range(3))
            jit = 0.82 + _hash01(seed ^ (vi * 7919 + 101)) * 0.34
            x = cx + rv[0] * r * jit * stretch
            y = cy + rv[1] * r * jit * squash
            z = cz + rv[2] * r * jit / stretch
            # 頂点ごとの明暗ノイズで葉の質感を出す（上面明るく下面暗く）
            lit = 0.72 + 0.38 * (rv[1] * 0.5 + 0.5) + (_hash01(seed ^ (vi * 104729)) - 0.5) * 0.22
            npos.append((x, y, z))
            ncol.append(tuple(min(1.0, base_col[k] * hue_jit[k] * shade * lit) for k in range(3)))
            nx, ny, nz = rv[0], rv[1] * 0.85, rv[2]
            nl = math.hypot(nx, ny, nz) or 1.0
            nnor.append((nx / nl, ny / nl, nz / nl))
        for f in _ICO_F:
            nidx += [base + f[0], base + f[1], base + f[2]]
    return npos, ncol, nnor, nidx


# ---- 幹・枝: 管コンポーネント -> 主軸角柱 ----
def tube_axis(pos, ids):
    c = centroid(pos, ids)
    # 共分散の主軸（冪乗法）
    cov = [[0.0] * 3 for _ in range(3)]
    for i in ids:
        d = [pos[i][k] - c[k] for k in range(3)]
        for a in range(3):
            for b in range(3):
                cov[a][b] += d[a] * d[b]
    v = [0.3, 1.0, 0.2]
    for _ in range(24):
        v = [sum(cov[a][b] * v[b] for b in range(3)) for a in range(3)]
        nl = math.hypot(*v) or 1.0
        v = [x / nl for x in v]
    if v[1] < 0:
        v = [-x for x in v]
    proj = [(sum((pos[i][k] - c[k]) * v[k] for k in range(3)), i) for i in ids]
    lo, hi = min(p for p, _ in proj), max(p for p, _ in proj)
    ends = []
    for target in (lo, hi):
        near = [i for p, i in proj if abs(p - target) <= (hi - lo) * 0.18 + 1e-6]
        ec = centroid(pos, near)
        # 半径: 軸線からの平均距離
        rad = 0.0
        for i in near:
            d = [pos[i][k] - ec[k] for k in range(3)]
            along = sum(d[k] * v[k] for k in range(3))
            rad += math.hypot(*[d[k] - along * v[k] for k in range(3)])
        ends.append((ec, rad / max(1, len(near))))
    return ends, hi - lo


def wood_prisms(parts, keep_branches, sides, min_radius, lod=0):
    tubes = []  # (is_trunk, ends, length, color)
    for name, is_trunk in (('trunk_roots', True), ('branches_twigs', False)):
        if name not in parts:
            continue
        pos, col, idx = parts[name]
        for ids in components(pos, idx):
            ends, length = tube_axis(pos, ids)
            tubes.append([is_trunk, ends, length, avg_color(col, ids)])
    branches = sorted([t for t in tubes if not t[0]],
                      key=lambda t: -max(t[1][0][1], t[1][1][1]) * t[2])
    trunk = sorted([t for t in tubes if t[0]], key=lambda t: t[1][0][0][1])
    if lod >= 2 and trunk:
        # 遠LOD: 幹セグメント列を少数の積み重ね角柱へ統合（L2=3段/L3=1段）
        segs = 3 if lod == 2 else 2
        merged = []
        for g in range(segs):
            part = trunk[g * len(trunk) // segs:(g + 1) * len(trunk) // segs] or trunk[-1:]
            lo = min(part, key=lambda t: t[1][0][0][1])
            hi = max(part, key=lambda t: t[1][1][0][1])
            merged.append([True, [lo[1][0], hi[1][1]], hi[1][1][0][1] - lo[1][0][0][1], lo[3]])
        trunk = merged
    keep = trunk + branches[:keep_branches]
    npos, ncol, nnor, nidx = [], [], [], []
    for is_trunk, ends, length, color in keep:
        (c0, r0), (c1, r1) = ends
        axis = [c1[k] - c0[k] for k in range(3)]
        al = math.hypot(*axis) or 1.0
        axis = [a / al for a in axis]
        ref = [0.0, 1.0, 0.0] if abs(axis[1]) < 0.9 else [1.0, 0.0, 0.0]
        u = [axis[1] * ref[2] - axis[2] * ref[1],
             axis[2] * ref[0] - axis[0] * ref[2],
             axis[0] * ref[1] - axis[1] * ref[0]]
        ul = math.hypot(*u) or 1.0
        u = [x / ul for x in u]
        w = [axis[1] * u[2] - axis[2] * u[1],
             axis[2] * u[0] - axis[0] * u[2],
             axis[0] * u[1] - axis[1] * u[0]]
        floor_r = 0.085 if is_trunk else min_radius
        base = len(npos)
        for (c, r) in ends:
            rr = min(max(r, floor_r), 0.30 if is_trunk else 0.12)
            for s in range(sides):
                a = s * 2 * math.pi / sides + 0.4
                d = [u[k] * math.cos(a) + w[k] * math.sin(a) for k in range(3)]
                npos.append(tuple(c[k] + d[k] * rr for k in range(3)))
                ncol.append(color)
                nnor.append(tuple(d))
        for s in range(sides):
            a, b = s, (s + 1) % sides
            nidx += [base + a, base + sides + a, base + b]
            nidx += [base + b, base + sides + a, base + sides + b]
    return npos, ncol, nnor, nidx


def encode(pos, col, nor, idx):
    out = bytearray()
    out += struct.pack('<II', len(pos), len(idx))
    for (x, y, z), c, n in zip(pos, col, nor):
        out += struct.pack('<hhh', round(x * 1000), round(y * 1000), round(z * 1000))
        out += bytes(round(min(1, max(0, v)) * 255) for v in c)
        out += struct.pack('<bbb', *[round(max(-1, min(1, v)) * 127) for v in n])
    out += struct.pack('<%dH' % len(idx), *idx)
    return base64.b64encode(bytes(out)).decode()


def bounds(pos):
    return ([round(min(p[k] for p in pos), 2) for k in range(3)],
            [round(max(p[k] for p in pos), 2) for k in range(3)])


def main():
    data = {}
    report = []
    for sp in SPECIES:
        summer = load_glb(os.path.join(SRC, f'kyoto_{sp}_summer.glb'))
        leaf_pos = summer['species_specific_foliage'][0]
        height = max(p[1] for p in leaf_pos)
        data.setdefault(sp, {})['height'] = round(height, 3)
        data[sp]['wood'] = []
        for li, (cell, keep, sides, min_r) in enumerate(LODS):
            p, c, n, i = wood_prisms(summer, keep, sides, min_r, li)
            data[sp]['wood'].append(encode(p, c, n, i))
            report.append(f'{sp} wood L{li}: {len(i)//3} tris {len(p)} verts bounds={bounds(p)}')
        for var in VARIANTS[sp]:
            parts = summer if var == 'summer' else load_glb(
                os.path.join(SRC, f'kyoto_{sp}_{var}.glb'))
            names = ['species_specific_foliage'] + (['sakura_flowers'] if 'sakura_flowers' in parts else [])
            data[sp][var] = []
            for li, (cell, keep, sides, min_r) in enumerate(LODS):
                merged = ([], [], [])
                for nm in names:
                    p0, c0, i0 = parts[nm]
                    base = len(merged[0])
                    merged[0].extend(p0); merged[1].extend(c0)
                    merged[2].extend(j + base for j in i0)
                p, c, n, i = leaf_blobs(*merged, cell, li)
                data[sp][var].append(encode(p, c, n, i))
                report.append(f'{sp} {var} L{li}: {len(i)//3} tris {len(p)} verts bounds={bounds(p)}')
    js = ('// KYOTO TREE FINAL v8 減面LODデータ（tools/tree_lod_pack.py 生成、treeleaf1）。\n'
          '// 葉=不規則二十面体クラスタ（菱形回避・重なり密度）、幹枝=管角柱。全ての木をv8由来形状で描く。手編集禁止。\n'
          'export const TREE_LOD_DATA = ' + json.dumps(data) + ';\n')
    open(DST, 'w').write(js)
    print('\n'.join(report))
    print('wrote', DST, len(js), 'bytes')


if __name__ == '__main__':
    main()
