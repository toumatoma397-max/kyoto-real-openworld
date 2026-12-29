// 疾走感: 速度連動FOV / 低いチェイスカメラ / 追従遅れ / ロール / 微振動 / モーションブラー強さ / エンジン+風切り音。
// 音はWebAudio合成のみ（音声ファイルなし・無料）。iPhone Safari対策で初回タップ/キーで開始。
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
// 区分線形: points=[[kmh,value],...]
const curve = (kmh, points) => {
  if (kmh <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    if (kmh <= points[i][0]) {
      const [x0, y0] = points[i - 1], [x1, y1] = points[i];
      return y0 + (y1 - y0) * (kmh - x0) / (x1 - x0);
    }
  }
  return points[points.length - 1][1];
};
// 透摩指定の初期案: 低速65 / 中速70 / 高速78 / 超高速85
export const fovForKmh = (kmh) => curve(Math.abs(kmh), [[0, 65], [40, 67], [60, 70], [100, 78], [140, 85], [170, 86]]);
export const camDistForKmh = (kmh) => curve(Math.abs(kmh), [[0, 6.4], [60, 7.6], [100, 8.8], [150, 10.2]]);
export const camHeightForKmh = (kmh) => curve(Math.abs(kmh), [[0, 2.15], [60, 2.35], [100, 2.6], [150, 2.9]]);
// モーションブラーの強さ 0..1。55km/h以下は0、100km/hで約0.53、140km/hで約0.87（高速だけ弱く）
export const blurForKmh = (kmh) => {
  const v = Math.abs(kmh);
  return v <= 55 ? 0 : clamp((v - 55) / 100, 0, 1) ** 0.8;
};
// 周辺の流れ（スピードライン）の強さ 0..1。85km/h超でだけ弱く出る
export const streakForKmh = (kmh) => clamp((Math.abs(kmh) - 85) / 65, 0, 1) ** 1.4;
// 前輪の見た目の操舵角（度）。低速で大きく、高速ではほぼ真っ直ぐ。物理には影響しない
export const steerVisualDeg = (steer, speedMs) =>
  clamp((steer || 0) * 26 / (1 + Math.abs(speedMs) * 0.45), -18, 18);
// 疑似ギア（0始まり）と回転数(0..1)。アクセルで少し跳ね、オフで落ちる
const GEARS = [0, 38, 62, 92, 126, 165];
export function gearForKmh(kmh) {
  const v = Math.abs(kmh);
  let g = 0;
  while (g < GEARS.length - 2 && v > GEARS[g + 1]) g++;
  return g;
}
export function rpmNorm(kmh, gas) {
  const v = Math.abs(kmh);
  const g = gearForKmh(v);
  const t = clamp((v - GEARS[g]) / (GEARS[g + 1] - GEARS[g]), 0, 1);
  return clamp(0.16 + t * 0.72 + (gas ? 0.10 : -0.04), 0.08, 1);
}

export function createSpeedFx() {
  const s = { fov: 65, dist: 6.4, height: 2.15, camHeading: null, kick: 0, t: 0, vignette: 0, blur: 0, side: 0, squat: 0, streak: 0 };
  return {
    state: s,
    // input {speed m/s, accel m/s2, leanDeg, heading deg}
    update(dt, { speed = 0, accel = 0, leanDeg = 0, heading = 0 } = {}) {
      dt = clamp(dt, 0, 0.05);
      s.t += dt;
      const kmh = Math.abs(speed) * 3.6;
      // 急加速で一瞬FOVが開き、急減速で閉じる（最大±2.5度、すぐ戻る）
      s.kick = damp(s.kick, clamp(accel * 0.28, -2.2, 2.5), accel > 0 ? 3.2 : 5, dt);
      s.fov = damp(s.fov, fovForKmh(kmh) + s.kick, 2.6, dt);
      s.dist = damp(s.dist, camDistForKmh(kmh), 1.8, dt);
      s.height = damp(s.height, camHeightForKmh(kmh), 1.8, dt);
      // カメラの向きは車体より遅れて追う（コーナーで外へ膨らむ追従感）。高速ほど遅い
      if (s.camHeading === null) s.camHeading = heading;
      let dh = ((heading - s.camHeading + 540) % 360) - 180;
      const rate = kmh > 90 ? 2.2 : kmh > 45 ? 3.0 : 4.5;
      s.camHeading += dh * (1 - Math.exp(-rate * dt));
      // 高速だけの微振動（最大3cm。強すぎる揺れ禁止）
      const vib = clamp((kmh - 70) / 90, 0, 1);
      const shakeY = vib * 0.028 * Math.sin(s.t * 47) * Math.sin(s.t * 13.7);
      const shakeX = vib * 0.018 * Math.sin(s.t * 39 + 1.3);
      // 周辺ビネット（ブラーと併用するので少し弱める）
      s.vignette = damp(s.vignette, clamp((kmh - 75) / 85, 0, 1) * 0.28, 2.2, dt);
      // モーションブラー強さ（急に切り替わらないよう滑らかに）
      s.blur = damp(s.blur, blurForKmh(kmh), 2.4, dt);
      // コーナーでカメラが少し外側へ膨らみ、視線がコーナー内側へ向く（最大0.85m）
      s.side = damp(s.side, clamp(leanDeg * 0.022, -0.85, 0.85) * clamp(kmh / 60, 0.25, 1), 2.4, dt);
      // 荷重移動の見た目: 加速でリアが沈み、ブレーキでフロントが沈む分の車体沈み込み（最大2.5cm）
      s.squat = damp(s.squat, clamp(Math.abs(accel) / 11, 0, 1) * 0.025, 6, dt);
      s.streak = damp(s.streak, streakForKmh(kmh), 2.0, dt);
      return {
        fov: s.fov, dist: s.dist, height: s.height, camHeading: s.camHeading,
        lookAhead: 5 + clamp(kmh / 22, 0, 6), // 高速ほど遠くを見る
        rollDeg: clamp(leanDeg * 0.35, -15, 15), // 車体の傾きにカメラも自然に追従
        shakeX, shakeY, vignette: s.vignette, blur: s.blur, kmh,
        sideOffset: s.side, squatY: -s.squat, streak: s.streak,
      };
    },
  };
}

