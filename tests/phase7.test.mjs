// phase7: ゲーム内経済 (発見報酬・巡りボーナス・走行報酬・
// チャレンジ/タイムアタック・二重取得防止・取引履歴)
import assert from 'node:assert';
import fs from 'node:fs';
import { SPOTS, spotById } from '../src/explore/spots.js';
import { discoverSpot } from '../src/explore/exploration.js';
import { DISCOVERY_REWARD, TOURS, tourSpotIds, tourProgress,
  claimDiscoveryRewards, claimTourRewards, claimExplorationRewards,
  totalDiscoveryReward, totalTourReward } from '../src/economy/rewards.js';
import { CHALLENGES, challengeById, medalFor, repeatRate, startRun,
  updateRun, finishChallenge, normalizeChallenges, formatTime }
  from '../src/economy/challenges.js';
import { createInitialPlayerData } from '../src/core/player-data.js';
import { migratePlayerData } from '../src/core/data-migration.js';
import { createGameState } from '../src/core/game-state.js';
import { memoryBackend } from '../src/core/save-manager.js';
import { GAME_CONFIG } from '../src/config/game-config.js';
import { priceOf } from '../src/economy/vehicle-prices.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const main = read('../src/main.js');
const index = read('../index.html');

// バランスの土台: 初期100万円で入門車が買え、走行報酬は12,000円/km
assert.equal(GAME_CONFIG.initialMoney, 1_000_000);
assert.ok(priceOf('meshy') < GAME_CONFIG.initialMoney, 'entry bike affordable');
assert.equal(GAME_CONFIG.driveRewardPerKm, 12_000);
assert.equal(totalDiscoveryReward(), 15_380_000, 'discovery total');
assert.ok(totalTourReward() >= 10_000_000, 'tour total');

// 巡り定義: スポットIDがすべて実在し、重複なし
for (const tour of TOURS) {
  const ids = tourSpotIds(tour);
  assert.ok(ids.length >= 3, tour.id);
  assert.equal(new Set(ids).size, ids.length, `${tour.id} unique`);
  for (const id of ids) assert.ok(spotById(id), `${tour.id} ${id}`);
  assert.ok(tour.reward > 0, tour.id);
}

// 発見報酬: 初回のみ、遡及受取、二重取得なし、取引履歴に残る
{
  const p = createInitialPlayerData();
  const money0 = p.money;
  discoverSpot(p.exploration, 'kiyomizudera'); // S
  discoverSpot(p.exploration, 'kameoka-station'); // C
  const paid = claimDiscoveryRewards(p, 1000);
  assert.equal(paid.length, 2);
  assert.equal(p.money, money0 + DISCOVERY_REWARD.S + DISCOVERY_REWARD.C);
  assert.equal(claimDiscoveryRewards(p, 2000).length, 0, 'no double claim');
  assert.equal(p.money, money0 + DISCOVERY_REWARD.S + DISCOVERY_REWARD.C);
  assert.ok(p.transactions.some((t) => t.id === 'discovery:kiyomizudera'));
  // 取引履歴が切り捨てられても受取済み状態で二重払いしない
  p.transactions = [];
  assert.equal(claimDiscoveryRewards(p, 3000).length, 0,
    'claimed state survives history trim');
}

// 巡りボーナス: 全発見で1回だけ
{
  const p = createInitialPlayerData();
  const tour = TOURS.find((t) => t.id === 'arashiyama');
  for (const id of tourSpotIds(tour)) discoverSpot(p.exploration, id);
  assert.equal(tourProgress(p, tour).complete, true);
  const money0 = p.money;
  const paid = claimTourRewards(p, 1000);
  assert.ok(paid.some((x) => x.tour.id === 'arashiyama'
    && x.amount === tour.reward));
  assert.equal(claimTourRewards(p, 2000)
    .some((x) => x.tour.id === 'arashiyama'), false, 'tour once only');
  assert.ok(p.money > money0);
  // 未制覇は払わない
  const p2 = createInitialPlayerData();
  assert.equal(claimTourRewards(p2).length, 0);
  // 全スポット発見で全巡り+全発見報酬が受取でき、合計が一致する
  const p3 = createInitialPlayerData();
  for (const s of SPOTS) discoverSpot(p3.exploration, s.id);
  const all = claimExplorationRewards(p3, 1000);
  assert.equal(all.total, totalDiscoveryReward() + totalTourReward());
  assert.equal(claimExplorationRewards(p3, 2000).total, 0, 'all once only');
}

