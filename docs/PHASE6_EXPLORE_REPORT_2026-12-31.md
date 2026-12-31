# Phase 6「京都探索システム」実装報告書（2026-12-31）

OPEN WORLD LIFE UPDATE Phase 6。基準版 vehadd1+phase5 統合
（commit f145337）、公開版 ?v=phase6。

## 実装機能

実在名所・スポット87件を発見対象にした。内訳は亀岡市13・
京都市53・南丹市12・京丹波町9。

- スポット表 `src/explore/spots.js`: 座標はすべて既存の実位置
  データの代表点。出典は行ごとに明記した。
  - `landmarks`: docs/LANDMARKS_RESEARCH_2026-12-30.md
    （OSM主要建物の代表点、EPSG:6674変換済み）。清水寺・
    伏見稲荷大社・金閣寺・銀閣寺・渡月橋・二条城・平安神宮・
    南禅寺・東寺・京都タワー・京都駅・サンガスタジアム。
  - `stations`: src/stations.js（OSM駅位置・公開駅座標）。
  - `facilities`: data/facilities/（OSM明示タグ施設の代表点）。
    寺社の駐車場・駅・社務所等の点を含むため発見半径を
    広め（50〜300m）に取り、代表点のずれを吸収する。
  - `garage`: 実在ワールドタワー駐車場の中心。
  発見半径と格 tier（S/A/B/C、Phase 7 報酬の格付け）は推定。
  スポット追加は表へ1行足すだけで、id はセーブに残るため
  変更・再利用しない決まりを明記した。
- 発見: スポットの発見半径に入ると記録し、通知
  「★ 発見: 名前（探索率 n% 発見数/87）」を表示する。
  判定は既存の0.5秒周期に間引き（FPS配慮）。徒歩・車・
  バイクいずれでも発見できる。発見直後にセーブする。
- 探索パネル（HUD「探索」ボタン）: 探索率、地域別進捗
  （亀岡 n/13 等）、スポット一覧（お気に入り★切替、
  「目的地」ボタンで既存の目的地HUD/全体マップ/ミニマップへ
  設定、直線距離、地域フィルタ）。表示中は走行入力を止める
  （全体マップ・ガレージUIと同じ扱い）。
- 未発見表示モード（セーブ連携）: ヒントのみ（既定。名前は
  「？？？」で地域・種別・ヒント文・距離だけ）／名前も表示／
  未発見は表示しない。未発見スポットを目的地にした場合の
  HUD表示は「未発見スポット」で名前を伏せる。
- マップ表示: 全体マップは発見済み=金色★+名前（半径3km以下）、
  未発見=灰色「?」（名前なし、showモードでは名前付き）。
  ミニマップは発見済み=金色点、未発見=灰色「?」。
  お気に入りは桃色。
- セーブ連携: `player.exploration`
  （discovered / favorites / hintMode / claimedRewards /
  toursClaimed）。旧セーブ（Phase 5以前）は未発見で補完し、
  不明なスポットID・壊れた値は落としてセーブを壊さない。
  claimedRewards / toursClaimed は Phase 7 の二重取得防止用に
  先行して用意した（Phase 6 では報酬は払わない）。

## 新規/変更ファイル

新規:
- `src/explore/spots.js` — スポット87件の表（実位置・出典明記）。
- `src/explore/exploration.js` — 発見判定・探索率・一覧/マーカー
  ビュー・セーブ正規化（純粋ロジック）。
- `src/explore/explore-ui.js` — 探索パネルUI（Phase 7 で
  extraTabs によりタブ追加可能）。
- `tests/phase6.test.mjs` — Phase 6テスト。
- `docs/PHASE6_EXPLORE_REPORT_2026-12-31.md` — 本報告書。

変更:
- `src/main.js` — 探索パネル配線、発見判定（0.5秒間引き）、
  発見通知、マップへのスポット供給、パネル表示中の入力停止。
- `src/bigmap.js` / `src/minimap.js` — スポットマーカー描画
  （getSpots コールバック、未指定時は従来どおり）。
- `src/core/player-data.js` — exploration 初期値。
- `src/core/data-migration.js` — exploration の補完・検証。
- `src/core/game-state.js` — checkDiscovery / explorationView /
  spotMarkers / toggleSpotFavorite / setHintMode。
- `src/core/save-manager.js` — import 版数のみ（キャッシュ対策）。
- `index.html` — 「探索」ボタン、版数 ?v=phase6。
- `README.md` — phase6節。
- 既存テスト — 版数アサーション phase5→phase6 のみ。

変更前バックアップ: 各ファイルの `.backup-phase6`。

## テスト結果

`tests/phase6.test.mjs` 新規: スポット数・地域分布・ID一意・
座標/半径/格/出典の妥当性、代表スポットの実位置一致、発見判定
と二重記録防止、お気に入り、ヒント/表示/非表示モード、一覧の
並び順と地域フィルタ、マップマーカー、旧セーブ移行と破損補完、
game-state 経由の発見・セーブ往復、main統合と版数。
`npm test` 全通過。

ヘッドレス目視（SwiftShader + CDP、ローカル、亀岡駅前）:
探索パネルが開き、探索率・地域別進捗（亀岡0/13・京都0/53・
南丹0/12・京丹波0/9）・ヒントモード一覧（名前は「？？？」、
地域・種別・直線距離・ヒント文・お気に入り・目的地ボタン）が
表示されることを確認。発見通知は開始位置で即判定するよう
修正済み（セーブ読込完了時とパネルを開く時にも判定）。

## nophoto1 の統合

作業中に並行して入った写真機能削除（nophoto1: 「写真」ボタンと
フォトモードの削除、src/player/photo-mode.js の退避、
tests/phase5.test.mjs の更新）を巻き戻さず統合した。本公開には
その削除も含まれる。snapshot push ではファイル削除ができないため
リモートの src/player/photo-mode.js は残るが、どこからも
参照されない。Phase 8 の「フォト」確認はこの削除により対象外。

## 制約の遵守

車/バイク物理の素性（carphys2）、既存車両43台、実在道路/地形/
建物、操作・カメラ基本、whitefix2/garagefix1/bikefix2修正は
未変更。タイヤ跡/雪煙は復活させていない。一般車両は追加して
いない。スポット座標は実位置データのみで、発見半径・格付け・
ヒント文は推定と明記した。無料のみ、現実課金なし。

## 実機未確認項目（透摩のiPhone判定が正）

- 発見通知の見え方・タイミング（半径の体感）
- 探索パネルの横画面での見やすさ、ボタン配置（「探索」追加で
  左上ボタン列が増えた）
- 全体/ミニマップのスポット表示の見やすさ
- FPSへの影響
