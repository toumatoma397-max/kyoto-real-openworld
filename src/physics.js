// 前作（京都バイクワールド PlayCanvas版 index.html updateBike）の走行物理を移植。
// 舵の平滑化 / リーンで曲がる / 坂の加減速 / エンジン特性 / ダイブ。
// heading: 度、0=北(-Z)、左旋回で増加。steer入力: 左=+1、右=-1。
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);

export function createPhysics() {
  const s = { speed: 0, steer: 0, lean: 0, accel: 0, pitchDyn: 0, grade: 0 };
  return {
    state: s,
    // input {gas,brake,steer(-1..1)} / env {onRoad, grade(前後輪高さ差/ホイールベース)}
    // 戻り値 {yawRateDeg, leanDeg, pitchDynDeg}
    update(dt, input, env = {}) {
      dt = Math.min(dt, 0.05);
      const onRoad = env.onRoad !== false;
      s.grade = env.grade ?? s.grade;
      // 舵は急に切れない。高速ほどゆっくり
      s.steer = damp(s.steer, input.steer || 0, Math.abs(s.speed) > 18 ? 5.2 : 8.5, dt);
      // 坂道（急斜面で暴れないよう制限）
      let acc = -9.8 * clamp(s.grade, -0.5, 0.5) * 0.85;
      if (input.gas) acc += Math.max(0, (onRoad ? 8.8 : 5.2) * (1 - s.speed / 46)); // 最高速 約160km/h
      if (input.brake) acc -= s.speed > 0.4 ? (onRoad ? 12.5 : 9) : 3.2; // 停止後はバック
      acc -= s.speed * 0.012 + (s.speed > 0 ? 0.25 : s.speed < 0 ? -0.25 : 0); // 空気・転がり
      if (!onRoad) acc -= s.speed * 0.055; // 草地・路肩外の抵抗
      s.accel = acc;
      s.speed = clamp(s.speed + acc * dt, -4, 44);
      if (!input.gas && !input.brake && Math.abs(s.speed) < 0.35) s.speed = 0;
      // リーンで曲がる：速度が上がるほど舵角は小さく、車体を倒して旋回
      const maxSteer = 0.55 / (1 + Math.abs(s.speed) * 0.20);
      let yawRate = s.speed / 1.40 * Math.tan(s.steer * maxSteer); // rad/s、左+
      const leanCap = 9.8 * Math.tan(0.80) / Math.max(Math.abs(s.speed), 2.5); // 最大リーン約46°
      yawRate = clamp(yawRate, -leanCap, leanCap);
      const leanTarget = clamp(Math.atan2(s.speed * yawRate, 9.8), -0.73, 0.73); // 上限42°
      s.lean = damp(s.lean, leanTarget, 5.2, dt);
      // 加速でノーズが上がり、ブレーキでフロントが沈む（ダイブ）
      s.pitchDyn = damp(s.pitchDyn, clamp(s.accel * 0.0035, -0.035, 0.035), 7, dt);
      const RAD = 180 / Math.PI;
      return { yawRateDeg: yawRate * RAD, leanDeg: s.lean * RAD, pitchDynDeg: s.pitchDyn * RAD };
    },
    // 衝突で速度を落とす（main側の法線計算結果を受ける）
    impact(factor) {
      s.speed *= factor;
      if (Math.abs(s.speed) < 0.3) s.speed = 0;
    },
  };
}
