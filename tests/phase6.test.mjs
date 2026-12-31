// phase6: 京都探索システム (実在スポット・発見・探索率・
// お気に入り・目的地・マップ表示・セーブ連携)
import assert from 'node:assert';
import fs from 'node:fs';
import { SPOTS, SPOT_REGIONS, SPOT_CATEGORIES, spotById }
  from '../src/explore/spots.js';
import { createExploration, normalizeExploration, spotsInRange,
  discoverSpot, toggleSpotFavorite, explorationRate, regionProgress,
  spotListView, spotMarkers } from '../src/explore/exploration.js';
import { createInitialPlayerData } from '../src/core/player-data.js';
import { migratePlayerData } from '../src/core/data-migration.js';
import { createGameState } from '../src/core/game-state.js';
import { memoryBackend } from '../src/core/save-manager.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const main = read('../src/main.js');
const index = read('../index.html');

// スポット表: 50件以上、4地域に分布、ID一意、座標・半径・格が妥当
assert.ok(SPOTS.length >= 50, `spots ${SPOTS.length}`);
assert.equal(new Set(SPOTS.map((s) => s.id)).size, SPOTS.length, 'unique ids');
for (const region of Object.keys(SPOT_REGIONS))
  assert.ok(SPOTS.some((s) => s.region === region), `region ${region}`);
for (const s of SPOTS) {
  assert.ok(s.name && SPOT_CATEGORIES[s.category], s.id);
  assert.ok(Number.isFinite(s.x) && Number.isFinite(s.z), s.id);
  assert.ok(s.radius >= 50 && s.radius <= 300, `${s.id} radius`);
  assert.ok(['S', 'A', 'B', 'C'].includes(s.tier), s.id);
  assert.ok(['landmarks', 'stations', 'facilities', 'garage'].includes(s.source),
    `${s.id} source is real-position data`);
  assert.ok(s.hint, s.id);
}
// 代表スポットの実位置 (名所調査・駅データと一致)
assert.deepEqual([spotById('kiyomizudera').x, spotById('kiyomizudera').z],
  [18487, 2434]);
assert.deepEqual([spotById('kameoka-station').x, spotById('kameoka-station').z],
  [0, 8]);
assert.equal(spotById('wachi-station').region, 'kyotanba');
assert.equal(spotById('miyama-kayabuki').region, 'nantan');

// 発見判定: 半径内だけ、発見後は二重に記録しない
{
  const ex = createExploration();
  assert.equal(explorationRate(ex), 0);
  const near = spotsInRange(ex, 0, 8);
  assert.ok(near.some((r) => r.spot.id === 'kameoka-station'));
  assert.equal(spotsInRange(ex, 5000, 5000).length, 0, 'far away none');
  assert.equal(spotsInRange(ex, NaN, 0).length, 0, 'invalid pos');
  const s = discoverSpot(ex, 'kameoka-station', 1234);
  assert.equal(s.name, '亀岡駅');
  assert.equal(ex.discovered['kameoka-station'], 1234);
  assert.equal(discoverSpot(ex, 'kameoka-station'), null, 'no double');
  assert.equal(discoverSpot(ex, 'no-such-spot'), null);
  assert.ok(!spotsInRange(ex, 0, 8)
    .some((r) => r.spot.id === 'kameoka-station'), 'discovered excluded');
  assert.ok(Math.abs(explorationRate(ex) - 1 / SPOTS.length) < 1e-9);
  assert.equal(regionProgress(ex, 'kameoka').found, 1);
}

// お気に入り・一覧ビュー (ヒントモードで名前を伏せる/隠す/出す)
{
  const ex = createExploration();
  discoverSpot(ex, 'togetsukyo');
  assert.equal(toggleSpotFavorite(ex, 'togetsukyo'), true);
  assert.equal(toggleSpotFavorite(ex, 'togetsukyo'), false);
  assert.equal(toggleSpotFavorite(ex, 'bogus'), null);
  toggleSpotFavorite(ex, 'kiyomizudera'); // 未発見でもお気に入り可
  const hint = spotListView(ex, 8706, 407);
  assert.equal(hint[0].id, 'kiyomizudera', 'favorite first');
  assert.equal(hint[0].displayName, '？？？', 'hint hides name');
  assert.ok(hint[0].hint.length > 0, 'hint text shown');
  const found = hint.find((s) => s.id === 'togetsukyo');
  assert.equal(found.displayName, '嵐山 渡月橋');
  ex.hintMode = 'show';
  assert.equal(spotListView(ex, 0, 0)
    .find((s) => s.id === 'kiyomizudera').displayName, '清水寺');
  ex.hintMode = 'hide';
  assert.ok(!spotListView(ex, 0, 0).some((s) => s.id === 'kiyomizudera'),
    'hide mode removes undiscovered');
  assert.ok(spotListView(ex, 0, 0).some((s) => s.id === 'togetsukyo'));
  // 地域フィルタ
  assert.ok(spotListView(ex, 0, 0, 'kyotanba')
    .every((s) => s.region === 'kyotanba'));
}

