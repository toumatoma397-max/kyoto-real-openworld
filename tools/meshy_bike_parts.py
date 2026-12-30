# Meshyバイク元GLB抽出済みバイナリ(/tmp/meshy-out)から部位分けと
# テクスチャ補正を行う。部位: 0 body / 1 frontTire / 2 frontRim /
# 3 rearTire / 4 rearRim / 5 steer(フォーク・ハンドル・ミラー・フェンダー) /
# 6 screen(フロントガラス)。出力 part.bin(uint8/面) と補正済みテクスチャ。
import numpy as np
from PIL import Image

pos = np.fromfile('/tmp/meshy-out/pos.bin', dtype=np.float32).reshape(-1, 3)
uv = np.fromfile('/tmp/meshy-out/uv.bin', dtype=np.float32).reshape(-1, 2)
idx = np.fromfile('/tmp/meshy-out/idx.bin', dtype=np.uint32).reshape(-1, 3)
cen = pos[idx].mean(1)
cuv = uv[idx].mean(1)
tex = np.asarray(Image.open('/tmp/meshy-out/tex0.jpg')).astype(float)
px = np.clip((cuv[:, 0] * 2047).astype(int), 0, 2047)
py = np.clip(((1 - cuv[:, 1]) * 2047).astype(int), 0, 2047)
col = tex[py, px]
lum = col.mean(1)
sat = col.max(1) - col.min(1)
x, y, z = cen[:, 0], cen[:, 1], cen[:, 2]  # モデル座標: 前=-x, 上=+y, 左右=z
F = np.array([-0.683, -0.262])  # 前輪中心
R = np.array([0.602, -0.259])   # 後輪中心
dF = np.hypot(x - F[0], y - F[1])
dR = np.hypot(x - R[0], y - R[1])


def segdist(p, a, b):
    ab = b - a
    t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(p - (a + t[:, None] * ab), axis=1)


dFork = segdist(cen[:, :2], F, np.array([-0.36, 0.38]))
part = np.zeros(len(cen), dtype=np.uint8)
# スクリーン: 前方上部・中央・明るい灰色(テクスチャ色で判定)
screen = (x < -0.50) & (y > 0.22) & (np.abs(z) < 0.16) & (lum > 70) & (sat < 42)
part[screen] = 6
# 操舵部: フォーク脚・フロントフェンダー・ハンドル/ミラー・トップブリッジ・ステム
fork = (dFork < 0.058) & (np.abs(z) > 0.025) & (np.abs(z) < 0.13)
fender = (y - F[1] > 0.24) & (np.abs(x - F[0]) < 0.20) & (dF < 0.36) & (np.abs(z) < 0.13)
handle = (y > 0.30) & (x > -0.78) & (x < -0.16) & (np.abs(z) > 0.16)
bridge = (y > 0.34) & (x > -0.46) & (x < -0.24) & (np.abs(z) <= 0.10)
head = (x > -0.45) & (x < -0.31) & (y > 0.16) & (y < 0.42) & (np.abs(z) < 0.06)
part[fork | fender | handle | bridge | head] = 5
# 前輪(フォーク脚・フェンダーは操舵部に残す)。外周リング=タイヤ
fw = (dF < 0.292) & (np.abs(z) < 0.098)
fw &= ~(((x - F[0] > 0) & (y - F[1] > 0.04) & (np.abs(z) > 0.042))
        | ((y - F[1] > 0.255) & (np.abs(x - F[0]) < 0.18)))
part[fw] = 2
part[fw & (dF > 0.215)] = 1
# 後輪(スイングアーム・チェーンは車体側)
rw = (dR < 0.298) & (np.abs(z) < 0.102)
rw &= ~(((x - R[0] < -0.02) & (y - R[1] > 0.02) & (np.abs(z) > 0.045))
        | ((x - R[0] < -0.12) & (np.abs(y - R[1]) < 0.07) & (z > 0.05)))
part[rw] = 4
part[rw & (dR > 0.215)] = 3
names = ['body', 'frontTire', 'frontRim', 'rearTire', 'rearRim', 'steer', 'screen']
for i, n in enumerate(names):
    print(n, int((part == i).sum()))
part.tofile('/tmp/meshy-out/part.bin')

# --- テクスチャ補正(2048原寸で処理して1024へ) ---
im = np.asarray(Image.open('/tmp/meshy-out/tex0.jpg')).astype(float)
# ハイライト圧縮: 明部が白へ張り付く(マフラー先端の白飛び)のを抑える
lum2 = im.mean(2, keepdims=True)
knee = 165.0
scale = np.where(lum2 > knee, (knee + (lum2 - knee) * 0.32) / np.maximum(lum2, 1), 1.0)
im = im * scale
# タンク上面の赤い給油口だけ無彩色化(テールランプの赤は残す)。
# 原寸テクスチャ上の該当領域 y700..920, x880..1030 の強い赤を暗い灰へ
sub = im[700:920, 880:1030]
red = (sub[:, :, 0] > 90) & (sub[:, :, 0] > sub[:, :, 1] * 1.7) & (sub[:, :, 0] > sub[:, :, 2] * 1.7)
grey = sub.mean(2, keepdims=True) * 0.55
sub[red] = np.repeat(grey, 3, axis=2)[red]
im[700:920, 880:1030] = sub
print('red cap px recolored', int(red.sum()))
out = Image.fromarray(np.clip(im, 0, 255).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS)
out.save('/tmp/meshy-out/bike-tex-fixed.jpg', quality=90)
print('texture saved')
