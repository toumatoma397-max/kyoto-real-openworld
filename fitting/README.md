# KYOTO RIDE 人物フィッティング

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

## fit5: Rocketbox追加（2026-12-30）
- 切替を「仮モデル／Mint人物／Street Runner／Rocketbox」の4択にし、比較用に
  「全身／顔アップ」カメラ切替を追加（照明・カメラは全モデル共通）。
- 公開URL: https://toumatoma397-max.github.io/kyoto-real-openworld/fitting/?v=fit5&mode=rocketbox
  （`&anim=Walk` / `&anim=Jog`、`&pose=ride`、`&helmet=1`、`&view=face` も可）
- モデル: Microsoft Rocketbox「Male_Adult_10」、MIT License
  (Copyright (c) 2020 Microsoft、ライセンス文は `rocketbox-LICENSE-MIT.txt` を同梱)。
  取得は Hugging Face codepawl/rocketbox-avatars-glb の engine 版
  （25,881,480バイト、拡張なし）を登録不要で直接取得。web版は
  EXT_meshopt_compression 必須で PlayCanvas 2.7.4 では読めないため使っていない。
- 実測: 6,732三角形・骨80本（指・顔骨あり）・身長約1.83m・服装一体型
  （赤トラックジャケット＋黒パンツ）。アニメは元ファイルに無し。
- 配信用 `rocketbox-male-adult-10.glb`（1.15MB）: 顔モーフ175種を除去、
  テクスチャ2048→1024 WebP化。アニメ4本を同梱:
  - 待機（Idle）／歩く（Walk）: Rocketbox公式男性クリップ
    （m_idle_neutral_01相当のidle_breathe／m_walk_neutral_01、rocketbox-threejs
    変換版を骨名対応で移植、MIT。歩行はその場ループ化）
  - 走る（Jog）／全力疾走（Sprint）: Street Runner（vinish.dev、CC BY 4.0）の
    モーションを世界回転差分でBip01骨格へリターゲット
- 公開用は gzip+base64 の `rocketbox-male-adult-10.glb.gz.b64`（約1.18MB）。
- 比較観点: Mint（19,464三角形・17骨・CC0）と比べ面数は約1/3で最軽量、
  顔は写真テクスチャで人間らしいが旧世代感あり。Street Runner
  （57,290三角形・65骨・CC BY）より密度は劣るが、指あり・公式歩行モーションあり。
  ライセンスはMITでクレジット文同梱が条件。

## fit6: Sketchfab人物2体追加（2026-12-30）
- 切替を「仮モデル／Mint人物／Street Runner／Rocketbox／Just man／Cool Man」の6択に拡張。
- 公開URL: https://toumatoma397-max.github.io/kyoto-real-openworld/fitting/?v=fit6&mode=justman
  （Cool Manは `&mode=coolman`。`&anim=Walk` / `&anim=walking`、`&pose=ride`、`&helmet=1`、`&view=face` も可）
- Just man: "Just man" by vrimen (https://sketchfab.com/3d-models/just-man-e77a26778dc14b3c8f4838fe6a827dc3)、
  CC BY 4.0。実測44,760三角形・骨87本（Character3_系・指あり）・身長約1.84m（cm単位のためページ側で0.01倍）。
  原本 `../assets-candidates/sketchfab_just-man.glb`（21,524,620バイト）にはアニメが入っていなかったため、
  待機／歩く／走る／全力疾走はStreet Runner（vinish.dev、CC BY 4.0）のモーションを世界回転差分で
  リターゲットして同梱。配信用 `just-man.glb`（3,454,904バイト）はテクスチャ1024→512 JPEG化。
  公開用は gzip+base64 2分割（各約1.44MB）。
- Cool Man: "Cool Man" by ardhanaputra (https://sketchfab.com/3d-models/cool-man-ad14b71697dd4ea7836c1f06c75e5f72)、
  CC BY 4.0。実測16,737三角形・骨169本（mixamorig:系・指あり）・身長約1.80m。
  原本 `../assets-candidates/sketchfab_cool-man.glb`（7,966,300バイト）のアニメは
  Pose/salute/sit/shakehand/walking/cough の6本でidle/runなし。歩くは元のwalking
  （ルートモーションをその場ループ化）、待機／走る／全力疾走はStreet Runnerからリターゲット。
  未使用アニメ除去＋肌テクスチャ2048→1024で配信用 `cool-man.glb`（2,031,372バイト）。
  公開用は gzip+base64（約1.14MB）。
- 両体とも乗車姿勢（手がグリップ、足がステップ付近）とヘルメット着脱（頭に追従）、
  顔アップ切替を他モデルと同じ操作で試せる。CC BYクレジットはページ内に表示。
- 比較観点: Just manは顔・服の質感が最もリアル寄りだが中年男性の見た目で44.8k三角形と重め、
  アニメは全て移植。Cool Manは16.7k三角形と軽く若い見た目だが様式化寄り。
  Mint（19,464三角形・CC0・自前アニメ揃い）、Street Runner（57,290三角形・CC BY・自前アニメ揃い）、
  Rocketbox（6,732三角形・MIT・最軽量）と比べて、ライセンス表記と見た目の好みが判断点。
