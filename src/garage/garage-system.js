// 大型ガレージの保管ロジック (Phase 2)。実在ワールドタワー駐車場
// (src/garage.js の実ポリゴン・区画43面=車38+バイク5) を土台に、
// 所有車両だけを並べる。所有が区画数を超えたらページングで切り替える
// (1ページ=駐車場の区画数。容量60台でも同じ区画を使い回すため
// 描画負荷は増えない。実モデルは近傍のみ、という既存LOD方針を維持)。
// 未所有車両はここへ入らない (呼び出し側が所有レコードだけ渡す)。
import { kindOfModel, registryEntry } from '../vehicles/vehicle-registry.js?v=vehadd1';

// 1ページに並べる台数。既定は駐車場の区画数 (車38+バイク5=43) と同じ。
// main.js は実際の GARAGE_BAYS.length を渡す (車両データ追加に追従)。
export const GARAGE_PAGE_SIZE = 43;

// 保管一覧の並び順: お気に入り優先、その後は取得順 (安定ソート)。
export function sortOwnedVehicles(vehicles) {
  return [...vehicles]
    .filter((v) => v && v.owned)
    .sort((a, b) => (b.favorite === true) - (a.favorite === true)
      || (a.acquiredAt || 0) - (b.acquiredAt || 0));
}

// 所有車両をページに分ける。page は範囲内へ丸める。
// 戻り値: { page, pageCount, total, pageSize, items }
export function paginateOwned(vehicles, page = 0, pageSize = GARAGE_PAGE_SIZE) {
  const sorted = sortOwnedVehicles(vehicles);
  const size = Math.max(1, Math.floor(pageSize) || GARAGE_PAGE_SIZE);
  const pageCount = Math.max(1, Math.ceil(sorted.length / size));
  const p = Math.min(Math.max(0, Math.floor(page) || 0), pageCount - 1);
  return {
    page: p,
    pageCount,
    total: sorted.length,
    pageSize: size,
    items: sorted.slice(p * size, p * size + size),
  };
}

// ページ内の所有車両を駐車場の区画テンプレートへ割り当てる。
// 区画の位置・向きはテンプレート (実駐車場の区画割り・推定) を使い、
// id は車種ID、uid は所有レコードの固有ID。テンプレートより多い分は
// 次ページへ回る前提でここでは切り捨てる (paginateOwned と併用)。
export function assignBays(items, bayTemplates, opts = {}) {
  const currentUid = opts.currentVehicleUid || null;
  const pageItems = items.slice(0, bayTemplates.length);
  // 区画の形 (車/バイク) が合うスロットを優先し、余りは残りへ回す
  const free = bayTemplates.map((t, slot) => ({ t, slot }));
  const take = (kind) => {
    const i = free.findIndex(({ t }) => t.kind === kind);
    return free.splice(i >= 0 ? i : 0, 1)[0];
  };
  return pageItems.map((vehicle) => {
    const kind = kindOfModel(vehicle.modelId);
    const { t, slot } = take(kind);
    const entry = registryEntry(vehicle.modelId);
    return {
      slot,
      uid: vehicle.uid,
      id: vehicle.modelId,
      kind,
      label: entry?.label || vehicle.modelId,
      favorite: vehicle.favorite === true,
      current: vehicle.uid === currentUid,
      x: t.x, z: t.z, headingDeg: t.headingDeg, row: t.row,
    };
  }).sort((a, b) => a.slot - b.slot);
}

// 名札表示用ラベル (お気に入り★・現在車両●)。
export const bayPlateLabel = (bay) =>
  `${bay.favorite ? '★' : ''}${bay.label}${bay.current ? ' ●' : ''}`;

// ガレージ容量の表示・判定。容量は設定 (既定60台) で、51台以上対応。
export function garageCapacityInfo(player) {
  const capacity = player.garages.reduce((s, g) => s + (g.capacity || 0), 0);
  const used = player.vehicles.filter((v) => v.owned).length;
  return { used, capacity, free: Math.max(0, capacity - used), full: used >= capacity };
}
