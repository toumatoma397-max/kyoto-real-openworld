#!/usr/bin/env python3
# GT-R R35 Meshy生成GLBの補正 (M3, 2026-12-30)
#  - ホイール: 半径でタイヤ/リムに分け、リムをダーク素材化 (純正ダーク10スポーク寄り)
#    リム外周を少し縮めてタイヤの厚みを増やす。タイヤは艶なし黒ゴム素材
#  - トレッド: 前輪内寄せ / 後輪外寄せ + 前後タイヤ幅を実車寄りに
#  - ドアハンドル/フェンダーダクトの銀帯を暗い素材へ分離
#  - 前輪アーチ内の灰色の塊 (ブレーキ等) を操舵専用ノードへ移し、操舵時の破片暴れを抑える
# 出力: assets-candidates/gtr-r35-{light,mid,full-split}-corrected.glb
#       assets/gtr-r35-{light,mid,full}.bin.gz.b64 (+fullは分割) / gtr-r35-tex-{variant}.jpg.b64
# ゲーム用バイナリはバイクと同じ KMB3 形式 (部品順は src/gtr.js と一致させること)
import base64, gzip, io, json, struct
import numpy as np
from PIL import Image

ROOT = '/home/hatch/workspace/kyoto-real-openworld-rebuild'
FRONT_AXLE = (-0.603, -0.142)
REAR_AXLE = (0.556, -0.142)
# 車輪外側面の目標 |Z| とタイヤ幅 (モデル単位。全長1.899=4.670m換算)
WHEEL_TARGET = {'F': (0.412, 0.108), 'R': (0.414, 0.116)}
RIM_R = 0.118          # これより内側をリム扱い
# ゲーム座標変換: x=-z*S*W, y=(y+0.284)*S*H, z=x*S (前方-Z, 左-X)
S, W_SCALE, H_SCALE, Y0 = 2.460, 0.94, 0.985, 0.284

def load_glb(path):
    d = open(path, 'rb').read()
    ln = struct.unpack('<I', d[12:16])[0]
    g = json.loads(d[20:20 + ln]); off = 20 + ln
    bln = struct.unpack('<I', d[off:off + 4])[0]
    return g, d[off + 8:off + 8 + bln]

def accessor(g, bin_, i):
    a = g['accessors'][i]; bv = g['bufferViews'][a['bufferView']]
    dt = {5126: np.float32, 5123: np.uint16, 5125: np.uint32}[a['componentType']]
    n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[a['type']]
    s = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    return np.frombuffer(bin_, dtype=dt, count=a['count'] * n, offset=s).reshape(-1, n).copy()

def compact(pos, nor, uv, tris):
    """tris (n,3) の頂点だけに詰める"""
    used, inv = np.unique(tris.ravel(), return_inverse=True)
    return pos[used], nor[used], uv[used], inv.reshape(-1, 3).astype(np.uint32)

