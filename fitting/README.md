# 京都OW 人物フィッティング

仮モデル（character.js）と Mint人物モデルを切り替えて確認するページ。
公開URL: https://toumatoma397-max.github.io/kyoto-real-openworld/fitting/?v=fit3
Mint人物を最初から表示: 同URLに `&mode=mint`（`&anim=walk`、`&pose=ride` も可）

## Mint人物の出典

- モデル: Mint「Realistic Male Character」アニメ版
  https://mint.gg/free-3d-models/realistic-male-character
- ライセンス: CC0 1.0（商用可・クレジット不要）。モーション出典はファイル内に Mesh2Motion と明記
- 実物: `mint-realistic-male.glb`（1.99MB、19,464三角形、骨17本、アニメ16本）
- GitHub反映の都合で、公開用には gzip+base64 テキスト版
  `mint-realistic-male.glb.gz.b64` を置き、ページ側で復号して読み込む
  （本体ゲームのMeshyバイクと同じ方式）。中身は実物GLBと同一

## fit3: 走るモーション補正（2026-12-30）
- 透摩指摘「走るモーションきもいな」対応。原因はjogの上体ねじれ
  （肩ヨー±41°、walkは±7°）・上下動28cm・腕の開き（手x最大0.49m）。
- 補正版 `mint-realistic-male-runfix.glb`（元 `mint-realistic-male.glb` は保全）:
  jogは胸・首の回転偏差×0.35、腰上下動×0.6、腕を18°内転。
  sprintは×0.5／×0.65／18°。肩ヨーjog±15°・sprint±14°、上下動17/13cm。
  walk/idle-subtle等ほかのアニメは不変。
- 公開URL: https://toumatoma397-max.github.io/kyoto-real-openworld/fitting/?v=fit3&mode=mint

## fit4: Street Runner追加（2026-12-30）
- 切替を「仮モデル／Mint人物／Street Runner」の3択にし、Mintと同じ仮バイク・操作で比較可能にした。
- 公開URL: https://toumatoma397-max.github.io/kyoto-real-openworld/fitting/?v=fit4&mode=street
  （`&anim=Jog`、`&pose=ride`、`&helmet=1` も可。Mintは `&mode=mint`）
- モデル: "Street Runner" by vinish.dev (https://vinish.dev/free-3d-models/)、CC BY 4.0
  https://creativecommons.org/licenses/by/4.0/ （商用可・クレジット必須、ページ内に表示）
- 実物: 原本 `../assets-candidates/vinish_street-runner.glb`（7.56MB、57,290三角形、骨65本・指あり、
  アニメ8本）。配信用 `street-runner.glb`（4.23MB）は法線・ORMテクスチャ2048→1024、
  髪テクスチャ1024x512→512x256、未使用アニメ（Wave/Talk/Stretch）除去。
  形状・骨格・使用アニメ（Idle/Walk/Jog/Run/Sprint）は不変。
  ただしメッシュノード「Head」が骨「Head」と同名でPlayCanvasの骨検索が衝突し
  頭が原点に落ちたため、メッシュ側を「HeadMesh」に改名した（変更点はファイル内extrasにも明記）。
- 公開用は gzip+base64 を2分割した `street-runner.glb.gz.b64.part00` / `.part01`（各約1.96MB）。
- 走るモーション数値確認: 肩ヨー Walk±2° / Jog±3° / Run±3° / Sprint±2.9°、
  腰上下動 Walk3.8cm / Jog8.7cm / Run13.5cm / Sprint21.5cm、手|x|最大0.27m。
  Mint補正前のような異常（肩ヨー±41°・上下動28cm）はなく、補正なしで採用。
