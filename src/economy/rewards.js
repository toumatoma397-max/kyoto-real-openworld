// ゲーム内経済の報酬 (Phase 7)。発見報酬・観光スポット巡り
// ボーナスをここで一元管理する。金額はすべてゲーム内推定価格に
// 対するバランス値で、現実課金はない。
// 二重取得防止: 受取済み状態をセーブ (exploration.claimedRewards /
// toursClaimed) に持ち、取引IDも決定的 (discovery:<id> / tour:<id>)
// にする。取引履歴は直近200件で切り捨てられるため、受取済み状態が
// 本体で取引IDは補助。
import { SPOTS, spotById, spotsInRegion } from '../explore/spots.js?v=phase6';
import { isDiscovered } from '../explore/exploration.js?v=phase6';
import { earnMoney } from './money-manager.js?v=phase3';

// 発見報酬 [円] (初回のみ、スポットの格 tier 別・推定)。
// 全87件で合計15,380,000円。
export const DISCOVERY_REWARD = { S: 500_000, A: 300_000, B: 150_000, C: 80_000 };
export const discoveryRewardOf = (spot) => DISCOVERY_REWARD[spot?.tier] || 0;

// 観光スポット巡り (指定スポット全発見で1回だけボーナス)。
// spotIds 省略時は region 全件。金額は推定。
export const TOURS = [
  { id: 'arashiyama', name: '嵐山めぐり', reward: 500_000,
    spotIds: ['togetsukyo', 'tenryuji', 'daikakuji', 'saga-arashiyama',
      'torokko-saga', 'fukuda-museum', 'matsuo-taisha'] },
  { id: 'higashiyama', name: '東山めぐり', reward: 700_000,
    spotIds: ['ginkakuji', 'nanzenji', 'heian-jingu', 'okazaki-park',
      'kodaiji', 'chionin', 'kenninji', 'kiyomizudera', 'gion'] },
  { id: 'kyoto-landmarks', name: '京都の名所12選', reward: 1_500_000,
    spotIds: ['kiyomizudera', 'fushimi-inari', 'kinkakuji', 'ginkakuji',
      'togetsukyo', 'nijo-castle', 'heian-jingu', 'nanzenji', 'toji',
      'kyoto-tower', 'tenryuji', 'daigoji'] },
  { id: 'north-line', name: '山陰本線 北へ', reward: 1_000_000,
    spotIds: ['kameoka-station', 'chiyokawa-station', 'yagi-station',
      'yoshitomi-station', 'sonobe-station', 'funaoka-station',
      'hiyoshi-station', 'goma-station', 'shimoyama-station',
      'wachi-station'] },
  { id: 'kameoka-complete', name: '亀岡市コンプリート', reward: 600_000,
    region: 'kameoka' },
  { id: 'nantan-complete', name: '南丹市コンプリート', reward: 800_000,
    region: 'nantan' },
  { id: 'kyotanba-complete', name: '京丹波町コンプリート', reward: 800_000,
    region: 'kyotanba' },
  { id: 'kyoto-complete', name: '京都市コンプリート', reward: 2_500_000,
    region: 'kyoto' },
  { id: 'all-complete', name: '京都探索コンプリート', reward: 5_000_000,
    region: null },
];
export const tourSpotIds = (tour) => tour.spotIds
  || (tour.region ? spotsInRegion(tour.region).map((s) => s.id)
    : SPOTS.map((s) => s.id));
export function tourProgress(player, tour) {
  const ids = tourSpotIds(tour);
  const found = ids.filter((id) => isDiscovered(player.exploration, id)).length;
  return { found, total: ids.length, complete: found === ids.length,
    claimed: Object.hasOwn(player.exploration.toursClaimed, tour.id) };
}

// 未受取の発見報酬をまとめて支払う (Phase 6 で発見済みの分も
// 遡って対象)。支払った一覧 [{spot, amount}] を返す。
export function claimDiscoveryRewards(player, now = Date.now()) {
  const paid = [];
  for (const spot of SPOTS) {
    if (!isDiscovered(player.exploration, spot.id)) continue;
    if (Object.hasOwn(player.exploration.claimedRewards, spot.id)) continue;
    const amount = discoveryRewardOf(spot);
    const r = earnMoney(player, amount, {
      reason: `discovery:${spot.id}`,
      transactionId: `discovery:${spot.id}`,
      now,
    });
    if (r.ok || r.reason === 'duplicate') {
      player.exploration.claimedRewards[spot.id] = amount;
      if (r.ok) paid.push({ spot, amount });
    }
  }
  return paid;
}

// 制覇済みで未受取の巡りボーナスを支払う。[{tour, amount}] を返す。
export function claimTourRewards(player, now = Date.now()) {
  const paid = [];
  for (const tour of TOURS) {
    const p = tourProgress(player, tour);
    if (!p.complete || p.claimed) continue;
    const r = earnMoney(player, tour.reward, {
      reason: `tour:${tour.id}`,
      transactionId: `tour:${tour.id}`,
      now,
    });
    if (r.ok || r.reason === 'duplicate') {
      player.exploration.toursClaimed[tour.id] = tour.reward;
      if (r.ok) paid.push({ tour, amount: tour.reward });
    }
  }
  return paid;
}

// 発見+巡りをまとめて受取。合計額と内訳を返す。
export function claimExplorationRewards(player, now = Date.now()) {
  const discoveries = claimDiscoveryRewards(player, now);
  const tours = claimTourRewards(player, now);
  const total = [...discoveries, ...tours]
    .reduce((s, p) => s + p.amount, 0);
  return { discoveries, tours, total };
}

export const totalDiscoveryReward = () =>
  SPOTS.reduce((s, spot) => s + discoveryRewardOf(spot), 0);
export const totalTourReward = () => TOURS.reduce((s, t) => s + t.reward, 0);
export { spotById };
