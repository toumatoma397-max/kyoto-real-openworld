// 未所有ゲーティング判定 (Phase 3)。未所有車両はプレビュー/詳細/購入
// のみ可能で、乗車・どこでも呼び出し・駐車場引き出しは不可。
// 判定はここに集約し、main.js / catalog.js は結果と理由を表示する。
import { isModelOwned } from './vehicle-ownership.js?v=phase3';
import { priceOf } from '../economy/vehicle-prices.js?v=phase3';
import { registryEntry } from './vehicle-registry.js?v=vehadd1';

// 乗車・呼び出し・引き出しが可能か。セーブ読込前 (player=null) は
// 判定を保留して許可する (読込後に applyOwnershipStart が是正する)。
export function canUseVehicle(player, modelId) {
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
