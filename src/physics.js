// 前作（京都バイクワールド PlayCanvas版 index.html updateBike）の走行物理を移植し、
// バイクらしく調整: スロットル/ブレーキの立ち上がり、エンジンブレーキ、
// リーン中の縦グリップ低下、発進時の後輪スリップ、前後サスペンション（バネ・ダンパー）。
// heading: 度、0=北(-Z)、左旋回で増加。steer入力: 左=+1、右=-1。
import { clamp, damp } from './util.js?v=util1';
const RAD = 180 / Math.PI;
export const SUSP_BASE = 0.025; // 静止時の沈み込み(m)

export function createPhysics() {
  const s = {
    speed: 0, steer: 0, lean: 0, accel: 0, pitchDyn: 0, grade: 0,
    gasLevel: 0, brakeLevel: 0, slip: 0,
    suspF: SUSP_BASE, suspR: SUSP_BASE, suspFV: 0, suspRV: 0,
    leanRate: 0, drift: 0, wheelie: 0,
  };
  // バネ・ダンパー1輪分。targetへ約1.6Hzで寄り、少しだけ行き過ぎて収まる
  const spring = (x, v, target, dt) => {
    v += ((target - x) * 105 - v * 15) * dt;
    x += v * dt;
    if (x < 0.002) { x = 0.002; v = Math.max(v, 0); }
    if (x > 0.1) { x = 0.1; v = Math.min(v, 0); }
    return [x, v];
  };
  return {
    state: s,
    // input {gas,brake,steer(-1..1)} / env {onRoad, grade(前後輪高さ差/ホイールベース), rough(路面の凹凸m)}
    // 戻り値 {yawRateDeg, leanDeg, pitchDynDeg, suspFront, suspRear, slip}
    update(dt, input, env = {}) {
      dt = Math.min(dt, 0.05);
      const onRoad = env.onRoad !== false;
      s.grade = env.grade ?? s.grade;
      // 舵は急に切れない。高速ほどゆっくり
      s.steer = damp(s.steer, input.steer || 0, Math.abs(s.speed) > 18 ? 5.2 : 8.5, dt);
      // スロットルは開けるのに少し時間がかかり、閉じるのは速い。ブレーキはその逆寄り
      s.gasLevel = damp(s.gasLevel, input.gas ? 1 : 0, input.gas ? 5.5 : 11, dt);
      s.brakeLevel = damp(s.brakeLevel, input.brake ? 1 : 0, input.brake ? 9 : 7, dt);
      // 深く倒れている間はタイヤの縦グリップが少し落ちる（加速・制動が鈍る）
      const grip = 1 - 0.28 * clamp((Math.abs(s.lean) - 0.45) / 0.3, 0, 1);
      // 坂道（急斜面で暴れないよう制限）
      let acc = -9.8 * clamp(s.grade, -0.5, 0.5) * 0.85;
      // エンジン: 発進直後はクラッチの滑りで少し弱く、中速で一番効き、最高速付近で頭打ち（約160km/h）
      const launch = 0.72 + 0.28 * clamp(Math.abs(s.speed) / 9, 0, 1);
      if (s.gasLevel > 0.01)
        acc += s.gasLevel * grip * Math.max(0, (onRoad ? 8.8 : 5.2) * launch * (1 - s.speed / 46));
      // アクセルオフのエンジンブレーキ（速度に比例して効く。止まる直前は消える）
      if (!input.gas && s.speed > 0.6) acc -= (0.85 + s.speed * 0.045) * clamp(s.speed / 4, 0, 1);
      if (s.brakeLevel > 0.01)
        acc -= s.brakeLevel * (s.speed > 0.4 ? (onRoad ? 12.5 : 9) * grip : 3.2); // 停止後はバック
      acc -= s.speed * 0.012 + (s.speed > 0 ? 0.25 : s.speed < 0 ? -0.25 : 0); // 空気・転がり
      if (!onRoad) acc -= s.speed * 0.055; // 草地・路肩外の抵抗
      s.accel = acc;
      s.speed = clamp(s.speed + acc * dt, -4, 44);
      if (!input.gas && !input.brake && Math.abs(s.speed) < 0.35) s.speed = 0;
      // 発進で開けすぎると後輪が少し空転する（見た目の回転だけ。速度は増えない）
      s.slip = damp(s.slip,
        input.gas && onRoad && s.speed >= 0 && s.speed < 7 ? 0.35 * (1 - s.speed / 7) : 0, 6, dt);
      // リーンで曲がる：速度が上がるほど舵角は小さく、車体を倒して旋回
      const maxSteer = 0.55 / (1 + Math.abs(s.speed) * 0.20);
      let yawRate = s.speed / 1.40 * Math.tan(s.steer * maxSteer); // rad/s、左+
      const leanCap = 9.8 * Math.tan(0.80) / Math.max(Math.abs(s.speed), 2.5); // 最大リーン約46°
      yawRate = clamp(yawRate, -leanCap, leanCap);
      const leanTarget = clamp(Math.atan2(s.speed * yawRate, 9.8), -0.73, 0.73); // 上限42°
      const prevLean = s.lean;
      s.lean = damp(s.lean, leanTarget, 5.2, dt);
      // リーンの変化率（カウンターステア表示用。倒し込みの瞬間に前輪が逆へ切れる）
      s.leanRate = damp(s.leanRate, (s.lean - prevLean) / dt, 18, dt);
      // GTA風のリアの滑り出し（見た目のヨーずれ。進行方向は変えない）:
      // 深いリーンで強くブレーキ/加速すると後輪が外へ流れ、車体が内を向く
      const slide = clamp((Math.abs(s.lean) - 0.35) / 0.35, 0, 1) * clamp(Math.abs(s.speed) / 14, 0, 1);
      const driftTarget = s.lean * RAD * 0.22 * slide // 後輪が外へ流れ、車体は内を向く
        * Math.max(s.brakeLevel, s.gasLevel * 0.7);
      s.drift = damp(s.drift, driftTarget, 4.5, dt);
      // ウィリー/ストッピー（見た目のピッチ）: 低速の急加速で前が浮き、
      // 低速の急ブレーキで後ろが浮く。GTAのバイクらしい荷重移動の誇張
      let wheelieTarget = 0;
      if (input.gas && s.speed > 3 && s.speed < 19 && acc > 3.5)
        wheelieTarget = Math.min(11, (acc - 3.5) * 2.2) * clamp((19 - s.speed) / 8, 0, 1);
      else if (input.brake && s.speed > 4 && s.speed < 13 && acc < -7)
        wheelieTarget = -Math.min(6, (-acc - 7) * 1.2);
      s.wheelie = damp(s.wheelie, wheelieTarget, 3.2, dt);
      // サスペンション: 荷重移動で前後が沈み、路面の凹凸でも動く。
      // ブレーキでフロントが沈み（ダイブ）、加速でリアが沈んでノーズが上がる
      const bump = clamp((env.rough || 0) * Math.min(Math.abs(s.speed) / 12, 1), 0, 0.035);
      const targetF = clamp(SUSP_BASE - acc * 0.0042 + bump, 0.002, 0.1);
      const targetR = clamp(SUSP_BASE + acc * 0.0036 + bump * 0.8, 0.002, 0.1);
      [s.suspF, s.suspFV] = spring(s.suspF, s.suspFV, targetF, dt);
      [s.suspR, s.suspRV] = spring(s.suspR, s.suspRV, targetR, dt);
      s.pitchDyn = Math.atan2(s.suspR - s.suspF, 1.36);
      return {
        yawRateDeg: yawRate * RAD, leanDeg: s.lean * RAD, pitchDynDeg: s.pitchDyn * RAD,
        leanRateDeg: s.leanRate * RAD, driftDeg: s.drift, wheelieDeg: s.wheelie,
        suspFront: s.suspF, suspRear: s.suspR, slip: s.slip,
      };
    },
    // 衝突で速度を落とす（main側の法線計算結果を受ける）
    impact(factor) {
      s.speed *= factor;
      if (Math.abs(s.speed) < 0.3) s.speed = 0;
      if (factor < 0.5) { s.gasLevel = 0; s.slip = 0; } // ぶつかったらスロットルが戻る
    },
  };
}
