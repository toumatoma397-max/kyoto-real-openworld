// バイク剛体物理（ChatGPT仕様をClaudeが補完実装。PDFに回答コードが無かったため）
// 状態: 位置・速度3D・ヨー/ピッチ/ロール・角速度近似。重力9.81。
// 前後輪接地点で路面高さをサンプルし、サスペンション(ばね+ダンパー)の
// 圧縮から荷重を求め、タイヤ縦/横力を摩擦上限(μ×荷重)で制限する。
// 地面から離れれば抗力ゼロで自然に滞空・落下・着地する。120Hzサブステップ。
// heading: 度、0=北(-Z)、左旋回で増加。steer入力: 左=+1、右=-1。
import { clamp, damp } from './util.js?v=util1';
import { deriveBikeParams } from './vehicle-specs.js?v=vehadd1';
const RAD = 180 / Math.PI;
export const SUSP_BASE = 0.025;
export const PHYS = {
  gravity: 9.81,
  mass: 260,            // 250ccバイク約170kg+ライダー約65kg+装備（推定）
  wheelbase: 1.44,
  cgHeight: 0.55,
  engineForce: 3600,    // 後輪駆動力上限N（推定）
  brakeForce: 4200,
  muRoad: 0.9, muLight: 0.8, muDirt: 0.55, muOffroad: 0.5,
  dragK: 0.32,          // 空気抵抗 F=k v|v|
  rolling: 0.012,
  suspK: 26000, suspC: 1800, // 前後合計のばね/ダンパー（推定）
  substepHz: 120,
};
export function muForSurface(surface, onRoad) {
  if (!onRoad) return PHYS.muOffroad;
  return surface === 'roadDirt' ? PHYS.muDirt : surface === 'roadLight' ? PHYS.muLight : PHYS.muRoad;
}
// 純粋関数: 摩擦上限で力を制限
export const frictionCap = (force, mu, load) => clamp(force, -mu * Math.max(0, load), mu * Math.max(0, load));

