import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildWorld } from '../src/world.js';
import { createCityLoader } from '../src/city.js';
import { STATIONS } from '../src/stations.js';

// 北部拡張最終段階（南丹市・京丹波町全域）: Phase4 7,297 + 新規1,530 = 8,827タイル
// （cz_min=None。美山・京丹波北部含む。既存7,297タイルの地物/DEMハッシュ不変を実測）
const fetchJson = async (url) => JSON.parse(fs.readFileSync(path.resolve(url.replace('./', '').split('?')[0]), 'utf8'));
const city = createCityLoader(fetchJson);
const manifest = await city.init();
assert.equal(manifest.tiles.length, 8827, 'north final tile count');
assert.ok(manifest.spec.includes('north final'), 'north final spec');
assert.ok(manifest.spec.includes('full area'), 'full area spec');
// 全域到達: 最北cz=-81（美山北部）・美山東端cx=39・京丹波西端cx=-49
assert.ok(city.has(-7, -81), 'northmost miyama tile present');
assert.ok(city.has(39, -70), 'eastmost miyama tile present');
assert.ok(city.has(-49, -57), 'westmost kyotanba tile present');
for (const [name, cx, cz] of [['美山かやぶきの里', 8, -66], ['美山中心部', -5, -57],
                              ['立木駅', -44, -57]]) {
  assert.ok(city.has(cx, cz), `${name} tile present`);
  const w = buildWorld(await city.getWindow(cx, cz), { cx, cz });
  assert.ok(Number.isFinite(w.heightAt(cx * 500, cz * 500)), `${name} height finite`);
  assert.ok(w.stats.roadSegs > 0, `${name} roads`);
  console.log(name, 'window stats', w.stats);
}
assert.ok(STATIONS.some((s) => s.name === '船岡駅'), 'funaoka warp');
assert.ok(STATIONS.some((s) => s.name === '立木駅'), 'tachiki warp');

// 接続性: 最終段階新規範囲(cz<=-57)に高速・国道・山陰線・河川が連続
const kinds = { motorway: 0, trunk: 0, primary: 0, rail: 0, water: 0, building: 0 };
for (const s of manifest.supers) {
  if (s.sz > -12) continue;
  const sup = JSON.parse(fs.readFileSync(path.resolve('data/city', s.file), 'utf8'));
  for (const [key, tile] of Object.entries(sup.tiles)) {
    const cz = Number(key.split(',')[1]);
    if (cz > -57) continue;
    for (const f of tile.f) {
      if (f.k === 'h' && f.t.highway === 'motorway') kinds.motorway++;
      if (f.k === 'h' && f.t.highway === 'trunk') kinds.trunk++;
      if (f.k === 'h' && f.t.highway === 'primary') kinds.primary++;
      if (f.k === 'r') kinds.rail++;
      if (f.k === 'w') kinds.water++;
      if (f.k === 'b') kinds.building++;
    }
  }
}
console.log('northfinal pieces', kinds);
assert.ok(kinds.motorway > 10 && kinds.trunk > 50 && kinds.primary > 100 &&
          kinds.rail > 5 && kinds.water > 500,
          'northfinal road/rail/water continuity pieces');

// 付随データ追随（Phase4: トンネル323・踏切260・施設駅225・土地利用343・道路脇217）
const tun = JSON.parse(fs.readFileSync('data/tunnels/manifest.json', 'utf8'));
assert.ok(tun.stats.car > 323, 'tunnels extended northfinal');
const cross = JSON.parse(fs.readFileSync('data/crossings/manifest.json', 'utf8'));
assert.ok(cross.stats.sites >= 260, 'crossings retained northfinal');
const fac = JSON.parse(fs.readFileSync('data/facilities/manifest.json', 'utf8'));
assert.ok(fac.stats.counts.station >= 225, 'facilities retained northfinal');
assert.ok(fac.supers.length > 177, 'facilities supers extended northfinal');
const landuse = JSON.parse(fs.readFileSync('data/landuse/manifest.json', 'utf8'));
assert.ok(landuse.supers.length > 343, 'landuse extended northfinal');
const roadside = JSON.parse(fs.readFileSync('data/roadside/manifest.json', 'utf8'));
assert.ok(roadside.supers.length > 217, 'roadside extended northfinal');
const horizon = JSON.parse(fs.readFileSync('data/horizon.json', 'utf8'));
assert.ok(horizon.z0 <= -48000, 'horizon covers northfinal');

const index = fs.readFileSync('index.html', 'utf8');
assert.ok(index.includes('main.js?v=northfinalaudiofix2'), 'northfinal cache bust');
console.log('PASS northfinal');
