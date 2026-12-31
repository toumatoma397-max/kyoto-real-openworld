// ?tree=real: 幹・枝はZIPのGLBのまま、葉だけを「葉の房」テクスチャの板に置き換える。
// 外部画像は使わずCanvasで生成。配置・本数・風揺れは trees-alt.js と共通。
const TINT = {
  zelkova: { spring: ['#7da83a', '#98bd4a'], summer: ['#3f6b25', '#5d8a32', '#79a043'], autumn: ['#a85a22', '#c47a2a', '#8f4a20'] },
  cherry: { spring: ['#f6c9d6', '#fbe3ea', '#eda9bf'], summer: ['#3d6a28', '#578530', '#6f9a3c'], autumn: ['#b8461f', '#d0702a', '#a3531f'] },
  ginkgo: { spring: ['#86b63c', '#a3c94e'], summer: ['#557f2a', '#719c36', '#8db148'], autumn: ['#e2b51e', '#f0ca36', '#cf9c17'] },
  maple: { spring: ['#72a636', '#90bd45'], summer: ['#456f27', '#618c30', '#7ca23d'], autumn: ['#b01f17', '#d2391a', '#e0681f'] },
};

function drawLeaf(g, species, blossom, r) {
  g.beginPath();
  if (blossom) {
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * Math.PI * 2;
      g.moveTo(0, 0);
      g.ellipse(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5, r * 0.5, r * 0.34, a, 0, Math.PI * 2);
    }
  } else if (species === 'maple') {
    for (let i = 0; i <= 10; i++) {
      const a = -Math.PI / 2 + i / 10 * Math.PI * 2, k = i % 2 ? r * 0.35 : r * (i === 4 || i === 6 ? 0.8 : 1.15);
      g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * k, Math.sin(a) * k);
    }
  } else if (species === 'ginkgo') {
    g.moveTo(0, r);
    g.arc(0, r * 0.2, r, Math.PI * 1.1, Math.PI * 1.46);
    g.lineTo(0, -r * 0.35);
    g.arc(0, r * 0.2, r, Math.PI * 1.54, Math.PI * 1.9);
  } else {
    const w = species === 'cherry' ? 0.46 : 0.55;
    g.moveTo(0, -r * 1.15);
    g.quadraticCurveTo(r * w * 1.5, -r * 0.2, 0, r);
    g.quadraticCurveTo(-r * w * 1.5, -r * 0.2, 0, -r * 1.15);
  }
  g.fill();
}

const rng = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function makeMaterial(pc, device, species, season) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d'), rand = rng(species.length * 977 + season.length);
  const colors = TINT[species][season], blossom = species === 'cherry' && season === 'spring';
  for (let i = 0; i < 90; i++) {
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * 100;
    g.save();
    g.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d);
    g.rotate(rand() * Math.PI * 2);
    g.fillStyle = colors[Math.floor(rand() * colors.length)];
    drawLeaf(g, species, blossom, 15 + rand() * 6);
    g.restore();
  }
  const tex = new pc.Texture(device, { width: 256, height: 256, format: pc.PIXELFORMAT_SRGBA8 });
  tex.setSource(c);
  const m = new pc.StandardMaterial();
  m.diffuseMap = tex;
  m.opacityMap = tex;
  m.opacityMapChannel = 'a';
  m.alphaTest = 0.4;
  m.cull = pc.CULLFACE_NONE;
  m.useMetalness = true;
  m.metalness = 0;
  m.gloss = 0.15;
  m.update();
  return m;
}

// 元の葉の頂点位置から房の中心を抜き出し、向きと大きさをばらした板を作る
function makeCards(pc, device, source, count) {
  const p = [];
  source.getPositions(p);
  const nv = p.length / 3, rand = rng(nv);
  const mid = [0, 0, 0];
  for (let i = 0; i < p.length; i++) mid[i % 3] += p[i] / nv;
  const pos = [], nor = [], uv = [], idx = [];
  for (let n = 0; n < count; n++) {
    const v = Math.floor(rand() * nv) * 3;
    const center = [0, 1, 2].map((k) => p[v + k] + (rand() - 0.5) * 0.3);
    const a = new pc.Vec3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
    const b = new pc.Vec3(rand() - 0.5, rand() - 0.5, rand() - 0.5);
    b.sub(a.clone().mulScalar(a.dot(b))).normalize();
    const half = (0.26 + rand() * 0.14) * Math.sqrt(650 / count);
    // 法線は樹冠の外向き（GLBはZ-up）。板ごとの明暗のちらつきを抑える
    const out = new pc.Vec3(center[0] - mid[0], center[1] - mid[1], center[2] - mid[2] + 0.8).normalize();
    for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pos.push(center[0] + (a.x * s + b.x * t) * half, center[1] + (a.y * s + b.y * t) * half,
        center[2] + (a.z * s + b.z * t) * half);
      nor.push(out.x, out.y, out.z);
      uv.push((s + 1) / 2, (t + 1) / 2);
    }
    const q = n * 4;
    idx.push(q, q + 1, q + 2, q, q + 2, q + 3);
  }
  const mesh = new pc.Mesh(device);
  mesh.setPositions(pos);
  mesh.setNormals(nor);
  mesh.setUvs(0, uv);
  mesh.setIndices(idx);
  mesh.update();
  return mesh;
}