// spec: バイクID文字列（'zx6r'等）または deriveBikeParams の戻り。
// 省略時は250ccクラス既存挙動。setSpec で切替できる。
export function createPhysics(spec) {
  let P = { ...PHYS, topSpeedMs: 44, powerFadeTopMs: 50,
    ...(typeof spec === 'string' ? deriveBikeParams(spec) : spec || {}) };
  const s = {
    x: 0, z: 8, y: 0, vx: 0, vz: 0, vy: 0,
    heading: 0, yawRate: 0, lean: 0, leanRate: 0, pitch: 0, pitchRate: 0,
    speed: 0, accel: 0, steer: 0, gasLevel: 0, brakeLevel: 0, slip: 0,
    suspF: SUSP_BASE, suspR: SUSP_BASE, grounded: true, airborne: false,
    displayY: 0, grade: 0, drift: 0, wheelie: 0, surface: 'road', onRoad: true,
    landing: null, // {impactSpeed, surface} 1フレームだけ
  };
  let suspVel = 0, airTime = 0, loadTransferFilt = 0;
  const fwdOf = (h) => { const r = h / RAD; return [-Math.sin(r), -Math.cos(r)]; };

  function reset(x = 0, z = 8, y = 0, heading = 0) {
    Object.assign(s, { x, z, y, displayY: y, vx: 0, vz: 0, vy: 0, heading, yawRate: 0,
      lean: 0, leanRate: 0, pitch: 0, pitchRate: 0, speed: 0, accel: 0, steer: 0,
      gasLevel: 0, brakeLevel: 0, slip: 0, suspF: SUSP_BASE, suspR: SUSP_BASE,
      grounded: true, airborne: false, drift: 0, wheelie: 0, landing: null });
    suspVel = 0; airTime = 0; loadTransferFilt = 0;
  }
  function syncPosition(x, z, y) { // 衝突補正後の位置合わせ（速度は維持）
    s.x = x; s.z = z; if (y !== undefined && s.grounded) { s.y = y; s.displayY = Math.max(s.displayY, y - 0.05); }
  }
  function impact(factor) {
    s.vx *= factor; s.vz *= factor; s.speed *= factor;
    if (Math.abs(s.speed) < 0.3) { s.speed = 0; s.vx = 0; s.vz = 0; }
    if (factor < 0.5) { s.gasLevel = 0; s.slip = 0; }
  }

  // env.ground(x,z,refY) -> {y,onRoad,surface,bridge}（描画路面と同一データ）
  // env.frictionScale 0..1（濡れ路面）
  function substep(dt, input, env) {
    const ground = env.ground;
    const [fx, fz] = fwdOf(s.heading);
    const rx = -fz, rz = fx; // 右方向
    let vf = s.vx * fx + s.vz * fz;
    let vr = s.vx * rx + s.vz * rz;
    // 接地点サンプル（前後輪）。実タイヤは点でなく接地面（前後約0.18m）で
    // 路面に触れるため、各輪とも進行方向に3点サンプルして平均する
    // （タイヤの包絡モデル）。2.5m分割のファセット境界で勾配が折れる
    // 影響を、表示の平滑化でなく接地面の物理として和らげる。
    const half = P.wheelbase / 2;
    const PATCH = 0.09; // 接地面半長（推定）
    const samplePatch = (cx, cz) => {
      const c = ground(cx, cz, s.y);
      const a = ground(cx - fx * PATCH, cz - fz * PATCH, s.y);
      const b = ground(cx + fx * PATCH, cz + fz * PATCH, s.y);
      return { ...c, y: (a.y + 2 * c.y + b.y) / 4 };
    };
    const gF = samplePatch(s.x + fx * half, s.z + fz * half);
    const gR = samplePatch(s.x - fx * half, s.z - fz * half);
    const gC = samplePatch(s.x, s.z);
    // 車体原点の高さ: 中央路面と前後輪を結ぶ線の高い方（凹みは跨ぎ、凸は乗り上げる）
    const groundY = Math.max(gC.y, (gF.y + gR.y) / 2);
    const grade = (gF.y - gR.y) / P.wheelbase;
    s.grade = grade;
    s.onRoad = !!(gC.onRoad || gF.onRoad || gR.onRoad);
    s.surface = gC.surface || 'road';
    const wasAirborne = s.airborne;
    const contact = s.y <= groundY + 0.03;
    const slopeVy = vf * grade;
    // 坂の頂点で飛び出す条件（物理）: 路面形状 y(s) に追従するには
    // 縦加速度 vf^2 * y''(s) が要る。凸の頂点でこれが重力を超えて
    // 下向きなら、タイヤは路面を引っ張れないので自然に滞空する。
    // 旧方式は1サブステップでの slopeVy の落ち幅で判定していたため、
    // 路面判定の段差（2.5mごとの階段）でも毎回発射していた。
    const curvature = (gF.y - 2 * gC.y + gR.y) / (half * half); // y''(s) 近似
    const launch = !wasAirborne && contact && Math.abs(vf) > 6
      && vf * vf * curvature < -P.gravity * 0.85
      && slopeVy > 0.5;
    if (launch) {
      s.grounded = false; s.airborne = true; airTime = dt;
      s.vy = Math.max(slopeVy, s._prevSlopeVy ?? slopeVy);
      s.y += s.vy * dt;
    } else if (contact && s.vy <= vf * grade + 1.2) {
      // 着地判定
      if (wasAirborne && airTime > 0.08) {
        const impactSpeed = Math.max(0, vf * grade - s.vy);
        if (impactSpeed > 0.6) {
          s.landing = { impactSpeed, surface: s.surface };
          suspVel -= impactSpeed * 0.55; // サスペンションが沈む
          vf *= 1 - Math.min(0.18, impactSpeed * 0.02);
        }
      }
      s.grounded = true; s.airborne = false; airTime = 0;
      s.y = groundY; // 貫通補正: 路面より下へ行かない
      s.vy = vf * grade;
    } else {
      s.grounded = false; s.airborne = true; airTime += dt;
      s.vy -= P.gravity * dt;
      s.y += s.vy * dt;
      if (s.y < groundY) s.y = groundY; // 次サブステップで着地処理
    }
    s._prevSlopeVy = s.grounded ? slopeVy : s.vy;
    // 入力の立ち上がり
    s.steer = damp(s.steer, input.steer || 0, Math.abs(vf) > 18 ? 5.2 : 8.5, dt);
    s.gasLevel = damp(s.gasLevel, input.gas ? 1 : 0, input.gas ? 5.5 : 11, dt);
    s.brakeLevel = damp(s.brakeLevel, input.brake ? 1 : 0, input.brake ? 9 : 7, dt);
    // 荷重（前後配分+加減速の荷重移動）
    const mu = (!s.onRoad ? P.muOffroad : s.surface === 'roadDirt' ? P.muDirt : s.surface === 'roadLight' ? P.muLight : P.muRoad) * (env.frictionScale ?? 1);
    const loadTotal = s.grounded ? P.mass * P.gravity * Math.cos(Math.atan(grade)) : 0;
    // 荷重移動はサスペンションのピッチ運動を介して伝わるため瞬時ではない。
    // 前サブステップの加速度をそのまま使うと「加速→後輪荷重増→駆動力上限増
    // →さらに加速」の正帰還で加速度が跳ねる（実測 -0.3→6.3m/s^2）ため、
    // ピッチ運動の時定数（約0.12秒）で追従させる。
    loadTransferFilt = damp(loadTransferFilt,
      clamp(s.accel * P.cgHeight / P.wheelbase, -0.35, 0.35), 8, dt);
    const loadTransfer = loadTransferFilt;
    const loadR = loadTotal * (0.52 + loadTransfer);
    const loadF = loadTotal * (0.48 - loadTransfer);
    // 縦力
    let force = 0;
    if (s.grounded) {
      const leanGrip = 1 - 0.28 * clamp((Math.abs(s.lean) - 0.45) / 0.3, 0, 1);
      if (s.gasLevel > 0.01) {
        const launch = (P.launchBase ?? 0.72) + (1 - (P.launchBase ?? 0.72)) * clamp(Math.abs(vf) / 9, 0, 1);
        const powerFade = clamp(1 - vf / P.powerFadeTopMs, 0, 1);
        force += frictionCap(s.gasLevel * P.engineForce * launch * powerFade, mu * leanGrip, loadR);
      }
      if (!input.gas && vf > 0.6) force -= (220 + vf * 12) * clamp(vf / 4, 0, 1); // エンジンブレーキ
      if (s.brakeLevel > 0.01) {
        if (vf > 0.4) force -= frictionCap(s.brakeLevel * P.brakeForce, mu * leanGrip, loadTotal);
        else force -= s.brakeLevel * 800; // 停止後はバック
      }
      force -= P.mass * P.gravity * Math.sin(Math.atan(grade)); // 坂の重力成分
      force -= P.rolling * loadTotal * Math.sign(vf);
      if (!s.onRoad) force -= vf * 90; // 草地抵抗
    }
    force -= P.dragK * vf * Math.abs(vf);
    const acc = force / P.mass;
    s.accel = acc;
    vf = clamp(vf + acc * dt, -4, P.topSpeedMs);
    if (s.grounded && !input.gas && !input.brake && Math.abs(vf) < 0.35 && Math.abs(grade) < 0.04) vf = 0;
    // 横力: タイヤが横滑りを抑える（摩擦上限内）。滞空時は効かない
    if (s.grounded) {
      const latCap = mu * P.gravity;
      vr -= clamp(vr * 9, -latCap, latCap) * dt;
    }
    // 旋回: 舵角→ヨーレート、摩擦とリーン上限で制限
    const maxSteer = 0.55 / (1 + Math.abs(vf) * 0.20);
    let yawRate = s.grounded ? vf / P.wheelbase * Math.tan(s.steer * maxSteer) : s.yawRate * 0.4;
    if (s.grounded) {
      const cap = Math.min(9.81 * Math.tan(0.80), mu * P.gravity) / Math.max(Math.abs(vf), 2.5);
      yawRate = clamp(yawRate, -cap, cap);
    }
    s.yawRate = yawRate;
    s.heading += yawRate * RAD * dt;
    // リーン: 重力と遠心力のつり合いへ、ライダー体重移動の安定化トルクで寄せる
    const leanTarget = s.grounded ? clamp(Math.atan2(vf * yawRate, P.gravity), -0.73, 0.73) : s.lean * 0.98;
    const leanAcc = (leanTarget - s.lean) * 26 - s.leanRate * 7.5;
    s.leanRate += leanAcc * dt;
    s.lean = clamp(s.lean + s.leanRate * dt, -0.8, 0.8);
    // ピッチ: 路面勾配＋荷重移動。滞空時は角速度を保ってゆっくり戻る
    const pitchTarget = s.grounded
      ? Math.atan(grade) + clamp(acc * 0.006, -0.09, 0.09)
      : clamp(s.pitch + s.pitchRate * dt, -0.5, 0.5);
    const pitchAcc = (pitchTarget - s.pitch) * 30 - s.pitchRate * 9;
    s.pitchRate += pitchAcc * dt;
    s.pitch = clamp(s.pitch + s.pitchRate * dt, -0.55, 0.55);
    // サスペンション圧縮（荷重移動+凹凸+着地）。表示用だが力の配分と連動
    const rough = Math.abs(gF.y - 2 * gC.y + gR.y);
    const bump = s.grounded ? clamp(rough * Math.min(Math.abs(vf) / 12, 1), 0, 0.035) : -0.02;
    const targetF = clamp(SUSP_BASE - acc * 0.0042 + bump, 0.002, 0.1);
    const targetR = clamp(SUSP_BASE + acc * 0.0036 + bump * 0.8, 0.002, 0.1);
    const springTo = (x, target) => x + (target - x) * Math.min(1, dt * 14) + suspVel * dt * 0.4;
    s.suspF = clamp(springTo(s.suspF, targetF), 0.002, 0.11);
    s.suspR = clamp(springTo(s.suspR, targetR), 0.002, 0.11);
    suspVel *= Math.exp(-dt * 9);
    // 速度ベクトル再構成（新しい向き基準）
    const [nfx, nfz] = fwdOf(s.heading);
    const nrx = -nfz, nrz = nfx;
    s.vx = nfx * vf + nrx * vr;
    s.vz = nfz * vf + nrz * vr;
    s.speed = vf;
    s.x += s.vx * dt;
    s.z += s.vz * dt;
    // 表示高さ: 物理yへばねで追従しつつ路面より下へ出さない（坂のカクカク抑制）
    const dispTarget = s.y;
    s.displayY += (dispTarget - s.displayY) * Math.min(1, dt * 22);
    if (s.grounded) s.displayY = Math.max(s.displayY, groundY - 0.01);
    // 見た目系（旧演出互換: ドリフト/ウィリー/スリップは物理量から導出）
    const slide = clamp((Math.abs(s.lean) - 0.35) / 0.35, 0, 1) * clamp(Math.abs(vf) / 14, 0, 1);
    s.drift = damp(s.drift, s.lean * RAD * 0.22 * slide * Math.max(s.brakeLevel, s.gasLevel * 0.7), 4.5, dt);
    s.wheelie = s.airborne ? clamp(s.pitch * RAD * 0.5, -8, 12)
      : damp(s.wheelie, (input.gas && vf > 3 && vf < 19 && acc > 3.5)
        ? Math.min(11, (acc - 3.5) * 2.2) * clamp((19 - vf) / 8, 0, 1)
        : (input.brake && vf > 4 && vf < 13 && acc < -7) ? -Math.min(6, (-acc - 7) * 1.2) : 0, 3.2, dt);
    s.slip = damp(s.slip, input.gas && s.grounded && s.onRoad && vf >= 0 && vf < 7 ? 0.35 * (1 - vf / 7) : 0, 6, dt);
  }

  function setSpec(next) {
    P = { ...PHYS, topSpeedMs: 44, powerFadeTopMs: 50,
      ...(typeof next === 'string' ? deriveBikeParams(next) : next || {}) };
    if (Math.abs(s.speed) > P.topSpeedMs) {
      const k = P.topSpeedMs / Math.abs(s.speed);
      s.speed *= k; s.vx *= k; s.vz *= k;
    }
  }
  return {
    state: s, reset, syncPosition, impact, setSpec, get params() { return P; },
    update(dt, input, env = {}) {
      s.landing = null;
      const ground = env.ground || (() => ({ y: 0, onRoad: true, surface: 'road' }));
      const steps = Math.max(1, Math.min(12, Math.round(dt * P.substepHz)));
      const h = Math.min(dt, 0.05) / steps;
      for (let i = 0; i < steps; i++) substep(h, input, { ...env, ground });
      return {
        yawRateDeg: s.yawRate * RAD, leanDeg: s.lean * RAD,
        leanRateDeg: s.leanRate * RAD, driftDeg: s.drift, wheelieDeg: s.wheelie,
        pitchDeg: s.pitch * RAD, suspFront: s.suspF, suspRear: s.suspR, slip: s.slip,
        grounded: s.grounded, airborne: s.airborne, landing: s.landing,
      };
    },
  };
}

// ---- 旧物理（?phys=legacy で切り離し可能。既存操作が壊れた場合の退避） ----
export function createLegacyPhysics() {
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
