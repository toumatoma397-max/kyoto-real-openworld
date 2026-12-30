// GT-R坂道接地の回帰防止（2026-12-30 実機スクショ: 登り坂で前半分が埋没）
// 原因は gtr.js の setEulerAngles(-pitch, heading, roll) の符号逆転。
// ここでは接地計算（grounding.js）と物理駆動時の沈み込みを数値で固定する。
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { CAR_GROUND as G, carGroundTarget } from '../src/grounding.js';
import { createCarPhysics } from '../src/car-physics.js';

const root = path.resolve(import.meta.dirname, '..');
const gtr = fs.readFileSync(path.join(root, 'src/gtr.js'), 'utf8');
assert.ok(!gtr.includes('setEulerAngles(-(pitch'), 'old inverted pitch euler removed');
assert.ok(gtr.includes('setFromEulerAngles(pose.pitchDeg - pose.pitchOffsetDeg'),
  'pitch applied nose-up positive in body frame');

function heightsAt(ground, x, z, headingDeg) {
  const rad = headingDeg * Math.PI / 180;
  const fwd = [-Math.sin(rad), -Math.cos(rad)], right = [Math.cos(rad), -Math.sin(rad)];
  const at = (a, s) => ground(x + fwd[0] * a + right[0] * s, z + fwd[1] * a + right[1] * s);
  return {
    heights: {
      fl: at(G.frontAxle, -G.halfTrack), fr: at(G.frontAxle, G.halfTrack),
      rl: at(-G.rearAxle, -G.halfTrack), rr: at(-G.rearAxle, G.halfTrack),
      center: at(0, 0),
      noseL: at(G.noseAlong, -G.noseSide), noseR: at(G.noseAlong, G.noseSide),
      tailL: at(G.tailAlong, -G.noseSide), tailR: at(G.tailAlong, G.noseSide),
    }, at,
  };
}
// 車体点 (along,side,clearance) の沈み込み量。正なら地面下。
function sink(at, pose, along, side, clearance = 0) {
  const p = pose.pitchDeg * Math.PI / 180, r = pose.rollDeg * Math.PI / 180;
  const bodyY = pose.y + along * Math.sin(p) + side * Math.sin(r) * Math.cos(p) + clearance;
  return at(along, side) - bodyY;
}
function checkStatic(name, ground, heading = 0) {
  const { heights, at } = heightsAt(ground, 0, 0, heading);
  const pose = carGroundTarget(heights);
  for (const [a, s] of [[G.frontAxle, -G.halfTrack], [G.frontAxle, G.halfTrack],
    [-G.rearAxle, -G.halfTrack], [-G.rearAxle, G.halfTrack]])
    assert.ok(sink(at, pose, a, s) <= 0.005, `${name} wheel sink ${sink(at, pose, a, s)}`);
  assert.ok(sink(at, pose, G.noseAlong, 0, G.noseClearance) <= 0.005, `${name} nose sink`);
  assert.ok(sink(at, pose, G.tailAlong, 0, G.tailClearance) <= 0.005, `${name} tail sink`);
  return pose;
}
for (const g of [0.1, 0.2, 0.3]) {
  const pose = checkStatic(`uphill${g}`, (x, z) => -z * g);
  assert.ok(pose.pitchDeg > 0, 'pitch nose-up on uphill');
}
checkStatic('downhill20', (x, z) => z * 0.2);
checkStatic('cross20 h0', (x) => x * 0.2, 0);
checkStatic('cross20 h90', (x) => x * 0.2, 90);
checkStatic('diag45', (x, z) => -z * 0.2, 45);
checkStatic('convex', (x, z) => -0.06 * z * z);
checkStatic('concave', (x, z) => 0.06 * z * z);
checkStatic('kink nose-over', (x, z) => Math.max(0, (-z - 2.0) * 0.3));
checkStatic('kink axle-at-kink', (x, z) => Math.max(0, (-z - G.frontAxle) * 0.3));
checkStatic('crest', (x, z) => Math.min(0, -z * 0.3));
checkStatic('twist FL', (x, z) => (z < -1 && x < -0.4) ? 0.3 : 0);

// 動的: 物理を走らせ、平滑化込みで沈み込みが小さいこと
function drive(name, groundFn, input, sec = 6, heading = 0) {
  const car = createCarPhysics();
  car.reset(0, 0, groundFn(0, 0), heading);
  let maxSink = -9;
  for (let i = 0; i < sec * 60; i++) {
    car.update(1 / 60, input, {
      ground: (x, z) => ({ y: groundFn(x, z), onRoad: false, surface: 'offroad' }),
      frictionScale: 1,
    });
    const st = car.state;
    const { at } = heightsAt(groundFn, st.x, st.z, st.heading);
    const pose = { y: st.y, pitchDeg: st.pitchDeg, rollDeg: st.rollDeg };
    for (const [a, s] of [[G.frontAxle, -G.halfTrack], [G.frontAxle, G.halfTrack],
      [-G.rearAxle, -G.halfTrack], [-G.rearAxle, G.halfTrack]])
      maxSink = Math.max(maxSink, sink(at, pose, a, s));
    maxSink = Math.max(maxSink, sink(at, pose, G.noseAlong, 0, G.noseClearance));
  }
  assert.ok(maxSink <= 0.02, `${name} max sink ${maxSink}`);
}
drive('uphill20', (x, z) => -z * 0.2, { gas: true, steer: 0 });
drive('kink flat->uphill30', (x, z) => Math.max(0, (-z - 10) * 0.3), { gas: true, steer: 0 });
drive('crest uphill30->flat', (x, z) => Math.min(0, (-z - 10) * 0.3), { gas: true, steer: 0 });
drive('cross traverse', (x) => x * 0.2, { gas: true, steer: 0 });
drive('reverse downhill', (x, z) => -z * 0.2, { brake: true, steer: 0 }, 4);
drive('diagonal45', (x, z) => -z * 0.2, { gas: true, steer: 0 }, 6, 45);

console.log('grounding.test PASS');
