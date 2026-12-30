# 京都OW 人物フィッティング

仮モデル（character.js）と Mint人物モデルを切り替えて確認するページ。
公開URL: https://toumatoma397-max.github.io/kyoto-real-openworld/fitting/?v=fit2
Mint人物を最初から表示: 同URLに `&mode=mint`（`&anim=walk`、`&pose=ride` も可）

## Mint人物の出典

- モデル: Mint「Realistic Male Character」アニメ版
  https://mint.gg/free-3d-models/realistic-male-character
- ライセンス: CC0 1.0（商用可・クレジット不要）。モーション出典はファイル内に Mesh2Motion と明記
- 実物: `mint-realistic-male.glb`（1.99MB、19,464三角形、骨17本、アニメ16本）
- GitHub反映の都合で、公開用には gzip+base64 テキスト版
  `mint-realistic-male.glb.gz.b64` を置き、ページ側で復号して読み込む
  （本体ゲームのMeshyバイクと同じ方式）。中身は実物GLBと同一
