// GT-R R35 vehicle dynamics（ChatGPT作成コードを統合時に調整）
// PlayCanvas-independent deterministic ES module.
// heading: 度、0=北(-Z)、左旋回で増加。steer入力: 左=+1、右=-1。
// 調整点: engineAccel 11.8→10.2（最高速キャップ引上げ後も0-100約3.2秒）、
// driveGripは駆動力のみに適用（坂・制動を弱めない）、rollDegの半角化を修正。
// 最高速は車種別実データ物理（vehsp1）で他車と同じ58m/s（約209km/h）
// キャップに統一し、空気抵抗もその速度域に合わせて換算した。
import { clamp, damp } from './util.js?v=util1';
import { CAR_GROUND, carGroundTarget, smoothGroundPose } from './grounding.js?v=carphys2';
import { deriveCarParams } from './vehicle-specs.js?v=carphys2';

const RAD = 180 / Math.PI;
const DEG = Math.PI / 180;

export const CAR = Object.freeze({
  wheelbase: 2.851,
  halfWidth: 0.95,
  circleOffsets: [-1.45, 0, 1.45],
  wheelRadius: 0.344,
  frontAxle: 1.483,
  rearAxle: 1.368,
  halfTrack: 0.786,
  mass: 1740,
  yawInertia: 2850,
  maxSteerDegLow: 32,
  maxSteerDegHigh: 5,
  steerRate: 3.8,
  steerReturnRate: 5.5,
  steerFadeSpeed: 0.16,
  engineAccel: 10.2,
  topSpeed: 58,
  reverseAccel: 2.8,
  reverseTop: 8,
  brakeDecel: 9.5,
  dragK: 0.000295, // 旧0.00045×(47/58)^2（209km/h域でも伸び切るよう換算）
  rolling: 0.12,
  latAccelMax: 9.0,
  gravity: 9.81,
  gasRiseRate: 1.8,
  gasFallRate: 8.0,
  brakeRiseRate: 7.0,
  brakeFallRate: 6.0,
  loadTransferAccel: 0.055,
  staticFrontLoad: 0.54,
  frontDriveMin: 0.03,
  frontDriveMax: 0.50,
  awdSlipGain: 0.035,
  slipBuildRate: 2.2,
  slipRecoverRate: 4.5,
  slipAngleLimit: 13,
  stabilityGain: 2.8,
  yawRateLimit: 1.8,
  boardRadius: 6,
  alightMaxSpeed: 1.5,
  maxSubstep: 1 / 120,
  maxSubsteps: 6,
  // carphys2: サスペンション（バネ・ダンパー）とステア2次応答。
  // 既定値はGT-R相当（vehicle-specs.js suspensionParams と同式）。
  suspPitchGain: 0.2125, suspRollGain: 0.3075,
  suspPitchOmega: 9.45, suspRollOmega: 8.525, suspZeta: 0.8675,
  suspHeaveGain: 0.00325,
  steerOmegaLow: 10, steerOmegaHigh: 6, steerOmegaScale: 1,
  steerMaxRateLow: 95, steerMaxRateHigh: 38, // 舵角速度上限[deg/s]
});

export function maxSteerDeg(speed, params = CAR) {
  const v = Math.abs(speed);
  return params.maxSteerDegHigh +
    (params.maxSteerDegLow - params.maxSteerDegHigh) /
    (1 + v * params.steerFadeSpeed);
}

