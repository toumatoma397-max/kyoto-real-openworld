import { createPhysics, createLegacyPhysics, frictionCap, muForSurface, PHYS } from '../src/physics.js';
import assert from 'node:assert';
const flat = () => ({ y: 0, onRoad: true, surface: 'road' });
const run = (p, sec, input, env = { ground: flat }) => {
  let r; for (let t = 0; t < sec; t += 1 / 60) r = p.update(1 / 60, input, env); return r;
};
const fresh = () => { const p = createPhysics(); p.reset(0, 0, 0, 0); return p; };

// 純粋関数
assert.equal(frictionCap(9999, 0.9, 1000), 900);
assert.equal(frictionCap(-9999, 0.9, 1000), -900);
assert.ok(muForSurface('road', true) > muForSurface('roadDirt', true));
assert.equal(PHYS.substepHz, 120);

// 加速して最高速付近（約150km/h）で頭打ち、0-100km/hは約4秒
let p = fresh(); run(p, 30, { gas: true, steer: 0 });
assert(p.state.speed > 38 && p.state.speed <= 44, `top ${p.state.speed}`);
// ブレーキで止まり、押し続けるとバック
run(p, 10, { brake: true, steer: 0 });
assert(p.state.speed < 0 && p.state.speed >= -4, `reverse ${p.state.speed}`);
// 左旋回でリーン左（正）・ヨー左（正）、上限約42°
p = fresh(); run(p, 6, { gas: true, steer: 0 });
const r = run(p, 2, { gas: true, steer: 1 });
assert(r.yawRateDeg > 0 && r.leanDeg > 5 && r.leanDeg <= 43, `lean ${r.leanDeg}`);
assert(p.state.heading > 5, `heading turned ${p.state.heading}`);
// 登り坂（北へ進むと高くなる）では平地より遅い
const slope = (x, z) => ({ y: -z * 0.1, onRoad: true, surface: 'road' });
const up = fresh(), fl = fresh();
run(up, 5, { gas: true, steer: 0 }, { ground: slope });
run(fl, 5, { gas: true, steer: 0 });
assert(up.state.speed < fl.state.speed - 1, `grade ${up.state.speed} vs ${fl.state.speed}`);
assert(up.state.y > 3, `climbed ${up.state.y}`);
// 路肩外・濡れ路面は加速が鈍る（摩擦上限）
const off = fresh();
run(off, 5, { gas: true, steer: 0 }, { ground: () => ({ y: 0, onRoad: false, surface: 'offroad' }) });
assert(off.state.speed < fl.state.speed, 'offroad slower');
const wet = fresh();
run(wet, 3, { gas: true, steer: 0 }, { ground: flat, frictionScale: 0.6 });
const dry3 = fresh(); run(dry3, 3, { gas: true, steer: 0 });
assert(wet.state.speed <= dry3.state.speed + 0.01, 'wet not faster');
// エンジンブレーキ
p = fresh(); run(p, 8, { gas: true, steer: 0 });
const cruise = p.state.speed;
run(p, 2, { steer: 0 });
assert(p.state.speed < cruise - 2 && p.state.speed > 5, `engine brake ${cruise} -> ${p.state.speed}`);
// スロットル応答
p = fresh(); p.update(1 / 60, { gas: true, steer: 0 }, { ground: flat });
assert(p.state.gasLevel > 0 && p.state.gasLevel < 0.5, `throttle ramp ${p.state.gasLevel}`);
run(p, 1, { gas: true, steer: 0 });
assert(p.state.gasLevel > 0.95, 'throttle full');
// サスペンション: ブレーキでフロント、加速でリア
p = fresh(); run(p, 8, { gas: true, steer: 0 });
let r2 = run(p, 0.7, { brake: true, steer: 0 });
assert(r2.suspFront > r2.suspRear + 0.015, `dive F${r2.suspFront} R${r2.suspRear}`);
p = fresh(); r2 = run(p, 0.7, { gas: true, steer: 0 });
assert(r2.suspRear > r2.suspFront + 0.008, `squat F${r2.suspFront} R${r2.suspRear}`);
// 段差落下: 滞空して放物線で落ち、着地イベントが出る
{
  const drop = (x, z) => ({ y: z < -20 ? -3 : 0, onRoad: true, surface: 'road' });
  const d = fresh(); d.state.vz = -15; d.state.speed = 15;
  let airborne = false, landing = null, minVy = 0;
  for (let i = 0; i < 300; i++) {
    const rr = d.update(1 / 60, { gas: true, steer: 0 }, { ground: drop });
    if (rr.airborne) airborne = true;
    if (rr.landing) landing = rr.landing;
    minVy = Math.min(minVy, d.state.vy);
  }
  assert(airborne, 'airborne over drop');
  assert(landing && landing.impactSpeed > 2, `landing ${JSON.stringify(landing)}`);
  assert(Math.abs(d.state.y + 3) < 0.05, `landed y ${d.state.y}`);
}
// 坂の頂点で飛び出す（上り→平坦の急変）
{
  const crest = (x, z) => ({ y: z > -30 ? -z * 0.18 : 5.4, onRoad: true, surface: 'road' });
  const c = fresh(); c.state.vz = -20; c.state.speed = 20;
  let airborne = false;
  for (let i = 0; i < 240; i++) if (c.update(1 / 60, { gas: true, steer: 0 }, { ground: crest }).airborne) airborne = true;
  assert(airborne, 'airborne over crest');
}
// 路面より下へめり込まない（貫通補正）
{
  const bumpy = (x, z) => ({ y: Math.sin(z * 0.8) * 0.3, onRoad: true, surface: 'road' });
  const b = fresh(); b.state.vz = -12; b.state.speed = 12;
  for (let i = 0; i < 300; i++) {
    b.update(1 / 60, { gas: true, steer: 0 }, { ground: bumpy });
    assert(b.state.displayY >= bumpy(b.state.x, b.state.z).y - 0.35, 'no sink');
  }
}
// リセット
p = fresh(); run(p, 3, { gas: true, steer: 1 });
p.reset(10, 20, 5, 90);
assert(p.state.x === 10 && p.state.z === 20 && p.state.y === 5 && p.state.speed === 0 && p.state.heading === 90);
// 旧物理も切り離し用に動く
{
  const lp = createLegacyPhysics();
  let rr; for (let i = 0; i < 300; i++) rr = lp.update(1 / 60, { gas: true, steer: 0 }, { onRoad: true, grade: 0 });
  assert(lp.state.speed > 10 && rr.leanDeg !== undefined, 'legacy works');
}
console.log('physics.test PASS');
