// 京都探索の純粋ロジック (Phase 6)。発見状態・お気に入り・
// 未発見表示モードをプレイヤーデータ player.exploration に持つ。
// 報酬の支払いは Phase 7 (src/economy/rewards.js) が claimedRewards /
// toursClaimed を使って行う。ここでは発見の記録だけを行う。
import { SPOTS, spotById } from './spots.js?v=phase6';

export const HINT_MODES = ['hint', 'show', 'hide'];
export const HINT_MODE_LABELS = {
  hint: 'ヒントのみ（名前は伏せる）',
  show: '名前も表示',
  hide: '未発見は表示しない',
};

export function createExploration() {
  return {
    discovered: {}, // spotId -> 発見時刻 [ms]
    favorites: [], // spotId[]
    hintMode: 'hint',
    claimedRewards: {}, // Phase 7: spotId -> 受取済み発見報酬 [円]
    toursClaimed: {}, // Phase 7: tourId -> 受取済み巡りボーナス [円]
  };
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

// 旧セーブ・破損値の補完。不明なスポットIDは落とす (スポット表から
// 消えた場合もセーブを壊さない)。discovered は時刻が壊れていても
// 発見済みとして残す (0 = 時刻不明)。
export function normalizeExploration(raw) {
  const ex = createExploration();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return ex;
  if (raw.discovered && typeof raw.discovered === 'object') {
    for (const [id, at] of Object.entries(raw.discovered))
      if (spotById(id)) ex.discovered[id] = isNum(at) && at > 0 ? at : 0;
  }
  if (Array.isArray(raw.favorites))
    ex.favorites = [...new Set(raw.favorites.filter((id) => spotById(id)))];
  if (HINT_MODES.includes(raw.hintMode)) ex.hintMode = raw.hintMode;
  for (const key of ['claimedRewards', 'toursClaimed']) {
    if (raw[key] && typeof raw[key] === 'object') {
      for (const [id, amount] of Object.entries(raw[key]))
        if (isNum(amount) && amount >= 0) ex[key][id] = Math.round(amount);
    }
  }
  return ex;
}

export const isDiscovered = (ex, id) =>
  !!ex && Object.hasOwn(ex.discovered || {}, id);
export const discoveredCount = (ex) =>
  SPOTS.filter((s) => isDiscovered(ex, s.id)).length;
export const explorationRate = (ex) =>
  SPOTS.length ? discoveredCount(ex) / SPOTS.length : 0;
export function regionProgress(ex, region) {
  const spots = SPOTS.filter((s) => s.region === region);
  const found = spots.filter((s) => isDiscovered(ex, s.id)).length;
  return { found, total: spots.length,
    rate: spots.length ? found / spots.length : 0 };
}

// 現在位置で新たに発見できるスポット (未発見かつ発見半径内)。
// 近い順に返す。半径は推定 (spots.js)。
export function spotsInRange(ex, x, z) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return [];
  return SPOTS
    .filter((s) => !isDiscovered(ex, s.id))
    .map((s) => ({ spot: s, dist: Math.hypot(s.x - x, s.z - z) }))
    .filter((r) => r.dist <= r.spot.radius)
    .sort((a, b) => a.dist - b.dist);
}

// 発見を記録する。既に発見済み・不明スポットは null (二重記録なし)。
export function discoverSpot(ex, id, now = Date.now()) {
  const spot = spotById(id);
  if (!spot || isDiscovered(ex, id)) return null;
  ex.discovered[id] = now;
  return spot;
}

export function toggleSpotFavorite(ex, id) {
  if (!spotById(id)) return null;
  const i = ex.favorites.indexOf(id);
  if (i >= 0) { ex.favorites.splice(i, 1); return false; }
  ex.favorites.push(id);
  return true;
}

// 一覧表示用ビュー。未発見は hintMode で名前を伏せる/隠す。
// 並び: お気に入り → 発見済み → 近い順。
export function spotListView(ex, x = 0, z = 0, region = null) {
  const fav = new Set(ex?.favorites || []);
  return SPOTS
    .filter((s) => !region || s.region === region)
    .map((s) => {
      const discovered = isDiscovered(ex, s.id);
      const hideName = !discovered && ex?.hintMode !== 'show';
      return {
        ...s,
        discovered,
        favorite: fav.has(s.id),
        dist: Math.hypot(s.x - x, s.z - z),
        displayName: hideName ? '？？？' : s.name,
        hidden: !discovered && ex?.hintMode === 'hide',
      };
    })
    .filter((s) => !s.hidden)
    .sort((a, b) => (b.favorite - a.favorite)
      || (b.discovered - a.discovered) || (a.dist - b.dist));
}

// マップ描画用マーカー。未発見は hintMode に従う
// (hint: 名前なしの「?」/ show: 名前付き / hide: 出さない)。
export function spotMarkers(ex) {
  return SPOTS.flatMap((s) => {
    const discovered = isDiscovered(ex, s.id);
    if (!discovered && ex?.hintMode === 'hide') return [];
    return [{
      id: s.id, x: s.x, z: s.z, discovered,
      favorite: (ex?.favorites || []).includes(s.id),
      label: discovered || ex?.hintMode === 'show' ? s.name : null,
    }];
  });
}
