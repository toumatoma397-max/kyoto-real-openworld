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
