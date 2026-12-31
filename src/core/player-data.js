// プレイヤーデータ (Phase 1)。ID・所持金・所有車両・現在車両・
// ガレージ・走行統計・セーブ情報を持つ純粋データと、その初期生成。
// 保存方法は save-manager.js、形式の移行は data-migration.js。
import { GAME_CONFIG } from '../config/game-config.js?v=phase7';
import { createGarage, addOwnedVehicle } from '../vehicles/vehicle-ownership.js?v=phase3';
import { createExploration } from '../explore/exploration.js?v=phase6';
import { createChallenges } from '../economy/challenges.js?v=phase7';

let seq = 0;
export function newPlayerId(now = Date.now()) {
  seq = (seq + 1) % 100000;
  return `player-${now.toString(36)}-${seq.toString(36)}`;
}

// 初期データ: 所有はGT-R R35 (黒・純正) のみ、所持金100万円。
// 現在車両は初期所有車両。大型ガレージ1棟に保管する。
export function createInitialPlayerData(opts = {}) {
  const now = opts.now ?? Date.now();
  const player = {
    version: GAME_CONFIG.saveVersion,
    playerId: opts.playerId || newPlayerId(now),
    money: GAME_CONFIG.initialMoney,
    vehicles: [], // 所有車両レコード (vehicle-ownership.js)
    currentVehicleUid: null,
    garages: [createGarage('garage-main', 'メインガレージ', GAME_CONFIG.garageCapacity)],
    stats: {
      totalDistanceM: 0, // 総走行距離 [m]
      topSpeedKmh: 0, // 最高速度 [km/h]
      driveTimeSec: 0, // 走行時間 [秒] (車・バイク運転中のみ)
    },
    transactions: [], // 取引履歴 (transaction-manager.js)
    driveRewardKm: 0, // 走行距離報酬を受け取った累計km (Phase 3)
    exploration: createExploration(), // Phase 6 京都探索 (発見・お気に入り)
    challenges: createChallenges(), // Phase 7 チャレンジ (ベスト・回数・報酬)
    save: { createdAt: now, updatedAt: now, saveCount: 0 },
  };
  const added = addOwnedVehicle(player, GAME_CONFIG.initialVehicleModelId, {
    color: GAME_CONFIG.initialVehicleColor,
    now,
  });
  if (added.ok) player.currentVehicleUid = added.vehicle.uid;
  return player;
}

// 走行統計の記録。distanceM は前フレームからの移動量 [m]、
// speedKmh は現在の速度、dtSec は経過秒。不正値は無視する。
export function recordDriving(player, { distanceM = 0, speedKmh = 0, dtSec = 0 } = {}) {
  const s = player.stats;
  if (Number.isFinite(distanceM) && distanceM > 0) s.totalDistanceM += distanceM;
  if (Number.isFinite(speedKmh) && speedKmh > s.topSpeedKmh) s.topSpeedKmh = speedKmh;
  if (Number.isFinite(dtSec) && dtSec > 0) s.driveTimeSec += dtSec;
}
