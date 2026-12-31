#!/usr/bin/env python3
# Ciasny「Nissan GTR R35」(Sketchfab, CC BY 4.0) を減面せず原寸のまま
# ゲーム用12部品KMB3へ変換する。変更は透摩指示の黒ボディ化と、
# 操舵・回転のための車輪切り分けのみ。
# 元座標: x=前(-)..後(+), y=上(接地面-0.683), z=左右
# ゲーム座標: x=-z, y=y+0.683, z=x (前方-Z, 左-X, 接地面y=0)
import base64, gzip, io, json, struct
import numpy as np
from PIL import Image, ImageDraw

ROOT = '/home/hatch/workspace/kyoto-real-openworld-rebuild'
SRC = f'{ROOT}/assets-candidates/gtr-ciasny-original.glb'
GROUND = 0.68323663
# 車軸中心 (ゲーム座標)。タイヤ外形bboxから実測
AXLES = {'FL': (-0.873, 0.385, -1.403), 'FR': (0.873, 0.385, -1.403),
         'RL': (-0.873, 0.385, 1.461), 'RR': (0.873, 0.385, 1.461)}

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

g, bin_ = load_glb(SRC)
parent = {}
for i, n in enumerate(g['nodes']):
    for c in n.get('children', []):
        parent[c] = i

def world_mat(i):
    m = np.eye(4); chain = []
    while i is not None:
        chain.append(i); i = parent.get(i)
    for i in reversed(chain):
        n = g['nodes'][i]
        m = m @ (np.array(n['matrix']).reshape(4, 4).T if 'matrix' in n else np.eye(4))
    return m

# 素材色スウォッチアトラス (素材ごとに単色タイル。CarPaintだけ黒へ)
mat_names = [m['name'] for m in g['materials']]
COLORS = {}
for m in g['materials']:
    f = m.get('pbrMetallicRoughness', {}).get('baseColorFactor', [0.5, 0.5, 0.5, 1])
    COLORS[m['name']] = tuple(int(round(min(1, c) * 255)) for c in f[:3])
COLORS['CarPaint'] = (18, 18, 20)        # 黒ボディ (透摩指示)
COLORS['Carbon_Fiber'] = (22, 22, 24)    # 元テクスチャは黒カーボン
COLORS['Nissan'] = (150, 150, 155)       # ロゴ
COLORS['Mirror'] = (170, 180, 190)
# ライト素材は元の発光色へ戻す (ciasny2、透摩指摘「ライトが黒で埋まってる」)。
# 元GLBは Light/Light.001=白発光、Red_Light=赤発光だが baseColor は
# 灰0.8/黒のため、そのままでは黒ボディに埋まる。昼のレンズ色としても使う。
COLORS['Light'] = COLORS['Light.001'] = (238, 244, 252)
COLORS['Red_Light'] = (235, 28, 18)
# ライトのガラス面だけ明るいレンズ色 (窓ガラスは黒のまま)。
# 疑似素材タイルをアトラス末尾へ足し、ノード名でUVを振り分ける。
EXTRA = {'LampGlass': (206, 216, 226), 'TailGlass': (150, 22, 26)}
mat_names = mat_names + list(EXTRA); COLORS.update(EXTRA)
TILE = 64; COLS = 5; ROWS = (len(mat_names) + COLS - 1) // COLS
tex_img = Image.new('RGB', (COLS * TILE, ROWS * TILE))
dr = ImageDraw.Draw(tex_img)
uv_of = {}
for i, name in enumerate(mat_names):
    cx, cy = i % COLS, i // COLS
    dr.rectangle([cx * TILE, cy * TILE, (cx + 1) * TILE - 1, (cy + 1) * TILE - 1], fill=COLORS[name])
    uv_of[name] = ((cx + 0.5) / COLS, (cy + 0.5) / ROWS)

def to_game(w):
    return np.stack([-w[:, 2], w[:, 1] + GROUND, w[:, 0]], 1)

# 部品バケツ: name -> list of (pos, nor, uv, tris)
buckets = {k: [] for k in ['body', 'trim', 'steer_FL', 'steer_FR',
                           'tire_FL', 'rim_FL', 'tire_FR', 'rim_FR',
                           'tire_RL', 'rim_RL', 'tire_RR', 'rim_RR']}
