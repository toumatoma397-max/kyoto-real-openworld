#!/usr/bin/env python3
# Sketchfab CC BY 車両GLB (assets-candidates/*-original.glb) を減面なし原寸のまま
# ゲーム用KMB4 (量子化バイナリ+素材/テクスチャ分離) へ変換する。
# 変更点: 実車全長へ一様スケール、前方-Z/接地面y=0へ座標変換、
# 操舵・回転のための車輪切り分け (幾何判定)、テクスチャは最大1024pxへ縮小。
# 作者・出典はGLB内 asset.extras を正とする。
import base64, gzip, hashlib, io, json, os, re, struct, sys
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# id, 表示名, 実車全長m, 前方向(+1=+Zが前 / -1=-Zが前), 種別
VEHICLES = [
    ('zx6r',       'Ninja ZX-6R',        2.025, +1, 'bike'),
    ('nsx',        'NSX (1990)',         4.430, +1, 'car'),
    ('rx7',        'RX-7 FD',            4.295, +1, 'car'),
    ('r34',        'Skyline GT-R R34',   4.600, +1, 'car'),
    ('gallardo',   'Gallardo',           4.300, -1, 'car'),
    ('countach',   'Countach (1989)',    4.140, +1, 'car'),
    ('huracan',    'Huracán',            4.459, +1, 'car'),
    ('porsche911', '911 (930)',          4.290, +1, 'car'),
    ('ferrari348', 'Ferrari 348 TB',     4.230, +1, 'car'),
    ('mclarenp1',  'McLaren P1',         4.588, +1, 'car'),
    ('mustang',    'Mustang Boss 1969',  4.660, +1, 'car'),
    ('audir8',     'Audi R8',            4.430, +1, 'car'),
    # 2026-12-31 追加28台 (tools/vehicle_prep.py で前方+Zへ正準化済み)
    ('bmwm3e30',   'BMW M3 E30',         4.345, +1, 'car'),
    ('chiron',     'Bugatti Chiron',     4.544, +1, 'car'),
    ('supramk4',   'Toyota Supra MK4',   4.515, +1, 'car'),
    ('corvettec7', 'Corvette C7 Stingray', 4.493, +1, 'car'),
    ('challenger', 'Dodge Challenger SRT', 5.028, +1, 'car'),
    ('charger1969', 'Dodge Charger 1969', 5.283, +1, 'car'),
    ('superbird',  'Plymouth Superbird 1970', 5.614, +1, 'car'),
    ('ae86',       'Toyota AE86 Trueno', 4.185, +1, 'car'),
    ('senna',      'McLaren Senna',      4.744, +1, 'car'),
    ('impreza2006', 'Impreza WRX STI 2006', 4.465, +1, 'car'),
    ('evo9',       'Lancer Evolution IX', 4.490, +1, 'car'),
    ('silvias15',  'Nissan Silvia S15',  4.175, +1, 'car'),
    ('nissan350z', 'Nissan 350Z',        4.310, +1, 'car'),
    ('integradb8', 'Honda Integra DB8 Type-R', 4.525, +1, 'car'),
    ('gr86',       'Toyota GR86',        4.265, +1, 'car'),
    ('bmwm3e36',   'BMW M3 E36',         4.433, +1, 'car'),
    ('bmwm3g80',   'BMW M3 G80',         4.794, +1, 'car'),
    ('bmwm5e39',   'BMW M5 E39',         4.784, +1, 'car'),
    ('huayra',     'Pagani Huayra',      4.605, +1, 'car'),
    ('zondarev',   'Pagani Zonda Revolucion', 4.886, +1, 'car'),
    ('ferrari288', 'Ferrari 288 GTO',    4.290, +1, 'car'),
    ('aventador',  'Lamborghini Aventador', 4.780, +1, 'car'),
    ('aventadorsvj', 'Lamborghini Aventador SVJ', 4.943, +1, 'car'),
    ('mclaren720s', 'McLaren 720S',      4.543, +1, 'car'),
    ('urus',       'Lamborghini Urus',   5.112, +1, 'car'),
    ('yzfr1',      'Yamaha YZF-R1',      2.055, +1, 'bike'),
    ('panigalev4', 'Ducati Panigale V4', 2.105, +1, 'bike'),
    ('yzfr1m',     'Yamaha YZF-R1M',     2.055, +1, 'bike'),
]
STEER_PIVOT = np.array([0.0, 0.92, -0.43])  # bike.js STEER_PIVOT と一致
# タイヤ外径が検出ディスク径より大きい車の実測補正 (ゲーム座標、タイヤ部品bboxから)
AXLE_OVERRIDE = {
    'audir8': dict(R=0.336),                    # 外径1.22/ディスク1.08 (元座標)
    'porsche911': dict(R=0.317),                # 外径0.64/ディスク0.58
    'ferrari348': dict(R=0.345, x=0.77, halfw=0.15, frontZ=-1.087, rearZ=1.375),
}
# 自動検出できない車の手動車軸 (正準座標: 前方+Z、[x, y, z, R, halfw] ×4)
# bmwm3e30 は車輪が前後半分ずつの接続成分で円形判定に落ちる (実測2026-12-31)
MANUAL_AXLES = {
    'bmwm3e30': [
        [-0.70, 0.31, 1.41, 0.31, 0.14], [0.70, 0.31, 1.41, 0.31, 0.14],
        [-0.71, 0.31, -1.185, 0.31, 0.14], [0.71, 0.31, -1.185, 0.31, 0.14],
    ],
    # 以下は自動検出が失敗/誤検出した車。実車WB・オーバーハングからの推定位置
    # (正準座標、2026-12-31)。実機で車輪回転中心のずれを確認すること
    'superbird': [
        [-0.80, 0.35, 1.445, 0.35, 0.16], [0.80, 0.35, 1.445, 0.35, 0.16],
        [-0.80, 0.35, -1.50, 0.35, 0.16], [0.80, 0.35, -1.50, 0.35, 0.16],
    ],
    'senna': [
        [-0.85, 0.33, 1.37, 0.33, 0.16], [0.85, 0.33, 1.37, 0.33, 0.16],
        [-0.85, 0.33, -1.30, 0.33, 0.16], [0.85, 0.33, -1.30, 0.33, 0.16],
    ],
    'silvias15': [
        [-0.78, 0.325, 1.40, 0.325, 0.13], [0.78, 0.325, 1.40, 0.325, 0.13],
        [-0.78, 0.325, -1.415, 0.325, 0.13], [0.78, 0.325, -1.415, 0.325, 0.13],
    ],
    'gr86': [
        [-1.35, 0.60, 2.40, 0.60, 0.24], [1.35, 0.60, 2.40, 0.60, 0.24],
        [-1.35, 0.60, -2.42, 0.60, 0.24], [1.35, 0.60, -2.42, 0.60, 0.24],
    ],
    'bmwm3e36': [
        [-0.875, 0.373, 1.54, 0.373, 0.15], [0.875, 0.373, 1.54, 0.373, 0.15],
        [-0.875, 0.373, -1.61, 0.373, 0.15], [0.875, 0.373, -1.61, 0.373, 0.15],
    ],
    'bmwm5e39': [
        [-0.78, 0.34, 1.455, 0.34, 0.14], [0.78, 0.34, 1.455, 0.34, 0.14],
        [-0.78, 0.34, -1.375, 0.34, 0.14], [0.78, 0.34, -1.375, 0.34, 0.14],
    ],
    'aventador': [
        [-0.89, 0.347, 1.52, 0.347, 0.17], [0.89, 0.347, 1.52, 0.347, 0.17],
        [-0.89, 0.347, -1.55, 0.347, 0.17], [0.89, 0.347, -1.55, 0.347, 0.17],
    ],
    'urus': [
        [-0.82, 0.37, 1.46, 0.37, 0.16], [0.82, 0.37, 1.46, 0.37, 0.16],
        [-0.82, 0.37, -1.44, 0.37, 0.16], [0.82, 0.37, -1.44, 0.37, 0.16],
    ],
}

