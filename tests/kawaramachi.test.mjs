// 四条河原町 段階2: 対象宣言・二重描画なし・判定不変・範囲外不変・データ欠落
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildWorld } from '../src/world.js';
import { buildBuildings } from '../src/buildings.js?v=kawara1';
import { buildFacilities, createFacilityLoader } from '../src/facility.js';
import { createCityLoader } from '../src/city.js';
import { planKawaramachi, buildKawaramachi, CORNERS } from '../src/kawaramachi.js';

const fj = async (u) => JSON.parse(fs.readFileSync(path.resolve(u.replace('./', '').split('?')[0]), 'utf8'));
const city = createCityLoader(fj);
await city.init();
const world = buildWorld(await city.getWindow(34, 3), { cx: 34, cz: 3 });
const data = await createFacilityLoader(fj).getWindow(34, 3);
const plan = planKawaramachi(world);
const id = (b) => String(b.id).split('#')[0];

assert.deepEqual(new Set(plan.corners.map((c) => id(c.b))), new Set(Object.keys(CORNERS)), 'all corner ids found');
assert.ok(plan.fronts.length > 20, `street fronts ${plan.fronts.length}`);
assert.ok(plan.fronts.every((f) => !CORNERS[id(f.b)]), 'no building declared twice');

const built = buildKawaramachi(world, plan, data.points);
const m = built.kinds.kawaramachi;
assert.ok(m.positions.every(Number.isFinite), 'finite positions');
assert.equal(m.colors.length / 4, m.positions.length / 3);

// 汎用の細部と施設看板が差し替え対象で止まる
const a = buildBuildings(world, 500), b = buildBuildings(world, 500, { plainIds: plan.plainIds });
assert.ok((b.stats.storefronts || 0) < a.stats.storefronts, 'generic storefronts removed');
assert.equal(b.stats.count, a.stats.count, 'walls and roofs kept');
const only = (ids) => ({ ...world, buildings: world.buildings.filter((x) => ids.has(id(x))) });
const t = buildBuildings(only(plan.plainIds), 500, { plainIds: plan.plainIds }).stats;
assert.ok(!t.storefronts && !t.balconies && !t.rooftops, 'no generic detail on replaced buildings');
assert.equal(buildFacilities(only(plan.facilitySkipIds), { points: data.points, areas: [] },
  { skipIds: plan.facilitySkipIds }).stats.matched, 0, 'no facility signs on corners');


// 範囲外の窓は何も変わらない / 施設データなしでも落ちない
const far = buildWorld(await city.getWindow(0, 0), { cx: 0, cz: 0 });
const fp = planKawaramachi(far);
assert.equal(fp.plainIds.size, 0);
assert.equal(buildKawaramachi(far, fp).kinds.kawaramachi.indices.length, 0);
assert.ok(buildKawaramachi(world, plan, []).kinds.kawaramachi.indices.length > 0);
console.log('kawaramachi.test PASS', JSON.stringify({ corners: built.stats.corners, fronts: built.stats.fronts, tris: m.indices.length / 3 }));
