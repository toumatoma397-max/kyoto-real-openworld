#!/usr/bin/env python3
"""KYOTO TREE FINAL v8 全置換用LOD生成（2026-12-30 treeall1）。

原寸GLB（assets-candidates/kyoto-tree-v8/）の幹+枝(wood)と葉(leaf)を
頂点クラスタリングで減面し、src/tree-lod-data.js へ埋め込む。
座標はY-up化（GLBはZ-up格納: (x,y,z)->(x,z,-y)）、原点=幹元。
形式: base64バイナリ。頂点= int16xyz(mm) + uint8rgb + int8normal*3、
続けて uint16 indices。JS側 trees.js の decodeTreeLod が読む。
"""
import base64, json, math, os, struct

SRC = os.path.join(os.path.dirname(__file__), '..', 'assets-candidates', 'kyoto-tree-v8')
DST = os.path.join(os.path.dirname(__file__), '..', 'src', 'tree-lod-data.js')

# LOD段: (leaf目標三角形, wood目標三角形)
LODS = [(1150, 350), (460, 140), (165, 55), (46, 18)]
SPECIES = ['zelkova', 'cherry', 'ginkgo', 'maple']
# 季節バリアント: summer/autumn は全樹種、spring は桜のみ（花付き）
VARIANTS = {sp: ['summer', 'autumn'] for sp in SPECIES}
VARIANTS['cherry'].append('spring')
BARK = (0.36, 0.28, 0.20)  # 幹はテクスチャのみで頂点色なし→樹皮色を付与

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


def merge(parts, names):
    pos, col, idx = [], [], []
    for n in names:
        if n not in parts:
            continue
        p, c, i = parts[n]
        base = len(pos)
        pos += p; col += c; idx += [j + base for j in i]
    return pos, col, idx


def cluster(pos, col, idx, cell):
    """格子セル内の頂点を平均位置・平均色へ統合し退化三角形を落とす。"""
    cells = {}
    remap = [0] * len(pos)
    npos, ncol = [], []
    for i, (p, c) in enumerate(zip(pos, col)):
        key = (math.floor(p[0] / cell), math.floor(p[1] / cell), math.floor(p[2] / cell))
        j = cells.get(key)
        if j is None:
            j = len(npos)
            cells[key] = j
            npos.append([0.0, 0.0, 0.0, 0])
            ncol.append([0.0, 0.0, 0.0])
        remap[i] = j
        a = npos[j]
        a[0] += p[0]; a[1] += p[1]; a[2] += p[2]; a[3] += 1
        b = ncol[j]
        b[0] += c[0]; b[1] += c[1]; b[2] += c[2]
    npos = [(a[0] / a[3], a[1] / a[3], a[2] / a[3]) for a in npos]
    # 色はセル平均（葉カード群の平均色=樹冠の見た目色）
    counts = [0] * len(npos)
    for r in remap:
        counts[r] += 1
    ncol = [tuple(min(1.0, max(0.0, b[k] / counts[j])) for k in range(3))
            for j, b in enumerate(ncol)]
    seen, nidx = set(), []
    for t in range(0, len(idx), 3):
        a, b, c = remap[idx[t]], remap[idx[t + 1]], remap[idx[t + 2]]
        if a == b or b == c or a == c:
            continue
        key = tuple(sorted((a, b, c)))
        if key in seen:
            continue
        seen.add(key)
        nidx += [a, b, c]
    # 未使用頂点を除去
    used = sorted(set(nidx))
    renum = {v: i for i, v in enumerate(used)}
    return ([npos[i] for i in used], [ncol[i] for i in used],
            [renum[i] for i in nidx])


def decimate(pos, col, idx, target):
    if len(idx) // 3 <= target:
        return pos, col, idx
    lo, hi = 0.02, 2.5
    best = None
    for _ in range(24):
        cell = (lo + hi) / 2
        out = cluster(pos, col, idx, cell)
        tris = len(out[2]) // 3
        if best is None or abs(tris - target) < abs(len(best[2]) // 3 - target):
            best = out
        if tris > target:
            lo = cell
        else:
            hi = cell
    return best


def encode(pos, col, idx, height):
    """法線は樹冠中心からの放射方向（葉）/外向き（幹枝）の近似。"""
    cy = height * 0.66
    out = bytearray()
    out += struct.pack('<II', len(pos), len(idx))
    for (x, y, z), c in zip(pos, col):
        nx, ny, nz = x, (y - cy) * 0.8, z
        nl = math.hypot(nx, ny, nz) or 1.0
        out += struct.pack('<hhh', round(x * 1000), round(y * 1000), round(z * 1000))
        out += bytes(round(min(1, max(0, v)) * 255) for v in c)
        out += struct.pack('<bbb', round(nx / nl * 127), round(ny / nl * 127),
                           round(nz / nl * 127))
    out += struct.pack('<%dH' % len(idx), *idx)
    return base64.b64encode(bytes(out)).decode()


def main():
    data = {}
    report = []
    for sp in SPECIES:
        # wood は季節共通（夏モデルから）
        summer = load_glb(os.path.join(SRC, f'kyoto_{sp}_summer.glb'))
        wood = merge(summer, ['trunk_roots', 'branches_twigs'])
        leaf_h = max(p[1] for p in merge(summer, ['species_specific_foliage'])[0])
        data.setdefault(sp, {})['height'] = round(leaf_h, 3)
        data[sp]['wood'] = []
        for li, (_, wt) in enumerate(LODS):
            p, c, i = decimate(*wood, wt)
            data[sp]['wood'].append(encode(p, c, i, leaf_h))
            report.append(f'{sp} wood L{li}: {len(i)//3} tris {len(p)} verts')
        for var in VARIANTS[sp]:
            parts = summer if var == 'summer' else load_glb(
                os.path.join(SRC, f'kyoto_{sp}_{var}.glb'))
            leaf = merge(parts, ['species_specific_foliage', 'sakura_flowers'])
            data[sp][var] = []
            for li, (lt, _) in enumerate(LODS):
                p, c, i = decimate(*leaf, lt)
                data[sp][var].append(encode(p, c, i, leaf_h))
                report.append(f'{sp} {var} L{li}: {len(i)//3} tris {len(p)} verts')
    js = ('// KYOTO TREE FINAL v8 減面LODデータ（tools/tree_lod_pack.py 生成、treeall1）。\n'
          '// 全ての木をv8モデル由来形状で描くための幹枝/葉ジオメトリ。手編集禁止。\n'
          'export const TREE_LOD_DATA = ' + json.dumps(data) + ';\n')
    open(DST, 'w').write(js)
    print('\n'.join(report))
    print('wrote', DST, len(js), 'bytes')


if __name__ == '__main__':
    main()
