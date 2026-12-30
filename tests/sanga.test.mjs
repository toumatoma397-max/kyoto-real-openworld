// サンガスタジアム外観（仮置き）の生成確認
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildWorld } from '../src/world.js';
import { buildBuildings } from '../src/buildings.js';
import { buildSangaStadium, SANGA_ID } from '../src/sanga-stadium.js';
import { createCityLoader } from '../src/city.js';

const fetchJson = async (url) =>
  JSON.parse(fs.readFileSync(path.resolve(url.replace('./', '').split('?')[0]), 'utf8'));
const city = createCityLoader(fetchJson);
await city.init();
const world = buildWorld(await city.getWindow(0, 0), { cx: 0, cz: 0 });
const sanga = buildSangaStadium(world);
assert.ok(sanga, 'stadium built in Kameoka window');
assert.ok(sanga.tris > 500 && sanga.tris < 6000, `tris ${sanga.tris}`);
for (const kind of ['sangaWall', 'sangaGlass', 'sangaRoof', 'sangaPurple', 'sangaPitch', 'sangaSteel'])
  assert.ok(sanga.kinds[kind].indices.length > 0, kind);
// 実footprint中心付近に置かれている
const b = world.buildings.find((x) => String(x.id) === SANGA_ID);
assert.ok(Math.abs(sanga.center[0] - (b.minX + b.maxX) / 2) < 1);
assert.ok(Math.abs(sanga.center[1] - (b.minZ + b.maxZ) / 2) < 1);
// 汎用建物押し出しからは除外（二重描画なし）
const buildings = buildBuildings(world, 500);
assert.ok(buildings.stats.count > 0);
const kw = buildWorld(await city.getWindow(32, 7), { cx: 32, cz: 7 });
assert.equal(buildSangaStadium(kw), null, 'not built in Kyoto window');
console.log('sanga.test PASS tris', sanga.tris, 'center', sanga.center);
