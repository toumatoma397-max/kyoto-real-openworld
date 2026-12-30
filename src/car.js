// GT-R運転物理（乗り換え機能用）。バイク物理 (physics.js) は変更せず、
// 車専用の運動学モデルをここに分離する。
// - 自転車モデル: 前輪操舵角 -> ヨーレート = v / ホイールベース * tan(舵角)
// - バイクより重い加速、ロールなし、旋回は横加速度上限で制限
// - 接地は呼び出し側が渡す ground(x,z,refY) -> {y,onRoad,surface} に追従
//   （橋面・坂は world.surfaceAt と同一データ。滞空はさせず路面に吸着）
// heading: 度、0=北(-Z)、左旋回で増加。steer入力: 左=+1、右=-1（バイクと同一）。
import { clamp, damp } from './util.js?v=util1';

const RAD = 180 / Math.PI;
export const CAR = {
  wheelbase: 2.851,        // 前軸z=-1.483 / 後軸z=+1.368 (src/gtr.js GTR_AXLES)
  halfWidth: 0.95,         // 衝突円の半径（全幅約1.85m）
  circleOffsets: [-1.45, 0, 1.45], // 車体長方向の衝突円中心（前・中央・後）
  wheelRadius: 0.344,      // 車軸高さ = タイヤ半径
  maxSteerDegLow: 32,      // 低速時の最大舵角
  maxSteerDegHigh: 5,      // 高速時の最大舵角
  steerRate: 2.6,          // 舵の追従速度（バイクよりゆっくり）
  engineAccel: 5.6,        // 発進加速 m/s^2（重い車体。バイクは約8.8）
  topSpeed: 52,            // m/s（約187km/hで頭打ち）
  brakeDecel: 8.5,
  reverseAccel: 3.0,
  reverseTop: 8,           // 後退上限 m/s
  dragK: 0.00045,           // 空気抵抗 acc = k*v|v|
  rolling: 0.12,           // 転がり抵抗 m/s^2
  latAccelMax: 8.2,        // 横加速度上限 m/s^2（AWDグリップ想定）
  boardRadius: 6,          // 「GT-Rに乗る」ボタンが出る距離 m
  alightMaxSpeed: 1.5,     // 降りられる速度 m/s 以下
};

// 速度に応じた最大舵角（度）。低速で大きく、高速で小さく
export function maxSteerDeg(speed) {
  const v = Math.abs(speed);
  return CAR.maxSteerDegHigh
    + (CAR.maxSteerDegLow - CAR.maxSteerDegHigh) / (1 + v * 0.16);
}

