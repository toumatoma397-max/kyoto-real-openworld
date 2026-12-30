// 時間帯・天候の純粋ロジック。main.js が lightingFor() の戻り値を
// sun / ambientLight / fog / camera.clearColor / exposure / 前照灯へ写す。
// 外部API・有料サービスは使わない。時刻は端末時計、手動切替を前提とする。

export const TIME_PRESETS = ['auto', 'dawn', 'day', 'dusk', 'night'];
export const WEATHER_PRESETS = ['clear', 'cloudy', 'rain', 'snow'];
export const TIME_LABELS = { auto: '自動', dawn: '朝', day: '昼', dusk: '夕', night: '夜' };
export const WEATHER_LABELS = { clear: '晴', cloudy: '曇', rain: '雨', snow: '雪' };
// 疾走感の速度フォグと天候フォグは、近い方を採用する（雨で遠景が消える）
export const fogEndCombined = (speedFogEnd, weatherFogEnd) => Math.min(speedFogEnd, weatherFogEnd);

// バイク前照灯の照射仕様。PlayCanvas のスポットライトは Entity の -Y が光軸なので、
// 前方（-Z）へ向けるには X 回転が約90°必要（-7°だとほぼ真下を照らしてしまう）。
// 87° = 水平から3°下向きロービームで、ランプ高0.82mなら光軸は約16m先の路面に当たる。
export const HEADLIGHT_BEAM = {
  eulerXDeg: 87,        // -Y光軸を前方(-Z)・3°下向きへ倒す
  downDeg: 3,
  heightM: 0.82,
  rangeM: 60,
  innerConeDeg: 9,   // ペナンブラを広く取り、照射の縁を段階的に落とす
  outerConeDeg: 44,
  intensity: 2.3,       // 夜間全開時。昼は lightingFor().headlight=0 で消灯
};
// 光軸の単位ベクトル（バイク局所座標。前方=-Z、上=+Y）
export function headlightDirection() {
  const r = HEADLIGHT_BEAM.downDeg * Math.PI / 180;
  return [0, -Math.sin(r), -Math.cos(r)];
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// 1日のキー点: hour, 太陽高度(度,概算), 方位(度,北0東90), 色まわり
// 京都付近の見た目用概算。測量・天文計算の正確さは主張しない（推定）。
const DAY_KEYS = [
  { h: 0,  elev: -18, azim: 0,   sky: [0.03, 0.05, 0.10], fog: [0.04, 0.06, 0.11], amb: [0.11, 0.13, 0.19], sun: [0.35, 0.45, 0.70], sunI: 0.15, exp: 0.78 }, // 月明かり相当。バイクがシルエット化しない程度
  { h: 5,  elev: -6,  azim: 80,  sky: [0.10, 0.13, 0.24], fog: [0.12, 0.15, 0.25], amb: [0.13, 0.15, 0.22], sun: [0.60, 0.55, 0.70], sunI: 0.14, exp: 0.78 },
  { h: 6.5,elev: 4,   azim: 95,  sky: [0.55, 0.48, 0.42], fog: [0.48, 0.42, 0.38], amb: [0.24, 0.22, 0.24], sun: [1.00, 0.62, 0.38], sunI: 0.85, exp: 0.84 },
  { h: 9,  elev: 32,  azim: 130, sky: [0.50, 0.64, 0.78], fog: [0.19, 0.31, 0.47], amb: [0.28, 0.33, 0.42], sun: [1.00, 0.94, 0.84], sunI: 1.22, exp: 0.82 },
  { h: 15, elev: 34,  azim: 225, sky: [0.48, 0.62, 0.77], fog: [0.19, 0.31, 0.47], amb: [0.28, 0.33, 0.42], sun: [1.00, 0.93, 0.82], sunI: 1.20, exp: 0.82 },
  { h: 17.5,elev: 6,  azim: 262, sky: [0.62, 0.42, 0.30], fog: [0.50, 0.38, 0.32], amb: [0.26, 0.20, 0.20], sun: [1.00, 0.55, 0.30], sunI: 0.90, exp: 0.84 },
  { h: 19, elev: -4,  azim: 278, sky: [0.14, 0.16, 0.30], fog: [0.14, 0.16, 0.28], amb: [0.14, 0.16, 0.23], sun: [0.70, 0.55, 0.65], sunI: 0.16, exp: 0.78 },
  { h: 24, elev: -18, azim: 360, sky: [0.03, 0.05, 0.10], fog: [0.04, 0.06, 0.11], amb: [0.11, 0.13, 0.19], sun: [0.35, 0.45, 0.70], sunI: 0.15, exp: 0.78 },
];

export function hourForPreset(preset, date = new Date()) {
  switch (preset) {
    case 'dawn': return 6.5;
    case 'day': return 12;
    case 'dusk': return 17.5;
    case 'night': return 21;
    default: return date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
  }
}

function dayAt(hour) {
  const h = ((hour % 24) + 24) % 24;
  let i = 0;
  while (i < DAY_KEYS.length - 2 && DAY_KEYS[i + 1].h <= h) i++;
  const a = DAY_KEYS[i], b = DAY_KEYS[i + 1];
  const t = clamp((h - a.h) / Math.max(0.001, b.h - a.h), 0, 1);
  const s = t * t * (3 - 2 * t); // smoothstepで急変を避ける
  return {
    hour: h,
    sunElevationDeg: lerp(a.elev, b.elev, s),
    sunAzimuthDeg: lerp(a.azim, b.azim, s),
    sky: mix3(a.sky, b.sky, s), fog: mix3(a.fog, b.fog, s),
    ambient: mix3(a.amb, b.amb, s), sunColor: mix3(a.sun, b.sun, s),
    sunIntensity: lerp(a.sunI, b.sunI, s), exposure: lerp(a.exp, b.exp, s),
  };
}

const WEATHER = {
  clear:  { fogEnd: 6500, fogStart: 500, sunMul: 1.00, ambMul: 1.00, grey: 0.00, particles: 0,    gripMul: 1.00 },
  cloudy: { fogEnd: 4200, fogStart: 350, sunMul: 0.55, ambMul: 0.92, grey: 0.45, particles: 0,    gripMul: 1.00 },
  rain:   { fogEnd: 2200, fogStart: 180, sunMul: 0.38, ambMul: 0.82, grey: 0.60, particles: 1500, gripMul: 0.92 }, // 3D粒子（近層+遠層）
  snow:   { fogEnd: 1800, fogStart: 150, sunMul: 0.50, ambMul: 1.05, grey: 0.35, particles: 1200, gripMul: 0.85 },
};

export function lightingFor({ preset = 'auto', weather = 'clear', date = new Date(), quality = 'standard' } = {}) {
  const base = dayAt(hourForPreset(preset, date));
  const w = WEATHER[weather] || WEATHER.clear;
  const grey = (c) => { const g = (c[0] + c[1] + c[2]) / 3; return mix3(c, [g, g, g], w.grey); };
  const night = clamp((2 - base.sunElevationDeg) / 10, 0, 1); // 夕方〜夜で1へ
  const particleScale = quality === 'high' ? 1 : quality === 'standard' ? 0.6 : 0.3;
  // PlayCanvas directional light の euler 概算（現行 50,35,0 が昼の見た目）
  const pitch = clamp(90 - Math.max(base.sunElevationDeg, -10), 8, 100);
  const yaw = base.sunAzimuthDeg - 180;
  return {
    ...base,
    weather,
    sky: grey(base.sky), fogColor: grey(base.fog),
    ambient: grey(base.ambient).map((v) => v * w.ambMul),
    sunColor: grey(base.sunColor),
    sunIntensity: base.sunIntensity * w.sunMul,
    fogStart: w.fogStart, fogEnd: w.fogEnd,
    sunEuler: [pitch, yaw, 0],
    headlight: night,          // 0..1 バイク前照灯・街灯の点灯係数
    streetlight: night,
    // 空の環境反射の強さ。夜に昼の空が映り込んで白くならないよう落とす
    envIntensity: 0.55 * clamp(base.sunIntensity, 0.2, 1) * (weather === 'clear' ? 1 : 0.7),
    particleCount: Math.round(w.particles * particleScale),
    gripMul: w.gripMul,        // 物理へ入れる場合は要実機確認（既定では未使用）
    isNight: base.sunElevationDeg < 0,
  };
}

export function nextPreset(list, current) {
  const i = list.indexOf(current);
  return list[(i + 1) % list.length];
}
