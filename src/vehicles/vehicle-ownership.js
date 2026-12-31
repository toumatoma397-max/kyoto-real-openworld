// 車両所有システム (Phase 1)。「所有している1台」のデータだけを扱い、
// 物理・3Dモデルとは分離する。購入UI・販売店はPhase 2以降で、
// ここでは所有の登録・照会・ガレージ保管の土台を提供する。
import { registryEntry } from './vehicle-registry.js?v=vehadd1';

let seq = 0;
// 車両固有ID。同じ車種を複数所有しても区別できる。
export function newVehicleUid(now = Date.now()) {
  seq = (seq + 1) % 100000;
  return `veh-${now.toString(36)}-${seq.toString(36)}`;
}

// 所有車両1台分のレコードを作る。未知の車種は null。
export function createOwnedVehicle(modelId, opts = {}) {
  const entry = registryEntry(modelId);
  if (!entry) return null;
  return {
    uid: opts.uid || newVehicleUid(opts.now),
    modelId,
    category: entry.category, // 'CAR' | 'MOTORCYCLE'
    owned: true,
    color: opts.color || null, // 塗装 (Phase 4カスタマイズで使用)
    custom: opts.custom || {}, // パーツ等のカスタム情報 (Phase 4)
    garageId: opts.garageId || null, // 保管ガレージID
    favorite: opts.favorite === true, // お気に入り (Phase 2ガレージ)
    acquiredAt: opts.now ?? Date.now(),
  };
}

// 大型ガレージ1棟分のレコード。車+バイクを同時保管でき、上限は設定可能。
export function createGarage(id, name, capacity) {
  return { id, name, capacity, vehicleUids: [] };
}

export const findOwnedByModel = (player, modelId) =>
  player.vehicles.find((v) => v.modelId === modelId && v.owned) || null;
export const isModelOwned = (player, modelId) => !!findOwnedByModel(player, modelId);
export const ownedCount = (player) => player.vehicles.filter((v) => v.owned).length;

// 所有車両を登録して指定ガレージへ保管する。
// 戻り値: { ok:true, vehicle } / { ok:false, reason }
export function addOwnedVehicle(player, modelId, opts = {}) {
  const garage = player.garages.find((g) => g.id === (opts.garageId || player.garages[0]?.id));
  if (!garage) return { ok: false, reason: 'no-garage' };
  if (garage.vehicleUids.length >= garage.capacity)
    return { ok: false, reason: 'garage-full' };
  const vehicle = createOwnedVehicle(modelId, { ...opts, garageId: garage.id });
  if (!vehicle) return { ok: false, reason: 'unknown-model' };
  player.vehicles.push(vehicle);
  garage.vehicleUids.push(vehicle.uid);
  return { ok: true, vehicle };
}

// 所有車両を手放す (売却)。最後の1台は手放せない。
// 現在車両を手放した場合は残りの所有車両へ現在車両を移す。
// 戻り値: { ok:true, vehicle } / { ok:false, reason }
export function removeOwnedVehicle(player, uid) {
  const idx = player.vehicles.findIndex((v) => v.uid === uid && v.owned);
  if (idx < 0) return { ok: false, reason: 'not-owned' };
  if (ownedCount(player) <= 1) return { ok: false, reason: 'last-vehicle' };
  const [vehicle] = player.vehicles.splice(idx, 1);
  for (const g of player.garages)
    g.vehicleUids = g.vehicleUids.filter((u) => u !== uid);
  if (player.currentVehicleUid === uid)
    player.currentVehicleUid =
      player.vehicles.find((v) => v.owned)?.uid ?? null;
  return { ok: true, vehicle };
}

// 保管ガレージの移動 (複数ガレージ対応)。上限超過は拒否。
export function moveVehicleToGarage(player, uid, garageId) {
  const vehicle = player.vehicles.find((v) => v.uid === uid);
  const dest = player.garages.find((g) => g.id === garageId);
  if (!vehicle || !dest) return { ok: false, reason: 'not-found' };
  if (vehicle.garageId === garageId) return { ok: true, vehicle };
  if (dest.vehicleUids.length >= dest.capacity)
    return { ok: false, reason: 'garage-full' };
  for (const g of player.garages)
    g.vehicleUids = g.vehicleUids.filter((u) => u !== uid);
  dest.vehicleUids.push(uid);
  vehicle.garageId = garageId;
  return { ok: true, vehicle };
}
