// GT-R運転物理＋バイク⇔GT-R乗り換え状態機械の確認
import { createCarPhysics, createRideSwitch, maxSteerDeg, CAR } from '../src/car.js';
import assert from 'node:assert';

const flat = () => ({ y: 0, onRoad: true, surface: 'road' });
const run = (car, sec, input, env = { ground: flat }) => {
  const steps = Math.round(sec * 60);
  for (let i = 0; i < steps; i++) car.update(1 / 60, input, env);
};

// 加速: バイクより重く、最高速で頭打ち
{
  const car = createCarPhysics(); car.reset(0, 0, 0, 0);
  run(car, 1, { gas: true, steer: 0 });
  assert(car.state.speed > 3 && car.state.speed < 7, `1s speed ${car.state.speed}`);
  run(car, 30, { gas: true, steer: 0 });
  assert(car.state.speed <= CAR.topSpeed && car.state.speed > 40, `top ${car.state.speed}`);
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
  assert(Math.abs(carB.state.y - 6) < 0.01, `bridge y=${carB.state.y}`);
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
console.log('car.test.mjs OK');
