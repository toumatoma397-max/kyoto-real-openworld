import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildWorld } from '../src/world.js';
import { createCityLoader } from '../src/city.js';
import { STATIONS } from '../src/stations.js';

// 北部拡張Phase1（園部まで）: 既存5,060 + 新規509 = 5,569タイル
// （Phase0の521は南丹/京丹波の重なり47の二重計上。cz>=-24の実ユニークは509）
const fetchJson = async (url) => JSON.parse(fs.readFileSync(path.resolve(url.replace('./', '').split('?')[0]), 'utf8'));
const city = createCityLoader(fetchJson);
const manifest = await city.init();
assert.ok(manifest.tiles.length >= 5569, 'north phase1 tiles retained');
assert.ok(manifest.boundary_relations.includes('relation/357246'), 'nantan relation');
assert.ok(manifest.boundary_relations.includes('relation/357247'), 'kyotanba relation');
for (const [name, cx, cz] of [['八木東IC', -11, -12], ['吉富駅', -15, -17],
                              ['園部駅', -18, -19], ['園部IC', -19, -23]]) {
  assert.ok(city.has(cx, cz), `${name} tile present`);
  const w = buildWorld(await city.getWindow(cx, cz), { cx, cz });
  assert.ok(Number.isFinite(w.heightAt(cx * 500, cz * 500)), `${name} height finite`);
  assert.ok(w.stats.roadSegs > 0, `${name} roads`);
  console.log(name, 'window stats', w.stats);
}
assert.ok(STATIONS.some((s) => s.name === '園部駅'), 'sonobe warp');
assert.ok(STATIONS.some((s) => s.name === '吉富駅'), 'yoshitomi warp');

// 接続性: 新規範囲に縦貫道・国道9号系・山陰線・河川のピースが連続して入る
const kinds = { motorway: 0, trunk: 0, rail: 0, water: 0 };
for (const s of manifest.supers) {
  if (s.sx > -1 || s.sz > -2) continue;
  const sup = JSON.parse(fs.readFileSync(path.resolve('data/city', s.file), 'utf8'));
  for (const [key, tile] of Object.entries(sup.tiles)) {
    const cz = Number(key.split(',')[1]);
    if (cz < -24 || cz > -11) continue;
    for (const f of tile.f) {
      if (f.k === 'h' && f.t.highway === 'motorway') kinds.motorway++;
      if (f.k === 'h' && f.t.highway === 'trunk') kinds.trunk++;
      if (f.k === 'r') kinds.rail++;
      if (f.k === 'w') kinds.water++;
    }
  }
}
console.log('north pieces', kinds);
assert.ok(kinds.motorway > 50 && kinds.trunk > 50 && kinds.rail > 50 && kinds.water > 100,
          'north road/rail/water continuity pieces');

// 付随データ: トンネル・踏切・施設が北部へ追随
const tun = JSON.parse(fs.readFileSync('data/tunnels/manifest.json', 'utf8'));
assert.ok(tun.stats.car > 223, 'tunnels extended');
const cross = JSON.parse(fs.readFileSync('data/crossings/manifest.json', 'utf8'));
assert.ok(cross.stats.sites > 229, 'crossings extended');
const fac = JSON.parse(fs.readFileSync('data/facilities/manifest.json', 'utf8'));
assert.ok(fac.stats.counts.station > 208, 'facilities extended');
const horizon = JSON.parse(fs.readFileSync('data/horizon.json', 'utf8'));
assert.ok(horizon.z0 <= -12000 - 8000 + 150, 'horizon covers north phase1');

const index = fs.readFileSync('index.html', 'utf8');
assert.ok(index.includes('main.js?v=openworldlife1'), 'north cache bust');
console.log('PASS north1');
