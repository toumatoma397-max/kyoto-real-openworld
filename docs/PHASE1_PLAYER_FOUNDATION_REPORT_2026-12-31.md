# Phase 1「プレイヤー基盤」実装報告書（2026-12-31）

ChatGPT会話「追加要素の提案」のPhase 1正式実装指示書に基づく。
基準版 carphys2（commit d840009）、公開版 ?v=phase1。
方向性: GTA風自由度、柱は京都探索・車購入/大型ガレージ・車両
カスタマイズ、お金は探索/活動で稼ぐ、徒歩あり、一般車両なし。
Phase 1は土台のみ。ガレージ3D空間・販売店・購入UIはPhase 2以降。

## 実装機能

- プレイヤーデータ管理: ID、所持金、所有車両、現在車両、ガレージ、
  走行統計（総走行距離・最高速度・走行時間）、セーブ情報。
- 車両所有システム: 車両固有ID（uid）、車種ID（modelId）、
  CAR / MOTORCYCLE 分類、所有状態、色、カスタム情報、保管ガレージID。
  既存15台（車13・バイク2）すべてをレジストリに登録。物理と分離。
- 経済システム: 取得・加算・減算、残高不足チェック、不正金額
  （負・0・NaN・非有限・非数値）拒否、取引履歴、取引ID冪等性による
  二重決済防止（セーブをまたいでも有効）。
- セーブ/ロード: IndexedDB中心、使えない環境はlocalStorage、
  それも無ければメモリ。初回作成、自動保存15秒周期＋手動保存＋
  離脱時保存（pagehide / visibilitychange）、読込、バージョン管理・
  移行（v0→v1の移行表あり）、保存前バックアップ、破損時は元データを
  退避キーへ移してバックアップ復旧、無ければ初期データで起動。
- 大型ガレージ対応データ構造: 多数保管（既定上限30台、設定可能）、
  車とバイク同時管理、複数ガレージ、ガレージ間移動（上限超過拒否）。
  Phase 1ではガレージ3D空間は作っていない。
- 初期データ: 初期所有はGT-R R35（黒・純正仕様）のみ、初期所持金
  100万円。`src/config/game-config.js` で変更可能。
- 購入の土台: `gameState.buyVehicle(modelId, price)` が支払いと
  所有登録を一体処理し、失敗時は返金して巻き戻す（Phase 2販売店用）。

## 既存ゲームとの接続

- 既存の車両選択（カタログ/駐車場引き出し/どこでも呼び出し/設定）は
  維持。カタログに所有/未所有（名前・一覧・乗車ボタン）と所持金を
  表示。未所有車両もPhase 1では乗車を止めない（購入手段が無い段階で
  詰ませないため。指示書の「既存選択維持・所有連携のみ」に沿う）。
  所有状態はデータとして初期GT-Rのみ所有で正しく保持し、Phase 2の
  購入・ゲーティングにそのまま使える。
- HUD右上に所持金・所有台数を常時表示。設定の車両選択欄に
  プレイヤー情報（所持金・所有台数・総走行・最高速・走行時間）と
  手動セーブボタンを追加。
- 走行統計は車・バイク運転中に実際に記録（距離=速度×時間、
  ワープ/呼び出しの移動は数えない。徒歩は数えない）。
- 所有車両へ切り替えると現在車両（currentVehicleUid）が追従する。
- 変更禁止は遵守: 車/バイク物理（carphys2含む）、車両3Dモデル・素材、
  操作、カメラ、地形、実在道路、建物、走行システム、季節粒子は
  未変更。一般車両は追加していない。タイヤ跡/雪煙は復活させていない。

## 新規/変更ファイル

新規:
- `src/config/game-config.js` — 設定（初期所持金・初期車両・上限・保存先）
- `src/vehicles/vehicle-registry.js` — 車種レジストリ15台
- `src/vehicles/vehicle-ownership.js` — 所有・ガレージ保管
- `src/economy/money-manager.js` — 加減算・残高/不正金額チェック
- `src/economy/transaction-manager.js` — 取引履歴・二重決済防止
- `src/core/player-data.js` — プレイヤーデータ・初期生成・統計記録
- `src/core/data-migration.js` — 検証・バージョン移行・破損判定
- `src/core/save-manager.js` — IndexedDB/localStorage/メモリ保存
- `src/core/game-state.js` — 窓口（経済・所有・統計・セーブ束ね）
- `tests/phase1.test.mjs` — Phase 1テスト
- `docs/PHASE1_PLAYER_FOUNDATION_REPORT_2026-12-31.md` — 本報告書

