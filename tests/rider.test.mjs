import { riderGeometry, riderPose, RIDER_HIP, RIDER_NECK } from '../src/rider.js';
import { bikeGeometry, riderPose as bikeRiderPose } from '../src/bike.js';
import assert from 'node:assert';

// 分離前基準値（docs/RIDER_BASELINE_CHECKLIST_2026-12-29.md）と一致すること
const geo = riderGeometry();
const expect = { riderLower: [1292, 3], riderUpper: [3176, 3], riderHead: [468, 4] };
let tris = 0, draws = 0;
for (const [name, [t, d]] of Object.entries(expect)) {
  const mats = Object.entries(geo[name]);
  assert.equal(mats.length, d, `${name} draws`);
  assert.equal(mats.reduce((a, [, m]) => a + m.indices.length / 3, 0), t, `${name} tris`);
  tris += t; draws += d;
}
assert.equal(tris, 4936, 'rider tris');
assert.equal(draws, 10, 'rider draws');
assert.deepEqual(RIDER_HIP, [0, 0.88, 0.34]);
assert.deepEqual(RIDER_NECK, [0, 1.31, -0.07]);
// 頭頂1.619m・接続点（グローブ/ブーツ中心付近に頂点があること）
let top = -1e9;
for (const m of Object.values(geo.riderHead))
  for (let i = 1; i < m.positions.length; i += 3) top = Math.max(top, m.positions[i]);
assert(Math.abs(top - 1.619) < 0.01, `head top ${top}`);
// 姿勢代表値（チェックリスト表）
const near = (a, b) => Math.abs(a - b) < 0.05;
const cases = [
  [[0, 0, 30], [0, 0, 0, 0, 0, 9]],
  [[0, 0, 60], [0, 0, -1.4, 0, 0, 8]],
  [[0, 0, 100], [0, 0, -4.2, 0, 0, 6]],
  [[35, 10, 60], [5.6, -0.08, -1.4, -18.2, 22.3, 8]],
  [[-35, -10, 60], [-5.6, 0.08, -1.4, 18.2, -22.3, 8]],
  [[42, 15, 100], [6.72, -0.09, -4.2, -21.8, 29.5, 6]],
];
for (const [input, [ur, usx, up, hr, hy, hp]] of cases) {
  const p = riderPose(...input);
  assert(near(p.upperRoll, ur) && near(p.upperShiftX, usx) && near(p.upperPitch, up)
    && near(p.headRoll, hr) && near(p.headYaw, hy) && near(p.headPitch, hp),
    `pose ${input} ${JSON.stringify(p)}`);
}
// bike.js 経由の互換APIが同じ形状・姿勢を返すこと
const bike = bikeGeometry();
for (const name of Object.keys(expect))
  assert.equal(JSON.stringify(bike[name]), JSON.stringify(geo[name]), `${name} identical via bike`);
assert.deepEqual(bikeRiderPose(35, 10, 60), riderPose(35, 10, 60));
console.log(`rider.test PASS (tris ${tris}, draws ${draws}, headTop ${top.toFixed(3)})`);
