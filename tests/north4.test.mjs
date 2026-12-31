import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildWorld } from '../src/world.js';
import { createCityLoader } from '../src/city.js';
import { STATIONS } from '../src/stations.js';

// 北部拡張Phase4（和知まで）: Phase3 6,371 + 新規926 = 7,297タイル
// （cz>=-56。Phase0累計2,365想定との差は南丹/京丹波重なりの二重計上）
const fetchJson = async (url) => JSON.parse(fs.readFileSync(path.resolve(url.replace('./', '').split('?')[0]), 'utf8'));
const city = createCityLoader(fetchJson);
const manifest = await city.init();
assert.ok(manifest.tiles.length >= 7297, 'north phase4 tiles retained');
for (const [name, cx, cz] of [['下山駅', -29, -44], ['和知駅', -33, -55],
                              ['安栖里駅', -36, -56]]) {
  assert.ok(city.has(cx, cz), `${name} tile present`);
  const w = buildWorld(await city.getWindow(cx, cz), { cx, cz });
  assert.ok(Number.isFinite(w.heightAt(cx * 500, cz * 500)), `${name} height finite`);
  assert.ok(w.stats.roadSegs > 0, `${name} roads`);
  console.log(name, 'window stats', w.stats);
}
assert.ok(STATIONS.some((s) => s.name === '下山駅'), 'shimoyama warp');
assert.ok(STATIONS.some((s) => s.name === '和知駅'), 'wachi warp');
assert.ok(STATIONS.some((s) => s.name === '安栖里駅'), 'aseri warp');

// 接続性: Phase4新規範囲(cz -56..-41)に国道・山陰線・河川が連続
const kinds = { motorway: 0, trunk: 0, rail: 0, water: 0, building: 0 };
for (const s of manifest.supers) {
  if (s.sx > -1 || s.sz > -8) continue;
  const sup = JSON.parse(fs.readFileSync(path.resolve('data/city', s.file), 'utf8'));
  for (const [key, tile] of Object.entries(sup.tiles)) {
    const cz = Number(key.split(',')[1]);
    if (cz < -56 || cz > -41) continue;
    for (const f of tile.f) {
      if (f.k === 'h' && f.t.highway === 'motorway') kinds.motorway++;
      if (f.k === 'h' && f.t.highway === 'trunk') kinds.trunk++;
      if (f.k === 'r') kinds.rail++;
      if (f.k === 'w') kinds.water++;
      if (f.k === 'b') kinds.building++;
    }
  }
}
console.log('north4 pieces', kinds);
assert.ok(kinds.trunk > 20 && kinds.rail > 5 && kinds.water > 50,
          'north4 road/rail/water continuity pieces');

// 付随データ追随（Phase3: トンネル304・踏切251・施設駅220）
const tun = JSON.parse(fs.readFileSync('data/tunnels/manifest.json', 'utf8'));
assert.ok(tun.stats.car > 304, 'tunnels extended phase4');
const cross = JSON.parse(fs.readFileSync('data/crossings/manifest.json', 'utf8'));
assert.ok(cross.stats.sites > 251, 'crossings extended phase4');
const fac = JSON.parse(fs.readFileSync('data/facilities/manifest.json', 'utf8'));
assert.ok(fac.stats.counts.station > 220, 'facilities extended phase4');
const horizon = JSON.parse(fs.readFileSync('data/horizon.json', 'utf8'));
assert.ok(horizon.z0 <= -28000 - 8000 + 150, 'horizon covers north phase4');

const index = fs.readFileSync('index.html', 'utf8');
assert.ok(index.includes('main.js?v=openworldlife1'), 'north4 cache bust');
console.log('PASS north4');
