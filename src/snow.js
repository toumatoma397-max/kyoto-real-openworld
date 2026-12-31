// 雪表現（Instagramリール「雪ラリーをリアルにする12の言葉」の手法のみ参考。
// 映像・音声は素材化していない）。
// 採用: プロシージャルノイズ（積雪色ムラ+bump）、AO的な接地影、
// 雪の透け感（簡易emissive）、カラーグレーディング。
// タイヤ跡・雪煙は透摩指示で仕様ごと削除（2026-12-31 bikefix2）。
// （露出微調整）。見送り: 平面反射・ボリューメトリックライト・本格モーションブラー
// （iPhone性能予算。既存の速度ブラーで代替）、HDRI（既存の環境反射で代替）、
// ソフトシャドウ本格（既存影+接地影で代替）。
export const SNOW = {
  riseSec: 90,        // 雪で積もるまでの秒数
  meltTauSec: 600,    // 止んでから溶ける時定数
};

// 積雪量 0..1（純関数）
export function updateSnowCover(cover, weather, dt) {
  const c = Math.min(1, Math.max(0, cover || 0));
  if (weather === 'snow') return Math.min(1, c + dt / SNOW.riseSec);
  return c * Math.exp(-dt / SNOW.meltTauSec);
}

// 表面ごとの積もり方（純関数）。wetParams は wetness.js の結果
const SNOW_SURFACES = {
  road: { factor: 0.72, color: [0.88, 0.91, 0.97], gloss: 0.38 },     // 踏み固め雪
  roadLight: { factor: 0.9, color: [0.92, 0.94, 0.99], gloss: 0.3 },
  roadDirt: { factor: 0.95, color: [0.93, 0.95, 1.0], gloss: 0.22 },
  terrain: { factor: 0.85, color: [0.94, 0.96, 1.0], gloss: 0.18 },
};
export function snowMaterialParams(surface, cover, wet, baseDiffuse) {
  const s = SNOW_SURFACES[surface] || SNOW_SURFACES.road;
  const t = Math.min(1, Math.max(0, cover || 0)) * s.factor;
  const wetDiffuse = baseDiffuse.map((b) => b * (wet?.diffuseScale ?? 1));
  return {
    diffuse: wetDiffuse.map((d, i) => d + (s.color[i] - d) * t),
    gloss: (wet?.gloss ?? 0.2) * (1 - t) + s.gloss * t,
    metalness: (wet?.metalness ?? 0) * (1 - t),
    // 雪の透け感（簡易SSS）: 昼の光でわずかに青白く発光。夜は呼び出し側で弱める
    emissiveScale: t * 0.055,
    bumpFactor: t * 0.55,
  };
}

// 雪の摩擦倍率（純関数）。既存の雨濡れ摩擦に積雪分を重ねる
export function snowFrictionScale(cover) {
  return 1 - 0.38 * Math.min(1, Math.max(0, cover || 0));
}

// プロシージャルノイズのbumpテクスチャ（雪のでこぼこ・色ムラ用、決定論的）
export function snowNoiseTexture(pc, app) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#808080'; g.fillRect(0, 0, 256, 256);
  let seed = 41;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 2600; i++) { // 柔らかい斑点（積雪のムラ）
    const x = rnd() * 256, y = rnd() * 256, r = 4 + rnd() * 18;
    const v = 96 + Math.floor(rnd() * 72);
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(${v},${v},${v},0.5)`);
    grad.addColorStop(1, `rgba(${v},${v},${v},0)`);
    g.fillStyle = grad;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  for (let i = 0; i < 9000; i++) { // 細かい粒（雪の結晶感）
    const v = 110 + Math.floor(rnd() * 90);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(rnd() * 256, rnd() * 256, 1.6, 1.6);
  }
  const t = new pc.Texture(app.graphicsDevice,
    { format: pc.PIXELFORMAT_SRGBA8, mipmaps: true, anisotropy: 4 });
  t.setSource(c);
  return t;
}

// AO的な接地影: 放射状グラデーションの暗い楕円（雪面で特に効く）
export function createGroundAO(pc, app) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(18,24,38,0.55)');
  grad.addColorStop(0.65, 'rgba(18,24,38,0.28)');
  grad.addColorStop(1, 'rgba(18,24,38,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  const tex = new pc.Texture(app.graphicsDevice, { format: pc.PIXELFORMAT_SRGBA8, mipmaps: true });
  tex.setSource(c);
  const mat = new pc.StandardMaterial();
  mat.useLighting = false;
  mat.diffuse = new pc.Color(0, 0, 0);
  mat.emissive = new pc.Color(1, 1, 1);
  mat.emissiveMap = tex;
  mat.opacityMap = tex;
  mat.blendType = pc.BLEND_NORMAL;
  mat.depthWrite = false;
  mat.depthBias = -1;
  mat.update();
  const e = new pc.Entity('ground-ao');
  e.addComponent('render', { type: 'plane', material: mat, castShadows: false });
  e.render.receiveShadow = false;
  app.root.addChild(e);
  return {
    entity: e,
    update(x, y, z, headingDeg, lengthM, widthM, strength) {
      e.enabled = strength > 0.02;
      if (!e.enabled) return;
      e.setPosition(x, y + 0.04, z);
      e.setEulerAngles(0, headingDeg, 0);
      e.setLocalScale(widthM, 1, lengthM);
      mat.opacity = Math.min(1, strength);
      mat.update();
    },
  };
}
