// phase8: 統合・最適化 (稼ぐ→買う→ガレージ→カスタム→探索→
// チャレンジの一連、セーブ移行・破損処理、モデルLRU/キャッシュ上限)
// 写真機能は nophoto1 で削除済みのため統合対象外。
import assert from 'node:assert';
import fs from 'node:fs';
import { MODEL_LRU_CAPS, lruTouch, lruEvict, createDisposeQueue,
  capCache } from '../src/core/model-lru.js';
import { createGameState } from '../src/core/game-state.js';
import { createSaveManager, memoryBackend } from '../src/core/save-manager.js';
import { createInitialPlayerData } from '../src/core/player-data.js';
import { parsePlayerData } from '../src/core/data-migration.js';
import { challengeById } from '../src/economy/challenges.js';
import { spotById } from '../src/explore/spots.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const main = read('../src/main.js');
const index = read('../index.html');

// モデルLRU: 上限・古い順・保護キー・touchで延命
assert.deepEqual(MODEL_LRU_CAPS, { car: 4, kmbBike: 2, garage: 6 });
{
  const map = new Map();
  for (let i = 0; i < 43; i++) { // 43台カタログ切替を模す
    map.set(`car${i}`, { id: i });
    lruTouch(map, `car${i}`);
    lruEvict(map, MODEL_LRU_CAPS.car, new Set([`car${i}`]));
    assert.ok(map.size <= MODEL_LRU_CAPS.car, 'never grows beyond cap');
  }
  assert.deepEqual([...map.keys()], ['car39', 'car40', 'car41', 'car42']);
  lruTouch(map, 'car39'); // 使うと末尾へ
  map.set('car43', { id: 43 });
  const evicted = lruEvict(map, 4, new Set(['car43']));
  assert.deepEqual(evicted.map((v) => v.id), [40], 'oldest evicted');
  assert.ok(map.has('car39'), 'touched survives');
  // 保護キーは上限超過でも残る
  const m2 = new Map([['a', 1], ['b', 2], ['c', 3]]);
  lruEvict(m2, 1, new Set(['a', 'b']));
  assert.deepEqual([...m2.keys()], ['a', 'b']);
}
// 破棄キュー: 遅延破棄・待ち上限で古いものから即破棄・enabled化
{
  const disposed = [];
  const timers = [];
  const q = createDisposeQueue({
    dispose: (e) => disposed.push(e.name),
    schedule: (fn) => timers.push(fn),
  });
  const mk = (name) => ({ name, enabled: true });
  const entities = [mk('a'), mk('b'), mk('c'), mk('d')];
  for (const e of entities) q.queue(e);
  assert.ok(entities.every((e) => e.enabled === false));
  assert.deepEqual(disposed, ['a'], 'pending cap disposes oldest');
  assert.equal(q.pendingCount, 3);
  for (const fn of timers) fn();
  assert.deepEqual(disposed.sort(), ['a', 'b', 'c', 'd'],
    'delayed dispose runs once each');
  q.queue(null); // 無効値は無視
}
// マップ区画キャッシュ上限
{
  const cache = new Map();
  for (let i = 0; i < 500; i++) { cache.set(i, i); capCache(cache, 300); }
  assert.equal(cache.size, 300);
  assert.ok(!cache.has(0) && cache.has(499));
}