def correct_variant(src):
    g, bin_ = load_glb(src)
    # baseColorテクスチャ (銀帯・塊の判定用)
    im = g['images'][0]; bv = g['bufferViews'][im['bufferView']]
    tex_img = Image.open(io.BytesIO(bin_[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']])).convert('RGB')
    tex = np.asarray(tex_img).astype(float); th, tw = tex.shape[:2]
    def lum_at(uv):
        x = np.clip((uv[:, 0] * (tw - 1)).astype(int), 0, tw - 1)
        y = np.clip((uv[:, 1] * (th - 1)).astype(int), 0, th - 1)  # glTF UV原点は左上
        return tex[y, x].mean(1)

    nodes = {}   # name -> (translation, [(material, pos, nor, uv, tris), ...])
    stats = {}
    # ---- body: 銀帯分離 + 前アーチ塊を操舵ノードへ ----
    bnode = next(n for n in g['nodes'] if n['name'] == 'body')
    pr = g['meshes'][bnode['mesh']]['primitives'][0]
    pos = accessor(g, bin_, pr['attributes']['POSITION']).astype(float)
    nor = accessor(g, bin_, pr['attributes']['NORMAL']).astype(float)
    uv = accessor(g, bin_, pr['attributes']['TEXCOORD_0']).astype(float)
    tris = accessor(g, bin_, pr['indices']).ravel().reshape(-1, 3)
    cen = pos[tris].mean(1); lum = lum_at(uv[tris].mean(1))
    d_front = np.hypot(cen[:, 0] - FRONT_AXLE[0], cen[:, 1] - FRONT_AXLE[1])
    chunk = (d_front < 0.155) & (np.abs(cen[:, 2]) > 0.24) & (np.abs(cen[:, 2]) < 0.40) \
        & (cen[:, 1] < 0.03) & (lum > 65)
    trim = (~chunk) & (np.abs(cen[:, 2]) > 0.33) & (cen[:, 1] > -0.04) & (cen[:, 1] < 0.07) \
        & (((cen[:, 0] > -0.48) & (cen[:, 0] < -0.28)) | ((cen[:, 0] > 0.30) & (cen[:, 0] < 0.50))) & (lum > 55)
    body_main = ~(chunk | trim)
    nodes['body'] = ([0, 0, 0], [(0, *compact(pos, nor, uv, tris[body_main])),
                                 (3, *compact(pos, nor, uv, tris[trim]))])
    stats['trim_tris'] = int(trim.sum()); stats['chunk_tris'] = int(chunk.sum())
    for side, sgn in [('FL', 1), ('FR', -1)]:
        m = chunk & (np.sign(cen[:, 2]) == sgn)
        p, n, u, t = compact(pos, nor, uv, tris[m])
        # 車軸中心を原点に。前輪と同じ内寄せ量だけZを寄せる
        p = p - np.array([FRONT_AXLE[0], FRONT_AXLE[1], sgn * 0.305])
        nodes[f'steer_{side}'] = ([FRONT_AXLE[0], FRONT_AXLE[1], sgn * 0.305],
                                  [(1, p, n, u, t)])
    # ---- 車輪 ----
    for node in g['nodes']:
        name = node['name']
        if not name.startswith('wheel_'):
            continue
        pr = g['meshes'][node['mesh']]['primitives'][0]
        pos = accessor(g, bin_, pr['attributes']['POSITION']).astype(float)
        nor = accessor(g, bin_, pr['attributes']['NORMAL']).astype(float)
        uv = accessor(g, bin_, pr['attributes']['TEXCOORD_0']).astype(float)
        tris = accessor(g, bin_, pr['indices']).ravel().reshape(-1, 3)
        tr = np.array(node['translation'], dtype=float)
        sgn = 1 if tr[2] > 0 else -1
        outer_t, width_t = WHEEL_TARGET['F' if '_F' in name else 'R']
        world_z = pos[:, 2] + tr[2]
        outer = np.abs(world_z).max(); inner = np.abs(world_z).min()
        # 外側面を outer_t に、幅を width_t にアフィン変換 (内側面は outer_t-width_t)
        a = width_t / max(outer - inner, 1e-6)
        new_abs = (outer_t - width_t) + (np.abs(world_z) - inner) * a
        pos[:, 2] = sgn * new_abs - tr[2]
        # リム縮小: r<RIM_R の頂点を中心寄りに (タイヤ厚み緩和)。境界で滑らかに
        r = np.hypot(pos[:, 0], pos[:, 1])
        k = np.clip((RIM_R + 0.012 - r) / 0.024, 0, 1)          # 内側1 -> 外側0
        scale = 1 - 0.10 * k
        pos[:, 0] *= scale; pos[:, 1] *= scale
        cen = pos[tris].mean(1); cr = np.hypot(cen[:, 0], cen[:, 1])
        tire = cr >= RIM_R
        nodes[name] = (tr.tolist(), [(2, *compact(pos, nor, uv, tris[tire])),
                                     (1, *compact(pos, nor, uv, tris[~tire]))])
        stats[name + '_outer'] = round(float(np.abs(pos[:, 2] + tr[2]).max()), 3)
        stats[name + '_width'] = round(float(np.abs(pos[:, 2] + tr[2]).max()
                                             - np.abs(pos[:, 2] + tr[2]).min()), 3)
    return g, bin_, nodes, stats, tex_img

MATERIALS = [
    {'name': 'gtr-body', 'doubleSided': True, 'pbrMetallicRoughness': {
        'baseColorTexture': {'index': 0}, 'metallicRoughnessTexture': {'index': 1},
        'metallicFactor': 1, 'roughnessFactor': 1}, 'normalTexture': {'index': 2}},
    {'name': 'gtr-rim-dark', 'doubleSided': True, 'pbrMetallicRoughness': {
        'baseColorTexture': {'index': 0}, 'baseColorFactor': [0.20, 0.21, 0.26, 1],
        'metallicFactor': 0.65, 'roughnessFactor': 0.38}, 'normalTexture': {'index': 2}},
    {'name': 'gtr-tire', 'doubleSided': True, 'pbrMetallicRoughness': {
        'baseColorTexture': {'index': 0}, 'baseColorFactor': [0.55, 0.55, 0.55, 1],
        'metallicFactor': 0, 'roughnessFactor': 0.95}, 'normalTexture': {'index': 2}},
    {'name': 'gtr-trim-dark', 'doubleSided': True, 'pbrMetallicRoughness': {
        'baseColorTexture': {'index': 0}, 'baseColorFactor': [0.30, 0.30, 0.33, 1],
        'metallicFactor': 0.3, 'roughnessFactor': 0.5}, 'normalTexture': {'index': 2}},
]
NODE_ORDER = ['body', 'steer_FL', 'steer_FR', 'wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR']

def write_glb(path, g, bin_, nodes):
    chunks, views, accessors = [], [], []
    def add_view(data, target=None):
        off = sum(len(c) for c in chunks)
        pad = (-off) % 4
        if pad: chunks.append(b'\0' * pad); off += pad
        chunks.append(data)
        v = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
        if target: v['target'] = target
        views.append(v); return len(views) - 1
    def add_acc(arr, typ, comp):
        data = arr.astype({5126: np.float32, 5125: np.uint32}[comp]).tobytes()
        a = {'bufferView': add_view(data, 34963 if typ == 'SCALAR' else 34962),
             'componentType': comp, 'count': len(arr), 'type': typ}
        if typ == 'VEC3':
            a['min'] = arr.min(0).tolist(); a['max'] = arr.max(0).tolist()
        accessors.append(a); return len(accessors) - 1
    meshes, gltf_nodes = [], []
    for name in NODE_ORDER:
        tr, prims = nodes[name]
        ps = []
        for mat, pos, nor, uv, tris in prims:
            if len(tris) == 0: continue
            ps.append({'attributes': {'POSITION': add_acc(pos, 'VEC3', 5126),
                                      'NORMAL': add_acc(nor, 'VEC3', 5126),
                                      'TEXCOORD_0': add_acc(uv, 'VEC2', 5126)},
                       'indices': add_acc(tris.ravel(), 'SCALAR', 5125), 'material': mat})
        meshes.append({'name': name, 'primitives': ps})
        gltf_nodes.append({'name': name, 'mesh': len(meshes) - 1, 'translation': tr})
    images = []
    for im in g['images']:
        bv = g['bufferViews'][im['bufferView']]
        data = bin_[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
        images.append({'mimeType': im['mimeType'], 'bufferView': add_view(data)})
    blob = b''.join(chunks)
    out = {'asset': {'version': '2.0', 'generator': 'gtr_r35_correct.py (Meshy生成物の補正)'},
           'scene': 0, 'scenes': [{'nodes': list(range(len(gltf_nodes)))}],
           'nodes': gltf_nodes, 'meshes': meshes, 'materials': MATERIALS,
           'textures': [{'source': i} for i in range(len(images))], 'images': images,
           'bufferViews': views, 'accessors': accessors,
           'buffers': [{'byteLength': len(blob)}],
           'extras': {'credit': 'Model created with Meshy - CC BY 4.0 License',
                      'note': '2011 Nissan GT-R R35 Premium Edition (DBA) fan-made, corrected wheels/track'}}
    js = json.dumps(out).encode(); js += b' ' * ((-len(js)) % 4)
    blob += b'\0' * ((-len(blob)) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(blob)))
        f.write(struct.pack('<I', len(js)) + b'JSON' + js)
        f.write(struct.pack('<I', len(blob)) + b'BIN\0' + blob)
    return 12 + 8 + len(js) + 8 + len(blob)

def game_parts(nodes):
    """KMB3部品列 (src/gtr.js の PART_ORDER と一致): body, steerFL, steerFR,
       tireFL, rimFL, tireFR, rimFR, tireRL, rimRL, tireRR, rimRR
       座標はゲーム座標。車輪/操舵部品は車軸中心が原点。"""
    def conv(pos, tr, axle_local=False):
        w = pos + np.array(tr)
        x = -w[:, 2] * S * W_SCALE
        y = (w[:, 1] + Y0) * S * H_SCALE
        z = w[:, 0] * S
        if axle_local:  # 車軸中心を原点へ
            x = x - (-tr[2] * S * W_SCALE)
            y = y - ((tr[1] + Y0) * S * H_SCALE)
            z = z - (tr[0] * S)
        return np.stack([x, y, z], 1)
    def conv_n(nor):
        n = np.stack([-nor[:, 2], nor[:, 1], nor[:, 0]], 1)
        return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    parts = []
    tr, prims = nodes['body']
    # body+trim は1部品に結合 (銀帯はゲーム側では body 素材で十分暗い前提でなく、
    # trim は別素材にしたいので body部品の後に trim部品として分ける)
    parts.append(('body', conv(prims[0][1], tr), conv_n(prims[0][2]), prims[0][3], prims[0][4]))
    parts.append(('trim', conv(prims[1][1], tr), conv_n(prims[1][2]), prims[1][3], prims[1][4]))
    for name in ['steer_FL', 'steer_FR']:
        tr, prims = nodes[name]
        parts.append((name, conv(prims[0][1], tr, True), conv_n(prims[0][2]), prims[0][3], prims[0][4]))
    for name in ['wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR']:
        tr, prims = nodes[name]
        for label, prim in zip(['tire', 'rim'], prims):
            parts.append((f'{label}_{name[6:]}', conv(prim[1], tr, True),
                          conv_n(prim[2]), prim[3], prim[4]))
    return parts

def write_kmb3(parts):
    out = [b'KMB3', struct.pack('<I', len(parts))]
    for name, pos, nor, uv, tris in parts:
        lo, hi = pos.min(0), pos.max(0)
        qp = np.round((pos - lo) / np.maximum(hi - lo, 1e-9) * 65535).astype(np.uint16)
        qn = np.round(np.clip(nor, -1, 1) * 127).astype(np.int8)
        qu = np.round(np.clip(uv, 0, 1) * 65535).astype(np.uint16)
        out.append(struct.pack('<II', len(pos), tris.size))
        out.append(lo.astype(np.float32).tobytes()); out.append(hi.astype(np.float32).tobytes())
        out.append(qp.tobytes()); out.append(qn.tobytes()); out.append(qu.tobytes())
        out.append(tris.astype(np.uint32).tobytes())
    return b''.join(out)

def main():
    for variant, src_name in [('light', 'gtr-r35-light.glb'), ('mid', 'gtr-r35-mid.glb'),
                              ('full', 'gtr-r35-full-split.glb')]:
        g, bin_, nodes, stats, tex_img = correct_variant(f'{ROOT}/assets-candidates/{src_name}')
        out_glb = f'{ROOT}/assets-candidates/gtr-r35-{variant}-corrected.glb'
        size = write_glb(out_glb, g, bin_, nodes)
        parts = game_parts(nodes)
        raw = write_kmb3(parts)
        gz = gzip.compress(raw, 9)
        b64 = base64.b64encode(gz)
        if len(b64) > 2200000:  # 反映経路の上限対策で分割 (バイクfull方式)
            n = (len(b64) + 2199999) // 2200000
            step = (len(b64) + n - 1) // n
            for i in range(n):
                open(f'{ROOT}/assets/gtr-r35-{variant}.bin.gz.b64.part{i:02d}', 'wb').write(b64[i * step:(i + 1) * step])
            asset_note = f'{n}分割'
        else:
            open(f'{ROOT}/assets/gtr-r35-{variant}.bin.gz.b64', 'wb').write(b64)
            asset_note = '単体'
        buf = io.BytesIO(); tex_img.save(buf, 'JPEG', quality=90)
        open(f'{ROOT}/assets/gtr-r35-tex-{variant}.jpg.b64', 'wb').write(base64.b64encode(buf.getvalue()))
        tris = sum(len(p[4]) for p in parts)
        print(variant, 'glb', size, 'gameTris', tris, 'raw', len(raw), 'gz', len(gz),
              'b64', len(b64), asset_note, 'tex', len(buf.getvalue()), stats)
        print('  parts', [(p[0], len(p[4])) for p in parts])

if __name__ == '__main__':
    main()
