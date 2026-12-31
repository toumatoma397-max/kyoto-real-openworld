import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildWorld } from '../src/world.js';
import { createCityLoader } from '../src/city.js';
import { STATIONS } from '../src/stations.js';

// 北部拡張Phase2（日吉まで）: Phase1 5,569 + 新規533 = 6,102タイル
// （cz>=-35。Phase0累計1,034想定との差は南丹/京丹波重なりの二重計上）
const fetchJson = async (url) => JSON.parse(fs.readFileSync(path.resolve(url.replace('./', '').split('?')[0]), 'utf8'));
const city = createCityLoader(fetchJson);
const manifest = await city.init();
assert.ok(manifest.tiles.length >= 6102, 'north phase2 tiles retained');
assert.ok(/phase[234]|north final/.test(manifest.spec), 'north spec');
for (const [name, cx, cz] of [['園部IC', -19, -23], ['日吉駅', -14, -33],
                              ['丹波IC付近', -27, -29], ['京丹波町南部', -30, -35]]) {
  assert.ok(city.has(cx, cz), `${name} tile present`);
  const w = buildWorld(await city.getWindow(cx, cz), { cx, cz });
  assert.ok(Number.isFinite(w.heightAt(cx * 500, cz * 500)), `${name} height finite`);
  assert.ok(w.stats.roadSegs > 0, `${name} roads`);
  console.log(name, 'window stats', w.stats);
}
assert.ok(STATIONS.some((s) => s.name === '日吉駅'), 'hiyoshi warp');

// 接続性: Phase2新規範囲(cz -35..-25)に縦貫道・国道・山陰線・河川が連続
const kinds = { motorway: 0, trunk: 0, rail: 0, water: 0, building: 0 };
for (const s of manifest.supers) {
  if (s.sx > -1 || s.sz > -5) continue;
  const sup = JSON.parse(fs.readFileSync(path.resolve('data/city', s.file), 'utf8'));
  for (const [key, tile] of Object.entries(sup.tiles)) {
    const cz = Number(key.split(',')[1]);
    if (cz < -35 || cz > -25) continue;
    for (const f of tile.f) {
      if (f.k === 'h' && f.t.highway === 'motorway') kinds.motorway++;
      if (f.k === 'h' && f.t.highway === 'trunk') kinds.trunk++;
      if (f.k === 'r') kinds.rail++;
      if (f.k === 'w') kinds.water++;
      if (f.k === 'b') kinds.building++;
    }
  }
}
console.log('north2 pieces', kinds);
assert.ok(kinds.motorway > 20 && kinds.trunk > 20 && kinds.rail > 20 && kinds.water > 50,
          'north2 road/rail/water continuity pieces');

// 付随データ追随（Phase1: トンネル259・踏切241・施設駅213）
const tun = JSON.parse(fs.readFileSync('data/tunnels/manifest.json', 'utf8'));
assert.ok(tun.stats.car > 259, 'tunnels extended phase2');
const cross = JSON.parse(fs.readFileSync('data/crossings/manifest.json', 'utf8'));
assert.ok(cross.stats.sites > 241, 'crossings extended phase2');
const fac = JSON.parse(fs.readFileSync('data/facilities/manifest.json', 'utf8'));
assert.ok(fac.stats.counts.station > 213, 'facilities extended phase2');
const horizon = JSON.parse(fs.readFileSync('data/horizon.json', 'utf8'));
assert.ok(horizon.z0 <= -17500 - 8000 + 150, 'horizon covers north phase2');

const index = fs.readFileSync('index.html', 'utf8');
assert.ok(index.includes('main.js?v=openworldlife1'), 'north cache bust');
console.log('PASS north2');
