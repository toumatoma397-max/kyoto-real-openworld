import assert from 'node:assert';
import { createSpeedFx, fovForKmh, camDistForKmh, camHeightForKmh, lookAheadForKmh, fogEndForKmh, vignetteForKmh, audioParams, rpmNorm, streakForKmh, steerVisualDeg, counterSteerDeg, gearForKmh } from '../src/speedfx.js';

// FOV初期案: 低速65 / 60kmh70 / 100kmh78 / 140kmh85
assert.equal(fovForKmh(0), 65);
assert.equal(fovForKmh(60), 70);
assert.equal(fovForKmh(100), 78);
assert.equal(fovForKmh(140), 85);
assert.ok(fovForKmh(30) > 65 && fovForKmh(30) < 70);
assert.ok(camDistForKmh(150) > camDistForKmh(0), '高速ほどカメラ後方');
// 総合調整: 停車距離は迫力強化値のまま、高速の後退だけ緩める（バイクが小さくなりすぎない）
for (const [kmh, dist, height] of [[0, 5.76, 1.935], [60, 6.50, 2.115], [100, 7.20, 2.34], [150, 8.20, 2.61]]) {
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
assert.equal(streakForKmh(75), 0);
assert.ok(streakForKmh(120) > 0.2 && streakForKmh(150) <= 1);
assert.ok(streakForKmh(90) > 0, '常用域の上端から弱く出る');
assert.ok(steerVisualDeg(1, 2) > 12, '低速は大きく切れる');
assert.ok(Math.abs(steerVisualDeg(1, 40)) < 2, '高速はほぼ真っ直ぐ');
assert.equal(steerVisualDeg(-1, 2), -steerVisualDeg(1, 2));
// カウンターステア: 60km/hで左へ倒し込む瞬間は前輪が右（逆）へ切れ、
// リーンが落ち着く（変化率0）と旋回方向の小さい角に戻る。低速では効かない
assert.ok(counterSteerDeg(1, 16.7, 120) < -4, `counter ${counterSteerDeg(1, 16.7, 120)}`);
assert.ok(counterSteerDeg(1, 16.7, 0) > 0 && counterSteerDeg(1, 16.7, 0) < 5, 'steady small into-turn');
assert.ok(counterSteerDeg(-1, 16.7, -120) > 4, 'right turn mirrored');
assert.equal(counterSteerDeg(1, 3, 120), steerVisualDeg(1, 3));
assert.equal(gearForKmh(0), 0); assert.equal(gearForKmh(50), 1); assert.equal(gearForKmh(150), 4);
// 変速で回転数が落ちすぎない（旧実装は100km/hで一番眠かった）
assert.ok(rpmNorm(100, true) > 0.6, `100km/h rpm ${rpmNorm(100, true)}`);
assert.ok(rpmNorm(60, true) - rpmNorm(61, true) < 0.25, '変速の落ち幅');
assert.ok(rpmNorm(140, true) > rpmNorm(100, true) && rpmNorm(140, true) < 0.95, '超高速でも頭打ちしない');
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

// 総合調整の回帰: 注視点・フォグ・ビネット・音・重ねがけ上限・加速ラグ
assert.equal(fogEndForKmh(30), 6500, '低速ではフォグ通常（遠景の山並みまで）');
assert.ok(fogEndForKmh(100) < 5800 && fogEndForKmh(150) >= 5000);
assert.ok(lookAheadForKmh(100) > lookAheadForKmh(30));
assert.equal(vignetteForKmh(60), 0); assert.ok(vignetteForKmh(140) <= 0.22);
{
  const a60 = audioParams(60, true), a100 = audioParams(100, true), a30 = audioParams(30, true);
  assert.ok(a60.windGain > 0.015, `60km/hで風切りが聞こえる ${a60.windGain}`);
  assert.ok(a100.windGain > a60.windGain && a100.hz > a60.hz && a60.hz > a30.hz);
  assert.ok(audioParams(100, false).engGain < a100.engGain, 'アクセルオフで静か');
}
{
  // 超高速でもブラー+ビネット+ラインが同時に最大にならない
  const fx = createSpeedFx(); let r;
  for (let i = 0; i < 600; i++) r = fx.update(1 / 60, { speed: 140 / 3.6, accel: 0, heading: 0 });
  assert.ok(r.blur > 0.7 && r.vignette < 0.16 && r.streak < 0.65, `重ねがけ blur${r.blur} vig${r.vignette} streak${r.streak}`);
  assert.ok(r.fogEnd > 5000 && r.fogEnd < 5600);
  // 加速でカメラが置いていかれ、ブレーキで寄る
  const fx2 = createSpeedFx();
  for (let i = 0; i < 300; i++) r = fx2.update(1 / 60, { speed: 60 / 3.6, accel: 0, heading: 0 });
  const d0 = r.dist, f0 = r.fov;
  for (let i = 0; i < 30; i++) r = fx2.update(1 / 60, { speed: 60 / 3.6, accel: 8, heading: 0 });
  assert.ok(r.dist > d0 + 0.1 && r.fov > f0 + 1.0, `加速ラグ+キック dist${d0}->${r.dist} fov${f0}->${r.fov}`);
  for (let i = 0; i < 60; i++) r = fx2.update(1 / 60, { speed: 60 / 3.6, accel: -10, heading: 0 });
  assert.ok(r.dist < d0 && r.fov < f0 - 0.5, 'ブレーキで寄って閉じる');
}
console.log('speedtune test PASS');
