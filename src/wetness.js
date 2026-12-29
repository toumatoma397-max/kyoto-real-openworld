// 濡れ路面（ChatGPT仕様をClaudeが補完実装）
// wetness 0..1: 雨で約25秒で最大、止んだら時定数約180秒で乾燥。
// 乾状態(wetness=0)は現行素材パラメータと完全一致させる。白飛び上限として
// gloss最大0.72・metalness最大0.25・diffuseは暗くする方向のみ。
export const WET_GLOSS_MAX = 0.72;
export const WET_METALNESS_MAX = 0.25;
export function updateWetness(wetness, weather, dt) {
  const w = Math.min(1, Math.max(0, wetness || 0));
  if (weather === 'rain') return Math.min(1, w + dt / 25);
  if (weather === 'snow') return Math.min(0.35, w + dt / 120); // 雪は少しだけ湿る
  return w * Math.exp(-dt / 180);
}
// 表面ごとの濡れ方。road=アスファルト, roadLight=歩道・小径, roadDirt=土
const SURFACES = {
  road: { dry: { gloss: 0.2, metalness: 0, diffuseScale: 1 }, wet: { gloss: WET_GLOSS_MAX, metalness: WET_METALNESS_MAX, diffuseScale: 0.62 } },
  roadLight: { dry: { gloss: 0.25, metalness: 0, diffuseScale: 1 }, wet: { gloss: 0.5, metalness: 0.12, diffuseScale: 0.7 } },
  roadDirt: { dry: { gloss: 0.25, metalness: 0, diffuseScale: 1 }, wet: { gloss: 0.18, metalness: 0, diffuseScale: 0.55 } },
};
export function wetMaterialParams(surface, wetness) {
  const s = SURFACES[surface] || SURFACES.road;
  const w = Math.min(1, Math.max(0, wetness || 0));
  const mix = (a, b) => a + (b - a) * w;
  return {
    gloss: Math.min(WET_GLOSS_MAX, mix(s.dry.gloss, s.wet.gloss)),
    metalness: Math.min(WET_METALNESS_MAX, mix(s.dry.metalness, s.wet.metalness)),
    diffuseScale: mix(s.dry.diffuseScale, s.wet.diffuseScale),
  };
}
// 物理の摩擦倍率（雨で滑りやすく。土は濡れると特に落ちる）
export function wetFrictionScale(surface, wetness) {
  const w = Math.min(1, Math.max(0, wetness || 0));
  const drop = surface === 'roadDirt' ? 0.45 : surface === 'roadLight' ? 0.3 : 0.25;
  return 1 - drop * w;
}
