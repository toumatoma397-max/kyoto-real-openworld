import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildWorld, BIKE_RADIUS } from '../src/world.js';
import { buildRoadside, createRoadsideLoader } from '../src/roadside.js';
import { pointParts, ROADSIDE_DETAIL_DEFAULTS, runRoadsideDetailsTests } from '../src/roadside-details.js';
import { runRoadMarkingsTests } from '../src/road-markings.js';
import { runUtilityPolesTests } from '../src/utility-poles.js';
import { runBuildingFacadeDetailTests } from '../src/building-facade-detail.js';
import { runStreetSurfaceDetailTests } from '../src/street-surface-detail.js';
import { runDrainageTests } from '../src/roadside-drainage.js';
import { runRoadsideCurbTests } from '../src/roadside-curbs.js';
import { runGuardrailTests } from '../src/roadside-guardrails.js';
import { stopLineRecord, buildEstimatedRecords } from '../src/estimated-detail.js';

// ChatGPT 8モジュールの自己テストが全通過すること
for (const [name, fn] of Object.entries({
  roadsideDetails: runRoadsideDetailsTests, roadMarkings: runRoadMarkingsTests,
  utilityPoles: runUtilityPolesTests, facade: runBuildingFacadeDetailTests,
  streetSurface: runStreetSurfaceDetailTests, drainage: runDrainageTests,
  curbs: runRoadsideCurbTests, guardrails: runGuardrailTests,
})) {
  const r = fn();
  const passed = r.passed === true || r.passed === r.total;
  assert.ok(passed, `${name} self tests: ${JSON.stringify(r)}`);
}

// pointParts バグ修正: ゲート柱が記録点に重ならず左右へ離れる
{
  const rec = { id: 'g1', type: 'gate', geometry: 'point', x: 100, z: 50,
    directionDeg: 0, verified: true, evidenceRef: 'test' };
  const parts = pointParts(rec, 0, ROADSIDE_DETAIL_DEFAULTS);
  const left = parts.find((p) => p.name === 'gate-post-left');
  const right = parts.find((p) => p.name === 'gate-post-right');
  assert.ok(left.x < 100 && right.x > 100, `gate posts offset: ${left.x} ${right.x}`);
  const rec90 = { ...rec, directionDeg: 90 };
  const parts90 = pointParts(rec90, 0, ROADSIDE_DETAIL_DEFAULTS);
  const l90 = parts90.find((p) => p.name === 'gate-post-left');
  assert.ok(Math.abs(l90.x - 100) < 0.01 && l90.z > 50, 'gate posts rotate with yaw');
}

// 左車線符号: 北向き進入の停止線は西（左）半分・交差点手前
{
  const r = stopLineRecord(0, 0, 0, -1, 7, 8);
  assert.ok(r.x < 0 && r.z > 0, `stop line left half: ${r.x},${r.z}`);
  const r2 = stopLineRecord(0, 0, 1, 0, 7, 8); // 東向き進入: 左は北(-z)
  assert.ok(r2.z < 0 && r2.x < 0, `stop line left half eastbound: ${r2.x},${r2.z}`);
}

// 実位置データ（data/details）の件数
const fetchJson = async (url) =>
  JSON.parse(fs.readFileSync(path.resolve(url.replace('./', '').split('?')[0]), 'utf8'));
const roadside = createRoadsideLoader(fetchJson);
const manifest = await roadside.init();
assert.ok(manifest.details, 'details manifest loaded');
const dp = manifest.details.stats.points;
console.log('details points', dp, 'lines', manifest.details.stats.lines);
assert.ok(dp[7] > 2500, 'vending machines real positions');
assert.ok(dp[8] > 2500, 'bus stops');
assert.ok(dp[9] > 3000, 'benches');
assert.ok(dp[10] > 400, 'bollards');
assert.ok(dp[11] > 400, 'cycle barriers');
assert.ok(dp[12] > 1000, 'gates');
assert.ok(manifest.details.stats.lines[4] > 1000, 'retaining walls');

// 亀岡駅窓: 詳細物が入り、推定配置は既定OFF、開始地点は塞がない
const coreTiles = fs.readdirSync(new URL('../data/tiles/', import.meta.url))
  .map((f) => JSON.parse(fs.readFileSync(new URL(`../data/tiles/${f}`, import.meta.url))));
const w = buildWorld(coreTiles, { cx: 0, cz: 0 });
const objs = await roadside.getWindow(0, 0);
const rs = buildRoadside(w, objs);
console.log('kameoka details', {
  vending: rs.stats.vending, busStops: rs.stats.busStops, benches: rs.stats.benches,
  bollards: rs.stats.bollards, cycle: rs.stats.cycleBarriers, gates: rs.stats.gates,
  retaining: rs.stats.retainingWalls, tris: rs.stats.tris, draws: rs.stats.draws,
});
assert.ok(rs.stats.vending + rs.stats.benches + rs.stats.bollards > 0, 'details rendered near station');
assert.equal(rs.stats.estimatedPoles, 0, 'estimated poles OFF by default');
assert.equal(rs.collide(0, 8, BIKE_RADIUS), null, 'spawn not blocked');
assert.ok(rs.stats.draws <= 9 * 17, 'draw budget incl detail kind');

// 推定配置ON: 電柱等が生成され、検証レコードも通る
const rsEst = buildRoadside(w, objs, { showEstimated: true });
console.log('estimated on', {
  poles: rsEst.stats.estimatedPoles, wires: rsEst.stats.estimatedWires,
  curbs: rsEst.stats.estimatedCurbs, drainage: rsEst.stats.estimatedDrainage,
  guardrails: rsEst.stats.estimatedGuardrails, patches: rsEst.stats.estimatedPatches,
  tris: rsEst.stats.tris,
});
assert.ok(rsEst.stats.estimatedPoles > 0, 'estimated poles when ON');
assert.equal(rsEst.stats.estimatedMarkingsValidated, 1, 'marking validation record');
const est = buildEstimatedRecords(w, () => true, (x, z) => w.tri(x, z));
assert.ok(est.counts.poles > 0 && est.counts.curbs > 0, 'estimated records validated');

console.log('citymodules PASS');
