// stage10: stage9実機スクショ不具合（灰色面の車道横切り・横断歩道の重なり・
// 遠景の雪山化）の回帰テスト
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildWorld } from '../src/world.js';
import { buildRoadside, createRoadsideLoader } from '../src/roadside.js';
import { createCityLoader } from '../src/city.js';
import { buildHorizon, decodeHorizon } from '../src/landuse.js';
import { lightingFor } from '../src/timeweather.js';

const fetchJson = async (url) =>
  JSON.parse(fs.readFileSync(path.resolve(url.replace('./', '').split('?')[0]), 'utf8'));
const city = createCityLoader(fetchJson);
await city.init();
const rsLoader = createRoadsideLoader(fetchJson);

for (const [name, cx, cz] of [['亀岡駅', 0, 0], ['京都駅', 32, 7]]) {
  const world = buildWorld(await city.getWindow(cx, cz), { cx, cz });
  const rs = buildRoadside(world, await rsLoader.getWindow(cx, cz));
  assert.ok(rs.stats.crosswalks > 0, `${name} crosswalks remain`);
  assert.ok(rs.stats.sidewalks > 0, `${name} sidewalks remain`);
  console.log(name, 'crosswalks', rs.stats.crosswalks,
    'dupSkipped', rs.stats.crosswalkDup,
    'sidewalks', rs.stats.sidewalks, 'sidewalkSkipped', rs.stats.sidewalkSkipped);
  if (name === '亀岡駅') {
    // 駅前2ノード(0,0)/(-9.8,-2.2)の二重生成が除去されていること
    assert.ok(rs.stats.crosswalkDup >= 1, 'station crosswalk duplicates removed');
  }
}

// 遠景の色が雪山級に明るくないこと（頂点色はリニア値）
const horizon = decodeHorizon(JSON.parse(fs.readFileSync('data/horizon.json', 'utf8')));
const ring = buildHorizon(horizon, 0, 0);
let maxC = 0;
for (let i = 0; i < ring.colors.length; i += 4)
  maxC = Math.max(maxC, ring.colors[i], ring.colors[i + 1], ring.colors[i + 2]);
assert.ok(maxC < 0.16, `horizon max linear color ${maxC} not snow-white`);

// 昼の霧色が明るすぎないこと
const noon = lightingFor({ preset: 'day', weather: 'clear' });
assert.ok(Math.max(...noon.fogColor) <= 0.5, `day fog ${noon.fogColor}`);

// 地面テクスチャの塗りつぶしがコメントに飲まれていないこと
const main = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
assert.ok(main.includes("g.fillStyle = '#b4b4aa'; // 白に近いと頂点色まで洗われる\n  g.fillRect"),
  'ground texture fillRect active');
for (const m of ['station','world','roadside','landuse','timeweather'])
  assert.ok(main.includes(`${m}.js?v=stage10`), `stage10 cache bust ${m}`);
console.log('stage10.test PASS horizonMax', maxC.toFixed(3), 'fog', noon.fogColor);
