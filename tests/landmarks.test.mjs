// 観光名所（landmarks.js）の生成確認。各名所の窓で built に入り、
// 窓外では生成されず、汎用押し出しから除外され、衝突footprintは残ること。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildWorld } from '../src/world.js';
import { buildBuildings } from '../src/buildings.js';
import { buildLandmarks, landmarkSkipIds } from '../src/landmarks.js';
import { createCityLoader } from '../src/city.js';

const fetchJson = async (url) =>
  JSON.parse(fs.readFileSync(path.resolve(url.replace('./', '').split('?')[0]), 'utf8'));
const city = createCityLoader(fetchJson);
await city.init();
const extra = JSON.parse(fs.readFileSync('data/landmarks.json', 'utf8'));
assert.equal(extra.toriiPaths.length, 2, 'senbon torii paths in separated data');
assert.ok(extra.heianTorii.height > 20, 'heian otorii height from OSM tag');

const cases = [
  [[32, 6], ['kyoto-tower']],
  [[30, 8], ['toji-pagoda']],
  [[27, -5], ['kinkaku']],
  [[39, -2], ['ginkaku', 'ginkaku-sand']],
  [[35, 11], ['inari-romon', 'inari-honden']],
  [[37, 0], ['heian-otenmon', 'heian-daigokuden', 'heian-otorii']],
  [[38, 1], ['nanzenji-sanmon', 'nanzenji-suirokaku']],
  [[37, 5], ['kiyomizu-pagoda', 'kiyomizu-niomon']],
  [[31, 1], ['nijo-higashi-ootemon', 'nijo-karamon']],
];
for (const [[cx, cz], expect] of cases) {
  const world = buildWorld(await city.getWindow(cx, cz), { cx, cz });
  const lm = buildLandmarks(world, extra);
  assert.ok(lm, `landmarks built at ${cx},${cz}`);
  for (const name of expect) assert.ok(lm.built.includes(name), `${name} at ${cx},${cz}: ${lm.built}`);
  assert.ok(lm.tris > 100 && lm.tris < 30000, `tris ${lm.tris} at ${cx},${cz}`);
  for (const m of Object.values(lm.kinds)) {
    assert.equal(m.positions.some((v) => !Number.isFinite(v)), false, 'finite positions');
    assert.equal(m.colors.length, m.positions.length / 3 * 4, 'vertex colors per vertex');
  }
  // 汎用押し出し除外で建物数が減り、衝突footprint（world.buildings）は残る
  const skip = landmarkSkipIds(world);
  const withSkip = buildBuildings(world, 500, { skipIds: skip }).stats.count;
  const without = buildBuildings(world, 500).stats.count;
  assert.ok(withSkip < without, `skip extrusion at ${cx},${cz}: ${withSkip} < ${without}`);
}
// 京都タワーは131m級（旧46.6m箱からの是正）
{
  const world = buildWorld(await city.getWindow(32, 6), { cx: 32, cz: 6 });
  const lm = buildLandmarks(world, extra);
  let ymax = -Infinity;
  for (const m of Object.values(lm.kinds))
    for (let i = 1; i < m.positions.length; i += 3) ymax = Math.max(ymax, m.positions[i]);
  const h = ymax - world.tri(16143, 3236);
  assert.ok(h > 125 && h < 136, `kyoto tower height ${h.toFixed(1)}`);
  // 衝突はfootprint維持: 塔中心は建物判定で塞がる
  assert.ok(world.collisionAt(16143, 3236, world.tri(16143, 3236) + 1), 'tower footprint collision');
}
// 千本鳥居は参道線沿いに多数描画（間引き後も150基超）
{
  const world = buildWorld(await city.getWindow(35, 11), { cx: 35, cz: 11 });
  const lm = buildLandmarks(world, extra);
  assert.ok(lm.toriiRendered > 150, `torii rendered ${lm.toriiRendered}`);
}
// 水路閣の下は水路衝突で塞がれない（通り抜け可）
{
  const world = buildWorld(await city.getWindow(38, 1), { cx: 38, cz: 1 });
  const col = world.collisionAt(19320, 687, world.tri(19320, 687) + 1);
  assert.ok(!col || col.kind !== 'water', `suirokaku passable: ${JSON.stringify(col)}`);
}
// 渡月橋は木造風メッシュへ振り分け
{
  const world = buildWorld(await city.getWindow(17, 1), { cx: 17, cz: 1 });
  let wood = 0;
  for (const c of world.chunks.values())
    wood += c.bridgeWood.indices.length + c.bridgeRailWood.indices.length;
  assert.ok(wood > 0, 'togetsu bridge wood meshes');
  assert.equal(buildLandmarks(world, extra), null, 'no landmark in arashiyama window');
}
// 亀岡窓では名所なし（窓内のみ生成・破棄可能）
{
  const world = buildWorld(await city.getWindow(0, 0), { cx: 0, cz: 0 });
  assert.equal(buildLandmarks(world, extra), null);
}
console.log('landmarks.test PASS');
