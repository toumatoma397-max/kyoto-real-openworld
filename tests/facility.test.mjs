// 施設詳細化 facility1（ChatGPT Module 1-11 適合）
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { FACILITY_CATS, BRAND_APPEARANCE, tierFor, buildFacilities,
  createFacilityLoader, indexBuildings } from '../src/facility.js';
import { buildWorld } from '../src/world.js';
import { createCityLoader } from '../src/city.js';

assert.equal(FACILITY_CATS.length, 26);
assert.equal(tierFor('convenience_store'), 1);
assert.equal(tierFor('hospital'), 2);
assert.equal(tierFor('factory'), 3);
assert.equal(BRAND_APPEARANCE[1].id, '7-eleven');
assert.equal(BRAND_APPEARANCE[2].id, 'lawson');
assert.equal(BRAND_APPEARANCE[3].id, 'familymart');
assert.ok(BRAND_APPEARANCE.length >= 60, 'brand table populated');

// manifest と分類・ブランド表の整合（実データ件数）
const man = JSON.parse(readFileSync(new URL('../data/facilities/manifest.json', import.meta.url)));
assert.deepEqual(man.categories, FACILITY_CATS);
assert.equal(man.brands.length, BRAND_APPEARANCE.length - 1);
assert.ok(man.stats.counts.convenience_store > 600, 'real convenience stores');
assert.ok(man.stats.counts.parking_area > 8000, 'real parking areas');
assert.ok(man.stats.brands['7-eleven'] > 200, 'explicit brand matches');
assert.ok(man.stats.counts.elementary_school > 150);

const fetchJson = async (url) => JSON.parse(
  readFileSync(new URL(`../${url.replace(/^\.\//, '').split('?')[0]}`, import.meta.url)));
const loader = createFacilityLoader(fetchJson);

// 亀岡駅窓（実タイル＋実施設データ）
const load = (n) => JSON.parse(readFileSync(new URL(`../data/tiles/${n}`, import.meta.url)));
const tiles = [];
for (const x of ['m1', 'p0', 'p1']) for (const z of ['m1', 'p0', 'p1']) tiles.push(load(`tile_${x}_${z}.json`));
const world = buildWorld(tiles, { cx: 0, cz: 0 }, () => 1, {});
const data = await loader.getWindow(0, 0);
assert.ok(data.points.length > 50, `kameoka facilities ${data.points.length}`);
const built = buildFacilities(world, data, { quality: 'lite' });
const m = built.kinds.facility;
assert.ok(m.indices.length > 0, 'facility geometry generated');
assert.equal(m.colors.length, m.positions.length / 3 * 4, 'vertex colors aligned');
assert.ok(m.positions.every(Number.isFinite), 'no NaN vertices');
assert.ok(built.stats.signs + built.stats.pointSigns > 0, 'signs placed');
console.log('kameoka facility stats', JSON.stringify(built.stats));

// 京都駅窓（市街地の密度・上限・性能の目安）
const city = createCityLoader(fetchJson);
await city.init();
const kyotoTiles = await city.getWindow(32, 7); // 京都駅付近 x≈16000,z≈3500
const kworld = buildWorld(kyotoTiles, { cx: 32, cz: 7 }, () => 1, {});
const kdata = await loader.getWindow(32, 7);
const t0 = Date.now();
const kbuilt = buildFacilities(kworld, kdata, { quality: 'lite' });
const ms = Date.now() - t0;
assert.ok(kbuilt.kinds.facility.positions.every(Number.isFinite));
assert.ok(kbuilt.stats.matched > 20, `kyoto matched ${kbuilt.stats.matched}`);
assert.ok(kbuilt.kinds.facility.indices.length / 3 < 120000,
  `triangle budget ${kbuilt.kinds.facility.indices.length / 3}`);
console.log('kyoto facility stats', JSON.stringify(kbuilt.stats),
  'tris', kbuilt.kinds.facility.indices.length / 3, 'ms', ms);

// 建物索引: 点を含む建物を返す
const find = indexBuildings([{ id: 'w1', tags: {}, outer: [[[0, 0], [10, 0], [10, 10], [0, 10]]],
  inner: [], minX: 0, minZ: 0, maxX: 10, maxZ: 10 }]);
assert.equal(find(5, 5).id, 'w1');
assert.equal(find(500, 500), null);
console.log('facility tests ok');
