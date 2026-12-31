// セーブデータの検証・バージョン移行・破損時処理 (Phase 1)。
// 読込んだ生データは必ずここを通し、壊れていれば null を返して
// save-manager が初期データで起動する (元データは退避する)。
import { GAME_CONFIG } from '../config/game-config.js?v=phase7';
import { createInitialPlayerData } from './player-data.js?v=phase7';
import { isKnownModel } from '../vehicles/vehicle-registry.js?v=vehadd1';
import { normalizeCustom } from '../custom/custom-catalog.js?v=phase4';
import { normalizeExploration } from '../explore/exploration.js?v=phase6';
import { normalizeChallenges } from '../economy/challenges.js?v=phase7';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

// 旧バージョン→現行への移行表。形式を変えたらここに1段足す。
// v0 は形式バージョン導入前の素朴な形 ({ money, vehicles:[modelId...] })。
const MIGRATIONS = {
  0: (raw) => {
    const player = createInitialPlayerData({ now: raw.createdAt });
    if (isNum(raw.money) && raw.money >= 0) player.money = Math.round(raw.money);
    return player;
  },
};

// 構造が最低限そろっているか。欠けた項目は初期値で補う。
function sanitize(player) {
  const base = createInitialPlayerData();
  if (typeof player.playerId !== 'string' || !player.playerId)
    player.playerId = base.playerId;
  if (!isNum(player.money) || player.money < 0) player.money = base.money;
  player.money = Math.round(player.money);
  if (!Array.isArray(player.vehicles)) player.vehicles = base.vehicles;
  player.vehicles = player.vehicles.filter(
    (v) => v && typeof v.uid === 'string' && isKnownModel(v.modelId));
  for (const v of player.vehicles) {
    v.owned = v.owned !== false;
    v.custom = normalizeCustom(v.custom); // Phase 4: 不正値は純正へ
    if (v.color !== null && typeof v.color !== 'string') v.color = null;
    if (v.garageId !== null && typeof v.garageId !== 'string') v.garageId = null;
    v.favorite = v.favorite === true; // Phase 2お気に入り
  }
  if (!Array.isArray(player.garages) || !player.garages.length)
    player.garages = base.garages;
  for (const g of player.garages) {
    // Phase 2: 旧セーブの容量30も大型ガレージ容量 (60) へ引き上げる
    if (!isNum(g.capacity) || g.capacity < GAME_CONFIG.garageCapacity)
      g.capacity = GAME_CONFIG.garageCapacity;
    if (!Array.isArray(g.vehicleUids)) g.vehicleUids = [];
    // 実在しない車両への参照は落とす
    const uids = new Set(player.vehicles.map((v) => v.uid));
    g.vehicleUids = g.vehicleUids.filter((u) => uids.has(u));
  }
  // どのガレージにも入っていない所有車両は先頭ガレージへ戻す
  const stored = new Set(player.garages.flatMap((g) => g.vehicleUids));
  for (const v of player.vehicles) {
    if (!stored.has(v.uid)) {
      player.garages[0].vehicleUids.push(v.uid);
      v.garageId = player.garages[0].id;
    }
  }
  if (!player.vehicles.some((v) => v.uid === player.currentVehicleUid))
    player.currentVehicleUid = player.vehicles[0]?.uid ?? null;
  const stats = player.stats && typeof player.stats === 'object' ? player.stats : {};
  player.stats = {
    totalDistanceM: isNum(stats.totalDistanceM) && stats.totalDistanceM > 0 ? stats.totalDistanceM : 0,
    topSpeedKmh: isNum(stats.topSpeedKmh) && stats.topSpeedKmh > 0 ? stats.topSpeedKmh : 0,
    driveTimeSec: isNum(stats.driveTimeSec) && stats.driveTimeSec > 0 ? stats.driveTimeSec : 0,
  };
  // Phase 3: 走行距離報酬の受取済みkm (二重取得防止)
  player.driveRewardKm = isNum(player.driveRewardKm) && player.driveRewardKm > 0
    ? Math.floor(player.driveRewardKm) : 0;
  // Phase 6: 探索状態 (旧セーブは未発見で補完、不明IDは落とす)
  player.exploration = normalizeExploration(player.exploration);
  // Phase 7: チャレンジ状態 (旧セーブは未達成で補完)
  player.challenges = normalizeChallenges(player.challenges);
  if (!Array.isArray(player.transactions)) player.transactions = [];
  player.transactions = player.transactions.filter((t) => t && typeof t.id === 'string');
  if (!player.save || typeof player.save !== 'object') player.save = base.save;
  player.version = GAME_CONFIG.saveVersion;
  return player;
}

// 生データ (パース済み) を現行形式へ。移行不能・破損は null。
export function migratePlayerData(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  let version = isNum(raw.version) ? raw.version : 0;
  if (version > GAME_CONFIG.saveVersion) return null; // 新しすぎる形式は読まない
  let data = raw;
  while (version < GAME_CONFIG.saveVersion) {
    const step = MIGRATIONS[version];
    if (!step) return null;
    data = step(data);
    if (!data) return null;
    version++;
  }
  return sanitize(data);
}

// 文字列 (JSON) から復元。パース失敗・破損は null。
export function parsePlayerData(text) {
  if (typeof text !== 'string' || !text) return null;
  try { return migratePlayerData(JSON.parse(text)); } catch { return null; }
}
