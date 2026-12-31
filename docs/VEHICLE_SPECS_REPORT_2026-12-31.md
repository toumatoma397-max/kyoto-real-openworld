# 車種別実データ物理＋色なし車両の塗装（2026-12-31）

透摩指示「追加した車種ごとの実際のデータで走行できるようにしたい。あといらないやつ塗って」「色ない」への対応。透摩が公開を承認し、GT-R R35の最高速も他車と同じ209km/hキャップへ上げるよう指示した。

## やったこと

1. **実データ物理**: `src/vehicle-specs.js` 新規。全車種の実車スペック（出力・車重・駆動方式・0-100・最高速・ホイールベース・前後重量配分）を表にし、物理パラメータへ変換する `deriveCarParams` / `deriveBikeParams` を実装。
   - `src/car-physics.js`: `createCarPhysics(車種ID)` / `setSpec(車種ID)` で車種切替。省略時はGT-R R35既存挙動そのまま。
   - `src/physics.js`（バイク）: `createPhysics(バイクID)` / `setSpec`。省略時・Meshyは250cc既存挙動そのまま、ZX-6Rは124PS・198kg・最高速250km/hを反映。
   - `src/main.js`: 車両選択・駐車場引き出しで選んだ車種IDを物理へ渡す（差分は接続フックと版数更新のみ）。版数 `?v=vehsp1`。
   - 反映要素: パワーウェイトレシオ→加速、駆動方式→トラクション上限・前輪トルク配分・スリップ角上限・安定化（FRは滑りやすく、AWDは安定、MR/RRは回頭鋭く限界で回りやすい）、車重→制動・荷重移動、ホイールベース→旋回・荷重移動・低速舵角、前後重量配分→静的荷重・前後軸位置、年代→ブレーキ・横グリップ・アクセル立ち上がり（推定）。
2. **色塗り**: テクスチャが無い2台を塗った。
   - **McLaren P1 → オレンジ**。ボディ全体が単一素材・単一部品（白）のため、三角形の重心位置で分割: ボディ74,285面=オレンジ、キャノピー15,213面=濃いガラス、前ライト帯1,542面=明色（発光）、後ライト帯1,974面=赤（発光）、下部エアロ17,006面=黒、タイヤ=艶なし黒、リム=灰色金属。ライトを塗り潰さないよう前後端の帯だけ残した。判定は位置推定のため、境界付近は実機確認が必要。
   - **Audi R8 → シルバー**。素材名で判定: `Carbody`（ほぼ黒0.016）をシルバー金属に、`ChromeRims`/`Chrome`（黒）を灰色金属に。ライト（Emission）・ガラス（Glass/GlassTint）・タイヤ（BlackSpec）は元のまま。ただしグリル部品も `Carbody` 素材を共有しているため、グリルもシルバーになる（小面積、実機確認項目）。
   - 他車両は全てテクスチャあり。白い無テクスチャ素材はライト・クローム類のみで、色抜けは見当たらなかった（素材一覧を全車両走査済み）。

## 最高速キャップの判断

実車最高速（P1 350km/h等）をそのまま出すと、500m区画3x3の読み込みが追いつかず（350km/hでは区画を約5秒で横切る）、京都市街の道路でも操作不能になるため、**車は58m/s（約209km/h）、バイクは55m/s（約198km/h）で頭打ち**にした。加速・制動・滑りやすさの車種差は実データ通り。GT-R R35も透摩指示で58m/s（約209km/h）に統一した。最高速キャップ引上げでトルクフェードが弱まり0-100が速くなったため、駆動力を再較正して従来の3.22秒級を維持した（Node実測3.217秒、最高速58.000m/s=208.8km/h）。

## 実車スペックと実測（Node、平地・乾燥・全開）

