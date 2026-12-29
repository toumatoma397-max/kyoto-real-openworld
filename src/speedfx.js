// 疾走感: 速度連動FOV / 低いチェイスカメラ / 追従遅れ / ロール / 微振動 / モーションブラー強さ / エンジン+風切り音。
// 音はWebAudio合成のみ（音声ファイルなし・無料）。iPhone Safari対策で初回タップ/キーで開始。
//
// 総合調整（2026-12-29）: 個別に足した演出を一つのカーブ群として取り直した。
//  - 常用域（60〜100km/h）で効き始め、超高速で全部が同時に最大にならないよう上限を分散
//  - カメラ後退を抑え、FOVが開いてもバイクが小さくなりすぎない（迫力維持）
//  - 加速でカメラが少し置いていかれ、ブレーキで前に寄る（荷重の見た目）
//  - ブラー/ビネット/スピードラインは併用時に互いを弱め、重ねがけで画面が汚れない
import { clamp, damp, curve } from './util.js?v=util1';
// 透摩指定の初期案: 低速65 / 中速70 / 高速78 / 超高速85（維持）
export const fovForKmh = (kmh) => curve(Math.abs(kmh), [[0, 65], [40, 67], [60, 70], [100, 78], [140, 85], [170, 86]]);
// カメラ距離: 迫力強化（-10%）の停車値を維持しつつ、高速での後退を緩める。
// 旧: 5.76/6.84/7.92/9.18m → 新: 5.76/6.50/7.20/8.20m（100km/hでバイクの見かけ約1割大きく）
export const camDistForKmh = (kmh) => curve(Math.abs(kmh), [[0, 5.76], [60, 6.50], [100, 7.20], [150, 8.20]]);
export const camHeightForKmh = (kmh) => curve(Math.abs(kmh), [[0, 1.935], [60, 2.115], [100, 2.34], [150, 2.61]]);
// 注視点: 高速ほど遠く。低速では近めにしてバイクを画面中央寄りに置く
export const lookAheadForKmh = (kmh) => curve(Math.abs(kmh), [[0, 4.5], [60, 6.2], [100, 8.6], [150, 10.5]]);
// 遠景フォグ終端: 40km/hまでは通常の600m、高速でだけ背景が流れて消える
// 遠景の山並みが見える距離まで。高速でだけ少し縮んで背景が流れる
export const fogEndForKmh = (kmh) => curve(Math.abs(kmh), [[0, 6500], [40, 6500], [100, 5600], [150, 5000]]);
// モーションブラーの強さ 0..1。55km/h以下は0、100km/hで約0.47、140km/hで約0.80
// （旧0.53/0.88から少し弱め、ビネット・ラインとの重なりを減らす）
export const blurForKmh = (kmh) => {
  const v = Math.abs(kmh);
  return v <= 55 ? 0 : clamp((v - 55) / 110, 0, 1) ** 0.85;
};
// 周辺の流れ（スピードライン）の強さ 0..1。75km/h超で弱く出始め、超高速でも上限を抑える
export const streakForKmh = (kmh) => clamp((Math.abs(kmh) - 75) / 80, 0, 1) ** 1.5;
// ビネットの強さ。60km/h超で弱く入り、上限0.22（ブラー併用前提）
export const vignetteForKmh = (kmh) => clamp((Math.abs(kmh) - 60) / 95, 0, 1) * 0.22;
// 前輪の見た目の操舵角（度）。低速で大きく、高速ではほぼ真っ直ぐ。物理には影響しない
export const steerVisualDeg = (steer, speedMs) =>
  clamp((steer || 0) * 26 / (1 + Math.abs(speedMs) * 0.45), -18, 18);
