// GT-R運転物理＋バイク⇔GT-R乗り換え状態機械の確認
import { createCarPhysics, createRideSwitch, maxSteerDeg, CAR } from '../src/car.js';
import assert from 'node:assert';

const flat = () => ({ y: 0, onRoad: true, surface: 'road' });
const run = (car, sec, input, env = { ground: flat }) => {
  const steps = Math.round(sec * 60);
  for (let i = 0; i < steps; i++) car.update(1 / 60, input, env);
};

// 加速: GT-Rらしい発進（0-100約3.2秒）、最高速58m/s（約209km/h）で頭打ち
{
  const car = createCarPhysics(); car.reset(0, 0, 0, 0);
  run(car, 1, { gas: true, steer: 0 });
  assert(car.state.speed > 3 && car.state.speed < 9, `1s speed ${car.state.speed}`);
  run(car, 30, { gas: true, steer: 0 });
  assert.equal(CAR.topSpeed, 58, 'GT-R top speed cap');
  assert(car.state.speed <= CAR.topSpeed && car.state.speed > 57, `top ${car.state.speed}`);
  assert(car.state.z < -500, `moved north ${car.state.z}`); // heading0 = 北(-Z)
  assert(car.state.spinDeg < -360, 'wheels spin forward');
}
// ブレーキで停止し、押し続けると後退する
{
  const car = createCarPhysics(); car.reset(0, 0, 0, 0);
  run(car, 3, { gas: true, steer: 0 });
  const v0 = car.state.speed;
  run(car, 4, { brake: true, steer: 0 });
  assert(car.state.speed < 0, `reverse after brake ${car.state.speed} (was ${v0})`);
  run(car, 6, { brake: true, steer: 0 });
  assert(car.state.speed >= -CAR.reverseTop, `reverse cap ${car.state.speed}`);
}
// 操舵: 左入力で左へ曲がり、舵角は速度で小さくなる。ロールなし
{
  assert(maxSteerDeg(0) > 30 && maxSteerDeg(30) < 10, 'steer shrinks with speed');
  const car = createCarPhysics(); car.reset(0, 0, 0, 0);
  run(car, 2, { gas: true, steer: 1 });
  assert(car.state.steerDeg > 5, `steer ${car.state.steerDeg}`);
  assert(car.state.heading > 3, `turned left ${car.state.heading}`);
  assert.equal(car.state.rollDeg, 0, 'no roll on flat');
  const carR = createCarPhysics(); carR.reset(0, 0, 0, 0);
  run(carR, 2, { gas: true, steer: -1 });
  assert(carR.state.heading < -3, `turned right ${carR.state.heading}`);
}
// 後退時は逆に曲がる
{
  const car = createCarPhysics(); car.reset(0, 0, 0, 0);
  run(car, 3, { brake: true, steer: 1 });
  assert(car.state.speed < 0 && car.state.heading < 0, `reverse steer ${car.state.heading}`);
}
// 坂・橋面: ground追従で高さとピッチが付く（落下しない）
{
  const slope = (x, z) => ({ y: -z * 0.08, onRoad: true, surface: 'road' }); // 北へ登り
  const car = createCarPhysics(); car.reset(0, 0, 0, 0);
  run(car, 4, { gas: true, steer: 0 }, { ground: slope });
  assert(car.state.y > 1, `climbed y=${car.state.y}`);
  assert(car.state.pitchDeg > 3 && car.state.pitchDeg < 6, `pitch ${car.state.pitchDeg}`);
  const bridge = (x, z) => ({ y: 6, onRoad: true, surface: 'road', bridge: true });
  const carB = createCarPhysics(); carB.reset(0, 0, 6, 0);
  run(carB, 3, { gas: true, steer: 0 }, { ground: bridge });
  // 接地の接触マージン2cm分だけ浮く（grounding.js contactMargin）
  assert(Math.abs(carB.state.y - 6) < 0.05, `bridge y=${carB.state.y}`);
}
// 衝突インパクトで減速する
{
  const car = createCarPhysics(); car.reset(0, 0, 0, 0);
  run(car, 3, { gas: true, steer: 0 });
  const v0 = car.state.speed;
  car.impact(0.12);
  assert(car.state.speed < v0 * 0.2, 'impact slows');
}
// 乗り換え状態機械: 近接判定・乗降・繰り返し・走行中は降りられない
{
  const ride = createRideSwitch(
    { x: 0, z: 8, y: 0, heading: 0 },
    { x: 18, z: -6, y: 0, heading: 0 });
  assert(!ride.nearCar(0, 8), 'far: no button');
  assert(ride.nearCar(15, -4), 'near: button');
  assert.equal(ride.alight({ x: 18, z: -6, y: 0, heading: 0 }, 0), null, 'alight while bike mode');
  const carPose = ride.board({ x: 15, z: -4, y: 0, heading: 10 });
  assert.deepEqual(carPose, { x: 18, z: -6, y: 0, heading: 0 });
  assert.equal(ride.state.mode, 'car');
  assert.equal(ride.board({ x: 0, z: 0, y: 0, heading: 0 }), null, 'double board');
  assert.equal(ride.alight({ x: 30, z: -40, y: 1, heading: 45 }, 5), null, 'moving: cannot alight');
  const bikePose = ride.alight({ x: 30, z: -40, y: 1, heading: 45 }, 0);
  assert.deepEqual(bikePose, { x: 15, z: -4, y: 0, heading: 10 }, 'back to parked bike');
  assert.equal(ride.state.mode, 'bike');
  // 車は降りた場所に残り、そこへ近づけば再度乗れる
  assert(!ride.nearCar(15, -4), 'car moved away');
  assert(ride.nearCar(28, -38), 'near parked car again');
  const carPose2 = ride.board({ x: 28, z: -38, y: 1, heading: -20 });
  assert.deepEqual(carPose2, { x: 30, z: -40, y: 1, heading: 45 }, 'car pose preserved');
  const bikePose2 = ride.alight({ x: 31, z: -41, y: 1, heading: 50 }, 0.5);
  assert.deepEqual(bikePose2, { x: 28, z: -38, y: 1, heading: -20 }, 'bike pose updated');
}
// 性能: 0-100・制動・dt一致・ドリフト回復（car-physics.js）
{
  const t100 = (env) => {
    const c = createCarPhysics(); c.reset(0, 0, 0, 0);
    let t = 0;
    while (c.state.speed < 27.778 && t < 30) { c.update(1 / 60, { gas: true, steer: 0 }, env); t += 1 / 60; }
    return t;
  };
  const dry = t100({ ground: flat, frictionScale: 1 });
  assert(dry > 2.8 && dry < 3.8, `0-100 dry ${dry}`);
  assert(t100({ ground: flat, frictionScale: 0.75 }) > dry, 'rain slower');
  assert(t100({ ground: flat, frictionScale: 0.55 }) > 5, 'snow much slower');
  // 100-0制動距離（乾燥35〜45m）
  const c = createCarPhysics(); c.reset(0, 0, 0, 0); c.state.speed = 27.778;
  let dist = 0;
  while (c.state.speed > 0.1) {
    const v = c.state.speed;
    c.update(1 / 60, { brake: true, steer: 0 }, { ground: flat, frictionScale: 1 });
    dist += Math.max(0, (v + c.state.speed) / 2) / 60;
  }
  assert(dist > 35 && dist < 45, `brake dist ${dist}`);
  // dt一致: 30/60/120fpsで同じ軌跡
  const traj = (dt) => {
    const cc = createCarPhysics(); cc.reset(0, 0, 0, 0);
    for (let i = 0; i < Math.round(5 / dt); i++) cc.update(dt, { gas: true, steer: 0.5 }, { ground: flat });
    return [cc.state.x, cc.state.z, cc.state.speed, cc.state.heading];
  };
  const a = traj(1 / 30), b = traj(1 / 120);
  a.forEach((v, i) => assert(Math.abs(v - b[i]) < 0.05, `dt一致 ${i} ${v} vs ${b[i]}`));
  // ドリフト: 高速フルステアで滑り、カウンター＋中立で立て直る（スピンしっぱなしにならない）
  const d = createCarPhysics(); d.reset(0, 0, 0, 0); d.state.speed = 25;
  run(d, 2, { gas: true, steer: 1 });
  assert(Math.abs(d.state.slipAngleDeg) > 5, `drift slip ${d.state.slipAngleDeg}`);
  run(d, 0.5, { gas: false, steer: -1 });
  run(d, 3, { gas: false, steer: 0 });
  assert(Math.abs(d.state.slipAngleDeg) < 1, `recovered slip ${d.state.slipAngleDeg}`);
  assert(Math.abs(d.state.yawRate) < 0.05, `recovered yaw ${d.state.yawRate}`);
}
console.log('car.test.mjs OK');