// マップマーカー: 発見済みは名前付き、未発見はモード次第
{
  const ex = createExploration();
  discoverSpot(ex, 'kinkakuji');
  let markers = spotMarkers(ex);
  assert.equal(markers.length, SPOTS.length, 'hint mode shows ? markers');
  assert.equal(markers.find((m) => m.id === 'kinkakuji').label, '金閣寺（鹿苑寺）');
  assert.equal(markers.find((m) => m.id === 'ginkakuji').label, null);
  ex.hintMode = 'hide';
  markers = spotMarkers(ex);
  assert.equal(markers.length, 1, 'hide mode only discovered');
  ex.hintMode = 'show';
  assert.equal(spotMarkers(ex).find((m) => m.id === 'ginkakuji').label,
    '銀閣寺（慈照寺）');
}

// セーブ連携: 初期データ・旧セーブ移行・破損値の補完
{
  const p = createInitialPlayerData();
  assert.deepEqual(p.exploration.discovered, {});
  assert.equal(p.exploration.hintMode, 'hint');
  const old = createInitialPlayerData();
  delete old.exploration; // Phase 5以前のセーブ
  const migrated = migratePlayerData(JSON.parse(JSON.stringify(old)));
  assert.ok(migrated.exploration, 'old save gets exploration');
  assert.equal(migrated.money, old.money, 'money preserved');
  const corrupt = createInitialPlayerData();
  corrupt.exploration = {
    discovered: { 'kameoka-station': 'bad', 'removed-spot': 1 },
    favorites: ['togetsukyo', 'togetsukyo', 'bogus'],
    hintMode: 'weird',
    claimedRewards: { 'kameoka-station': 80000, bad: -1 },
  };
  const fixed = migratePlayerData(JSON.parse(JSON.stringify(corrupt)));
  assert.deepEqual(Object.keys(fixed.exploration.discovered),
    ['kameoka-station'], 'unknown spot dropped, discovered kept');
  assert.deepEqual(fixed.exploration.favorites, ['togetsukyo']);
  assert.equal(fixed.exploration.hintMode, 'hint');
  assert.deepEqual(fixed.exploration.claimedRewards,
    { 'kameoka-station': 80000 });
  assert.deepEqual(normalizeExploration(null).discovered, {});
  assert.deepEqual(normalizeExploration('junk').favorites, []);
}

// game-state 経由: 発見・お気に入り・表示モード・セーブ往復
{
  const backend = memoryBackend();
  const gs = await createGameState({ backend, autosave: false });
  const { found } = gs.checkDiscovery(0, 8); // Phase 7で報酬も返す
  assert.ok(found.some((s) => s.id === 'kameoka-station'));
  assert.equal(gs.checkDiscovery(0, 8).found.length, 0, 'second time none');
  assert.equal(gs.toggleSpotFavorite('kameoka-station'), true);
  assert.equal(gs.setHintMode('show'), true);
  assert.equal(gs.setHintMode('bogus'), false);
  const view = gs.explorationView(0, 8);
  assert.equal(view.total, SPOTS.length);
  assert.ok(view.found >= 1 && view.rate > 0);
  assert.equal(view.regions.kyoto.total,
    SPOTS.filter((s) => s.region === 'kyoto').length);
  assert.ok(gs.spotMarkers().length > 0);
  await gs.saveNow();
  const gs2 = await createGameState({ backend, autosave: false });
  assert.ok(gs2.player.exploration.discovered['kameoka-station'],
    'discovery survives save/load');
  assert.deepEqual(gs2.player.exploration.favorites, ['kameoka-station']);
  assert.equal(gs2.player.exploration.hintMode, 'show');
  gs.dispose(); gs2.dispose();
}

// main統合: ボタン・パネル・発見通知・マップ表示・版数
assert.ok(index.includes('main.js?v=openworldlife1'), 'cache bust phase6');
assert.ok(index.includes('id="exploreBtn"'), 'explore button');
assert.ok(main.includes("from './explore/explore-ui.js?v=phase6'"));
assert.ok(main.includes('createExplorePanel'), 'explore panel');
assert.ok(main.includes('checkDiscovery();'), 'throttled discovery check');
assert.ok(main.includes('発見:'), 'discovery toast');
assert.ok(main.includes('getSpots: () => gameState?.spotMarkers()'),
  'map spot markers');
assert.ok(main.includes('explorePanel.isOpen'), 'panel pauses driving');
const bigmap = read('../src/bigmap.js');
const minimap = read('../src/minimap.js');
assert.ok(bigmap.includes('getSpots'), 'bigmap spots');
assert.ok(minimap.includes('getSpots'), 'minimap spots');
assert.ok(minimap.includes('refreshSpots'), 'minimap refresh');

console.log('phase6.test.mjs OK');