// カウンターステア: 倒し込みの瞬間だけ前輪が旋回と逆へ切れ、リーンが
// 落ち着くと旋回方向の小さい角へ戻る。低速（直接操舵）では効かせない。
// leanRateDeg はリーンの変化率（左へ倒れ込む時+）
export function counterSteerDeg(steer, speedMs, leanRateDeg = 0) {
  const base = steerVisualDeg(steer, speedMs);
  const kmh = Math.abs(speedMs) * 3.6;
  const speedFactor = clamp((kmh - 25) / 55, 0, 1);
  const counter = -clamp(leanRateDeg * 0.12, -12, 12) * speedFactor;
  return clamp(base + counter, -18, 18);
}
// 疑似ギア（0始まり）と回転数(0..1)。
// 旧実装はギア境界で回転数が半分以下まで落ち、100km/hで一番眠い音になっていた。
// 速度そのもので土台を上げ、ギア内は小さなノコギリ波（変速で約0.17落ちる）にする。
const GEARS = [0, 36, 60, 88, 120, 165];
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
  return clamp(0.26 + v / 260 + (t - 0.5) * 0.18 + (gas ? 0.07 : -0.03), 0.10, 1);
}
// 音の純粋パラメータ（テスト可能に分離）。風切りは常用域から聞こえ始め、超高速で頭打ち
export function audioParams(kmh, gas) {
  const v = Math.abs(kmh);
  const rpm = rpmNorm(v, gas);
  const windT = clamp((v - 20) / 115, 0, 1);
  return {
    rpm,
    hz: 42 + rpm * 165,
    filterHz: 420 + rpm * 2400 + (gas ? 500 : 0),
    engGain: 0.035 + rpm * 0.055 + (gas ? 0.028 : 0),
    windGain: windT ** 1.6 * 0.15,
    windHz: 380 + v * 7,
  };
}

export function createSpeedFx() {
  const s = { fov: fovForKmh(0), dist: camDistForKmh(0), height: camHeightForKmh(0), camHeading: null, kick: 0, lag: 0, t: 0, vignette: 0, blur: 0, side: 0, squat: 0, streak: 0, fogEnd: fogEndForKmh(0) };
  return {
    state: s,
    // input {speed m/s, accel m/s2, leanDeg, heading deg}
    update(dt, { speed = 0, accel = 0, leanDeg = 0, heading = 0 } = {}) {
      dt = clamp(dt, 0, 0.05);
      s.t += dt;
      const kmh = Math.abs(speed) * 3.6;
      // 急加速で一瞬FOVが開き、急減速で閉じる（最大±2.5度）。
      // 旧実装は二重の平滑化でキックがほぼ消えていたので、立ち上がりを速くした
      s.kick = damp(s.kick, clamp(accel * 0.30, -2.2, 2.5), accel > 0 ? 6 : 7, dt);
      s.fov = damp(s.fov, fovForKmh(kmh) + s.kick, 3.2, dt);
      // 加速ではカメラが置いていかれて少し後退し、ブレーキでは前に寄る（最大+0.5/-0.35m）
      s.lag = damp(s.lag, clamp(accel * 0.065, -0.35, 0.5), 3.0, dt);
      s.dist = damp(s.dist, camDistForKmh(kmh) + s.lag, 2.4, dt);
      s.height = damp(s.height, camHeightForKmh(kmh), 1.8, dt);
      // カメラの向きは車体より遅れて追う（コーナーで外へ膨らむ追従感）。高速ほど遅いが、
      // 旧値（高速2.2）はコーナー出口で置いていかれすぎるため少し速くした
      if (s.camHeading === null) s.camHeading = heading;
      let dh = ((heading - s.camHeading + 540) % 360) - 180;
      const rate = kmh > 90 ? 2.8 : kmh > 45 ? 3.6 : 5.0;
      s.camHeading += dh * (1 - Math.exp(-rate * dt));
      // 高速だけの微振動（最大約2.5cm。強すぎる揺れ禁止）
      const vib = clamp((kmh - 60) / 100, 0, 1);
      const shakeY = vib * 0.024 * Math.sin(s.t * 47) * Math.sin(s.t * 13.7);
      const shakeX = vib * 0.015 * Math.sin(s.t * 39 + 1.3);
      // 周辺演出は重ねがけを避ける: ブラーが強いほどビネットとラインを弱める
      s.blur = damp(s.blur, blurForKmh(kmh), 2.4, dt);
      s.vignette = damp(s.vignette, vignetteForKmh(kmh) * (1 - 0.35 * s.blur), 2.2, dt);
      s.streak = damp(s.streak, streakForKmh(kmh) * (1 - 0.30 * s.blur), 2.0, dt);
      s.fogEnd = damp(s.fogEnd, fogEndForKmh(kmh), 1.6, dt);
      // コーナーでカメラが少し外側へ膨らみ、視線がコーナー内側へ向く（最大0.85m）
      s.side = damp(s.side, clamp(leanDeg * 0.022, -0.85, 0.85) * clamp(kmh / 60, 0.25, 1), 2.4, dt);
      // 荷重移動の見た目: 加速でリアが沈み、ブレーキでフロントが沈む分の車体沈み込み（最大2.5cm）
      s.squat = damp(s.squat, clamp(Math.abs(accel) / 11, 0, 1) * 0.025, 6, dt);
      return {
        fov: s.fov, dist: s.dist, height: s.height, camHeading: s.camHeading,
        lookAhead: lookAheadForKmh(kmh),
        rollDeg: clamp(leanDeg * 0.35, -15, 15), // 車体の傾きにカメラも自然に追従
        shakeX, shakeY, vignette: s.vignette, blur: s.blur, kmh,
        sideOffset: s.side, squatY: -s.squat, streak: s.streak, fogEnd: s.fogEnd,
      };
    },
  };
}


