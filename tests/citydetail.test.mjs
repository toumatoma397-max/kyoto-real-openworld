// 街リアル化第1段階 city1: 建物細部・横断歩道・歩道の生成と性能予算
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildWorld } from '../src/world.js';
import { buildBuildings } from '../src/buildings.js';
import { buildRoadside, createRoadsideLoader } from '../src/roadside.js';
import { createCityLoader } from '../src/city.js';

const fetchJson = async (url) =>
  JSON.parse(fs.readFileSync(path.resolve(url.replace('./', '').split('?')[0]), 'utf8'));
const city = createCityLoader(fetchJson);
await city.init();
const rsLoader = createRoadsideLoader(fetchJson);
const count = (chunks) => {
  let tris = 0, draws = 0;
  for (const c of chunks.values()) for (const m of Object.values(c)) {
    const t = m.indices.length / 3;
    tris += t;
    if (t > 0) draws++;
  }
  return { tris, draws };
};

for (const [name, cx, cz, maxAdded] of [['亀岡駅', 0, 0, 20000], ['京都駅', 32, 7, 110000]]) {
  const world = buildWorld(await city.getWindow(cx, cz), { cx, cz });
  const on = buildBuildings(world, 500);
  const off = buildBuildings(world, 500, { detail: false });
  const onC = count(on.chunks), offC = count(off.chunks);
  assert.ok(on.stats.balconies > 0, `${name} balconies`);
  assert.ok(on.stats.parapets > 0, `${name} parapets`);
  assert.ok(on.stats.storefronts > 0, `${name} storefronts`);
  assert.ok(on.stats.rooftops > 0, `${name} rooftops`);
  assert.ok(onC.tris > offC.tris, `${name} detail adds tris`);
  assert.ok(onC.tris - offC.tris < maxAdded,
    `${name} detail tris ${onC.tris - offC.tris} < ${maxAdded}`);
  const rs = buildRoadside(world, await rsLoader.getWindow(cx, cz));
  assert.ok(rs.stats.crosswalks > 0, `${name} crosswalks ${rs.stats.crosswalks}`);
  assert.ok(rs.stats.sidewalks > 0, `${name} sidewalks ${rs.stats.sidewalks}`);
  console.log(name, 'buildings detail tris', offC.tris, '->', onC.tris,
    'draws', offC.draws, '->', onC.draws,
    'crosswalks', rs.stats.crosswalks, 'sidewalks', rs.stats.sidewalks,
    'roadside tris', rs.stats.tris);
}
// main.js の接続（素材・切替パラメータ）
const main = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
assert.ok(main.includes('detail: fx.detail'), 'detail material wired');
assert.ok(main.includes("'city') !== 'plain'"), 'city=plain switch');
assert.ok(main.includes('sidewalk:'), 'sidewalk material');
console.log('citydetail.test PASS');

// bldg1: 用途分類（実データ/推定分離）と新細部
import { classifyUse } from '../src/buildings.js';
assert.deepEqual(classifyUse({ building: 'apartments' }, 300, 15), { use: 'apartments', real: true });
assert.deepEqual(classifyUse({ building: 'temple' }, 200, 8), { use: 'temple', real: true });
assert.equal(classifyUse({ building: 'yes' }, 80, 6).real, false);
assert.equal(classifyUse({}, 1000, 15).use, 'apartments');
const bw = buildWorld(await city.getWindow(32, 7), { cx: 32, cz: 7 });
const bb = buildBuildings(bw, 500, { quality: 'standard' });
assert.ok(bb.stats.uses.house > 0 && bb.stats.estimatedUse > 0, 'uses counted');
assert.ok(bb.stats.hipRoofs > 0, 'hip roofs');
assert.ok(bb.stats.canopies > 0 && bb.stats.acUnits > 0, 'canopies/ac');
assert.ok(bb.stats.stairHouses > 0, 'stair houses');
const lite = buildBuildings(bw, 500, { quality: 'lite' });
assert.ok(count(lite.chunks).tris < count(bb.chunks).tris, 'lite detail smaller');
console.log('bldg1 PASS');