def load_glb(path):
    d = open(path, 'rb').read()
    ln = struct.unpack('<I', d[12:16])[0]
    g = json.loads(d[20:20 + ln]); off = 20 + ln
    bln = struct.unpack('<I', d[off:off + 4])[0]
    return g, d[off + 8:off + 8 + bln]

def accessor(g, b, i):
    a = g['accessors'][i]; bv = g['bufferViews'][a['bufferView']]
    dt = {5126: np.float32, 5123: np.uint16, 5125: np.uint32,
          5121: np.uint8, 5120: np.int8, 5122: np.int16}[a['componentType']]
    n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
    s = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = bv.get('byteStride')
    if stride and stride != np.dtype(dt).itemsize * n:
        raw = np.frombuffer(b, dtype=np.uint8, count=stride * a['count'], offset=s)
        return raw.reshape(a['count'], stride)[:, :np.dtype(dt).itemsize * n].copy().view(dt).reshape(-1, n)
    return np.frombuffer(b, dtype=dt, count=a['count'] * n, offset=s).reshape(-1, n).copy()

def node_mat(n):
    if 'matrix' in n:
        return np.array(n['matrix'], dtype=float).reshape(4, 4).T
    m = np.eye(4)
    x, y, z, w = n.get('rotation', [0, 0, 0, 1])
    R = np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
                  [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
                  [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])
    m[:3, :3] = R @ np.diag(n.get('scale', [1, 1, 1]))
    m[:3, 3] = n.get('translation', [0, 0, 0])
    return m