// ---- 雨音・着地音（ChatGPT仕様をClaudeが補完実装） ----
export function rainIntensityForWeather(weather) {
  return weather === 'rain' ? 0.75 : weather === 'snow' ? 0.04 : 0;
}
export function rainParams(intensity, speedMs = 0) {
  const i = clamp(intensity || 0, 0, 1);
  const speedBoost = 1 + clamp(Math.abs(speedMs) / 30, 0, 1) * 0.25;
  return {
    lowGain: i * 0.11 * speedBoost,   // ざーっという低めの層
    highGain: i * 0.045 * speedBoost, // ぱらぱら感の高めの層
    lowHz: 900 + i * 500,
    highHz: 3800 + i * 1200,
  };
}
export function landingParams(impactSpeed, surface = 'road') {
  const v = clamp(Math.abs(impactSpeed || 0), 0, 12);
  const t = clamp((v - 0.6) / 6, 0, 1);
  const dirt = surface === 'roadDirt' || surface === 'dirt';
  return {
    gain: v < 0.6 ? 0 : 0.08 + t * 0.5,
    thudHz: (dirt ? 55 : 70) + t * 35,
    noiseHz: dirt ? 500 : 1100 + t * 900,
    duration: 0.16 + t * 0.22,
  };
}

// ---- エンジン音 + 風切り音 + 雨音 + 着地音（合成） ----
export function createEngineAudio() {
  let ctx = null, master, engOsc, engOsc2, engGain, engFilter, windGain, windFilter, muted = false, started = false;
  let rainLowGain, rainHighGain, rainLowFilter, rainHighFilter, rainIntensity = 0, noiseBuf = null, lastLandingAt = -1;
  let lastGear = 0, shiftUntil = 0; // 変速の瞬間に一瞬だけ回転と音量を落とす
  function applyRain(speedMs) {
    if (!ctx || !rainLowGain) return;
    const p = rainParams(rainIntensity, speedMs);
    const t = ctx.currentTime;
    rainLowGain.gain.setTargetAtTime(p.lowGain, t, 0.6);
    rainHighGain.gain.setTargetAtTime(p.highGain, t, 0.6);
    rainLowFilter.frequency.setTargetAtTime(p.lowHz, t, 0.6);
    rainHighFilter.frequency.setTargetAtTime(p.highHz, t, 0.6);
  }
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
      // 雨音: 白色ノイズ2層（低めのざーっ＋高めのぱらぱら）
      const wlen = ctx.sampleRate * 2;
      noiseBuf = ctx.createBuffer(1, wlen, ctx.sampleRate);
      const wd = noiseBuf.getChannelData(0);
      for (let i = 0; i < wlen; i++) wd[i] = Math.random() * 2 - 1;
      const mkRain = (type, freq) => {
        const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
        const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = 0.5;
        const gn = ctx.createGain(); gn.gain.value = 0;
        src.connect(f); f.connect(gn); gn.connect(master); src.start();
        return [f, gn];
      };
      [rainLowFilter, rainLowGain] = mkRain('lowpass', 1100);
      [rainHighFilter, rainHighGain] = mkRain('bandpass', 4200);
      applyRain(0);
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
    setRain(intensity) { rainIntensity = clamp(intensity || 0, 0, 1); applyRain(0); },
    get rainIntensity() { return rainIntensity; },
    playLanding(impactSpeed, surface = 'road') {
      if (!started || !ctx || ctx.state !== 'running' || muted) return false;
      const p = landingParams(impactSpeed, surface);
      if (p.gain <= 0) return false;
      const t = ctx.currentTime;
      if (t - lastLandingAt < 0.18) return false; // 連打防止
      lastLandingAt = t;
      try {
        // タイヤのドスン（低音の減衰）
        const osc = ctx.createOscillator(); osc.type = 'sine';
        osc.frequency.setValueAtTime(p.thudHz * 1.6, t);
        osc.frequency.exponentialRampToValueAtTime(Math.max(30, p.thudHz * 0.6), t + p.duration);
        const og = ctx.createGain();
        og.gain.setValueAtTime(p.gain, t);
        og.gain.exponentialRampToValueAtTime(0.001, t + p.duration);
        osc.connect(og); og.connect(master); osc.start(t); osc.stop(t + p.duration + 0.05);
        // 路面の擦れ＋サスペンション（ノイズの短い減衰）
        const src = ctx.createBufferSource(); src.buffer = noiseBuf;
        src.playbackRate.value = 0.7 + Math.random() * 0.3;
        const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = p.noiseHz; f.Q.value = 0.8;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(p.gain * 0.55, t);
        ng.gain.exponentialRampToValueAtTime(0.001, t + p.duration * 0.8);
        src.connect(f); f.connect(ng); ng.connect(master);
        src.start(t, Math.random()); src.stop(t + p.duration);
      } catch { return false; }
      return true;
    },
    toggleMute() { muted = !muted; if (master) master.gain.value = muted ? 0 : 0.9; if (!muted) start(); return muted; },
    update(speed, gas) {
      if (!started || !ctx || ctx.state !== 'running') return;
      const kmh = Math.abs(speed) * 3.6;
      const gear = gearForKmh(kmh);
      const t = ctx.currentTime;
      if (gear !== lastGear) { if (gas && gear > lastGear) shiftUntil = t + 0.16; lastGear = gear; }
      const shifting = t < shiftUntil;
      const p = audioParams(kmh, gas);
      const rpm = p.rpm * (shifting ? 0.86 : 1);
      const hz = 42 + rpm * 165; // アイドル〜高回転の基本周波数（推定の演出値）
      engOsc.frequency.setTargetAtTime(hz, t, 0.045);
      engOsc2.frequency.setTargetAtTime(hz * 0.5, t, 0.045);
      engFilter.frequency.setTargetAtTime(p.filterHz, t, 0.06);
      engGain.gain.setTargetAtTime(p.engGain * (shifting ? 0.6 : 1), t, 0.07);
      windGain.gain.setTargetAtTime(p.windGain, t, 0.12);
      windFilter.frequency.setTargetAtTime(p.windHz, t, 0.15);
      if (rainIntensity > 0) applyRain(speed);
    },
  };
}