変更:
- `src/main.js` — 初期化、所持金HUD、設定プレイヤー情報・手動セーブ、
  カタログへ所有/所持金受け渡し、走行統計記録、離脱時保存
- `src/catalog.js` — 所有/未所有表示、所持金表示
- `index.html` — 版数 ?v=phase1
- `README.md` — phase1節
- 既存テスト12件 — 版数アサーション carphys2→phase1 のみ

変更前バックアップ: 各ファイルの `.backup-phase1`。

## データ構造（セーブ形式 v1）

```json
{
  "version": 1,
  "playerId": "player-...",
  "money": 1000000,
  "vehicles": [{
    "uid": "veh-...", "modelId": "gtr-ciasny", "category": "CAR",
    "owned": true, "color": "black", "custom": {},
    "garageId": "garage-main", "acquiredAt": 0
  }],
  "currentVehicleUid": "veh-...",
  "garages": [{ "id": "garage-main", "name": "メインガレージ",
                "capacity": 30, "vehicleUids": ["veh-..."] }],
  "stats": { "totalDistanceM": 0, "topSpeedKmh": 0, "driveTimeSec": 0 },
  "transactions": [{ "id": "tx-...", "type": "earn|spend", "amount": 0,
                     "balanceAfter": 0, "reason": "", "at": 0 }],
  "save": { "createdAt": 0, "updatedAt": 0, "saveCount": 0 }
}
```

## セーブ方式

- IndexedDB `kyoto-ride-save` / ストア `player` / キー
  `player-data`（バックアップ `player-data-backup`、
  破損退避 `player-data-corrupt`）。
- IndexedDB不可時は localStorage `kr-player-data-v1` 系キー。
- 自動保存15秒周期（変更があった時のみ）、手動保存ボタン、
  pagehide / visibilitychange(hidden) で保存。
- 保存時は直前内容をバックアップへ退避。読込破損時は元データを
  破損退避キーへ移し、バックアップ→初期データの順で復旧。

## テスト結果

`tests/phase1.test.mjs` 新規。ChatGPT指定18項目との対応:
初回起動（初期データ作成）、初期GT-R登録、初期所持金100万円、
加減算、残高不足拒否、不正金額拒否、二重決済防止（セーブ跨ぎ含む）、
複数車両登録、車/バイク分類、ガレージ保存・上限・複数ガレージ移動、
再起動復元（セーブ→ロード往復）、バージョン移行（v0→v1・欠落補完・
新しすぎる形式拒否）、破損時処理（退避・バックアップ復旧・初期化）、
既存物理/操作の回帰（carphys2・季節粒子import不変、npm test全通過）、
一般車両なし。iPhone Safari実機は未確認（下記）。

## 未解決問題・Phase 2への引き継ぎ

- 未所有車両の乗車ゲーティングは未実施（意図的）。Phase 2販売店で
  購入手段ができたら `gameState.isOwned(modelId)` でそのまま判定可能。
- 車両価格表は未定義。Phase 2で価格を決め `buyVehicle` に渡す。
- お金の稼ぎ方（探索・活動報酬）は未接続。`gameState.earn()` は
  用意済み。Phase 6探索システム等で接続する。
- カスタム情報（色・パーツ）はデータ欄のみ。見た目反映はPhase 4。
- 取引履歴は直近200件保持。それより古い取引IDの再送は防げない。
- マルチプレイ相手の所有・所持金は同期していない（Phase 1範囲外）。

## 実機未確認項目（透摩のiPhone判定が正）

- 所持金HUD（右上）の見え方、設定・カタログの所有/未所有表示
- 初回起動で ¥1,000,000・所有1台（GT-Rのみ所有）になっているか
- 走った後に再読み込みして総走行・最高速が残っているか（セーブ確認）
- FPS・操作感に影響がないか
