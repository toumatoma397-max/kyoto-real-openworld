#!/usr/bin/env python3
"""KYOTO TREE FINAL v8 (ChatGPT生成・透摩提供ZIP) の配信用軽量化。

採用ファイルだけを assets/tree-<species>-<season>.glb.gz.b64(.partNN) にする。
幹テクスチャ(PNG約824KB)を256px JPEGへ縮小してGLBを再パックする。
形状・頂点色・マテリアルは変えない。原寸ZIPは assets-candidates/kyoto-tree-v8/。
"""
import base64, gzip, io, json, os, struct, sys
from PIL import Image

SRC = os.path.join(os.path.dirname(__file__), '..', 'assets-candidates', 'kyoto-tree-v8')
DST = os.path.join(os.path.dirname(__file__), '..', 'assets')
FILES = {  # 配信名 -> 元ファイル（夏=far LOD、秋=原寸、春=桜のみ）
    'tree-zelkova-summer': 'kyoto_zelkova_summer_lod_far.glb',
    'tree-cherry-summer': 'kyoto_cherry_summer_lod_far.glb',
    'tree-ginkgo-summer': 'kyoto_ginkgo_summer_lod_far.glb',
    'tree-maple-summer': 'kyoto_maple_summer_lod_far.glb',
    'tree-zelkova-autumn': 'kyoto_zelkova_autumn.glb',
    'tree-cherry-autumn': 'kyoto_cherry_autumn.glb',
    'tree-ginkgo-autumn': 'kyoto_ginkgo_autumn.glb',
    'tree-maple-autumn': 'kyoto_maple_autumn.glb',
    'tree-cherry-spring': 'kyoto_cherry_spring.glb',
}
PART = 900_000

def repack(data):
    assert data[:4] == b'glTF'
    jlen = struct.unpack('<I', data[12:16])[0]
    gltf = json.loads(data[20:20 + jlen])
    off = 20 + jlen
    blen = struct.unpack('<I', data[off:off + 4])[0]
    binbuf = bytearray(data[off + 8:off + 8 + blen])
    # 画像を縮小し、bufferViewを詰め直す
    for img in gltf.get('images', []):
        bv = gltf['bufferViews'][img['bufferView']]
        raw = bytes(binbuf[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']])
        im = Image.open(io.BytesIO(raw)).convert('RGB')
        im.thumbnail((256, 256))
        buf = io.BytesIO(); im.save(buf, 'JPEG', quality=78)
        img['mimeType'] = 'image/jpeg'
        bv['_new'] = buf.getvalue()
    # bufferView再配置（4バイト境界）
    out = bytearray()
    for bv in gltf['bufferViews']:
        raw = bv.pop('_new', None)
        if raw is None:
            raw = bytes(binbuf[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']])
        while len(out) % 4: out.append(0)
        bv['byteOffset'] = len(out); bv['byteLength'] = len(raw)
        out += raw
    gltf['buffers'][0]['byteLength'] = len(out)
    js = json.dumps(gltf, separators=(',', ':')).encode()
    while len(js) % 4: js += b' '
    while len(out) % 4: out.append(0)
    total = 12 + 8 + len(js) + 8 + len(out)
    return (struct.pack('<III', 0x46546C67, 2, total)
            + struct.pack('<I', len(js)) + b'JSON' + js
            + struct.pack('<I', len(out)) + b'BIN\x00' + bytes(out))

for name, src in FILES.items():
    data = open(os.path.join(SRC, src), 'rb').read()
    packed = repack(data)
    b64 = base64.b64encode(gzip.compress(packed, 9)).decode()
    parts = [b64[i:i + PART] for i in range(0, len(b64), PART)]
    for i, part in enumerate(parts):
        suffix = f'.part{i:02d}' if len(parts) > 1 else ''
        with open(os.path.join(DST, f'{name}.glb.gz.b64{suffix}'), 'w') as f:
            f.write(part)
    print(name, len(data), '->', len(packed), 'b64', len(b64), 'parts', len(parts))