def prims_of(g, b):
    parent = {}
    for i, n in enumerate(g['nodes']):
        for c in n.get('children', []):
            parent[c] = i
    def wm(i):
        m = np.eye(4); chain = []
        while i is not None:
            chain.append(i); i = parent.get(i)
        for i in reversed(chain):
            m = m @ node_mat(g['nodes'][i])
        return m
    out, seen = [], set()
    for i, n in enumerate(g['nodes']):
        if 'mesh' not in n:
            continue
        m = wm(i)
        for p in g['meshes'][n['mesh']]['primitives']:
            pos = accessor(g, b, p['attributes']['POSITION']).astype(float)
            w = (m @ np.c_[pos, np.ones(len(pos))].T).T[:, :3]
            nor = accessor(g, b, p['attributes']['NORMAL']).astype(float) \
                if 'NORMAL' in p['attributes'] else np.zeros_like(pos)
            nw = (np.linalg.inv(m[:3, :3]).T @ nor.T).T
            nw /= np.maximum(np.linalg.norm(nw, axis=1, keepdims=True), 1e-9)
            uv = accessor(g, b, p['attributes']['TEXCOORD_0']).astype(float) \
                if 'TEXCOORD_0' in p['attributes'] else np.zeros((len(pos), 2))
            tris = accessor(g, b, p['indices']).astype(np.uint32).reshape(-1, 3) \
                if 'indices' in p else np.arange(len(pos), dtype=np.uint32).reshape(-1, 3)
            # 完全重複プリミティブ (McLaren P1の二重化等) は1つだけ残す
            h = hashlib.sha1(np.round(w, 4).tobytes() + tris.tobytes()).hexdigest()
            if h in seen:
                continue
            seen.add(h)
            out.append(dict(node=n.get('name') or '', mat=p.get('material', -1),
                            pos=w, nor=nw, uv=uv, tris=tris))
    return out

