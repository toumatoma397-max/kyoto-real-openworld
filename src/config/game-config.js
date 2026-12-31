// Phase 1「プレイヤー基盤」設定 (2026-12-31、ChatGPT「追加要素の提案」)。
// 初期所持金・初期所有車両・ガレージ上限などはここで変更できる。
export const GAME_CONFIG = {
  // セーブデータの形式バージョン。形式を変えたら上げて
  // src/core/data-migration.js に移行処理を足す。
  saveVersion: 1,
  // 初期所持金 [円]。探索・活動で稼ぐ経済の出発点。
  initialMoney: 1_000_000,
  // 初期所有車両 (車種ID)。GT-R R35 黒・純正仕様のみ所有で開始。
  initialVehicleModelId: 'gtr-ciasny',
  initialVehicleColor: 'black',
  // 大型ガレージ1棟あたりの保管上限 (車+バイク合計)。Phase 2で
  // 所有車両だけが並ぶ大型ガレージ化し、51台以上対応で60台。
  garageCapacity: 60,
  // セーブ先。IndexedDB優先、使えない環境はlocalStorage。
  saveDbName: 'kyoto-ride-save',
  saveStoreName: 'player',
  saveKey: 'player-data',
  saveBackupKey: 'player-data-backup',
  saveCorruptKey: 'player-data-corrupt',
  localStorageKey: 'kr-player-data-v1',
  localStorageBackupKey: 'kr-player-data-v1-backup',
  localStorageCorruptKey: 'kr-player-data-v1-corrupt',
  // 自動保存の間隔 [秒] (走行統計の記録もこの周期でまとめて保存)。
  autosaveIntervalSec: 15,
  // 取引履歴の保持件数 (二重決済防止の冪等性判定にも使う)。
  transactionHistoryLimit: 200,
  // 走行距離報酬 [円/km]。1km到達ごとに取引履歴へ記録して支払う
  // (二重取得防止)。Phase 3の6,000円からPhase 7で12,000円へ
  // バランス調整 (受取済みkmへの遡及はない)。
  driveRewardPerKm: 12000,
};
