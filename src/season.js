// 季節・河川敷・山の木（ChatGPT共同制作モジュール仕様を既存コードへ適合）。
// season-manager / seasonal-vegetation / seasonal-ground / seasonal-particles /
// seasonal-snow / river-water-surface / riverbank-ground / riverbank-structures /
// mountain-vegetation の共通ロジック。実位置データと推定配置は分離し、
// 推定森林は既定OFF（設定「推定森林」でON）。
export const SEASON_PRESETS = ['auto', 'spring', 'summer', 'autumn', 'winter'];
export const SEASON_LABELS = { auto: '自動', spring: '春', summer: '夏', autumn: '秋', winter: '冬' };
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'];

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// 日付→季節と季節内の進行度（0..1）。京都の見た目基準の概算（推定）。
export function seasonForDate(date = new Date()) {
  const m = date.getMonth() + 1, d = date.getDate();
  const day = (m - 1) * 30.4 + d;
  // 春3/20〜、夏6/10〜、秋9/20〜、冬12/10〜（桜・紅葉・落葉の見頃寄り）
  const starts = [['spring', 79], ['summer', 161], ['autumn', 263], ['winter', 344]];
  let season = 'winter', start = 344 - 365;
  for (const [s, st] of starts) if (day >= st) { season = s; start = st; }
  const next = starts[(starts.findIndex(([s]) => s === season) + 1) % 4][1];
  const span = ((next - start) + 365) % 365 || 90;
  return { season, progress: clamp((day - start) / span, 0, 1) };
}
export function resolveSeason(preset, date = new Date()) {
  if (SEASONS.includes(preset)) return { season: preset, progress: 0.5, preset };
  return { ...seasonForDate(date), preset: 'auto' };
}

// 樹冠色（sRGB見た目値、alpha付き）。hash 0..1 で個体差。
// evergreen=常緑（冬も緑を維持）。snow=枝・樹冠の積雪量0..1。
export function canopyColor(season, hash = 0.5, { evergreen = false, snow = 0 } = {}) {
  let c;
  if (evergreen) {
    c = season === 'winter' ? [0.13, 0.28, 0.17] : season === 'spring' ? [0.20, 0.40, 0.20]
      : season === 'autumn' ? [0.16, 0.34, 0.18] : [0.16, 0.36, 0.19];
  } else if (season === 'spring') {
    // 約1/4を桜（淡い桃色）、他は新緑
    c = hash < 0.25 ? [0.94, 0.76, 0.82] : hash < 0.6 ? [0.42, 0.62, 0.30] : [0.34, 0.56, 0.28];
  } else if (season === 'autumn') {
    c = hash < 0.35 ? [0.78, 0.32, 0.14] : hash < 0.65 ? [0.86, 0.52, 0.16]
      : hash < 0.85 ? [0.72, 0.58, 0.20] : [0.45, 0.52, 0.24];
  } else if (season === 'winter') {
    c = [0.36, 0.30, 0.24]; // 落葉後の枝色（樹冠は小さく描く側で調整）
  } else {
    c = hash < 0.33 ? [0.24, 0.42, 0.22] : hash < 0.66 ? [0.18, 0.36, 0.18] : [0.34, 0.50, 0.22];
  }
  if (snow > 0) c = mix(c, [0.92, 0.94, 0.98], clamp(snow, 0, 1) * 0.75);
  return [...c, 1];
}
export const isEvergreen = (hash) => hash >= 0.72; // 個体差の約28%を常緑とみなす（推定）
// 冬の落葉: 落葉樹の樹冠スケール（常緑は1）
export const canopyScale = (season, evergreen) =>
  season === 'winter' && !evergreen ? 0.42 : season === 'spring' ? 0.92 : 1;

