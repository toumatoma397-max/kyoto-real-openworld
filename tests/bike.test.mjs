import { bikeGeometry, riderPose, STEER_AXIS, STEER_PIVOT, WHEEL_R } from '../src/bike.js';
import assert from 'node:assert';

const geo = bikeGeometry();
const groups = { body: geo.body, steerUpper: geo.steerUpper, steerLower: geo.steerLower, swing: geo.swing,
  riderLower: geo.riderLower, riderUpper: geo.riderUpper, riderHead: geo.riderHead };
let tris = 0;
const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
const check = (group, name, bounds = true) => {
  assert(Object.keys(group).length >= 2, `${name} materials`);
  for (const [mat, d] of Object.entries(group)) {
    assert(d.positions.length % 3 === 0 && d.indices.length % 3 === 0, `${name}/${mat} shape`);
    assert(d.positions.every(Number.isFinite), `${name}/${mat} finite`);
    assert(d.indices.every((i) => i >= 0 && i < d.positions.length / 3), `${name}/${mat} indices`);
    tris += d.indices.length / 3;
    if (bounds) d.positions.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); });
  }
};
for (const [name, g] of Object.entries(groups)) check(g, name);
assert.equal(geo.wheels.length, 2);
geo.wheels.forEach((w, i) => check(w.g, `wheel${i}`, false)); // 車輪は中心原点なので寸法から除外
// 200ccクラスらしい寸法: 全長約2.0m・全幅0.85m以下・ライダー頭頂約1.6m
const size = hi.map((v, i) => v - lo[i]);
assert(size[2] > 1.85 && size[2] < 2.15, `length ${size[2]}`);
assert(size[0] > 0.6 && size[0] < 0.9, `width ${size[0]}`);
assert(hi[1] > 1.5 && hi[1] < 1.7 && lo[1] > 0.05, `height top ${hi[1]} bottom ${lo[1]}`);
// iPhoneで軽いまま: ライダー+タイヤ細分化込みで3.6万三角形未満
assert(tris < 36000, `tris ${tris}`);
// 頭を曲げるライダー: 左旋回で頭は水平へ戻しつつ左（コーナーの先）へ向き、腰は内側（-X）へ
const left = riderPose(35, 12, 90), right = riderPose(-35, -12, 90), straight = riderPose(0, 0, 30);
assert(left.headRoll < -10 && left.headYaw > 15 && left.upperShiftX < -0.05, `left pose ${JSON.stringify(left)}`);
assert(right.headRoll > 10 && right.headYaw < -15 && right.upperShiftX > 0.05, 'right pose mirrored');
assert(Math.abs(straight.headYaw) < 1 && Math.abs(straight.upperShiftX) < 0.01, 'straight pose neutral');
assert(riderPose(0, 0, 140).upperPitch < riderPose(0, 0, 30).upperPitch, '高速で伏せる');
// 操舵軸は単位ベクトルで、キャスター角らしい傾き（上向き・後ろへ倒れる）
assert(Math.abs(Math.hypot(...STEER_AXIS) - 1) < 1e-6, 'axis unit');
assert(STEER_AXIS[1] > 0.85 && STEER_AXIS[2] > 0.25 && STEER_AXIS[2] < 0.5, `axis ${STEER_AXIS}`);
assert(STEER_PIVOT[1] > 0.8 && STEER_PIVOT[2] < -0.3, 'pivot');
// 車輪半径と接地点: タイヤ外周がほぼ WHEEL_R（トレッド分だけ少し出る）
for (const w of geo.wheels) {
  let rMax = 0;
  for (const d of Object.values(w.g))
    for (let i = 0; i < d.positions.length; i += 3)
      rMax = Math.max(rMax, Math.hypot(d.positions[i + 1], d.positions[i + 2]));
  assert(rMax > WHEEL_R - 0.01 && rMax < WHEEL_R + 0.02, `wheel radius ${rMax}`);
}
console.log(`bike.test PASS (tris ${tris}, size ${size.map((v) => v.toFixed(2)).join('x')})`);
