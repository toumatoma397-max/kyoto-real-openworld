// 景観（土地利用の地面色・遠景地形・線路詳細・勾配屋根）の回帰テスト
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildWorld } from '../src/world.js';
import { buildBuildings } from '../src/buildings.js';
import { terrainColor, decodeLanduseSuper, decodeHorizon, buildHorizon, createLanduseLoader } from '../src/landuse.js';

const readJson = (p) => JSON.parse(fs.readFileSync(path.resolve(p), 'utf8'));

// 土地利用ラスタ: 実データが読めて、駅前は水面/森林でない・山は森林
const loader = createLanduseLoader(async (url) => readJson(url.replace('./', '').split('?')[0]));
const sample = await loader.getWindow(0, 0);
assert.ok([0, 7, 8, 12].includes(sample(0, 8)), `station ground code ${sample(0, 8)}`);
const kyotoSample = await loader.getWindow(32, 7); // 京都駅付近
assert.ok([0, 7, 8, 12].includes(kyotoSample(15999, 3468)), 'kyoto station urban ground');
// 窓の外・データ無しは0
assert.equal(sample(999999, 999999), 0);
// RLE復号の整合（行の合計がn）
const manifest = readJson('data/landuse/manifest.json');
assert.ok(manifest.supers.length > 200, `landuse supers ${manifest.supers.length}`);
const sup = decodeLanduseSuper(readJson(`data/landuse/${manifest.supers[0].file}`));
assert.equal(sup.grid.length, sup.n * sup.n);

// 地面色: 森林は緑寄り、水面は青寄り、急斜面は岩寄り、範囲内
const forest = terrainColor(1, 100, 100, 50, 0.4);
assert.ok(forest[1] > forest[0] && forest[1] > forest[2], 'forest green');
const water = terrainColor(6, 100, 100, 0, 0);
assert.ok(water[2] > water[0], 'water blue');
const rock = terrainColor(1, 100, 100, 50, 1.6);
assert.ok(Math.abs(rock[0] - rock[1]) < Math.abs(forest[0] - forest[1]), 'steep -> rock');
for (const c of [forest, water, rock]) for (const v of c) assert.ok(v >= 0 && v <= 1);
// 頂点色はリニア値。住宅地の地面が白一面にならない明るさに収まること
const urban = terrainColor(7, 100, 100, 0, 0);
assert.ok(Math.max(...urban) < 0.32, `urban ground too bright ${urban}`);

// 遠景地形: 亀岡駅中心でリングが組め、山の高さが出る
const horizon = decodeHorizon(readJson('data/horizon.json'));
const ring = buildHorizon(horizon, 0, 0);
assert.ok(ring.stats.tris > 10000 && ring.stats.tris < 40000, `horizon tris ${ring.stats.tris}`);
assert.equal(ring.colors.length, ring.positions.length / 3 * 4);
let maxY = -Infinity, minDist = Infinity;
for (let i = 0; i < ring.positions.length; i += 3) {
  maxY = Math.max(maxY, ring.positions[i + 1]);
  minDist = Math.min(minDist, Math.hypot(ring.positions[i], ring.positions[i + 2]));
}
assert.ok(maxY > 250, `surrounding mountains visible maxY=${maxY.toFixed(0)}`);
assert.ok(minDist > 600, 'horizon hole keeps the 1.5km window clear');
for (const v of ring.positions) assert.ok(Number.isFinite(v));

// 窓地形の頂点色と線路詳細（枕木・レール）が生成される
const tiles = fs.readdirSync(path.resolve('data/tiles'))
  .filter((f) => f.endsWith('.json')).sort()
  .map((f) => readJson(`data/tiles/${f}`));
const world = buildWorld(tiles, { cx: 0, cz: 0 }, sample);
let sleeperTris = 0, steelTris = 0, lightTris = 0;
for (const c of world.chunks.values()) {
  assert.equal(c.terrain.colors.length, c.terrain.positions.length / 3 * 4, 'terrain vertex colors');
  sleeperTris += c.sleeper.indices.length / 3;
  steelTris += c.steel.indices.length / 3;
  lightTris += c.roadLight.indices.length / 3;
}
assert.ok(sleeperTris > 1000, `sleepers ${sleeperTris}`);
assert.ok(steelTris > 1000, `rails ${steelTris}`);
assert.ok(lightTris > 0, 'footway light pavement');
// 水路は種別で幅が変わる（河川 > 用水路）
const widths = {};
for (const l of world.lines) if (l.kind === 'water') widths[l.sub] = l.w;
assert.ok(widths.river > widths.stream, `river ${widths.river} > stream ${widths.stream}`);

// 建物の勾配屋根が一定数付く
const built = buildBuildings(world, 500);
assert.ok(built.stats.gable > 50, `gable roofs ${built.stats.gable}`);
let roofKinds = 0;
for (const c of built.chunks.values())
  for (const k of ['roof', 'roof2', 'roof3', 'wall3', 'wall4'])
    if (c[k].indices.length) roofKinds++;
assert.ok(roofKinds > 0, 'roof/wall variants used');

console.log(`landscape test PASS (supers ${manifest.supers.length}, horizon tris ${ring.stats.tris}, ` +
  `maxY ${maxY.toFixed(0)}, sleepers ${sleeperTris}, gable ${built.stats.gable})`);