def components(p):
    """prim内の接続成分。[(tri選択マスク, bboxmin, bboxmax)]"""
    t = p['tris']; parent = np.arange(len(p['pos']))
    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]; a = parent[a]
        return a
    for a, bb, c in t:
        for x, y in ((a, bb), (a, c)):
            rx, ry = find(int(x)), find(int(y))
            if rx != ry:
                parent[ry] = rx
    roots = np.array([find(v) for v in range(len(p['pos']))])
    triroot = roots[t[:, 0]]
    out = []
    for r in np.unique(triroot):
        sel = triroot == r
        pts = p['pos'][np.unique(t[sel].ravel())]
        out.append((sel, pts.min(0), pts.max(0)))
    return out

def detect_axles(ps, kind):
    """車輪らしい接続成分から車軸中心・半径・半幅を実測する (元座標)。"""
    P = np.vstack([p['pos'] for p in ps])
    lo, hi = P.min(0), P.max(0); size = hi - lo; L = size[2]; cx = (lo[0] + hi[0]) / 2
    cands = []
    for p in ps:
        for sel, mn, mx in components(p):
            sz = mx - mn; c = (mn + mx) / 2
            lim = 0.34 * L if kind == 'bike' else 0.26 * L
            if not (0.09 * L < sz[1] < lim and 0.09 * L < sz[2] < lim):
                continue
            if not (0.72 < sz[1] / max(sz[2], 1e-9) < 1.38):
                continue
            if c[1] - lo[1] > 0.20 * L:
                continue
            if kind == 'car' and abs(c[0] - cx) < 0.16 * size[0]:
                continue
            if kind == 'bike' and abs(c[0] - cx) > 0.10 * L:
                continue
            cands.append(dict(n=int(sel.sum()), c=c, sz=sz, mn=mn, mx=mx))
    # (左右, 前後) でクラスタリング。zは0.12L刻みで丸める
    clusters = {}
    for cd in cands:
        side = 0 if kind == 'bike' else (1 if cd['c'][0] > cx else -1)
        key = (side, round(cd['c'][2] / (0.08 * L)))
        clusters.setdefault(key, []).append(cd)
    # 面数の多い順に、車軸として妥当なクラスタを採用 (車4・バイク2)
    ranked = sorted(clusters.values(), key=lambda cl: -sum(c['n'] for c in cl))
    want = 2 if kind == 'bike' else 4
    wheels = []
    for cl in ranked:
        if len(wheels) >= want:
            break
        wsum = sum(c['n'] for c in cl)
        c = sum(c['c'] * c['n'] for c in cl) / wsum
        if any(abs(c[2] - w['c'][2]) < 0.12 * L and
               (kind == 'bike' or np.sign(c[0] - cx) == np.sign(w['c'][0] - cx))
               for w in wheels):
            continue
        # 半径は円形に近い成分の最大径/2 (フェンダー内張り等の楕円成分を除く)
        round_cl = [cd for cd in cl if 0.8 < cd['sz'][1] / max(cd['sz'][2], 1e-9) < 1.25]
        R = max(max(cd['sz'][1], cd['sz'][2]) for cd in (round_cl or cl)) / 2
        # 中心x・半幅は中心近傍の成分の外接箱から (側面ディスクだけの車に対応)
        inl = [cd for cd in cl
               if np.hypot(cd['c'][1] - c[1], cd['c'][2] - c[2]) < 0.3 * R] or cl
        mn = np.min([cd['mn'] for cd in inl], 0); mx = np.max([cd['mx'] for cd in inl], 0)
        c = np.array([(mn[0] + mx[0]) / 2, c[1], c[2]])
        halfw = (mx[0] - mn[0]) / 2
        wheels.append(dict(c=c, R=R, halfw=halfw, n=wsum))
    assert len(wheels) == want, f'axle detect failed: {len(wheels)} != {want}'
    return wheels, lo, hi

