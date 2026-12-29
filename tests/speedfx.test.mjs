import assert from 'node:assert';
import { createSpeedFx, fovForKmh, camDistForKmh, camHeightForKmh, rpmNorm, streakForKmh, steerVisualDeg, gearForKmh } from '../src/speedfx.js';

// FOV初期案: 低速65 / 60kmh70 / 100kmh78 / 140kmh85
assert.equal(fovForKmh(0), 65);
assert.equal(fovForKmh(60), 70);
assert.equal(fovForKmh(100), 78);
assert.equal(fovForKmh(140), 85);
assert.ok(fovForKmh(30) > 65 && fovForKmh(30) < 70);
assert.ok(camDistForKmh(150) > camDistForKmh(0), '高速ほどカメラ後方');
// 迫力強化: 従来値（距離6.4/7.6/8.8/10.2m、高さ2.15/2.35/2.6/2.9m）から全域10%減
for (const [kmh, dist, height] of [[0, 5.76, 1.935], [60, 6.84, 2.115], [100, 7.92, 2.34], [150, 9.18, 2.61]]) {
  assert.ok(Math.abs(camDistForKmh(kmh) - dist) < 1e-9, `${kmh}km/h dist ${camDistForKmh(kmh)}`);
  assert.ok(Math.abs(camHeightForKmh(kmh) - height) < 1e-9, `${kmh}km/h height ${camHeightForKmh(kmh)}`);
}

// 30/60/100km/hで定常まで回して比較
for (const kmh of [30, 60, 100]) {
  const fx = createSpeedFx();
  let r;
  for (let i = 0; i < 600; i++) r = fx.update(1 / 60, { speed: kmh / 3.6, accel: 0, leanDeg: 0, heading: 0 });
  console.log(`${kmh}km/h: FOV ${r.fov.toFixed(1)} dist ${r.dist.toFixed(1)}m height ${r.height.toFixed(2)}m lookAhead ${r.lookAhead.toFixed(1)}m vignette ${r.vignette.toFixed(2)}`);
  assert.ok(Math.abs(r.fov - fovForKmh(kmh)) < 0.6);
}
// 急加速でFOVが開き、急減速で閉じる
{
  const fx = createSpeedFx();
  let r;
  for (let i = 0; i < 300; i++) r = fx.update(1 / 60, { speed: 60 / 3.6, accel: 0, heading: 0 });
  const base = r.fov;
  for (let i = 0; i < 60; i++) r = fx.update(1 / 60, { speed: 60 / 3.6, accel: 8, heading: 0 });
  assert.ok(r.fov > base + 0.8, `加速キック ${base} -> ${r.fov}`);
  for (let i = 0; i < 120; i++) r = fx.update(1 / 60, { speed: 60 / 3.6, accel: -10, heading: 0 });
  assert.ok(r.fov < base - 0.5, `減速で閉じる ${base} -> ${r.fov}`);
}
// カメラ向きは遅れて追う（即座に一致しない・最終的には一致）
{
  const fx = createSpeedFx();
  fx.update(1 / 60, { speed: 25, heading: 0 });
  let r = fx.update(1 / 60, { speed: 25, heading: 90 });
  assert.ok(Math.abs(r.camHeading) < 20, '追従遅れ');
  for (let i = 0; i < 600; i++) r = fx.update(1 / 60, { speed: 25, heading: 90 });
  assert.ok(Math.abs(r.camHeading - 90) < 0.5);
  // 角度の巻き戻し（359->1）で逆回りしない
  const fx2 = createSpeedFx();
  fx2.update(1 / 60, { speed: 10, heading: 359 });
  for (let i = 0; i < 600; i++) r = fx2.update(1 / 60, { speed: 10, heading: 1 });
  assert.ok(Math.abs(((r.camHeading - 1 + 540) % 360) - 180) < 0.5);
}
// ロールはリーンの35%・上限15度、振動は小さい
{
  const fx = createSpeedFx();
  let maxShake = 0, r;
  for (let i = 0; i < 600; i++) { r = fx.update(1 / 60, { speed: 40, leanDeg: 42, heading: 0 }); maxShake = Math.max(maxShake, Math.abs(r.shakeY)); }
  assert.ok(Math.abs(r.rollDeg - 14.7) < 0.01);
  assert.ok(maxShake <= 0.03, `振動 ${maxShake}`);
}
// 回転数: 速度で上がり、アクセルで跳ね、オフで落ちる
assert.ok(rpmNorm(90, true) > rpmNorm(30, true));
assert.ok(rpmNorm(60, true) > rpmNorm(60, false));
assert.ok(rpmNorm(0, false) < 0.25);
// 追加強化: 周辺の流れは85km/h超だけ、前輪操舵は低速で大きく高速で小さい
assert.equal(streakForKmh(85), 0);
assert.ok(streakForKmh(120) > 0.2 && streakForKmh(150) <= 1);
assert.ok(steerVisualDeg(1, 2) > 12, '低速は大きく切れる');
assert.ok(Math.abs(steerVisualDeg(1, 40)) < 2, '高速はほぼ真っ直ぐ');
assert.equal(steerVisualDeg(-1, 2), -steerVisualDeg(1, 2));
assert.equal(gearForKmh(0), 0); assert.equal(gearForKmh(50), 1); assert.equal(gearForKmh(150), 4);
// コーナーでカメラが外側へ膨らみ、加速で車体が沈む（上限つき）
{
  const fx = createSpeedFx();
  let r;
  for (let i = 0; i < 600; i++) r = fx.update(1 / 60, { speed: 25, accel: 8, leanDeg: 35, heading: 0 });
  assert.ok(r.sideOffset > 0.4 && r.sideOffset <= 0.85, `side ${r.sideOffset}`);
  assert.ok(r.squatY < -0.01 && r.squatY >= -0.025, `squat ${r.squatY}`);
  assert.ok(r.streak > 0, '90km/hで流れが出る');
  const fx2 = createSpeedFx();
  for (let i = 0; i < 600; i++) r = fx2.update(1 / 60, { speed: 8, accel: 0, leanDeg: 0, heading: 0 });
  assert.ok(Math.abs(r.sideOffset) < 0.01 && Math.abs(r.squatY) < 0.001 && r.streak === 0, '低速直進では何も出ない');
}
console.log('speedfx test PASS');
