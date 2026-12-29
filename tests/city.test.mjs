import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildWorld, BIKE_RADIUS } from '../src/world.js';
import { createCityLoader } from '../src/city.js';

const fetchJson = async (url) => JSON.parse(fs.readFileSync(path.resolve(url.replace('./', '').split('?')[0]), 'utf8'));
const city = createCityLoader(fetchJson);
const manifest = await city.init();
console.log('city tiles', manifest.tiles.length, 'core', manifest.core_tiles.length,
            'supers', manifest.supers.length, 'bytes', manifest.total_bytes);
assert.ok(manifest.core_tiles.length > 800, 'city should cover >800 core tiles');
assert.ok(city.has(0, 0), 'station tile present');
assert.ok(!city.has(100, 100), 'far tile absent');

// 駅から離れた区画（亀岡市西部）で窓を組めること
const west = manifest.core_tiles.map((k) => k.split(',').map(Number))
  .sort((a, b) => a[0] - b[0])[0];
console.log('westmost core tile', west);
const tiles = await city.getWindow(west[0], west[1]);
assert.equal(tiles.length, 9);
for (const t of tiles) {
  assert.equal(t.dem.rows_z_asc.length, 101);
  assert.equal(t.dem.rows_z_asc[0].length, 101);
  assert.ok(t.dem.rows_z_asc.flat().every(Number.isFinite), 'DEM finite');
}
const world = buildWorld(tiles, { cx: west[0], cz: west[1] });
assert.equal(world.chunks.size, 9);
const cxm = west[0] * 500, czm = west[1] * 500;
assert.ok(Number.isFinite(world.heightAt(cxm, czm)));
// 旧WORLD_LIMIT(±740)を超えた場所でも移動解決が窓内に収まる
const res = world.resolveMove(cxm, czm, cxm + 5, czm, world.heightAt(cxm, czm), BIKE_RADIUS);
assert.ok(res.x >= world.limit.minX && res.x <= world.limit.maxX);
console.log('west window stats', world.stats, 'limit', world.limit);

// 駅中心の市域タイルでも組める（coreタイルとの差し替え経路）
const stationTiles = await city.getWindow(0, 0);
const sw = buildWorld(stationTiles, { cx: 0, cz: 0 });
assert.ok(sw.roadAt(0, 8), 'spawn road exists in city tiles too');
assert.equal(sw.collisionAt(0, 8, sw.roadAt(0, 8).y, BIKE_RADIUS), null);
console.log('station city-window stats', sw.stats);

// 南端・北端の区画も取得できる
const byZ = manifest.core_tiles.map((k) => k.split(',').map(Number)).sort((a, b) => a[1] - b[1]);
for (const t of [byZ[0], byZ[byZ.length - 1]]) {
  const w = buildWorld(await city.getWindow(t[0], t[1]), { cx: t[0], cz: t[1] });
  assert.ok(Number.isFinite(w.heightAt(t[0] * 500, t[1] * 500)));
  console.log('edge tile', t, w.stats);
}
console.log('PASS city');

// 京都市追加: 京都駅・嵐山・金閣寺・伏見稲荷・京北の区画が入り、窓を組める
for (const [name, cx, cz] of [['京都駅', 32, 7], ['嵐山', 16, 2], ['金閣寺', 27, -5],
                              ['伏見稲荷', 35, 11], ['京北', 18, -34]]) {
  assert.ok(city.has(cx, cz), `${name} tile ${cx},${cz} present`);
  const w = buildWorld(await city.getWindow(cx, cz), { cx, cz });
  assert.ok(Number.isFinite(w.heightAt(cx * 500, cz * 500)), `${name} height finite`);
  assert.ok(w.stats.buildings > 0 || w.stats.roadSegs > 0, `${name} has features`); // 京北はOSM建物が薄い
  console.log(name, 'window stats', w.stats);
}
// 亀岡駅→京都駅が区画の隣接でつながっている（市境で途切れない）
{
  const core = new Set(manifest.tiles);
  const seen = new Set(['0,0']); const q = [[0, 0]];
  while (q.length) {
    const [x, z] = q.pop();
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = `${x + dx},${z + dz}`;
      if (core.has(k) && !seen.has(k)) { seen.add(k); q.push([x + dx, z + dz]); }
    }
  }
  assert.ok(seen.has('32,7'), 'Kameoka station connects to Kyoto station by tiles');
  console.log('connected tiles from station', seen.size, '/', core.size);
}
console.log('PASS city kyoto');