// 地面の季節色変換（sRGB値→sRGB値）。codeは土地利用コード。
export function seasonalGroundColor(code, c, season, hash = 0.5) {
  if (code === 6) { // 水面: 冬は寒色、夏は青緑寄り
    return season === 'winter' ? mix(c, [0.22, 0.36, 0.50], 0.5)
      : season === 'summer' ? mix(c, [0.12, 0.40, 0.44], 0.35) : c;
  }
  const veg = [1, 3, 4, 5, 9, 10].includes(code);
  if (season === 'spring') return veg ? mix(c, [0.45, 0.62, 0.30], 0.35) : c;
  if (season === 'autumn') {
    if (code === 1) return mix(c, hash < 0.5 ? [0.62, 0.36, 0.16] : [0.55, 0.42, 0.18], 0.55); // 山の紅葉
    if (veg) return mix(c, [0.58, 0.48, 0.24], 0.45); // 枯れ草・落ち葉色
    if (code === 2) return mix(c, [0.62, 0.54, 0.30], 0.4);
    return c;
  }
  if (season === 'winter') {
    if (code === 1) return mix(c, [0.24, 0.30, 0.24], 0.5); // 落葉した山肌
    if (veg) return mix(c, [0.52, 0.50, 0.36], 0.55); // 枯れた草地
    if (code === 2) return mix(c, [0.55, 0.50, 0.38], 0.45);
    return c;
  }
  return c; // 夏は現行パレットそのまま
}
// 落ち葉絨毯の色（秋・冬、実在木の下）
export const leafLitterColor = (hash) =>
  [...(hash < 0.5 ? [0.66, 0.38, 0.16] : [0.72, 0.50, 0.20]), 1];

// 舞う粒子: 春=桜花びら、秋=紅葉、冬=枯れ葉（少なめ）、夏=なし
export function particleKindFor(season) {
  return season === 'spring' ? 'petal' : season === 'autumn' ? 'leaf'
    : season === 'winter' ? 'deadleaf' : null;
}
export const particleCapFor = (quality) =>
  quality === 'high' ? 220 : quality === 'standard' ? 140 : 80;
// 推定森林の上限（3x3窓全体。京都中心部では土地利用が住宅地のためほぼ出ない）
export const forestCapFor = (quality) =>
  quality === 'high' ? 2600 : quality === 'standard' ? 1600 : 900;

// 河川構造物レコード正規化（ChatGPT版の既知バグ修正: type省略記法ではなく
// record.type を明示的に読む）
export function normalizeRiverRecord(record) {
  if (!record || typeof record !== 'object') return null;
  const type = record.type;
  if (!['levee', 'revetment', 'stairs', 'slope', 'path', 'grass'].includes(type)) return null;
  return {
    type,
    verified: record.verified === true,
    estimated: record.estimated === true,
    evidenceRef: record.evidenceRef || null,
  };
}

// 水面の流れテクスチャ（手続き生成。UVスクロールで流れを表す土台）
export function waterFlowTexture(pc, app) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#9db8c8'; g.fillRect(0, 0, 256, 256);
  let seed = 97;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 220; i++) { // 流れ方向（縦）の筋
    const x = rnd() * 256, y = rnd() * 256, len = 18 + rnd() * 60;
    const v = 140 + Math.floor(rnd() * 90);
    g.strokeStyle = `rgba(${v},${v + 12},${v + 24},0.55)`;
    g.lineWidth = 1 + rnd() * 2.2;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 6, y + len); g.stroke();
  }
  const t = new pc.Texture(app.graphicsDevice,
    { format: pc.PIXELFORMAT_SRGBA8, mipmaps: true, anisotropy: 4, addressU: pc.ADDRESS_REPEAT, addressV: pc.ADDRESS_REPEAT });
  t.setSource(c);
  return t;
}