// spec: 車種ID文字列（vehicle-specs.js）または deriveCarParams の戻り。
// 省略時はGT-R R35の既存挙動そのまま。setSpec で車種切替できる。
export function createCarPhysics(spec) {
  let P = { ...CAR, ...(typeof spec === 'string' ? deriveCarParams(spec) : spec || {}) };
  if (!spec) P = { ...CAR, tractionAccel: 11.5, drive: 'AWD' };
  const s = {
    x: 0, z: 0, y: 0, heading: 0, speed: 0, accel: 0,
    steerDeg: 0, spinDeg: 0, gasLevel: 0, brakeLevel: 0,
    onRoad: true, surface: 'road', grade: 0, pitchDeg: 0, rollDeg: 0,
    slipAngleDeg: 0, yawRate: 0,
    frontTorqueRatio: P.frontDriveMin,
    loadFrontRatio: P.staticFrontLoad,
    pitchOffsetDeg: 0, rollOffsetDeg: 0, heaveM: 0,
  };
  let lateralVelocity = 0;
  // サスペンション/ステアの2次系の速度状態（carphys2）
  let pitchVel = 0, rollVel = 0, heaveVel = 0, steerVel = 0;
  const spring = (x, v, target, omega, zeta, dt) => {
    const nv = v + (omega * omega * (target - x) - 2 * zeta * omega * v) * dt;
    return [x + nv * dt, nv];
  };
  let groundPose = null; // 平滑化済み接地姿勢 {y,pitchDeg,rollDeg}
  let lastSampleX = 0, lastSampleZ = 0;
  const forward = h => [-Math.sin(h * DEG), -Math.cos(h * DEG)];
  const right = h => [Math.cos(h * DEG), -Math.sin(h * DEG)];

  function reset(x, z, y, heading) {
    Object.assign(s, {
      x, z, y, heading, speed: 0, accel: 0, steerDeg: 0, spinDeg: 0,
      gasLevel: 0, brakeLevel: 0, onRoad: true, surface: 'road',
      grade: 0, pitchDeg: 0, rollDeg: 0, slipAngleDeg: 0, yawRate: 0,
      frontTorqueRatio: P.frontDriveMin,
      loadFrontRatio: P.staticFrontLoad,
      pitchOffsetDeg: 0, rollOffsetDeg: 0, heaveM: 0,
    });
    lateralVelocity = 0;
    pitchVel = 0; rollVel = 0; heaveVel = 0; steerVel = 0;
    groundPose = null;
  }

  function syncPosition(x, z, y) {
    s.x = x; s.z = z;
    if (y !== undefined) s.y = y;
  }

  function impact(factor) {
    const f = clamp(Number.isFinite(factor) ? factor : 0, 0, 1);
    s.speed *= f;
    lateralVelocity *= f;
    s.yawRate *= f;
    s.slipAngleDeg *= f;
    if (Math.abs(s.speed) < 0.3) s.speed = 0;
    if (f < 0.5) s.gasLevel = 0;
    // 衝突で車体が揺れる（carphys2）。強い衝突ほど大きく跳ねる
    pitchVel += (1 - f) * 6;
    heaveVel += (1 - f) * 0.25;
  }

  function update(dt, input = {}, env = {}) {
    const totalDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.05);
    const ground = env.ground || (() => ({ y: 0, onRoad: true, surface: 'road' }));
    const gripScale = clamp(env.frictionScale ?? 1, 0.35, 1);
    const steps = Math.min(P.maxSubsteps, Math.max(1, Math.ceil(totalDt / P.maxSubstep)));
    const hdt = totalDt / steps;

    // 接地サンプルは1フレーム1回（4輪+中心+バンパー4隅=9点）。
    // 旧方式はサブステップ毎に5点で、y=max(中心,前後輪平均) のため
    // ねじれ地形・凸面で車輪が沈んだ。姿勢面と持ち上げは grounding.js。
    const sampleGround = () => {
      const [fx, fz] = forward(s.heading);
      const [rx, rz] = right(s.heading);
      const sample = (along, side) =>
        ground(s.x + fx * along + rx * side, s.z + fz * along + rz * side, s.y) ||
        { y: s.y, onRoad: false, surface: 'ground' };
      const G = CAR_GROUND;
      const fl = sample(G.frontAxle, -G.halfTrack);
      const fr = sample(G.frontAxle, G.halfTrack);
      const rl = sample(-G.rearAxle, -G.halfTrack);
      const rr = sample(-G.rearAxle, G.halfTrack);
      const center = ground(s.x, s.z, s.y) || { y: s.y, onRoad: false, surface: 'ground' };
      const heights = {
        fl: fl.y, fr: fr.y, rl: rl.y, rr: rr.y, center: center.y,
        noseL: sample(G.noseAlong, -G.noseSide).y,
        noseR: sample(G.noseAlong, G.noseSide).y,
        tailL: sample(G.tailAlong, -G.noseSide).y,
        tailR: sample(G.tailAlong, G.noseSide).y,
      };
      const target = carGroundTarget(heights);
      s.grade = target.grade;
      // テレポート・乗車直後は平滑化せず即時接地
      const jumped = Math.hypot(s.x - lastSampleX, s.z - lastSampleZ) > 4;
      groundPose = smoothGroundPose(groundPose, target, heights, totalDt, jumped);
      lastSampleX = s.x; lastSampleZ = s.z;
      s.pitchDeg = groundPose.pitchDeg;
      s.rollDeg = groundPose.rollDeg;
      s.y = groundPose.y;
      s.onRoad = !!(center.onRoad || fl.onRoad || fr.onRoad || rl.onRoad || rr.onRoad);
      s.surface = center.surface || 'road';
    };
    for (let i = 0; i < steps; i++) {
      s.gasLevel = damp(s.gasLevel, input.gas ? 1 : 0, input.gas ? P.gasRiseRate : P.gasFallRate, hdt);
      s.brakeLevel = damp(s.brakeLevel, input.brake ? 1 : 0, input.brake ? P.brakeRiseRate : P.brakeFallRate, hdt);
      const v = s.speed;
      const gradeAcc = -P.gravity * Math.sin(Math.atan(s.grade));
      const launch = 1.12 + 0.18 * clamp(Math.abs(v) / 12, 0, 1);
      const torqueFade = clamp(1 - Math.max(0, v) / (P.topSpeed * 1.12), 0.12, 1);
      const roadFactor = s.onRoad ? 1 : 0.55;
      const snowFactor = gripScale < 0.7 ? 0.82 : 1;
      const awdBonus = 1 + (1 - s.frontTorqueRatio) * 0.08;
      let longitudinal = gradeAcc;
      let engineAcc = 0;
      if (s.gasLevel > 0.01 && v >= -0.25) {
        engineAcc = s.gasLevel * P.engineAccel * launch * torqueFade * roadFactor * gripScale * snowFactor * awdBonus;
        // 駆動方式のトラクション上限（FRは発進で滑り、AWD/MRは蹴り出せる）
        engineAcc = Math.min(engineAcc, (P.tractionAccel ?? 11.5) * gripScale * roadFactor);
        longitudinal += engineAcc;
      } else if (s.gasLevel > 0.01 && v < -0.25) {
        longitudinal += Math.min(P.brakeDecel * gripScale, -v / Math.max(hdt, 1e-5));
      }
      if (!input.gas && v > 0.6) longitudinal -= 0.45 + v * 0.018;
      if (s.brakeLevel > 0.01) {
        if (v > 0.35) longitudinal -= s.brakeLevel * P.brakeDecel * gripScale;
        else longitudinal -= s.brakeLevel * P.reverseAccel * (gripScale < 0.7 ? 0.8 : 1);
      }
      longitudinal -= P.dragK * v * Math.abs(v);
      if (Math.abs(v) > 0.05) longitudinal -= P.rolling * Math.sign(v);
      if (!s.onRoad) longitudinal -= v * 0.05;

      s.loadFrontRatio = clamp(P.staticFrontLoad - longitudinal * P.loadTransferAccel, 0.38, 0.68);
      const loadRear = 1 - s.loadFrontRatio;
      const rearSlip = Math.max(0, Math.abs(s.slipAngleDeg) - 1.5);
      s.frontTorqueRatio = clamp(P.frontDriveMin + rearSlip * P.awdSlipGain, P.frontDriveMin, P.frontDriveMax);
      const driveGrip = 0.72 + 0.28 * Math.min(1, loadRear / 0.46);
      // 駆動力だけに掛ける（坂の重力・ブレーキ・抵抗まで弱めない）
      longitudinal += engineAcc * (driveGrip - 1);

      s.accel = longitudinal;
      s.speed = clamp(v + longitudinal * hdt, -P.reverseTop, P.topSpeed);
      if (!input.gas && !input.brake && Math.abs(s.speed) < 0.25 && Math.abs(s.grade) < 0.03) s.speed = 0;

      const steerInput = clamp(input.steer || 0, -1, 1);
      const steerTarget = steerInput * maxSteerDeg(s.speed, P);
      const highSpeedCalm = 1 / (1 + Math.abs(s.speed) * 0.018);
      // carphys2: ステアはバネ・ダンパー2次応答＋舵角速度上限。
      // 立ち上がり/戻りに適度な遅れを持ち、高速では穏やかに、
      // 中立へ戻す時は少し速く収まる（手放しで素直に戻る感触）。
      const speedT = clamp(Math.abs(s.speed) / 30, 0, 1);
      let steerOmega = (P.steerOmegaLow + (P.steerOmegaHigh - P.steerOmegaLow) * speedT) *
        (P.steerOmegaScale ?? 1);
      if (steerInput === 0) steerOmega *= 1.3;
      const maxSteerRate = P.steerMaxRateLow +
        (P.steerMaxRateHigh - P.steerMaxRateLow) * speedT;
      [s.steerDeg, steerVel] = spring(s.steerDeg, steerVel, steerTarget,
        steerOmega, 0.95, hdt);
      steerVel = clamp(steerVel, -maxSteerRate, maxSteerRate);

      const speedAbs = Math.abs(s.speed);
      const steerRad = s.steerDeg * DEG;
      const kinematicYaw = (s.speed / P.wheelbase) * Math.tan(steerRad);
      const axleGrip = P.latAccelMax * gripScale;
      const lateralDemand = Math.abs(kinematicYaw * s.speed);
      const combinedUse = Math.abs(longitudinal) / Math.max(P.brakeDecel, 1);
      // carphys2: 前後Gとの合成は摩擦円らしく滑らかに効かせる
      const lateralLimit = axleGrip *
        clamp(Math.sqrt(Math.max(0.36, 1 - (combinedUse * 0.55) ** 2)), 0.6, 1);
      const excess = Math.max(0, lateralDemand - lateralLimit);
      // carphys2: 限界の85%手前から粘り始め、超えても飽和曲線で
      // 徐々に滑る（旧: 限界到達で+1.2deg跳ねて線形に増えた）。
      // 低速では滑らせず素直に曲げる。
      const demandRatio = lateralDemand / Math.max(lateralLimit, 0.1);
      const over = Math.max(0, demandRatio - 0.85);
      const slipTarget = Math.sign(kinematicYaw) * P.slipAngleLimit *
        (over / (over + 0.55)) * clamp(speedAbs / 6, 0, 1);
      let slipRate;
      if (excess > 0) {
        // 滑り出し直後はゆっくり、深く超えたら速く育つ
        slipRate = P.slipBuildRate * (0.55 + 0.45 * Math.min(1, over));
      } else {
        slipRate = P.slipRecoverRate;
        // カウンターを当てたら立て直しが速い
        if (steerInput !== 0 && Math.sign(steerInput) !== Math.sign(s.slipAngleDeg)) {
          slipRate *= 1.6;
        }
      }
      s.slipAngleDeg = damp(s.slipAngleDeg, slipTarget, slipRate, hdt);

      const stability = s.slipAngleDeg * DEG * P.stabilityGain;
      let yaw = kinematicYaw - stability * highSpeedCalm;
      const yawCap = Math.min(P.yawRateLimit, lateralLimit / Math.max(speedAbs, 2.5));
      yaw = clamp(yaw, -yawCap, yawCap);
      s.yawRate = yaw;
      s.heading += yaw * RAD * hdt;

      const [fx, fz] = forward(s.heading);
      const [rx, rz] = right(s.heading);
      lateralVelocity = damp(lateralVelocity, s.slipAngleDeg * DEG * speedAbs, excess > 0 ? 2.5 : 5.0, hdt);
      s.x += (fx * s.speed + rx * lateralVelocity) * hdt;
      s.z += (fz * s.speed + rz * lateralVelocity) * hdt;
      s.spinDeg -= (s.speed * hdt / P.wheelRadius) * RAD;
      // carphys2: 姿勢は加速度への即時比例をやめ、バネ・ダンパーで
      // 遅れて沈み、わずかに行き過ぎて戻る。ピッチは坂の重力分を
      // 除いた慣性加速度で決める（登坂定常で鼻が上がり続けない）。
      const inertialAcc = longitudinal - gradeAcc;
      const latAcc = yaw * s.speed;
      const pitchTarget = clamp(-inertialAcc * P.suspPitchGain, -3.2, 3.2);
      const rollTarget = clamp(-latAcc * P.suspRollGain, -4.5, 4.5);
      const heaveTarget = -clamp(
        Math.hypot(inertialAcc, latAcc) * P.suspHeaveGain, 0, 0.035);
      [s.pitchOffsetDeg, pitchVel] = spring(s.pitchOffsetDeg, pitchVel,
        pitchTarget, P.suspPitchOmega, P.suspZeta, hdt);
      [s.rollOffsetDeg, rollVel] = spring(s.rollOffsetDeg, rollVel,
        rollTarget, P.suspRollOmega, P.suspZeta, hdt);
      [s.heaveM, heaveVel] = spring(s.heaveM, heaveVel,
        heaveTarget, P.suspPitchOmega, P.suspZeta, hdt);
    }
    // 移動後の位置で接地を取る（表示・カメラ用。勾配力は次フレームから反映）
    sampleGround();

    return {
      yawRateDeg: s.yawRate * RAD,
      steerDeg: s.steerDeg,
      spinDeg: s.spinDeg,
      pitchDeg: s.pitchDeg,
      rollDeg: s.rollDeg,
      pitchOffsetDeg: s.pitchOffsetDeg,
      rollOffsetDeg: s.rollOffsetDeg,
      heaveM: s.heaveM,
      grounded: true,
      airborne: false,
    };
  }

  function setSpec(next) {
    P = { ...CAR, ...(typeof next === 'string' ? deriveCarParams(next) : next || {}) };
    if (!next) P = { ...CAR, tractionAccel: 11.5, drive: 'AWD' };
    s.frontTorqueRatio = P.frontDriveMin;
    s.loadFrontRatio = P.staticFrontLoad;
    if (Math.abs(s.speed) > P.topSpeed) s.speed = Math.sign(s.speed) * P.topSpeed;
  }
  return { state: s, reset, syncPosition, impact, update, setSpec, get params() { return P; } };
}