// ---- エンジン音 + 風切り音（合成） ----
export function createEngineAudio() {
  let ctx = null, master, engOsc, engOsc2, engGain, engFilter, windGain, windFilter, muted = false, started = false;
  let lastGear = 0, shiftUntil = 0; // 変速の瞬間に一瞬だけ回転と音量を落とす
  function start() {
    if (started) { ctx?.resume?.(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = muted ? 0 : 0.9; master.connect(ctx.destination);
      engFilter = ctx.createBiquadFilter(); engFilter.type = 'lowpass'; engFilter.frequency.value = 700; engFilter.Q.value = 2;
      engGain = ctx.createGain(); engGain.gain.value = 0;
      engOsc = ctx.createOscillator(); engOsc.type = 'sawtooth'; engOsc.frequency.value = 55;
      engOsc2 = ctx.createOscillator(); engOsc2.type = 'square'; engOsc2.frequency.value = 28;
      const g2 = ctx.createGain(); g2.gain.value = 0.55;
      engOsc.connect(engFilter); engOsc2.connect(g2); g2.connect(engFilter);
      engFilter.connect(engGain); engGain.connect(master);
      engOsc.start(); engOsc2.start();
      // 風切り: ノイズ + バンドパス
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.04 * w) / 1.04; d[i] = last * 3.2; }
      const noise = ctx.createBufferSource(); noise.buffer = buf; noise.loop = true;
      windFilter = ctx.createBiquadFilter(); windFilter.type = 'bandpass'; windFilter.frequency.value = 500; windFilter.Q.value = 0.6;
      windGain = ctx.createGain(); windGain.gain.value = 0;
      noise.connect(windFilter); windFilter.connect(windGain); windGain.connect(master);
      noise.start();
      started = true;
      ctx.resume?.();
    } catch { /* 音が出なくても走行は続ける */ }
  }
  // iOS: ユーザー操作の中でしか開始できない
  window.addEventListener('pointerdown', start, { passive: true });
  window.addEventListener('keydown', start);
  document.addEventListener('visibilitychange', () => { if (document.hidden) ctx?.suspend?.(); else if (started) ctx?.resume?.(); });
  return {
    get muted() { return muted; },
    toggleMute() { muted = !muted; if (master) master.gain.value = muted ? 0 : 0.9; if (!muted) start(); return muted; },
    update(speed, gas) {
      if (!started || !ctx || ctx.state !== 'running') return;
      const kmh = Math.abs(speed) * 3.6;
      const gear = gearForKmh(kmh);
      const t = ctx.currentTime;
      if (gear !== lastGear) { if (gas && gear > lastGear) shiftUntil = t + 0.16; lastGear = gear; }
      const shifting = t < shiftUntil;
      const rpm = rpmNorm(kmh, gas) * (shifting ? 0.82 : 1);
      const hz = 42 + rpm * 165; // アイドル〜高回転の基本周波数（推定の演出値）
      engOsc.frequency.setTargetAtTime(hz, t, 0.045);
      engOsc2.frequency.setTargetAtTime(hz * 0.5, t, 0.045);
      engFilter.frequency.setTargetAtTime(420 + rpm * 2400 + (gas ? 500 : 0), t, 0.06);
      engGain.gain.setTargetAtTime((0.035 + rpm * 0.05 + (gas ? 0.025 : 0)) * (shifting ? 0.55 : 1), t, 0.07);
      const wind = clamp((kmh - 25) / 125, 0, 1);
      windGain.gain.setTargetAtTime(wind * wind * 0.16, t, 0.12);
      windFilter.frequency.setTargetAtTime(380 + kmh * 7, t, 0.15);
    },
  };
}