export const REAL_CARDS = { near: 650, mid: 260 };

// treerealall1: 結合メッシュ葉カード用アトラス（列=ケヤキ/桜/イチョウ/モミジ/常緑）。
// 季節ごとに1枚。雪のときは上部に白い葉を混ぜて積雪感を出す（頂点色では
// テクスチャを明るくできないため素材側で表現）。
const EVERGREEN_TINT = { spring: ['#2e5c26', '#3f7531', '#548c3c'], summer: ['#274f22', '#35652c', '#477c36'],
  autumn: ['#2a5524', '#3a6b2e', '#4c7f38'], winter: ['#234a20', '#305e2a', '#406f34'] };
export function makeLeafCardMaterial(pc, device, season, snow = 0) {
  const cell = 256, c = document.createElement('canvas');
  c.width = cell * 5; c.height = cell;
  const g = c.getContext('2d');
  const speciesList = ['zelkova', 'cherry', 'ginkgo', 'maple', 'evergreen'];
  speciesList.forEach((species, ci) => {
    const rand = rng((ci + 1) * 7919 + season.length * 131);
    const colors = species === 'evergreen' ? EVERGREEN_TINT[season]
      : TINT[species][season === 'winter' ? 'summer' : season];
    const blossom = species === 'cherry' && season === 'spring';
    for (let i = 0; i < 110; i++) {
      const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * 104;
      const x = ci * cell + 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d;
      g.save(); g.translate(x, y); g.rotate(rand() * Math.PI * 2);
      g.fillStyle = snow > 0.25 && rand() < snow * 0.35 ? '#eef3f8'
        : colors[Math.floor(rand() * colors.length)];
      drawLeaf(g, species === 'evergreen' ? 'zelkova' : species, blossom, 16 + rand() * 7);
      g.restore();
    }
  });
  const tex = new pc.Texture(device, { width: c.width, height: c.height, format: pc.PIXELFORMAT_SRGBA8 });
  tex.setSource(c);
  const m = new pc.StandardMaterial();
  m.diffuseMap = tex; m.opacityMap = tex; m.opacityMapChannel = 'a';
  m.alphaTest = 0.38; m.cull = pc.CULLFACE_NONE;
  m.vertexColors = true; m.diffuseVertexColor = true; // whitefix2: 頂点色ティントを効かせる
  m.useMetalness = true; m.metalness = 0; m.gloss = 0.15;
  m.update();
  return m;
}

export function createFoliageSwap(pc, app, getSeason) {
  const materials = new Map(), meshes = new Map();
  return (entity, file, tier) => {
    const [, species] = file.split('_');
    const season = getSeason();
    for (const render of entity.findComponents('render')) {
      for (const mi of render.meshInstances) {
        const name = mi.node.name;
        if (name !== 'species_specific_foliage' && name !== 'sakura_flowers') continue;
        const mk = `${species}_${season}`;
        if (!materials.has(mk)) materials.set(mk, makeMaterial(pc, app.graphicsDevice, species, season));
        const gk = `${file}_${name}`;
        if (!meshes.has(gk)) {
          const mesh = makeCards(pc, app.graphicsDevice, mi.mesh, REAL_CARDS[tier]);
          mesh.incRefCount(); // 区画を作り直しても再利用する
          meshes.set(gk, mesh);
        }
        // mi.mesh の差し替えではUVの有無が反映されないため作り直す
        render.meshInstances = [new pc.MeshInstance(meshes.get(gk), materials.get(mk), mi.node)];
      }
    }
  };
}
