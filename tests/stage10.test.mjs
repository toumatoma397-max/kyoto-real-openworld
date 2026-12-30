// stage10: stage9実機スクショ不具合（灰色面の車道横切り・横断歩道の重なり・
// 遠景の雪山化）の回帰テスト
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildWorld } from '../src/world.js';
import { buildRoadside, createRoadsideLoader } from '../src/roadside.js';
import { createCityLoader } from '../src/city.js';
import { buildHorizon, decodeHorizon } from '../src/landuse.js';
import { lightingFor, HEADLIGHT_BEAM } from '../src/timeweather.js';
import { litWindowPattern } from '../src/fx.js';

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
for (const m of ['station','landuse','timeweather'])
  assert.ok(main.includes(`${m}.js?v=stage10`), `stage10 cache bust ${m}`);
// world/roadside はトンネル修正で tunnelfix1（旧 leftlane1/citymod1）
assert.ok(main.includes('world.js?v=tunnelfix1'), 'tunnelfix1 cache bust world');
assert.ok(main.includes('roadside.js?v=treerealall1'), 'treerealall1 cache bust roadside');
// 夜景: 窓明かり点灯率・決定的、ヘッドライトのペナンブラ、夜の環境光
for (let style = 0; style < 5; style++) {
  const pat = litWindowPattern(style);
  const rate = pat.filter((c) => c.lit).length / 16;
  assert.ok(rate >= 0.2 && rate <= 0.65, `style${style} lit rate ${rate}`);
  assert.deepEqual(pat, litWindowPattern(style), 'deterministic pattern');
}
assert.ok(HEADLIGHT_BEAM.outerConeDeg - HEADLIGHT_BEAM.innerConeDeg >= 30,
  'headlight penumbra wide enough for gradual falloff');
const night = lightingFor({ preset: 'night', weather: 'clear' });
assert.ok(night.ambient[2] >= 0.15, `night ambient ${night.ambient} not silhouette-dark`);
assert.ok(night.sunIntensity >= 0.1, 'moonlight floor');
// 光だまり頂点アルファが中心1→縁0のグラデーションになっていること
{
  const world = buildWorld(await city.getWindow(0, 0), { cx: 0, cz: 0 });
  const rs = buildRoadside(world, await rsLoader.getWindow(0, 0));
  let alphas = [];
  for (const c of rs.chunks.values())
    for (let i = 3; i < (c.glow.colors || []).length; i += 4) alphas.push(c.glow.colors[i]);
  assert.ok(alphas.length > 0 && Math.max(...alphas) === 1 && Math.min(...alphas) === 0,
    'glow alpha gradient center->edge');
  assert.ok(alphas.some((a) => a > 0.2 && a < 0.8), 'glow has mid alpha ring');
}
console.log('stage10.test PASS horizonMax', maxC.toFixed(3), 'fog', noon.fogColor);
