// carphys2: サスペンション2次応答・漸進スリップ・ステア遅れの確認
// （Roads of the World の車の挙動を参考観察し、自前調整したもの）
import { createCarPhysics } from '../src/car-physics.js';
import assert from 'node:assert';

const flat = () => ({ y: 0, onRoad: true, surface: 'road' });
const run = (car, sec, input, env = { ground: flat }) => {
  for (let i = 0; i < Math.round(sec * 60); i++) car.update(1 / 60, input, env);
};

// ピッチは即時比例でなく遅れて沈む（ブレーキ0.25秒では半分未満、
// 1秒でほぼ定常）。旧方式は0.25秒で既に定常の約87%だった。
{
  const c = createCarPhysics('gtr-ciasny'); c.reset(0, 0, 0, 0);
  c.state.speed = 27.778;
  run(c, 0.25, { brake: true, steer: 0 });
  const early = c.state.pitchOffsetDeg;
  run(c, 0.75, { brake: true, steer: 0 });
  const settled = c.state.pitchOffsetDeg;
  assert(settled > 1.8 && settled < 2.6, `nose dive ${settled}`);
  assert(early < settled * 0.6, `pitch lag ${early} vs ${settled}`);
  // 沈み込み（heave）も出る
  assert(c.state.heaveM < -0.015 && c.state.heaveM > -0.04, `heave ${c.state.heaveM}`);
  // 解放後は行き過ぎが小さい（オーバーシュート少なめ）
  let mn = 0;
  for (let i = 0; i < 120; i++) {
    c.update(1 / 60, { gas: false, steer: 0 }, { ground: flat });
    mn = Math.min(mn, c.state.pitchOffsetDeg);
  }
  assert(mn > -0.5, `release overshoot ${mn}`);
}
// 車種差: 柔らかいMustangは硬いP1よりロール/ピッチが大きくゆっくり
{
  const corner = (id) => {
    const d = createCarPhysics(id); d.reset(0, 0, 0, 0); d.state.speed = 20;
    run(d, 0.25, { gas: false, steer: 1 });
    const earlyRoll = Math.abs(d.state.rollOffsetDeg);
    run(d, 1.75, { gas: false, steer: 1 });
    return { earlyRoll, roll: Math.abs(d.state.rollOffsetDeg), slip: Math.abs(d.state.slipAngleDeg) };
  };
  const m = corner('mustang'), p = corner('mclarenp1');
  assert(m.roll > p.roll, `mustang rolls more ${m.roll} vs ${p.roll}`);
  assert(m.slip > p.slip, `FR slips more ${m.slip} vs ${p.slip}`);
  // スリップは漸進: 0.25秒では最終の半分未満
  const d = createCarPhysics('gtr-ciasny'); d.reset(0, 0, 0, 0); d.state.speed = 20;
  run(d, 0.25, { gas: false, steer: 1 });
  const earlySlip = Math.abs(d.state.slipAngleDeg);
  run(d, 1.75, { gas: false, steer: 1 });
  assert(earlySlip < Math.abs(d.state.slipAngleDeg) * 0.5,
    `progressive slip ${earlySlip} -> ${d.state.slipAngleDeg}`);
  // カウンター＋中立で立て直る
  run(d, 0.5, { gas: false, steer: -1 });
  run(d, 3, { gas: false, steer: 0 });
  assert(Math.abs(d.state.slipAngleDeg) < 1, `recovered ${d.state.slipAngleDeg}`);
}
// ステアに遅れがある（入力直後に舵角が跳ねない）が、十分切れる
{
  const c = createCarPhysics('gtr-ciasny'); c.reset(0, 0, 0, 0);
  c.state.speed = 20;
  c.update(1 / 60, { gas: false, steer: 1 }, { ground: flat });
  assert(Math.abs(c.state.steerDeg) < 1, `steer lag ${c.state.steerDeg}`);
  run(c, 1, { gas: false, steer: 1 });
  assert(c.state.steerDeg > 8, `steer builds ${c.state.steerDeg}`);
}
// 性能値は従来どおり（0-100・制動・最高速を崩していない）
{
  const t100 = (id) => {
    const c = createCarPhysics(id); c.reset(0, 0, 0, 0);
    let t = 0;
    while (c.state.speed < 27.778 && t < 30) { c.update(1 / 60, { gas: true, steer: 0 }, { ground: flat }); t += 1 / 60; }
    return t;
  };
  assert(Math.abs(t100('gtr-ciasny') - 3.22) < 0.15, 'GT-R 0-100');
  assert(Math.abs(t100('mustang') - 7.28) < 0.2, 'Mustang 0-100');
  assert(Math.abs(t100('mclarenp1') - 2.83) < 0.15, 'P1 0-100');
  const c = createCarPhysics('gtr-ciasny'); c.reset(0, 0, 0, 0);
  c.state.speed = 27.778;
  let dist = 0;
  while (c.state.speed > 0.1) {
    const v = c.state.speed;
    c.update(1 / 60, { brake: true, steer: 0 }, { ground: flat });
    dist += Math.max(0, (v + c.state.speed) / 2) / 60;
  }
  assert(dist > 37 && dist < 43, `brake dist ${dist}`);
}
// dt一致（30/60/120fpsで姿勢含め一致）
{
  const traj = (dt) => {
    const c = createCarPhysics('mustang'); c.reset(0, 0, 0, 0);
    for (let i = 0; i < Math.round(5 / dt); i++) c.update(dt, { gas: true, steer: 0.5 }, { ground: flat });
    return [c.state.x, c.state.z, c.state.speed, c.state.heading,
      c.state.pitchOffsetDeg, c.state.rollOffsetDeg, c.state.heaveM];
  };
  const a = traj(1 / 30), b = traj(1 / 60), e = traj(1 / 120);
  a.forEach((v, i) => {
    assert(Math.abs(v - b[i]) < 0.05, `dt 30/60 ${i} ${v} vs ${b[i]}`);
    assert(Math.abs(v - e[i]) < 0.05, `dt 30/120 ${i} ${v} vs ${e[i]}`);
  });
}
console.log('carphys2.test.mjs OK');
