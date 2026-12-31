# Phase 2「ガレージシステム」実装報告書（2026-12-31）

OPEN WORLD LIFE UPDATE Phase 2。基準版 phase1（commit f326247）、
公開版 ?v=phase2。未公開だった particlefix2（季節粒子修正、
src/season.js と main.js の import ?v=particlefix2）もこの公開に含む。

## 実装機能

- 所有車両だけが並ぶ大型ガレージ: 実在ワールドタワー駐車場
  （OSM way/577842336、garagefix1 の実ポリゴン・区画割り推定）を土台に、
  区画へ並ぶのは所有レコードだけ。未所有車両はシルエットも名札も出ない。
  初期状態（所有GT-R1台・所持金100万円）でも1台だけ並んで成立する。
- 51台以上対応: ガレージ容量を30→60台へ拡大（旧セーブは読込時に
  容量60へ引き上げ）。区画15面はページングで使い回すため、所有が
  増えても描画負荷は増えない。実モデルは近傍のみ（近い順に最大3台、
  liteは2台）という既存LOD方針を維持し、遠くはシルエット+名札。
  バイクはバイク区画を優先して割り当てる。
- マイガレージUI: 設定「マイガレージ（所有車両）」から開く。
  保管車両一覧（所有台数/容量・所持金）、詳細（スペック・保管先・
  取得日）、お気に入り（★、一覧と駐車場の並びで優先）、乗り換え
  （選択車両を呼び出して乗車）、ページ切替（駐車場の区画表示と連動）、
  「駐車場へ行く」で実在駐車場へ移動。
- ガレージ出入り: 既存HUD「駐車場」ボタンと設定の駐車場ワープ、
  近づいて引き出すプロンプトをそのまま活用。引き出し・乗り換えで
  現在車両（currentVehicleUid）が追従し、名札に●が付く。
- セーブ連携: お気に入り・現在車両・所有一覧は Phase 1 の
  IndexedDB/localStorage セーブに保存される。

## 新規/変更ファイル

新規:
- `src/garage/garage-system.js` — 保管ロジック（並び順・ページング・
  区画割り当て・容量判定）。レジストリ駆動で車両追加に自動追従。
- `src/garage/garage-ui.js` — マイガレージUI（一覧・詳細・
  お気に入り・乗り換え・ページ切替）。
- `tests/phase2.test.mjs` — Phase 2テスト。
- `docs/PHASE2_GARAGE_REPORT_2026-12-31.md` — 本報告書。

変更:
- `src/garage.js` — 区画の動的 occupants 化（setOccupants）、
  名札の動的更新、nearestBay/displayBays の動的区画対応。
  実ポリゴン・区画位置・入口は未変更（garagefix1維持）。
- `src/main.js` — 所有車両の区画反映、ページ連動、マイガレージUI接続、
  引き出し時の現在車両追従、版数 ?v=phase2。
- `src/config/game-config.js` — ガレージ容量60。
- `src/vehicles/vehicle-ownership.js` — お気に入り欄。
- `src/core/data-migration.js` — 旧セーブ容量の引き上げ・お気に入り補完。
- `src/core/game-state.js` — ownedVehicles / toggleFavorite /
  setCurrentVehicle。
- `src/season.js`、`tests/particlefix2.test.mjs` — particlefix2 を
  この公開に含む。
- `index.html` — 版数 ?v=phase2。`README.md` — phase2節。
- 既存テスト12件 — 版数アサーション phase1→phase2 のみ。

変更前バックアップ: 各ファイルの `.backup-phase2`。

## テスト結果

`tests/phase2.test.mjs` 新規: 容量51台以上・旧セーブ容量引き上げ、
初期GT-R1台での成立、55台のページング全台割り当て（区画重複なし）、
未所有の除外、バイク区画優先、お気に入りの並び順・セーブ往復、
現在車両追従、動的区画の nearest/display、main統合、particlefix2
維持。`npm test` 全通過。

## 制約の遵守

車/バイク物理（carphys2）、既存15台、実在道路/地形/建物、操作・
カメラ基本、whitefix2/garagefix1/bikefix2修正は未変更。タイヤ跡/
雪煙は復活させていない。一般車両は追加していない。無料のみ。
区画割り・名札位置は従来どおり推定（実ポリゴン・位置は実データ）。

## 実機未確認項目（透摩のiPhone判定が正）

- 駐車場に所有GT-Rだけが並び、他区画が空になっているか
- マイガレージUIの見え方・乗り換え・お気に入り・ページ切替
- 引き出しプロンプトが所有車両の区画で出るか
- FPS・操作感に影響がないか
