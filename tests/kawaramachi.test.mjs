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

// 高瀬川・木屋町（takase1）＋桜はreal葉カード（透摩指示でスケスケ解消）
const { planTakase, buildTakase, SAKURA_CARDS_PER_TREE } = await import('../src/takase.js');
const tp = planTakase(world, plan.plainIds);
assert.ok(tp.segs.length > 10 && tp.crossings.length > 0, 'takase river and bridges found');
assert.ok(tp.buildings.every((x) => !plan.plainIds.has(id(x.b))), 'no double drawing with kawaramachi');
for (const season of ['spring', 'summer', 'autumn', 'winter']) {
  const t = buildTakase(world, tp, season);
  assert.ok(t.kinds.takase.positions.every(Number.isFinite), season);
  assert.ok(t.kinds.takaseLeaf.positions.every(Number.isFinite), season);
  assert.equal(t.kinds.takaseLeaf.colors.length / 4, t.kinds.takaseLeaf.positions.length / 3);
  if (season === 'winter') {
    assert.equal(t.kinds.takaseLeaf.indices.length, 0, 'winter sakura is bare branches');
    assert.equal(t.stats.sakuraCards, 0);
  } else {
    // real葉カード: 桜1本220枚で樹冠を密に埋める。UVはアトラスの桜セル（列1）内
    assert.ok(t.stats.sakuraCards >= SAKURA_CARDS_PER_TREE * 20, `sakura cards ${t.stats.sakuraCards}`);
    assert.equal(t.kinds.takaseLeaf.indices.length / 6, t.stats.sakuraCards);
    const us = t.kinds.takaseLeaf.uvs.filter((_, i) => i % 2 === 0);
    assert.ok(us.every((u) => u >= 0.2 && u <= 0.4), 'sakura UV in cherry atlas cell');
  }
  console.log('takase', season, JSON.stringify({ ...t.stats, tris: t.kinds.takase.indices.length / 3, leafTris: t.kinds.takaseLeaf.indices.length / 3 }));
}
assert.equal(buildTakase(far, planTakase(far)).kinds.takase.indices.length, 0);
assert.equal(buildTakase(far, planTakase(far), 'spring').kinds.takaseLeaf.indices.length, 0);
const mainSrc = fs.readFileSync('src/main.js', 'utf8');
assert.ok(mainSrc.includes("from './takase.js?v=catalog1'"), 'takase wired');
assert.ok(mainSrc.includes('leafCardMaterial()') && mainSrc.includes("'takase_sakura'"), 'sakura uses real leaf-card material');

// 左京区4か所 (catalog1に同梱): 鴨川デルタ/哲学の道/岡崎/鞍馬・大原
const { buildSakyo } = await import('../src/sakyo.js');
for (const [name, cx, cz, key] of [['delta', 35, -3, 'steppingStones'], ['tetsugaku', 39, -1, 'canalTrees'], ['okazaki', 36, 1, 'canalTrees'], ['kurama', 34, -22, 'cedars'], ['ohara', 46, -23, 'cedars']]) {
  const w = buildWorld(await city.getWindow(cx, cz), { cx, cz });
  const r = buildSakyo(w, 'spring');
  assert.ok(r.stats[key] > 0, `${name} ${key} ${r.stats[key]}`);
  assert.ok(r.kinds.sakyo.positions.every(Number.isFinite), name);
  assert.ok(r.kinds.sakyoLeaf.positions.every(Number.isFinite), name);
  assert.equal(r.kinds.sakyoLeaf.indices.length / 6, r.stats.sakuraCards, `${name} sakura cards`);
  if (r.stats.sakuraCards) {
    const us = r.kinds.sakyoLeaf.uvs.filter((_, i) => i % 2 === 0);
    assert.ok(us.every((u) => u >= 0.2 && u <= 0.4), `${name} sakura UV cherry cell`);
  }
  console.log('sakyo', name, JSON.stringify({ ...r.stats, tris: r.kinds.sakyo.indices.length / 3, leafTris: r.kinds.sakyoLeaf.indices.length / 3, colliders: r.colliders.length }));
  if (key === 'cedars') {
    assert.equal(r.colliders.length, r.stats.cedars, `${name} cedar colliders`);
    w.setPointColliders(r.colliders);
    const hit = r.colliders.slice(0, 80).some((c) => {
      const h = w.collisionAt(c.x + 0.2, c.z, w.tri(c.x, c.z), 0.35);
      return h && h.kind === 'tree';
    });
    assert.ok(hit, `${name} cedar collision`);
    w.setPointColliders([]);
  }
}
assert.equal(buildSakyo(far).kinds.sakyo.indices.length, 0);
assert.equal(buildSakyo(far, 'spring').kinds.sakyoLeaf.indices.length, 0);
{
  const w = buildWorld(await city.getWindow(39, -1), { cx: 39, cz: -1 });
  assert.equal(buildSakyo(w, 'winter').kinds.sakyoLeaf.indices.length, 0, 'winter sakura bare');
  assert.ok(buildSakyo(w, 'spring').stats.sakuraCards > 0, 'spring sakura cards');
}
assert.ok(mainSrc.includes("from './sakyo.js?v=catalog1'"), 'sakyo wired');
assert.ok(mainSrc.includes("'sakyo_sakura'") && mainSrc.includes('setPointColliders(sakyo.colliders)'), 'sakyo leaf + cedar collision wired');