total = 0
for i, node in enumerate(g['nodes']):
    if 'mesh' not in node:
        continue
    pr = g['meshes'][node['mesh']]['primitives'][0]
    mat = g['materials'][pr['material']]['name']
    pos = accessor(g, bin_, pr['attributes']['POSITION']).astype(float)
    nor = accessor(g, bin_, pr['attributes']['NORMAL']).astype(float)
    tris = accessor(g, bin_, pr['indices']).astype(np.uint32).reshape(-1, 3)
    total += len(tris)
    m = world_mat(i)
    w = (m @ np.c_[pos, np.ones(len(pos))].T).T[:, :3]
    nw = (np.linalg.inv(m[:3, :3]).T @ nor.T).T
    nw /= np.maximum(np.linalg.norm(nw, axis=1, keepdims=True), 1e-9)
    gp = to_game(w)
    gn = np.stack([-nw[:, 2], nw[:, 1], nw[:, 0]], 1)
    uv_key = mat
    if mat in ('Glass', 'Glass.001'):
        if any(k in node['name'] for k in ('Headlight', 'LedStript', 'Front Light')):
            uv_key = 'LampGlass'
        elif any(k in node['name'] for k in ('Tail', 'Rear Bumper Light')):
            uv_key = 'TailGlass'
    uv = np.tile(np.array(uv_of[uv_key]), (len(pos), 1))
    is_wheel = node['name'].startswith('Brakes')
    if not is_wheel:
        key = 'trim' if 'License Plate' in node['name'] else 'body'
        buckets[key].append((gp, gn, uv, tris))
        continue
    cen = w[tris].mean(1)
    for label, (ax, ay, az) in AXLES.items():
        front = label[0] == 'F'; left = label[1] == 'L'
        sel = ((cen[:, 0] < 0) == front) & ((cen[:, 2] > 0) == left)
        if not sel.any():
            continue
        t = tris[sel]
        used, inv = np.unique(t.ravel(), return_inverse=True)
        p = gp[used] - np.array([ax, ay, az])
        if mat == 'Plastic.001':
            key = f'tire_{label}'
        elif mat in ('Material', 'Material.001') and front:
            key = f'steer_{label}'   # ブレーキキャリパーは操舵のみ追従
        else:
            key = f'rim_{label}'
        buckets[key].append((p, gn[used], uv[used], inv.reshape(-1, 3).astype(np.uint32)))

ORDER = ['body', 'trim', 'steer_FL', 'steer_FR', 'tire_FL', 'rim_FL', 'tire_FR', 'rim_FR',
         'tire_RL', 'rim_RL', 'tire_RR', 'rim_RR']
parts = []
for name in ORDER:
    chunks = buckets[name]
    pos = np.vstack([c[0] for c in chunks]); nor = np.vstack([c[1] for c in chunks])
    uv = np.vstack([c[2] for c in chunks])
    tris = []; base = 0
    for c in chunks:
        tris.append(c[3] + base); base += len(c[0])
    tris = np.vstack(tris).astype(np.uint32)
    parts.append((name, pos, nor, uv, tris))
    print(name, 'tris', len(tris), 'verts', len(pos),
          'min', np.round(pos.min(0), 3), 'max', np.round(pos.max(0), 3))
print('total tris', sum(len(p[4]) for p in parts), 'source', total)
assert sum(len(p[4]) for p in parts) == total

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

raw = write_kmb3(parts)
gz = gzip.compress(raw, 9)
b64 = base64.b64encode(gz)
n = (len(b64) + 2199999) // 2200000
step = (len(b64) + n - 1) // n
for i in range(n):
    open(f'{ROOT}/assets/gtr-ciasny-full.bin.gz.b64.part{i:02d}', 'wb').write(b64[i * step:(i + 1) * step])
buf = io.BytesIO(); tex_img.save(buf, 'JPEG', quality=95)
open(f'{ROOT}/assets/gtr-ciasny-tex-full.jpg.b64', 'wb').write(base64.b64encode(buf.getvalue()))
print('raw', len(raw), 'gz', len(gz), 'b64', len(b64), 'parts', n, 'tex', len(buf.getvalue()))