// チャレンジ定義: 実在スポット間、目標タイム順序、基本報酬が距離比例
assert.ok(CHALLENGES.length >= 10);
for (const c of CHALLENGES) {
  assert.ok(c.from && c.to && c.fromId !== c.toId, c.id);
  assert.ok(c.targets.gold < c.targets.silver
    && c.targets.silver < c.targets.bronze, c.id);
  assert.ok(c.baseReward >= 100_000, c.id);
  // 金タイムでも直線平均が上限速度を超えない (達成可能)
  assert.ok(c.straightM / c.targets.gold < 30, `${c.id} gold feasible`);
}
assert.equal(medalFor(challengeById('togetsu-matsuo'), 240), 'gold');
assert.equal(medalFor(challengeById('togetsu-matsuo'), 300), 'silver');
assert.equal(medalFor(challengeById('togetsu-matsuo'), 9999), null);
assert.equal(formatTime(65), '1:05');
assert.equal(repeatRate(0), 1);
assert.ok(repeatRate(1) < 1 && repeatRate(5) < repeatRate(1));
assert.equal(repeatRate(100), 0.15, 'repeat floor');

// 計測: 開始地点判定・ゴール・ワープ中止・速すぎ中止
{
  const c = challengeById('togetsu-matsuo');
  assert.equal(startRun(c, 0, 0, 0).ok, false, 'must be at start');
  const { run } = startRun(c, c.from.x, c.from.z, 0);
  let last = null;
  for (let i = 1; i <= 10; i++) { // 段階移動 (ワープ判定に触れない)
    const x = c.from.x + (c.to.x - c.from.x) * i / 10;
    const z = c.from.z + (c.to.z - c.from.z) * i / 10;
    last = updateRun(run, x, z, i * 24_000);
    if (i < 10) assert.equal(last.state, 'running');
  }
  assert.equal(last.state, 'finished');
  const { run: run2 } = startRun(c, c.from.x, c.from.z, 0);
  const warp = updateRun(run2, c.to.x, c.to.z, 10_000); // 一気に跳ぶ
  assert.equal(warp.state, 'cancelled');
  assert.equal(warp.reason, 'teleport');
}

// ゴール確定: 報酬・メダル・自己ベスト・逓減・累計上限
{
  const p = createInitialPlayerData();
  const c = challengeById('togetsu-matsuo');
  const money0 = p.money;
  const r1 = finishChallenge(p, c, 230, 1000); // 金
  assert.ok(r1.ok && r1.medal === 'gold' && r1.isBest);
  // 基本額 + 銅/銀/金ボーナス (各1回)
  assert.equal(r1.amount, Math.round(c.baseReward * (1 + 0.1 + 0.25 + 0.5)));
  assert.equal(p.money, money0 + r1.amount);
  const r2 = finishChallenge(p, c, 250, 2000); // 銀、繰り返し逓減
  assert.ok(r2.amount < r1.amount, 'repeat diminished');
  assert.equal(r2.amount, Math.round(c.baseReward * repeatRate(1)),
    'medal bonus once only');
  assert.equal(r2.isBest, false);
  const r3 = finishChallenge(p, c, 220, 3000);
  assert.ok(r3.isBest && r3.prevBest === 230, 'best updated');
  // 累計上限: 何度も繰り返しても基本額3.5倍を超えない
  for (let i = 0; i < 40; i++) finishChallenge(p, c, 300, 4000 + i);
  assert.ok(p.challenges.rewardEarned[c.id]
    <= Math.round(c.baseReward * 3.5), 'repeat cap');
  assert.ok(p.transactions.some((t) => t.id === `challenge:${c.id}:1`));
  // 正規化: 不明チャレンジ・壊れた値を落とす
  const fixed = normalizeChallenges({
    best: { [c.id]: { timeSec: 230, at: 1 }, bogus: { timeSec: 1 } },
    completions: { [c.id]: 3.7 }, claimedMedals: { [c.id]: ['gold', 'x'] },
    rewardEarned: { [c.id]: -5 },
  });
  assert.equal(fixed.best[c.id].timeSec, 230);
  assert.equal(fixed.best.bogus, undefined);
  assert.equal(fixed.completions[c.id], 3);
  assert.deepEqual(fixed.claimedMedals[c.id], ['gold']);
  assert.equal(fixed.rewardEarned[c.id], undefined);
}