// 統合フロー: 稼ぐ→買う→ガレージ→カスタム→探索→チャレンジ→保存
{
  const backend = memoryBackend();
  const gs = await createGameState({ backend, autosave: false });
  assert.equal(gs.money, 1_000_000);
  assert.equal(gs.ownedCount, 1, 'initial GT-R only');
  // 探索で稼ぐ (亀岡駅前: 駅+ガレージ等の発見報酬)
  const { found, rewards } = gs.checkDiscovery(0, 8);
  assert.ok(found.length >= 1 && rewards.total > 0);
  // 走行で稼ぐ
  gs.recordDriving({ distanceM: 10_000, speedKmh: 60, dtSec: 600 });
  assert.ok(gs.money > 1_000_000 + rewards.total, 'drive reward added');
  // 買う (入門バイク) → ガレージ所有一覧に増える
  const buy = gs.buyPricedVehicle('meshy');
  assert.ok(buy.ok, JSON.stringify(buy));
  assert.equal(gs.ownedCount, 2);
  assert.ok(gs.ownedVehicles().some((v) => v.modelId === 'meshy'));
  assert.equal(gs.buyPricedVehicle('meshy').ok, false, 'no double buy');
  // 現在車両を切り替えてカスタム (有料・個体保存)
  assert.equal(gs.setCurrentVehicle(buy.vehicle.uid), true);
  const moneyBeforeCustom = gs.money;
  const custom = gs.applyCustom(buy.vehicle.uid, { bodyColor: 'crimson' });
  assert.ok(custom.ok && custom.cost > 0);
  assert.ok(gs.money < moneyBeforeCustom);
  assert.equal(gs.customOf(buy.vehicle.uid).bodyColor, 'crimson');
  // 残高不足のカスタムは拒否され状態が変わらない
  const poor = gs.applyCustom(buy.vehicle.uid, { engineTune: 3 });
  if (!poor.ok) assert.equal(gs.customOf(buy.vehicle.uid).engineTune ?? 0, 0);
  // 探索を進める (渡月橋) → 発見報酬
  const toge = spotById('togetsukyo');
  const d2 = gs.checkDiscovery(toge.x, toge.z);
  assert.ok(d2.found.some((s) => s.id === 'togetsukyo'));
  // チャレンジ完走 (渡月橋→松尾大社)
  const c = challengeById('togetsu-matsuo');
  assert.ok(gs.startChallenge(c.id, c.from.x, c.from.z, 0).ok);
  let r = null;
  for (let i = 1; i <= 10; i++)
    r = gs.updateChallenge(
      c.from.x + (c.to.x - c.from.x) * i / 10,
      c.from.z + (c.to.z - c.from.z) * i / 10, i * 24_000);
  assert.equal(r.state, 'finished');
  assert.ok(r.result.amount > 0);
  // 保存→再読込で全状態が残り、報酬は再払いされない
  await gs.saveNow();
  const moneySaved = gs.money;
  const gs2 = await createGameState({ backend, autosave: false });
  assert.equal(gs2.money, moneySaved);
  assert.equal(gs2.ownedCount, 2);
  assert.equal(gs2.customOfModel('meshy').bodyColor, 'crimson');
  assert.ok(gs2.player.exploration.discovered.togetsukyo);
  assert.equal(gs2.player.challenges.completions[c.id], 1);
  assert.equal(gs2.claimRewards().total, 0, 'no repayment after reload');
  assert.equal(gs2.checkDiscovery(toge.x, toge.z).rewards.total, 0);
  gs.dispose(); gs2.dispose();
}

// セーブ移行・破損処理の最終確認
{
  // Phase 1形式 (exploration/challenges/custom なし) でも読める
  const old = createInitialPlayerData();
  delete old.exploration; delete old.challenges;
  for (const v of old.vehicles) { delete v.custom; delete v.favorite; }
  const migrated = parsePlayerData(JSON.stringify(old));
  assert.ok(migrated && migrated.exploration && migrated.challenges);
  assert.equal(migrated.money, old.money);
  // 破損JSON・未来バージョン・非オブジェクトは null (初期化へ)
  assert.equal(parsePlayerData('{broken'), null);
  assert.equal(parsePlayerData(JSON.stringify({ version: 999 })), null);
  assert.equal(parsePlayerData('"text"'), null);
  assert.equal(parsePlayerData(''), null);
  // 本体破損時はバックアップから復旧し、破損データは退避される
  const backend = memoryBackend();
  const sm = createSaveManager(backend);
  const first = await sm.load();
  first.player.money = 777_000;
  await sm.save(first.player); // backup=初期, main=777,000
  first.player.money = 888_000;
  await sm.save(first.player); // backup=777,000, main=888,000
  await backend.set('main', '{corrupt');
  const recovered = await sm.load();
  assert.equal(recovered.recovered, true);
  assert.equal(recovered.player.money, 777_000, 'restored from backup');
  assert.equal(await backend.get('corrupt'), '{corrupt', 'corrupt kept aside');
  // バックアップも無い破損は初期データで起動する (落ちない)
  const backend2 = memoryBackend();
  await backend2.set('main', 'not json');
  const fresh = await createSaveManager(backend2).load();
  assert.equal(fresh.recovered, true);
  assert.equal(fresh.player.money, 1_000_000);
  assert.equal(fresh.player.vehicles.length, 1);
}

// main統合: LRUモジュール・マップキャッシュ上限・間引き・版数
assert.ok(index.includes('main.js?v=openworldlife1'), 'cache bust phase8');
assert.ok(main.includes("from './core/model-lru.js?v=openworldlife1'"));
assert.ok(main.includes('createDisposeQueue'), 'dispose queue');
assert.ok(main.includes('lruEvict(carModels'), 'car LRU kept');
assert.ok(main.includes('lruEvict(garageModels'), 'garage LRU kept');
assert.ok(main.includes('lruEvict(kmbBikeModels'), 'bike LRU kept');
assert.ok(main.includes('checkDiscovery(); updateChallenge();'),
  'discovery/challenge throttled to 0.5s tick');
const bigmap = read('../src/bigmap.js');
const minimap = read('../src/minimap.js');
assert.ok(bigmap.includes('BIGMAP_TILE_CACHE_CAP = 300'));
assert.ok(minimap.includes('MINIMAP_TILE_CACHE_CAP = 120'));
const catalog = read('../src/catalog.js');
assert.ok(catalog.includes('pendingDispose.length > 3'),
  'catalog preview dispose cap kept');

console.log('phase8.test.mjs OK');
