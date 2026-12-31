import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildWorld } from '../src/world.js';
import { createCityLoader } from '../src/city.js';
import { STATIONS } from '../src/stations.js';

// 北部拡張Phase3（丹波IC/京丹波みずほICまで）: Phase2 6,102 + 新規269 = 6,371タイル
// （cz>=-40。Phase0累計1,381想定との差は南丹/京丹波重なりの二重計上）
const fetchJson = async (url) => JSON.parse(fs.readFileSync(path.resolve(url.replace('./', '').split('?')[0]), 'utf8'));
const city = createCityLoader(fetchJson);
const manifest = await city.init();
assert.ok(manifest.tiles.length >= 6371, 'north phase3 tiles retained');
assert.ok(/phase[34]|north final/.test(manifest.spec), 'north spec');
for (const [name, cx, cz] of [['丹波IC', -27, -29], ['京丹波みずほIC', -39, -37],
                              ['鍼灸大学前駅', -17, -36], ['胡麻駅', -20, -40]]) {
  assert.ok(city.has(cx, cz), `${name} tile present`);
  const w = buildWorld(await city.getWindow(cx, cz), { cx, cz });
  assert.ok(Number.isFinite(w.heightAt(cx * 500, cz * 500)), `${name} height finite`);
  assert.ok(w.stats.roadSegs > 0, `${name} roads`);
  console.log(name, 'window stats', w.stats);
}
assert.ok(STATIONS.some((s) => s.name === '鍼灸大学前駅'), 'shinkyu warp');
assert.ok(STATIONS.some((s) => s.name === '胡麻駅'), 'goma warp');

// 接続性: Phase3新規範囲(cz -40..-36)に縦貫道・国道・山陰線・河川が連続
const kinds = { motorway: 0, trunk: 0, rail: 0, water: 0, building: 0 };
for (const s of manifest.supers) {
  if (s.sx > -1 || s.sz > -6) continue;
  const sup = JSON.parse(fs.readFileSync(path.resolve('data/city', s.file), 'utf8'));
  for (const [key, tile] of Object.entries(sup.tiles)) {
    const cz = Number(key.split(',')[1]);
    if (cz < -40 || cz > -36) continue;
    for (const f of tile.f) {
      if (f.k === 'h' && f.t.highway === 'motorway') kinds.motorway++;
      if (f.k === 'h' && f.t.highway === 'trunk') kinds.trunk++;
      if (f.k === 'r') kinds.rail++;
      if (f.k === 'w') kinds.water++;
      if (f.k === 'b') kinds.building++;
    }
  }
}
console.log('north3 pieces', kinds);
assert.ok(kinds.motorway > 10 && kinds.trunk > 20 && kinds.rail > 5 && kinds.water > 50,
          'north3 road/rail/water continuity pieces');

// 付随データ追随（Phase2: トンネル295・踏切246・施設駅218）
const tun = JSON.parse(fs.readFileSync('data/tunnels/manifest.json', 'utf8'));
assert.ok(tun.stats.car > 295, 'tunnels extended phase3');
const cross = JSON.parse(fs.readFileSync('data/crossings/manifest.json', 'utf8'));
assert.ok(cross.stats.sites > 246, 'crossings extended phase3');
const fac = JSON.parse(fs.readFileSync('data/facilities/manifest.json', 'utf8'));
assert.ok(fac.stats.counts.station > 218, 'facilities extended phase3');
const horizon = JSON.parse(fs.readFileSync('data/horizon.json', 'utf8'));
assert.ok(horizon.x0 <= -19668 - 8000 + 150, 'horizon covers west phase3');

const index = fs.readFileSync('index.html', 'utf8');
assert.ok(index.includes('main.js?v=openworldlife1'), 'north cache bust');
console.log('PASS north3');