export function createCarPhysics() {
  const s = {
    x: 0, z: 0, y: 0, heading: 0, speed: 0, accel: 0,
    steerDeg: 0, spinDeg: 0, gasLevel: 0, brakeLevel: 0,
    onRoad: true, surface: 'road', grade: 0, pitchDeg: 0, rollDeg: 0,
  };
  const fwdOf = (h) => { const r = h / RAD; return [-Math.sin(r), -Math.cos(r)]; };

  function reset(x, z, y, heading) {
    Object.assign(s, { x, z, y, heading, speed: 0, accel: 0, steerDeg: 0,
      gasLevel: 0, brakeLevel: 0, grade: 0, pitchDeg: 0, rollDeg: 0 });
  }
  function syncPosition(x, z, y) { // 衝突補正後の位置合わせ（速度は維持）
    s.x = x; s.z = z; if (y !== undefined) s.y = y;
  }
  function impact(factor) {
    s.speed *= factor;
    if (Math.abs(s.speed) < 0.3) s.speed = 0;
    if (factor < 0.5) s.gasLevel = 0;
  }

  // input {gas,brake,steer(-1..1)} / env {ground(x,z,refY), frictionScale}
  function update(dt, input, env = {}) {
    dt = clamp(dt, 0, 0.05);
    const ground = env.ground || (() => ({ y: 0, onRoad: true, surface: 'road' }));
    const [fx, fz] = fwdOf(s.heading);
    const rx = -fz, rz = fx; // 右方向（heading=0で+X=東）
    // 4輪接地点サンプル（前後軸 ±1.483/1.368、左右 ±0.786）
    const sample = (along, side) => ground(
      s.x + fx * along + rx * side, s.z + fz * along + rz * side, s.y);
    const gFL = sample(1.483, -0.786), gFR = sample(1.483, 0.786);
    const gRL = sample(-1.368, -0.786), gRR = sample(-1.368, 0.786);
    const gC = ground(s.x, s.z, s.y);
    const yF = (gFL.y + gFR.y) / 2, yB = (gRL.y + gRR.y) / 2;
    const yR = (gFR.y + gRR.y) / 2, yL = (gFL.y + gRL.y) / 2;
    s.grade = (yF - yB) / CAR.wheelbase;
    s.pitchDeg = Math.atan(s.grade) * RAD;
    s.rollDeg = Math.atan2(yR - yL, 1.572) * RAD;
    s.onRoad = !!(gC.onRoad || gFL.onRoad || gFR.onRoad || gRL.onRoad || gRR.onRoad);
    s.surface = gC.surface || 'road';
    // 表示高さ: 中央と前後輪平均の高い方（凹みは跨ぎ、橋面から落ちない）
    s.y = Math.max(gC.y, (yF + yB) / 2);

    s.gasLevel = damp(s.gasLevel, input.gas ? 1 : 0, input.gas ? 3.2 : 8, dt);
    s.brakeLevel = damp(s.brakeLevel, input.brake ? 1 : 0, input.brake ? 7 : 6, dt);
    const grip = clamp(env.frictionScale ?? 1, 0.35, 1);
    let acc = -9.81 * Math.sin(Math.atan(s.grade)); // 坂の重力成分
    if (s.gasLevel > 0.01) {
      const fade = clamp(1 - Math.max(0, s.speed) / (CAR.topSpeed * 1.15), 0, 1);
      const launch = 0.8 + 0.2 * clamp(Math.abs(s.speed) / 8, 0, 1);
      acc += s.gasLevel * CAR.engineAccel * launch * fade * (s.onRoad ? 1 : 0.55) * grip;
    }
    if (!input.gas && s.speed > 0.6) acc -= 0.55 + s.speed * 0.02; // エンジンブレーキ
    if (s.brakeLevel > 0.01) {
      if (s.speed > 0.4) acc -= s.brakeLevel * CAR.brakeDecel * grip;
      else acc -= s.brakeLevel * CAR.reverseAccel; // 停止後は後退
    }
    acc -= CAR.dragK * s.speed * Math.abs(s.speed);
    acc -= CAR.rolling * Math.sign(s.speed);
    if (!s.onRoad) acc -= s.speed * 0.05; // 草地抵抗
    s.accel = acc;
    s.speed = clamp(s.speed + acc * dt, -CAR.reverseTop, CAR.topSpeed);
    if (!input.gas && !input.brake && Math.abs(s.speed) < 0.3 && Math.abs(s.grade) < 0.03) s.speed = 0;

    // 操舵: 入力へゆっくり追従。停止中も舵は切れる（車輪の見た目連動）
    const steerTarget = clamp(input.steer || 0, -1, 1) * maxSteerDeg(s.speed);
    s.steerDeg = damp(s.steerDeg, steerTarget, CAR.steerRate, dt);
    // 旋回: 自転車モデル＋横加速度上限。後退時は逆に曲がる
    let yawRate = s.speed / CAR.wheelbase * Math.tan(s.steerDeg / RAD);
    const yawCap = CAR.latAccelMax * grip / Math.max(Math.abs(s.speed), 2.5);
    yawRate = clamp(yawRate, -yawCap, yawCap);
    s.heading += yawRate * RAD * dt;
    const [nfx, nfz] = fwdOf(s.heading);
    s.x += nfx * s.speed * dt;
    s.z += nfz * s.speed * dt;
    s.spinDeg -= (s.speed * dt / CAR.wheelRadius) * RAD; // 前進で前転
    return { yawRateDeg: yawRate * RAD, steerDeg: s.steerDeg, spinDeg: s.spinDeg,
      pitchDeg: s.pitchDeg, rollDeg: s.rollDeg, grounded: true, airborne: false };
  }
  return { state: s, reset, syncPosition, impact, update };
}

// ---- 乗り換え状態機械（純粋ロジック。main側の表示・入力と分離してテスト可能に） ----
// mode: 'bike' | 'car'。bikePark / carPark は {x,z,y,heading}。
export function createRideSwitch(bikePark, carPark) {
  const st = {
    mode: 'bike',
    bikePark: { ...bikePark },
    carPark: { ...carPark },
  };
  return {
    state: st,
    // バイクで車に近づいたか（ボタン表示条件）
    nearCar(x, z) {
      return st.mode === 'bike'
        && Math.hypot(x - st.carPark.x, z - st.carPark.z) <= CAR.boardRadius;
    },
    // 乗る: 現在のバイク位置を駐車位置として保存し、車の駐車状態を返す
    board(bikePose) {
      if (st.mode !== 'bike') return null;
      st.bikePark = { ...bikePose };
      st.mode = 'car';
      return { ...st.carPark };
    },
    // 降りる: 停車中のみ。車の現在位置を駐車位置として保存し、バイク駐車状態を返す
    alight(carPose, speed) {
      if (st.mode !== 'car' || Math.abs(speed) > CAR.alightMaxSpeed) return null;
      st.carPark = { ...carPose };
      st.mode = 'bike';
      return { ...st.bikePark };
    },
  };
}