| 車種（代表グレード） | 出力PS | 車重kg | 駆動 | WB m | 前荷重 | 0-100 実車→実測 | 最高速 実車→実測km/h | 100-0制動 実測m |
|---|---|---|---|---|---|---|---|---|
| GT-R R35（2011 DBA Premium） | 530 | 1740 | AWD | 2.780 | 53% | 3.5→3.22 | 315→209 | 39.7 |
| NSX（1990 NA1 3.0 MT） | 274 | 1370 | MR | 2.530 | 42%推定 | 5.9→6.07 | 270→200 | 42.3 |
| RX-7 FD（Type RS代表） | 280 | 1280 | FR | 2.425 | 50%推定 | 5.2→5.22 | 250→204 | 41.4 |
| Skyline GT-R R34（公称） | 280 | 1560 | AWD | 2.665 | 55% | 4.9→5.02 | 250→205 | 41.1 |
| Gallardo（2006-08 Coupé代表） | 520 | 1597 | AWD | 2.560 | 43%推定 | 4.0→3.82 | 315→209 | 39.1 |
| Countach（1989 25th） | 455 | 1490 | MR | 2.450 | 42%推定 | 5.0→5.07 | 295→207 | 46.0 |
| Huracán（LP 610-4代表） | 610 | 1422 | AWD | 2.620 | 42% | 3.2→3.07 | 325→209 | 36.7 |
| 911（930 Turbo 3.3代表） | 300 | 1300 | RR | 2.272 | 40%推定 | 5.4→5.43 | 260→204 | 44.7 |
| Ferrari 348 TB（1989） | 300 | 1393 | MR | 2.450 | 43%推定 | 5.6→5.62 | 275→203 | 44.0 |
| McLaren P1（システム） | 916 | 1490 | MR | 2.670 | 42%推定 | 2.8→2.83 | 350→209 | 35.4 |
| Mustang Boss（1969 Boss 429公称） | 380 | 1755 | FR | 2.743 | 56%推定 | 7.4→7.28 | 190→179 | 52.9 |
| Audi R8（V10 5.2代表） | 525 | 1620 | AWD | 2.650 | 44% | 3.9→3.77 | 316→209 | 38.5 |
| Meshyバイク（250cc既存） | 約27推定 | 約170推定 | — | 1.44 | — | —→4.07 | —→151 | 35.5 |
| Ninja ZX-6R（636代表） | 124 | 198 | — | 1.400 | — | 3.2→3.33 | 250→198 | 31.4 |

- 0-100は全車種、実車値の±10%以内に較正（発進係数 `launch` は年代・変速機の推定）。
- 最高速実測がキャップ209に届かない車は、駆動力フェードと空気抵抗で先に頭打ちになるため。
- Mustangの0-100実車値は0-60mph 7.1秒（当時テスト）からの換算推定。R34・RX-7・Mustangは公称出力が実出力より低いとされるため、発進係数で補正した。
- P1車重はDIN 1490kg（乾燥1395kg）。Huracán車重は乾燥1422kg公称。

## 出典

- GT-R R35: https://www.carexpert.com.au/nissan/gt-r/2011/features-and-specs / https://www.jbskyline.net/r35/2011/specs/
- NSX: https://www.carfolio.com/honda-nsx-27665 / https://www.auto-data.net/en/honda-nsx-i-coupe-3.0-24v-vtec-na1-274hp-12365
- RX-7 FD: https://www.carbonography.co.uk/gallery/mazda-rx-7-fd-type-rs-1999-orange/ / https://carspace.me/dashboard/car-history/brands/mazda/models/rx-7/fd-2/rx-7-type-rs-fd
- R34: https://motrs.au/nissan/skyline-r32-r34/specs / https://www.supercars.net/blog/1999-nissan-skyline-r34-gt-r/
- Gallardo: https://en.m.wikipedia.org/wiki/Lamborghini_Gallardo#Overview
- Countach: https://www.lambocars.com/countach-25th-anniversary-specs-performance/ / https://www.carfolio.com/lamborghini-countach-25th-anniversary-832711
- Huracán: https://www.lambocars.com/huracan-lp610-4-specs-performance/ / https://www.auto-data.net/en/lamborghini-huracan-lp-610-4-5.2-v10-610hp-awd-ldf-22766
- 911 930: https://www.carfolio.com/porsche-911-turbo-183733 / https://www.auto-data.net/en/porsche-911-coupe-type-930-3.3-turbo-301hp-6653
- Ferrari 348 TB: https://www.ferrari.com/en-EN/auto/348-tb
- McLaren P1: https://drivar.com/en/encyclopedia/mclaren-p1/ / https://www.motorgrail.com/profiles/mclaren-p1/
- Mustang Boss 429: https://www.hemmings.com/stories/the-boss-of-bosses-1969-mustang-boss-429/ / https://www.carbonography.co.uk/gallery/ford-mustang-boss-429-1969-lime-gold/
- Audi R8: https://en.wikipedia.org/wiki/Audi_R8_(Type_42) / https://www.auto-data.net/en/audi-r8-coupe-42-5.2-fsi-v10-525hp-quattro-4255
- ZX-6R: https://www.kawasaki.eu/en/EICMA/Ninja_ZX-6R.html

## 検証

- `tests/vehicle-specs.test.mjs` 新規（全車種0-100±25%・キャップ・setSpec・駆動方式・ZX-6R・P1塗装分割の三角形保存）。
- `npm test` 全体通過。

## 残る制限・実機確認項目

- iPhone実機未確認: P1の塗り分け境界（ガラス/ライト帯）、R8グリルのシルバー化、車種ごとの加速・滑りやすさの体感、最高速209km/h付近の読み込み・FPS。
- 接地サンプル位置（grounding.js）と衝突円は全車GT-R寸法のまま（車種別寸法は未反映）。
- エンジン音は車種別未対応（既存合成音のまま）。
- 前後重量配分の推定値、ブレーキ・横グリップ・発進係数は年代からの推定。
