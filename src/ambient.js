// 環境音の純粋パラメータ（テスト可能に分離）。音そのものは speedfx.js の
// createEngineAudio が同じ AudioContext / master gain で合成する（外部音源なし）。
// 場所・時間帯・天候・速度で各層の強さを決める。数値は演出上の推定値。
import { clamp } from './util.js?v=util1';

const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// 時刻(0..24) -> 昼の明るさ係数と夜係数。朝5時半〜7時半に明け、17時〜19時に暮れる
export function dayNightFactors(hour) {
  const h = ((hour ?? 12) % 24 + 24) % 24;
  const day = smooth(5.5, 7.5, h) * (1 - smooth(17, 19, h));
  return { day, night: 1 - day };
}

// 市街度 0..1: 地名（京都市は市街寄り、亀岡市は郊外寄り）と
// 読み込み窓内の建物密度を合わせる。どちらか一方だけに頼らない
export function urbanFactor(placeName = '', buildingCount = 0) {
  const byPlace = /京都市/.test(placeName) ? 0.85 : /亀岡市/.test(placeName) ? 0.35 : 0.45;
  const byDensity = clamp((buildingCount - 200) / 1600, 0, 1);
  return clamp(byPlace * 0.55 + byDensity * 0.45, 0, 1);
}

// 水路ライン群（world.lines の kind='water'）までの最短距離(m)。
// maxDist より遠い区間は粗く切り捨てる（1秒に1回程度の呼び出し前提）
export function nearestWaterDistance(lines, x, z, maxDist = 160) {
  let best = Infinity;
  for (const l of lines || []) {
    if (l.kind !== 'water' || !l.p) continue;
    for (let k = 1; k < l.p.length; k++) {
      const [ax, az] = l.p[k - 1], [bx, bz] = l.p[k];
      if (Math.min(ax, bx) - x > maxDist || x - Math.max(ax, bx) > maxDist
        || Math.min(az, bz) - z > maxDist || z - Math.max(az, bz) > maxDist) continue;
      const dx = bx - ax, dz = bz - az;
      const len2 = dx * dx + dz * dz || 1;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / len2, 0, 1);
      const d = Math.hypot(x - (ax + dx * t), z - (az + dz * t)) - (l.w || 4) / 2;
      if (d < best) best = d;
    }
  }
  return Math.max(0, best);
}

// 各層の目標ゲイン。エンジン音・風切り音に埋もれる高速域では
// 鳥・虫・生活音を落とし、川音だけは近ければ残す
export function ambientParams({ hour = 12, weather = 'clear', urban = 0.4,
  waterDist = Infinity, speedMs = 0, enabled = true } = {}) {
  if (!enabled) return { bird: 0, insect: 0, leaves: 0, river: 0, city: 0, birdRate: 0 };
  const { day, night } = dayNightFactors(hour);
  const u = clamp(urban, 0, 1);
  const v = Math.abs(speedMs);
  const mask = 1 / (1 + v / 7);          // 走行音に埋もれる分
  const maskSoft = 1 / (1 + v / 16);
  const wBird = { clear: 1, cloudy: 0.55, rain: 0.04, snow: 0.12 }[weather] ?? 1;
  const wInsect = { clear: 1, cloudy: 0.8, rain: 0.05, snow: 0 }[weather] ?? 1;
  const wLeaves = { clear: 0.7, cloudy: 1, rain: 0.5, snow: 0.25 }[weather] ?? 0.7;
  const riverNear = Number.isFinite(waterDist)
    ? clamp(1 - waterDist / 130, 0, 1) ** 1.4 : 0;
  return {
    // 鳥のさえずり（間欠音の最大ゲインと、1分あたりの鳴き始め回数の目安）
    bird: 0.055 * day * (1 - u * 0.55) * wBird * mask,
    birdRate: 7 * day * (1 - u * 0.45) * wBird * mask,
    // 夜の虫の音（郊外ほど強い）
    insect: 0.020 * night * (1 - u * 0.5) * wInsect * mask,
    // 木々のざわめき（風。市街では弱く、曇天で少し強い）
    leaves: 0.040 * (1 - u * 0.45) * wLeaves * maskSoft,
    // 河川のせせらぎ（水辺130m以内で近づくほど大きい）
    river: 0.105 * riverNear * maskSoft,
    // 市街の遠い生活音（車の走行音などの低いうなり）
    city: 0.050 * u * (0.35 + day * 0.65) * (weather === 'rain' ? 0.7 : 1) * mask,
  };
}