// セーブ移行: 旧セーブに challenges が補完される
{
  const old = createInitialPlayerData();
  delete old.challenges;
  const migrated = migratePlayerData(JSON.parse(JSON.stringify(old)));
  assert.deepEqual(migrated.challenges.completions, {});
}

// game-state 経由: 発見で報酬、チャレンジ開始→ゴール、経済ビュー
{
  const backend = memoryBackend();
  const gs = await createGameState({ backend, autosave: false });
  const money0 = gs.money;
  const { found, rewards } = gs.checkDiscovery(0, 8); // 亀岡駅前
  assert.ok(found.length >= 1 && rewards.total > 0, 'discovery pays');
  assert.ok(gs.money > money0);
  assert.equal(gs.claimRewards().total, 0, 'no double claim via gs');
  // チャレンジ: 渡月橋から開始して松尾大社へ (位置を段階移動)
  const c = challengeById('togetsu-matsuo');
  assert.equal(gs.startChallenge(c.id, 0, 0).ok, false);
  assert.equal(gs.startChallenge(c.id, c.from.x, c.from.z, 0).ok, true);
  let r = null;
  for (let i = 1; i <= 10; i++) {
    const x = c.from.x + (c.to.x - c.from.x) * i / 10;
    const z = c.from.z + (c.to.z - c.from.z) * i / 10;
    r = gs.updateChallenge(x, z, i * 24_000);
  }
  assert.equal(r.state, 'finished');
  assert.ok(r.result.ok && r.result.amount > 0);
  const eco = gs.economyView(c.to.x, c.to.z);
  assert.equal(eco.driveRewardPerKm, 12_000);
  assert.ok(eco.tours.length === TOURS.length);
  assert.ok(eco.challenges.some((x) => x.id === c.id && x.best === 240));
  assert.ok(eco.transactions.length > 0, 'history');
  assert.equal(eco.activeChallenge, null);
  await gs.saveNow();
  const gs2 = await createGameState({ backend, autosave: false });
  assert.equal(gs2.player.challenges.completions[c.id], 1,
    'challenge survives save/load');
  assert.equal(gs2.claimRewards().total, 0, 'rewards not repaid after load');
  gs.dispose(); gs2.dispose();
}

// 走行距離報酬: 1kmで12,000円、受取済みkmで二重払いなし
{
  const gs = await createGameState({ backend: memoryBackend(), autosave: false });
  const money0 = gs.money;
  gs.recordDriving({ distanceM: 1000, speedKmh: 50, dtSec: 72 });
  assert.equal(gs.money, money0 + 12_000);
  gs.recordDriving({ distanceM: 500, speedKmh: 50, dtSec: 36 });
  assert.equal(gs.money, money0 + 12_000, 'next km not reached');
  gs.dispose();
}

// main統合: タブ・チャレンジHUD・報酬通知・版数
assert.ok(index.includes('main.js?v=openworldlife1'), 'cache bust phase7');
assert.ok(main.includes("from './economy/challenge-ui.js?v=phase7'"));
assert.ok(main.includes('extraTabs'), 'economy tabs');
assert.ok(main.includes('巡り・チャレンジ'), 'challenge tab');
assert.ok(main.includes('取引履歴'), 'history tab');
assert.ok(main.includes('challengeHud'), 'challenge HUD');
assert.ok(main.includes('updateChallenge();'), 'challenge tick');
assert.ok(main.includes('巡り制覇'), 'tour toast');
assert.ok(main.includes('ゴール!'), 'finish toast');

console.log('phase7.test.mjs OK');
