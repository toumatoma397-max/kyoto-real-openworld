import { createPhysics } from '../src/physics.js';
import assert from 'node:assert';
const run = (p, sec, input, env) => { let r; for (let t = 0; t < sec; t += 1 / 60) r = p.update(1 / 60, input, env); return r; };
// 加速して最高速付近（約160km/h以下）で頭打ち
let p = createPhysics(); run(p, 30, { gas: true, steer: 0 }, { onRoad: true, grade: 0 });
assert(p.state.speed > 38 && p.state.speed <= 44, `top ${p.state.speed}`);
// ブレーキで止まり、押し続けるとバック
run(p, 10, { brake: true, steer: 0 }, { onRoad: true, grade: 0 });
assert(p.state.speed < 0 && p.state.speed >= -4, `reverse ${p.state.speed}`);
// 左旋回でリーン左（正）・ヨー左（正）、上限42°
p = createPhysics(); run(p, 6, { gas: true, steer: 0 }, { onRoad: true, grade: 0 });
const r = run(p, 2, { gas: true, steer: 1 }, { onRoad: true, grade: 0 });
assert(r.yawRateDeg > 0 && r.leanDeg > 5 && r.leanDeg <= 42.1, `lean ${r.leanDeg}`);
// 登り坂では平地より遅い／下りで転がる
const up = createPhysics(), flat = createPhysics();
run(up, 5, { gas: true, steer: 0 }, { onRoad: true, grade: 0.1 });
run(flat, 5, { gas: true, steer: 0 }, { onRoad: true, grade: 0 });
assert(up.state.speed < flat.state.speed - 1, `grade ${up.state.speed} vs ${flat.state.speed}`);
// 路肩外は抵抗が大きい
const off = createPhysics(); run(off, 5, { gas: true, steer: 0 }, { onRoad: false, grade: 0 });
assert(off.state.speed < flat.state.speed, 'offroad slower');
console.log('physics.test PASS');
// --- バイクリアル化 ---
// エンジンブレーキ: アクセルオフでしっかり減速するが、急には止まらない
p = createPhysics(); run(p, 8, { gas: true, steer: 0 }, { onRoad: true, grade: 0 });
const cruise = p.state.speed;
run(p, 2, { steer: 0 }, { onRoad: true, grade: 0 });
assert(p.state.speed < cruise - 2 && p.state.speed > 5, `engine brake ${cruise} -> ${p.state.speed}`);
// スロットル応答: 開けた瞬間は全開にならず、すぐ追いつく
p = createPhysics(); p.update(1 / 60, { gas: true, steer: 0 }, { onRoad: true, grade: 0 });
assert(p.state.gasLevel > 0 && p.state.gasLevel < 0.5, `throttle ramp ${p.state.gasLevel}`);
run(p, 1, { gas: true, steer: 0 }, { onRoad: true, grade: 0 });
assert(p.state.gasLevel > 0.95, 'throttle full');
// サスペンション: ブレーキでフロントが沈み、加速でリアが沈む
p = createPhysics(); run(p, 8, { gas: true, steer: 0 }, { onRoad: true, grade: 0 });
let r2 = run(p, 0.7, { brake: true, steer: 0 }, { onRoad: true, grade: 0 });
assert(r2.suspFront > r2.suspRear + 0.02 && r2.pitchDynDeg < -1, `dive F${r2.suspFront} R${r2.suspRear}`);
p = createPhysics(); r2 = run(p, 0.7, { gas: true, steer: 0 }, { onRoad: true, grade: 0 });
assert(r2.suspRear > r2.suspFront + 0.01 && r2.pitchDynDeg > 0.5, `squat F${r2.suspFront} R${r2.suspRear}`);
// 凹凸で前後とも沈み込みが増える
const smooth = createPhysics(), roughP = createPhysics();
run(smooth, 3, { gas: true, steer: 0 }, { onRoad: true, grade: 0, rough: 0 });
run(roughP, 3, { gas: true, steer: 0 }, { onRoad: true, grade: 0, rough: 0.05 });
assert(roughP.state.suspF > smooth.state.suspF + 0.005, 'rough road suspension');
// 発進スリップ: 低速フル加速で出て、速度が上がると消える
p = createPhysics(); r2 = run(p, 0.5, { gas: true, steer: 0 }, { onRoad: true, grade: 0 });
assert(r2.slip > 0.05, `launch slip ${r2.slip}`);
r2 = run(p, 6, { gas: true, steer: 0 }, { onRoad: true, grade: 0 });
assert(r2.slip < 0.02, `slip gone ${r2.slip}`);
// リーン中は加速が鈍る（縦グリップ低下）
const straight = createPhysics(), leaned = createPhysics();
run(straight, 6, { gas: true, steer: 0 }, { onRoad: true, grade: 0 });
run(leaned, 6, { gas: true, steer: 0 }, { onRoad: true, grade: 0 });
run(leaned, 2, { gas: true, steer: 1 }, { onRoad: true, grade: 0 });
run(straight, 2, { gas: true, steer: 0 }, { onRoad: true, grade: 0 });
assert(Math.abs(leaned.state.lean) > 0.4 && leaned.state.speed < straight.state.speed, 'lean grip');
// GTA風の動き: 倒し込みでリーン変化率が立ち、深いリーン+加速でリアが滑り出し、
// 低速急加速でウィリー、低速急ブレーキでストッピー（いずれも見た目のみ）
{
  const p = createPhysics(); p.state.speed = 16.7;
  let maxRate = 0, drift = 0;
  for (let i = 0; i < 180; i++) {
    const r = p.update(1 / 60, { gas: true, steer: i > 10 ? 1 : 0 }, { onRoad: true });
    maxRate = Math.max(maxRate, r.leanRateDeg); drift = r.driftDeg;
  }
  assert.ok(maxRate > 60, `leanRate ${maxRate}`);
  assert.ok(drift > 3, `drift into turn ${drift}`);
  const w = createPhysics(); let wheelie = 0;
  for (let i = 0; i < 240; i++) wheelie = Math.max(wheelie, w.update(1 / 60, { gas: true, steer: 0 }, { onRoad: true }).wheelieDeg);
  assert.ok(wheelie > 3 && wheelie < 12, `wheelie ${wheelie}`);
  const st = createPhysics(); st.state.speed = 10; let stoppie = 0;
  for (let i = 0; i < 120; i++) stoppie = Math.min(stoppie, st.update(1 / 60, { brake: true, steer: 0 }, { onRoad: true }).wheelieDeg);
  assert.ok(stoppie < -2, `stoppie ${stoppie}`);
}

console.log('physics bike-realism PASS');
