// 未所有ゲーティング判定 (Phase 3)。未所有車両はプレビュー/詳細/購入
// のみ可能で、乗車・どこでも呼び出し・駐車場引き出しは不可。
// 判定はここに集約し、main.js / catalog.js は結果と理由を表示する。
//
// 開発用全車解放 (devunlock1): 開発モード中は所有状態に関係なく
// 全車両を使用できる。所有データ・所持金等のセーブには一切触れず、
// 判定だけを緩める。切れば元の所有状態に戻る。
import { isModelOwned } from './vehicle-ownership.js?v=phase3';
import { priceOf } from '../economy/vehicle-prices.js?v=phase3';
import { registryEntry, VEHICLE_REGISTRY } from './vehicle-registry.js?v=vehadd1';

// 開発モード状態の保存キー (セーブデータとは別に端末保存)。
export const DEV_UNLOCK_KEY = 'kr-dev-unlock';

// URLパラメータ (?dev=1 / ?dev=0) が保存状態より優先される。
// パラメータが無ければ保存状態 (未保存はOFF)。
export function resolveDevUnlock(search, stored) {
  const v = new URLSearchParams(search || '').get('dev');
  if (v !== null) return ['1', 'true', 'on'].includes(v.toLowerCase());
  return stored === 'on';
}

// 乗車・呼び出し・引き出しが可能か。セーブ読込前 (player=null) は
// 判定を保留して許可する (読込後に applyOwnershipStart が是正する)。
// 開発モード中 (opts.devUnlock) は未所有でも許可する。
export function canUseVehicle(player, modelId, opts = {}) {
  if (opts.devUnlock) return { ok: true, reason: 'dev-unlock' };
  if (!player) return { ok: true, reason: 'loading' };
  if (isModelOwned(player, modelId)) return { ok: true, reason: 'owned' };
  return { ok: false, reason: 'not-owned', price: priceOf(modelId) };
}

// ゲーティング時の案内文 (理由と価格を表示)。
export function accessDeniedMessage(modelId) {
  const label = registryEntry(modelId)?.label || modelId;
  return `${label}は未所有です（価格 ¥${priceOf(modelId).toLocaleString('ja-JP')}・推定）。`
    + 'カタログで購入してください';
}

// 所有車両のうち指定分類の最初の車種ID (開始時是正・売却後の切替用)。
export function firstOwnedModel(player, category) {
  const v = player?.vehicles.find((x) => x.owned && x.category === category);
  return v?.modelId || null;
}

// 開発モード用ガレージ表示リスト: 所有レコード + 未所有車種の疑似
// レコード (uid は 'dev:<modelId>')。疑似レコードは表示・引き出し
// 専用で、セーブへは保存されない (player.vehicles には入らない)。
// レジストリ全車種が対象なので将来の追加車両にも自動対応する。
export function devGarageVehicles(player, registry = VEHICLE_REGISTRY) {
  const owned = (player?.vehicles || []).filter((v) => v.owned);
  const ownedIds = new Set(owned.map((v) => v.modelId));
  const dev = registry
    .filter((e) => !ownedIds.has(e.modelId))
    .map((e, i) => ({
      uid: `dev:${e.modelId}`,
      modelId: e.modelId,
      category: e.category,
      owned: true, // 並び替え・ページングを通すための表示上の扱い
      devUnlocked: true,
      favorite: false,
      acquiredAt: Number.MAX_SAFE_INTEGER - registry.length + i,
    }));
  return [...owned, ...dev];
}

export const isDevVehicleUid = (uid) =>
  typeof uid === 'string' && uid.startsWith('dev:');
