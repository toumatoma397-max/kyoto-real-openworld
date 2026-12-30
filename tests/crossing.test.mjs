// 踏切（data/crossings/ + world.js免除 + crossing.js設備）の確認。
// 免除は常時有効で踏切を車で通過でき、踏切以外では線路を横切れないこと。
// 設備は推定配置で、light_rail分はスキップとして数えること。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildWorld } from '../src/world.js';
import { createCityLoader } from '../src/city.js';
import { createCrossingLoader, buildCrossings } from '../src/crossing.js';

const fetchJson = async (url) =>
  JSON.parse(fs.readFileSync(path.resolve(url.replace('./', '').split('?')[0]), 'utf8'));
const city = createCityLoader(fetchJson);
await city.init();
const cl = createCrossingLoader(fetchJson);
const manifest = await cl.init();
assert.equal(manifest.stats.nodes, 485, 'level crossing nodes');
assert.ok(manifest.stats.sites >= 220 && manifest.stats.sites <= 250, `sites ${manifest.stats.sites}`);
assert.ok(manifest.stats.skipped.no_track_in_map >= 60, 'light_rail skipped and counted');
assert.ok(manifest.stats.equipmentSites >= 140, 'equipment sites');

// 亀岡最寄り踏切 (911,591): 通過可・中心衝突なし・設備4基
{
  const sites = await cl.getWindow(2, 1);
  const world = buildWorld(await city.getWindow(2, 1), { cx: 2, cz: 1 }, null, { crossings: sites });
  const site = sites.find((s) => Math.abs(s.center[0] - 911) < 5);
  assert.ok(site, 'kameoka crossing site');
  const [cx, cz] = site.center;
  assert.ok(world.inCrossing(cx, cz), 'center in exemption rect');
  assert.equal(world.collisionAt(cx, cz, world.heightAt(cx, cz)), null, 'no rail block at crossing');
  const [urx, urz] = site.road.dir;
  const a = [cx - urx * 25, cz - urz * 25], b = [cx + urx * 25, cz + urz * 25];
  const res = world.resolveMove(a[0], a[1], b[0], b[1], world.heightAt(a[0], a[1]));
  assert.ok(Math.hypot(res.x - b[0], res.z - b[1]) < 2, 'drive through crossing');
  // 線路沿い60m先は免除範囲外で塞がる（抜け道にしない）
  const [utx, utz] = site.rail.dir;
  const lx = cx + utx * 60, lz = cz + utz * 60;
  assert.equal(world.inCrossing(lx, lz), false);
  assert.equal(world.collisionAt(lx, lz, world.heightAt(lx, lz))?.kind, 'rail');
  // 設備（推定配置）: 4基・柱衝突・道路上に無い
  const built = buildCrossings(world, sites);
  assert.ok(built && built.stats.units === 4, `units ${built?.stats.units}`);
  assert.equal(built.colliders.length, 4);
  for (const c of built.colliders) {
    const r = world.roadAt(c.x, c.z, world.heightAt(c.x, c.z) + 0.5);
    assert.ok(!r || Math.hypot(c.x - cx, c.z - cz) > 3, 'equipment off crossing center');
  }
  world.setCrossingColliders(built.colliders);
  const c0 = built.colliders[0];
  assert.equal(world.collisionAt(c0.x + 0.5, c0.z, world.heightAt(c0.x, c0.z))?.kind,
    'crossing_pole', 'pole collision when shown');
  world.setCrossingColliders([]);
  assert.notEqual(world.collisionAt(c0.x + 0.5, c0.z, world.heightAt(c0.x, c0.z))?.kind,
    'crossing_pole', 'no pole collision when hidden');
}
// 免除なし（データ未読込）では従来どおり塞がる＝免除が効いている証拠
{
  const world = buildWorld(await city.getWindow(2, 1), { cx: 2, cz: 1 });
  assert.equal(world.inCrossing(911.3, 590.9), false);
}
console.log('crossing.test PASS');