// 桜花びら・紅葉・枯れ葉が舞う粒子（1メッシュ・ビルボード、品質連動上限）
export function createSeasonParticles(pc, app) {
  const MAX = 220;
  const positions = new Float32Array(MAX * 4 * 3);
  const colors = new Float32Array(MAX * 4 * 4);
  const indices = new Uint32Array(MAX * 6);
  for (let i = 0; i < MAX; i++) indices.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
  const mesh = new pc.Mesh(app.graphicsDevice);
  mesh.setPositions(positions); mesh.setColors(colors, 4); mesh.setIndices(indices);
  const mat = new pc.StandardMaterial();
  mat.useLighting = false;
  mat.diffuse = new pc.Color(0, 0, 0);
  mat.emissive = new pc.Color(1, 1, 1);
  mat.vertexColors = true;
  mat.blendType = pc.BLEND_NORMAL;
  mat.depthWrite = false;
  mat.cull = pc.CULLFACE_NONE;
  mat.update();
  const e = new pc.Entity('season-particles');
  e.addComponent('render', { meshInstances: [new pc.MeshInstance(mesh, mat)], castShadows: false });
  e.enabled = false;
  app.root.addChild(e);
  const PALETTES = {
    petal: [[0.98, 0.82, 0.88], [0.96, 0.74, 0.82], [1, 0.9, 0.93]],
    leaf: [[0.85, 0.38, 0.14], [0.9, 0.55, 0.16], [0.75, 0.28, 0.12]],
    deadleaf: [[0.62, 0.45, 0.24], [0.55, 0.4, 0.22], [0.68, 0.52, 0.3]],
  };
  const parts = Array.from({ length: MAX }, () => ({ life: 0, x: 0, y: -10, z: 0, ph: Math.random() * 7, size: 0.09, col: [1, 1, 1] }));
  let head = 0, emitAcc = 0, time = 0;
  return {
    entity: e,
    update(dt, { kind, cap, x, y, z, camera, weather }) {
      const active = !!kind && weather !== 'rain';
      e.enabled = active;
      if (!active) return;
      time += dt;
      const rate = kind === 'deadleaf' ? 7 : 16;
      emitAcc += dt * rate;
      while (emitAcc >= 1) {
        emitAcc -= 1;
        const p = parts[head]; head = (head + 1) % Math.max(1, Math.min(MAX, cap));
        p.life = 5 + Math.random() * 4;
        p.x = x + (Math.random() - 0.5) * 46;
        p.z = z + (Math.random() - 0.5) * 46;
        p.y = y + 2.5 + Math.random() * 6;
        p.size = 0.07 + Math.random() * 0.07;
        p.col = PALETTES[kind][Math.floor(Math.random() * 3)];
      }
      const cam = camera.getPosition();
      parts.forEach((p, i) => {
        if (p.life > 0) {
          p.life -= dt;
          p.y -= dt * (kind === 'petal' ? 0.55 : 0.8);
          p.x += Math.sin(time * 1.7 + p.ph) * dt * 1.1 + dt * 0.7; // 風＋揺れ
          p.z += Math.cos(time * 1.3 + p.ph) * dt * 0.9;
          if (p.y < y + 0.1) p.life = Math.min(p.life, 0.4);
        }
        const a = p.life > 0 ? Math.min(0.92, p.life) : 0;
        let ux = cam.x - p.x, uz = cam.z - p.z;
        const ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul;
        const rx = -uz, rz = ux, s = p.size;
        const spin = Math.sin(time * 3 + p.ph) * s;
        const corners = [
          [p.x - rx * s, p.y - spin, p.z - rz * s], [p.x + rx * s, p.y + spin, p.z + rz * s],
          [p.x + rx * s, p.y + s, p.z + rz * s], [p.x - rx * s, p.y + s, p.z - rz * s],
        ];
        corners.forEach(([px, py, pz], k) => {
          positions.set([px, py, pz], (i * 4 + k) * 3);
          colors.set([p.col[0], p.col[1], p.col[2], a], (i * 4 + k) * 4);
        });
      });
      mesh.setPositions(positions); mesh.setColors(colors, 4); mesh.update();
    },
  };
}
