// 雪表現（Instagramリール「雪ラリーをリアルにする12の言葉」の手法のみ参考。
// 映像・音声は素材化していない）。
// 採用: プロシージャルノイズ（積雪色ムラ+bump）、タイヤ跡、雪煙パーティクル、
// 車体の雪付着、AO的な接地影、雪の透け感（簡易emissive）、カラーグレーディング
// （露出微調整）。見送り: 平面反射・ボリューメトリックライト・本格モーションブラー
// （iPhone性能予算。既存の速度ブラーで代替）、HDRI（既存の環境反射で代替）、
// ソフトシャドウ本格（既存影+接地影で代替）。
export const SNOW = {
  riseSec: 90,        // 雪で積もるまでの秒数
  meltTauSec: 600,    // 止んでから溶ける時定数
  trackMax: 300,      // タイヤ跡クアッド上限（1メッシュ）
  trackLifeSec: 28,
  sprayMax: 160,      // 雪煙粒子上限（1メッシュ）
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

// タイヤ跡: 1メッシュのリングバッファ。雪面に暗い帯を残し時間で消える
export function createTireTracks(pc, app) {
  const MAX = SNOW.trackMax;
  const positions = new Float32Array(MAX * 4 * 3);
  const colors = new Float32Array(MAX * 4 * 4);
  const indices = new Uint32Array(MAX * 6);
  for (let i = 0; i < MAX; i++) {
    indices.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
  }
  const mesh = new pc.Mesh(app.graphicsDevice);
  mesh.setPositions(positions); mesh.setColors(colors, 4); mesh.setIndices(indices);
  const mat = new pc.StandardMaterial();
  mat.useLighting = false;
  mat.diffuse = new pc.Color(0, 0, 0);
  mat.emissive = new pc.Color(0.32, 0.38, 0.48); // 踏まれた雪の青い影色
  mat.vertexColors = true;
  mat.opacityVertexColor = true; mat.opacityVertexColorChannel = 'a'; // whitefix2: 頂点アルファで薄く消す
  mat.blendType = pc.BLEND_NORMAL;
  mat.depthWrite = false;
  mat.depthBias = -1; mat.slopeDepthBias = -1;
  mat.cull = pc.CULLFACE_NONE;
  mat.update();
  const e = new pc.Entity('tire-tracks');
  e.addComponent('render', { meshInstances: [new pc.MeshInstance(mesh, mat)], castShadows: false });
  e.render.meshInstances[0].receiveShadow = false;
  app.root.addChild(e);
  const born = new Float64Array(MAX).fill(-1e9);
  let head = 0; const lastByLat = new Map();
  return {
    entity: e,
    // x,z中心・headingDeg・halfWidth: 跡の半幅、lateral: 中心からの横ずれ
    add(x, z, headingDeg, halfWidth, lateral, groundAt, now) {
      const rad = headingDeg * Math.PI / 180;
      const fx = -Math.sin(rad), fz = -Math.cos(rad);
      const rx = -fz, rz = fx;
      const cx = x + rx * lateral, cz = z + rz * lateral;
      const last = lastByLat.get(lateral);
      if (last && Math.hypot(cx - last[0], cz - last[1]) < 0.35) return;
      lastByLat.set(lateral, [cx, cz]);
      const i = head; head = (head + 1) % MAX;
      born[i] = now;
      const seg = 0.42; // 前後方向の長さ
      const corners = [
        [cx - rx * halfWidth - fx * seg / 2, cz - rz * halfWidth - fz * seg / 2],
        [cx + rx * halfWidth - fx * seg / 2, cz + rz * halfWidth - fz * seg / 2],
        [cx + rx * halfWidth + fx * seg / 2, cz + rz * halfWidth + fz * seg / 2],
        [cx - rx * halfWidth + fx * seg / 2, cz - rz * halfWidth + fz * seg / 2],
      ];
      corners.forEach(([px, pz], k) => {
        positions.set([px, groundAt(px, pz) + 0.035, pz], (i * 4 + k) * 3);
        colors.set([1, 1, 1, 0.5], (i * 4 + k) * 4);
      });
      mesh.setPositions(positions); mesh.setColors(colors, 4); mesh.update();
    },
    update(now) { // 古い跡を薄くして消す
      let dirty = false;
      for (let i = 0; i < MAX; i++) {
        const age = now - born[i];
        if (age < 0 || age > SNOW.trackLifeSec + 1) continue;
        const a = Math.max(0, 0.5 * (1 - age / SNOW.trackLifeSec));
        if (Math.abs(colors[i * 16 + 3] - a) > 0.01) {
          for (let k = 0; k < 4; k++) colors[i * 16 + k * 4 + 3] = a;
          dirty = true;
        }
      }
      if (dirty) { mesh.setColors(colors, 4); mesh.update(); }
    },
  };
}

// 雪煙: 後輪から舞う白い粒子（1メッシュ・ビルボード）
export function createSnowSpray(pc, app) {
  const MAX = SNOW.sprayMax;
  const positions = new Float32Array(MAX * 4 * 3);
  const colors = new Float32Array(MAX * 4 * 4);
  const indices = new Uint32Array(MAX * 6);
  for (let i = 0; i < MAX; i++) {
    indices.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
  }
  const mesh = new pc.Mesh(app.graphicsDevice);
  mesh.setPositions(positions); mesh.setColors(colors, 4); mesh.setIndices(indices);
  const mat = new pc.StandardMaterial();
  mat.useLighting = false;
  mat.diffuse = new pc.Color(0, 0, 0);
  mat.emissive = new pc.Color(0.92, 0.95, 1.0);
  mat.vertexColors = true;
  mat.opacityVertexColor = true; mat.opacityVertexColorChannel = 'a'; // whitefix2: 頂点アルファで薄く消す
  mat.blendType = pc.BLEND_NORMAL;
  mat.depthWrite = false;
  mat.cull = pc.CULLFACE_NONE;
  mat.update();
  const e = new pc.Entity('snow-spray');
  e.addComponent('render', { meshInstances: [new pc.MeshInstance(mesh, mat)], castShadows: false });
  app.root.addChild(e);
  const parts = Array.from({ length: MAX }, () => ({ life: 0, x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, size: 0.2 }));
  let head = 0, emitAcc = 0;
  return {
    entity: e,
    update(dt, { active, x, y, z, headingDeg, speed, camera }) {
      if (active && Math.abs(speed) > 2) {
        emitAcc += dt * Math.min(90, Math.abs(speed) * 7);
        const rad = headingDeg * Math.PI / 180;
        const fx = -Math.sin(rad), fz = -Math.cos(rad);
        while (emitAcc >= 1) {
          emitAcc -= 1;
          const p = parts[head]; head = (head + 1) % MAX;
          p.life = 0.55 + Math.random() * 0.5;
          p.maxLife = p.life;
          p.x = x - fx * 0.75 + (Math.random() - 0.5) * 0.25;
          p.y = y + 0.12;
          p.z = z - fz * 0.75 + (Math.random() - 0.5) * 0.25;
          const back = Math.abs(speed) * (0.22 + Math.random() * 0.2);
          p.vx = -fx * back + (Math.random() - 0.5) * 1.2;
          p.vy = 0.8 + Math.random() * 1.6;
          p.vz = -fz * back + (Math.random() - 0.5) * 1.2;
          p.size = 0.14 + Math.random() * 0.22;
        }
      }
      const cam = camera.getPosition();
      parts.forEach((p, i) => {
        if (p.life > 0) {
          p.life -= dt;
          p.vy -= 2.2 * dt; // 雪煙はゆっくり落ちる
          p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
          p.size += dt * 0.55; // 広がって薄くなる
        }
        const a = p.life > 0 ? 0.42 * Math.min(1, p.life / (p.maxLife || 1) * 1.6) : 0;
        // カメラへ向くビルボード
        let ux = cam.x - p.x, uy = cam.y - p.y, uz = cam.z - p.z;
        const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
        let rx = -uz, rz = ux;
        const rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
        const s = p.size;
        const corners = [
          [p.x - rx * s, p.y - s, p.z - rz * s], [p.x + rx * s, p.y - s, p.z + rz * s],
          [p.x + rx * s, p.y + s, p.z + rz * s], [p.x - rx * s, p.y + s, p.z - rz * s],
        ];
        corners.forEach(([px, py, pz], k) => {
          positions.set([px, py, pz], (i * 4 + k) * 3);
          colors.set([1, 1, 1, a], (i * 4 + k) * 4);
        });
      });
      mesh.setPositions(positions); mesh.setColors(colors, 4); mesh.update();
    },
  };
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