def pack_vehicle(vid, label, length_m, front_sign, kind):
    src = f'{ROOT}/assets-candidates/{vid}-original.glb'
    g, b = load_glb(src)
    extras = g.get('asset', {}).get('extras', {})
    ps = prims_of(g, b)
    src_tris = sum(len(p['tris']) for p in ps)
    if vid in MANUAL_AXLES:
        P = np.vstack([p['pos'] for p in ps])
        lo, hi = P.min(0), P.max(0)
        wheels = [dict(c=np.array(a[:3], float), R=a[3], halfw=a[4], n=0)
                  for a in MANUAL_AXLES[vid]]
    else:
        wheels, lo, hi = detect_axles(ps, kind)
    size = hi - lo; s = length_m / size[2]
    cx, cz = (lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2
    ground = min(w['c'][1] - w['R'] for w in wheels)
    def to_game(P):
        # 前方-Z・左-X・接地面y=0。front_sign=-1 の車は左右も反転して鏡像化を防ぐ
        return np.stack([front_sign * (P[:, 0] - cx) * s,
                         (P[:, 1] - ground) * s,
                         -front_sign * (P[:, 2] - cz) * s], 1)
    def nor_game(N):
        return np.stack([front_sign * N[:, 0], N[:, 1], -front_sign * N[:, 2]], 1)
    # 車輪をゲーム座標で前/後・左/右に分類
    gw = []
    for w in wheels:
        c = to_game(w['c'][None])[0]
        gw.append(dict(c=c, R=w['R'] * s, halfw=w['halfw'] * s,
                       front=c[2] < 0, left=c[0] < 0))
    if kind == 'car':
        assert sum(w['front'] for w in gw) == 2 and sum(w['left'] for w in gw) == 2, gw
        for front in (True, False):
            pair = [w for w in gw if w['front'] == front]
            ax = np.mean([abs(w['c'][0]) for w in pair])
            az = np.mean([w['c'][2] for w in pair])
            R = np.mean([w['R'] for w in pair]); hw = np.mean([w['halfw'] for w in pair])
            for w in pair:
                w['c'] = np.array([np.sign(w['c'][0]) * ax, R, az])
                w['R'] = R; w['halfw'] = hw
        ov = AXLE_OVERRIDE.get(vid, {})
        for w in gw:
            if 'R' in ov:
                w['R'] = ov['R']; w['c'][1] = ov['R']
            if 'x' in ov:
                w['c'][0] = np.sign(w['c'][0]) * ov['x']
            if 'halfw' in ov:
                w['halfw'] = ov['halfw']
            if w['front'] and 'frontZ' in ov:
                w['c'][2] = ov['frontZ']
            if not w['front'] and 'rearZ' in ov:
                w['c'][2] = ov['rearZ']
        for w in gw:
            w['bucket'] = 'wheel' + ('F' if w['front'] else 'R') + ('L' if w['left'] else 'R')
    else:
        for w in gw:
            w['c'][1] = w['R']
            w['bucket'] = 'wheelF' if w['front'] else 'wheelR'
    # 素材とテクスチャ
    tex_files, tex_index = [], {}
    def image_bytes(img_idx):
        im = g['images'][img_idx]
        bv = g['bufferViews'][im['bufferView']]
        st = bv.get('byteOffset', 0)
        return b[st:st + bv['byteLength']]
    def pack_texture(img_idx, need_alpha):
        raw = image_bytes(img_idx)
        key = hashlib.sha1(raw).hexdigest() + ('a' if need_alpha else '')
        if key in tex_index:
            return tex_index[key]
        img = Image.open(io.BytesIO(raw))
        if max(img.size) > 1024:
            img.thumbnail((1024, 1024), Image.LANCZOS)
        buf = io.BytesIO()
        if need_alpha and img.mode in ('RGBA', 'LA', 'P'):
            img.convert('RGBA').save(buf, 'PNG', optimize=True)
            ext = 'png'
        else:
            img.convert('RGB').save(buf, 'JPEG', quality=85)
            ext = 'jpg'
        name = f'veh-{vid}-tex{len(tex_files)}.{ext}.b64'
        open(f'{ROOT}/assets/{name}', 'wb').write(base64.b64encode(buf.getvalue()))
        tex_files.append(name)
        tex_index[key] = len(tex_files) - 1
        return tex_index[key]
    mats = []
    for m in g.get('materials', []):
        pbr = m.get('pbrMetallicRoughness', {})
        color = pbr.get('baseColorFactor', [1, 1, 1, 1])
        alpha_mode = m.get('alphaMode', 'OPAQUE')
        tex = -1
        if 'baseColorTexture' in pbr:
            ti = g['textures'][pbr['baseColorTexture']['index']]
            img_idx = ti['source']
            # テクスチャのアルファ実態を見る (全不透明なら不透明扱い)
            need_alpha = alpha_mode != 'OPAQUE' or color[3] < 0.99
            if need_alpha:
                im = Image.open(io.BytesIO(image_bytes(img_idx)))
                if im.mode in ('RGBA', 'LA'):
                    amin = im.getchannel('A').getextrema()[0]
                    if amin > 250 and color[3] >= 0.99:
                        need_alpha = False
                        alpha_mode = 'OPAQUE'
                elif color[3] >= 0.99:
                    need_alpha = False
                    alpha_mode = 'OPAQUE'
            tex = pack_texture(img_idx, need_alpha)
        mats.append(dict(
            name=m.get('name') or '', color=[round(c, 4) for c in color], tex=tex,
            metal=round(pbr.get('metallicFactor', 1.0), 3),
            rough=round(pbr.get('roughnessFactor', 1.0), 3),
            emissive=[round(c, 4) for c in m.get('emissiveFactor', [0, 0, 0])],
            alpha=alpha_mode, double=bool(m.get('doubleSided'))))
    # 面をバケットへ振り分け
    brake_re = re.compile(r'brake|caliper', re.I)
    steer_re = re.compile(
        r'steer|steerting|sterring|front transmission|front lights|headlight|'
        r'dashboard|front panel|front wing|radiator|front wheel holder|'
        r'brake pads|brake holder|inside panel|front fender', re.I)
    # ボディ塗装素材 (全長級プリミティブで最多面数) は車輪に混ぜない
    # (フェンダーアーチが回ってしまうため)
    # 実測でフェンダー混入が確認できた車だけ塗装素材を車輪から除外する
    # (単一素材の車では車輪自体が消えるため一律にはしない)
    paint_name = {'audir8': 'Carbody', 'mustang': 'carozzaria',
                  'gallardo': 'Main_Body.001', 'huracan': 'lambert16SG',
                  'countach': 'BodyMetal'}.get(vid)
    paint_mat = next((i for i, m in enumerate(mats) if m['name'] == paint_name), -99)
    buckets = {}  # (bucket, mat) -> list of (pos, nor, uv, tris)
    wheel_tris = 0
    for p in ps:
        gp = to_game(p['pos']); gn = nor_game(p['nor'])
        cen = gp[p['tris']].mean(1)
        assign = np.full(len(cen), '', dtype=object)
        node = p['node']
        mat_name = mats[p['mat']]['name'] if p['mat'] >= 0 else ''
        if kind == 'bike':
            if re.search(r'front (wheel|rim)|^brakes', node, re.I):
                assign[:] = 'wheelF'
            elif re.search(r'rear (wheel|rim|brakes|main brakes)', node, re.I):
                assign[:] = 'wheelR'
            elif steer_re.search(node):
                assign[:] = 'steer'
        # 幾何判定: 車軸円筒内。ブレーキキャリパーは回さない (前は操舵のみ追従)。
        # バイクはノード名判定を優先し、名前で判らない車種 (2026-12-31追加3台) は
        # 車軸円筒の幾何判定で車輪を切り分ける
        if kind == 'bike':
            if vid != 'zx6r' and not (assign != '').any():
                for w in gw:
                    d = np.hypot(cen[:, 1] - w['c'][1], cen[:, 2] - w['c'][2])
                    inside = (d <= w['R'] * 1.005) & \
                        (np.abs(cen[:, 0] - w['c'][0]) <= max(w['halfw'], 0.09) * 1.05)
                    assign[inside & (assign == '')] = w['bucket']
            assign[assign == ''] = 'body'
            for bucket in np.unique(assign):
                sel = assign == bucket
                if bucket.startswith('wheel'):
                    wheel_tris += int(sel.sum())
                t = p['tris'][sel]
                used, inv = np.unique(t.ravel(), return_inverse=True)
                pos = gp[used]
                if bucket.startswith('wheel'):
                    w = next(w for w in gw if w['bucket'] == bucket)
                    pos = pos - w['c']
                elif bucket == 'steer':
                    pos = pos - STEER_PIVOT
                buckets.setdefault((bucket, p['mat']), []).append(
                    (pos, gn[used], p['uv'][used], inv.reshape(-1, 3).astype(np.uint32)))
            continue
        for w in gw:
            d = np.hypot(cen[:, 1] - w['c'][1], cen[:, 2] - w['c'][2])
            inside = (d <= w['R'] * 1.005) & (np.abs(cen[:, 0] - w['c'][0]) <= w['halfw'] * 1.05)
            if p['mat'] == paint_mat:
                inside[:] = False
            if kind == 'car' and brake_re.search(node + ' ' + mat_name) \
                    and 'disk' not in (node + mat_name).lower() \
                    and 'disc' not in (node + mat_name).lower():
                inside[:] = False
                if w['front']:
                    sel = (d <= w['R'] * 1.3) & (np.abs(cen[:, 0] - w['c'][0]) <= w['halfw'] * 1.4)
                    assign[sel & (assign == '')] = 'steer'
            assign[inside & (assign == '')] = w['bucket']
        assign[assign == ''] = 'body'
        for bucket in np.unique(assign):
            sel = assign == bucket
            if bucket.startswith('wheel'):
                wheel_tris += int(sel.sum())
            t = p['tris'][sel]
            used, inv = np.unique(t.ravel(), return_inverse=True)
            pos = gp[used]
            if bucket.startswith('wheel'):
                w = next(w for w in gw if w['bucket'] == bucket)
                pos = pos - w['c']
            elif bucket == 'steer' and kind == 'bike':
                pos = pos - STEER_PIVOT
            buckets.setdefault((bucket, p['mat']), []).append(
                (pos, gn[used], p['uv'][used], inv.reshape(-1, 3).astype(np.uint32)))
    # 部品化 (バケット×素材、頂点溶接)
    parts = []
    order = {'body': 0, 'steer': 1, 'wheelFL': 2, 'wheelFR': 3, 'wheelRL': 4,
             'wheelRR': 5, 'wheelF': 2, 'wheelR': 3}
    for (bucket, mat), chunks in sorted(buckets.items(),
                                        key=lambda kv: (order[kv[0][0]], kv[0][1])):
        pos = np.vstack([c[0] for c in chunks]); nor = np.vstack([c[1] for c in chunks])
        uv = np.vstack([c[2] for c in chunks])
        tris = []; base = 0
        for c in chunks:
            tris.append(c[3] + base); base += len(c[0])
        tris = np.vstack(tris).astype(np.uint32)
        # 量子化キーで溶接
        lo_p, hi_p = pos.min(0), pos.max(0)
        qp = np.round((pos - lo_p) / np.maximum(hi_p - lo_p, 1e-9) * 65535).astype(np.uint16)
        qn = np.round(np.clip(nor, -1, 1) * 127).astype(np.int8)
        has_uv = mat >= 0 and mats[mat]['tex'] >= 0
        if has_uv:
            lo_u, hi_u = uv.min(0), uv.max(0)
            qu = np.round((uv - lo_u) / np.maximum(hi_u - lo_u, 1e-9) * 65535).astype(np.uint16)
            key_arr = np.c_[qp, qn.astype(np.int16) + 128, qu]
        else:
            lo_u = hi_u = np.zeros(2); qu = np.zeros((len(pos), 2), np.uint16)
            key_arr = np.c_[qp, qn.astype(np.int16) + 128]
        _, first, inv = np.unique(key_arr, axis=0, return_index=True, return_inverse=True)
        parts.append(dict(bucket=bucket, mat=mat, qp=qp[first], qn=qn[first],
                          qu=qu[first] if has_uv else None,
                          tris=inv[tris].astype(np.uint32),
                          lo=lo_p, hi=hi_p, lo_u=lo_u, hi_u=hi_u))
    total_tris = sum(len(p['tris']) for p in parts)
    assert total_tris == src_tris, (total_tris, src_tris)
    # KMB4書き出し
    header = dict(
        parts=[dict(b=p['bucket'], m=p['mat'], nv=len(p['qp']), ni=int(p['tris'].size),
                    lo=[round(float(v), 5) for v in p['lo']],
                    hi=[round(float(v), 5) for v in p['hi']],
                    uv=1 if p['qu'] is not None else 0,
                    ulo=[round(float(v), 5) for v in p['lo_u']],
                    uhi=[round(float(v), 5) for v in p['hi_u']],
                    idx=4 if len(p['qp']) > 65535 else 2) for p in parts],
        mats=mats, tris=total_tris)
    hj = json.dumps(header, separators=(',', ':')).encode()
    out = [b'KMB4', struct.pack('<I', len(hj)), hj]
    for p in parts:
        out.append(p['qp'].tobytes()); out.append(p['qn'].tobytes())
        if p['qu'] is not None:
            out.append(p['qu'].tobytes())
        out.append(p['tris'].astype(np.uint32 if len(p['qp']) > 65535 else np.uint16).tobytes())
    raw = b''.join(out)
    b64 = base64.b64encode(gzip.compress(raw, 9))
    n = (len(b64) + 1899999) // 1900000
    step = (len(b64) + n - 1) // n
    for i in range(n):
        open(f'{ROOT}/assets/veh-{vid}.bin.gz.b64.part{i:02d}', 'wb').write(b64[i * step:(i + 1) * step])
    dims = [round(float(v), 3) for v in (size * s)]
    axles = {}
    for w in gw:
        axles[w['bucket']] = dict(c=[round(float(v), 4) for v in w['c']],
                                  r=round(float(w['R']), 4))
    info = dict(id=vid, label=label, kind=kind, tris=total_tris,
                author=extras.get('author', ''), title=extras.get('title', ''),
                source=extras.get('source', ''), binParts=n, tex=tex_files,
                dims=dims, axles=axles, wheelTris=wheel_tris,
                parts=len(parts), bytes=len(b64))
    print(f"{vid}: tris={total_tris:,} wheelTris={wheel_tris:,} parts={len(parts)} "
          f"dims={dims} axles={ {k: v['c'] for k, v in axles.items()} } "
          f"b64={len(b64)/1e6:.2f}MB tex={len(tex_files)}")
    return info

def main():
    only = sys.argv[1:] or None
    infos = []
    for vid, label, length_m, front_sign, kind in VEHICLES:
        if only and vid not in only:
            continue
        infos.append(pack_vehicle(vid, label, length_m, front_sign, kind))
    if not only:
        js = ('// tools/vehicle_pack.py が生成。手で編集しない。\n'
              '// 車両モデル: Sketchfab CC BY 4.0 (テクスチャ最大1024px、yzfr1m/silvias15のみ減面)。\n'
              f'export const VEHICLE_DATA = {json.dumps(infos, ensure_ascii=False, indent=1)};\n')
        open(f'{ROOT}/src/vehicle-data.js', 'w').write(js)
        print('wrote src/vehicle-data.js')

if __name__ == '__main__':
    main()
