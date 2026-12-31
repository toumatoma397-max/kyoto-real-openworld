// GTA風「駐車場から引き出す」車両ガレージ (garage1、透摩提案)。
// 場所は実在のワールドタワー駐車場 (OSM amenity=parking、亀岡駅南
// x約-30..80 / z約69..135 の敷地ポリゴン内、建物・道路を避けた区画)。
// 区画割り・並べ方・名札は推定 (実区画データは無い)。
// 全車両を原寸モデルで常時並べると約270万面になるため、遠くは
// シルエット+名札、近づいた車両だけ実モデルへ差し替える (main.js側)。
// 駐車場固定ではなく、設定選択+どこでも呼び出しも併用する (透摩指摘)。

export const GARAGE_LOT = {
  name: 'ワールドタワー駐車場',
  // 入口 (西側の通路、東向き)。ワープ着地点
  entrance: { x: 0, z: 94, headingDeg: -90 },
  // アスファルト区画 (描画用)。北の道路 z約73、南の建物 z117以南を避ける
  slab: { x0: -2, x1: 52, z0: 79, z1: 109 },
  aisleZ: 94,
};

// 車13種+バイク2種。idは vehicles.js の CAR_OPTIONS / BIKE_OPTIONS と一致
// (tests/garage.test.mjs で照合)。北列は南向き (通路へ頭出し)、
// 南列は北向き。バイクは東端。
const CAR_IDS = [
  'gtr-ciasny', 'gtr-meshy', 'nsx', 'rx7', 'r34', 'gallardo', 'countach',
  'huracan', 'porsche911', 'ferrari348', 'mclarenp1', 'mustang', 'audir8',
];
const BIKE_IDS = ['meshy', 'zx6r'];

export const GARAGE_BAYS = [
  ...CAR_IDS.slice(0, 7).map((id, i) => ({
    id, kind: 'car', x: 5 + i * 6, z: 84.5, headingDeg: 180, row: 'north',
  })),
  ...CAR_IDS.slice(7).map((id, i) => ({
    id, kind: 'car', x: 5 + i * 6, z: 103.5, headingDeg: 0, row: 'south',
  })),
  ...BIKE_IDS.map((id, i) => ({
    id, kind: 'bike', x: 47.5, z: 89 + i * 10, headingDeg: 90, row: 'east',
  })),
];

export const bayFor = (id) => GARAGE_BAYS.find((b) => b.id === id) || null;

// 近づいた区画 (引き出しプロンプト用)。dist以内で最も近いもの
export function nearestBay(x, z, maxDist = 4.2) {
  let best = null;
  for (const b of GARAGE_BAYS) {
    const d = Math.hypot(x - b.x, z - b.z);
    if (d <= maxDist && (!best || d < best.dist)) best = { ...b, dist: d };
  }
  return best;
}

// 実モデル表示の対象: 近い順に maxCount 台まで (負荷対策)。
// 使用中 (outIds) の区画は空として扱い、表示対象から外す。
export function displayBays(x, z, { maxDist = 34, maxCount = 3, outIds = [] } = {}) {
  const out = new Set(outIds);
  return GARAGE_BAYS
    .filter((b) => !out.has(b.id))
    .map((b) => ({ ...b, dist: Math.hypot(x - b.x, z - b.z) }))
    .filter((b) => b.dist <= maxDist)
    .sort((a, b) => a.dist - b.dist)
    .slice(0, maxCount);
}

// どこでも呼び出し: 現在地近くの道路 (nearestRoad結果) へ車両を出す位置。
// 道路が取れない場合は現在地の後方へ置く。
export function summonPose(pos, headingDeg, road) {
  if (road) return { x: road.x, z: road.z, y: road.y, heading: road.headingDeg };
  const rad = headingDeg * Math.PI / 180;
  return {
    x: pos.x + Math.sin(rad) * 4, z: pos.z + Math.cos(rad) * 4,
    y: pos.y, heading: headingDeg,
  };
}

// ---- 描画 (PlayCanvas)。シルエット+名札+区画線。実モデルはmain側 ----
function stdMat(pc, r, g, b, opts = {}) {
  const m = new pc.StandardMaterial();
  m.diffuse = new pc.Color(r, g, b);
  if (opts.metalness !== undefined) m.metalness = opts.metalness;
  if (opts.gloss !== undefined) m.gloss = opts.gloss;
  if (opts.opacity !== undefined) { m.opacity = opts.opacity; m.blendType = pc.BLEND_NORMAL; }
  if (opts.emissive) m.emissive = new pc.Color(...opts.emissive);
  m.update();
  return m;
}

function plateTexture(pc, app, label) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = '#10141acc'; g.fillRect(0, 0, 512, 96);
  g.strokeStyle = '#ffffff88'; g.lineWidth = 4; g.strokeRect(4, 4, 504, 88);
  g.fillStyle = '#fff'; g.font = 'bold 44px sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(label, 256, 50, 488);
  const t = new pc.Texture(app.graphicsDevice, {
    width: 512, height: 96, format: pc.PIXELFORMAT_SRGBA8, mipmaps: true, anisotropy: 4,
  });
  t.flipY = true;
  t.setSource(c);
  return t;
}

// labels: id -> 表示名。heightAt(x,z) で接地 (world未読込時は0)。
export function buildGarage(pc, app, labels, heightAt) {
  const root = new pc.Entity('garage');
  app.root.addChild(root);
  const mats = {
    asphalt: stdMat(pc, 0.16, 0.16, 0.17, { gloss: 0.15 }),
    line: stdMat(pc, 0.92, 0.92, 0.9),
    accent: stdMat(pc, 0.75, 0.12, 0.14, { emissive: [0.25, 0.02, 0.02] }),
    body: stdMat(pc, 0.10, 0.11, 0.13, { metalness: 0.35, gloss: 0.55, opacity: 0.92 }),
    glass: stdMat(pc, 0.16, 0.24, 0.34, { metalness: 0.2, gloss: 0.85, opacity: 0.92 }),
    tire: stdMat(pc, 0.04, 0.04, 0.04),
    pole: stdMat(pc, 0.45, 0.47, 0.5, { metalness: 0.7, gloss: 0.6 }),
  };
  const box = (parent, material, sx, sy, sz, x, y, z, ry = 0) => {
    const e = new pc.Entity();
    e.addComponent('render', { type: 'box', material, castShadows: false });
    e.setLocalScale(sx, sy, sz);
    e.setLocalPosition(x, y, z);
    if (ry) e.setLocalEulerAngles(0, ry, 0);
    parent.addChild(e);
    return e;
  };
  const groundY = (x, z) => (heightAt ? heightAt(x, z) : 0);
  const { slab } = GARAGE_LOT;
  const cy = groundY((slab.x0 + slab.x1) / 2, (slab.z0 + slab.z1) / 2);
  // アスファルト盤 (既存の駐車場地面色の上に重ねて区画を読みやすくする)
  const slabEnt = box(root, mats.asphalt, slab.x1 - slab.x0, 0.06, slab.z1 - slab.z0,
    (slab.x0 + slab.x1) / 2, cy + 0.03, (slab.z0 + slab.z1) / 2);
  // 通路の中央線 (赤アクセント)
  const accentEnt = box(root, mats.accent, slab.x1 - slab.x0 - 4, 0.02, 0.18,
    (slab.x0 + slab.x1) / 2, cy + 0.075, GARAGE_LOT.aisleZ);

  const silhouettes = new Map();
  for (const bay of GARAGE_BAYS) {
    const y = groundY(bay.x, bay.z);
    const g = new pc.Entity(`garage-bay-${bay.id}`);
    g.setPosition(bay.x, y, bay.z);
    g.setEulerAngles(0, bay.headingDeg, 0);
    root.addChild(g);
    // 区画線 (車は2.6x5.2m、バイクは1.4x2.6m)
    const [bw, bl] = bay.kind === 'car' ? [2.6, 5.2] : [1.4, 2.6];
    for (const s of [-1, 1]) box(g, mats.line, 0.12, 0.02, bl, s * bw / 2, 0.075, 0);
    box(g, mats.line, bw, 0.02, 0.12, 0, 0.075, bl / 2); // 奥の線 (頭側は開ける)
    // シルエット (実モデル表示時はmain側で隠す)
    const sil = new pc.Entity(`garage-sil-${bay.id}`);
    g.addChild(sil);
    if (bay.kind === 'car') {
      box(sil, mats.body, 1.84, 0.52, 4.55, 0, 0.46, 0);
      box(sil, mats.body, 1.78, 0.34, 1.5, 0, 0.82, -1.35); // ボンネット側
      box(sil, mats.glass, 1.62, 0.46, 2.0, 0, 0.92, 0.35); // キャビン
      for (const sx of [-0.82, 0.82]) for (const sz of [-1.45, 1.45]) {
        const w = new pc.Entity();
        w.addComponent('render', { type: 'cylinder', material: mats.tire, castShadows: false });
        w.setLocalScale(0.26, 0.24, 0.66);
        w.setLocalPosition(sx, 0.33, sz);
        w.setLocalEulerAngles(0, 0, 90);
        sil.addChild(w);
      }
    } else {
      box(sil, mats.body, 0.34, 0.5, 1.7, 0, 0.62, 0.1);
      box(sil, mats.glass, 0.4, 0.42, 0.7, 0, 0.92, -0.55);
      for (const sz of [-0.72, 0.72]) {
        const w = new pc.Entity();
        w.addComponent('render', { type: 'cylinder', material: mats.tire, castShadows: false });
        w.setLocalScale(0.14, 0.1, 0.62);
        w.setLocalPosition(0, 0.31, sz);
        w.setLocalEulerAngles(0, 0, 90);
        sil.addChild(w);
      }
    }
    silhouettes.set(bay.id, sil);
    // 名札 (区画の奥、通路から読める向き)
    const label = labels[bay.id] || bay.id;
    const tex = plateTexture(pc, app, label);
    const pm = Object.assign(new pc.StandardMaterial(), {
      useLighting: false, diffuse: new pc.Color(0, 0, 0),
      emissive: new pc.Color(1, 1, 1), emissiveMap: tex,
      opacityMap: tex, blendType: pc.BLEND_NORMAL, depthWrite: false,
      cull: pc.CULLFACE_NONE,
    });
    pm.update();
    box(g, mats.pole, 0.07, 1.5, 0.07, 0, 0.75, bl / 2 + 0.35);
    const plate = new pc.Entity(`garage-plate-${bay.id}`);
    plate.addComponent('render', { type: 'plane', material: pm, castShadows: false });
    plate.setLocalScale(2.6, 1, 0.49);
    // 区画の奥に置き、通路側へ向ける (ワールド座標でlookAt)
    const back = bay.row === 'north' ? -1 : bay.row === 'south' ? 1 : 0;
    const px = bay.row === 'east' ? bay.x + 1.7 : bay.x;
    const pz = bay.row === 'east' ? bay.z : bay.z + back * (bl / 2 + 0.35);
    plate.setPosition(px, y + 1.72, pz);
    root.addChild(plate);
    plate.lookAt(bay.row === 'east' ? px - 10 : px, y + 1.72, GARAGE_LOT.aisleZ);
    plate.rotateLocal(90, 0, 0); // planeを立てて通路へ向ける
    plate._bay = bay; plate._px = px; plate._pz = pz;
  }
  // 入口サイン
  const signTex = plateTexture(pc, app, 'P 車両駐車場');
  const sm = Object.assign(new pc.StandardMaterial(), {
    useLighting: false, diffuse: new pc.Color(0, 0, 0),
    emissive: new pc.Color(1, 1, 1), emissiveMap: signTex,
    opacityMap: signTex, blendType: pc.BLEND_NORMAL, depthWrite: false,
    cull: pc.CULLFACE_NONE,
  });
  sm.update();
  const ey = groundY(GARAGE_LOT.entrance.x, GARAGE_LOT.entrance.z);
  const signPole = box(root, mats.pole, 0.09, 2.6, 0.09, GARAGE_LOT.entrance.x - 1, ey + 1.3, GARAGE_LOT.aisleZ - 4);
  const sign = new pc.Entity('garage-sign');
  sign.addComponent('render', { type: 'plane', material: sm, castShadows: false });
  sign.setLocalScale(3.4, 1, 0.64);
  sign.setPosition(GARAGE_LOT.entrance.x - 1, ey + 2.9, GARAGE_LOT.aisleZ - 4);
  root.addChild(sign);
  sign.lookAt(GARAGE_LOT.entrance.x - 11, ey + 2.9, GARAGE_LOT.aisleZ - 4);
  sign.rotateLocal(90, 0, 0);

  return {
    root,
    // 使用中・実モデル表示中の区画はシルエットを隠す
    setSilhouetteVisible(id, visible) {
      const s = silhouettes.get(id);
      if (s) s.enabled = !!visible;
    },
    // 地形読み込み後に接地し直す (起動時はworld未読込のため)
    reground(heightAtFn) {
      const { slab } = GARAGE_LOT;
      const cy2 = heightAtFn((slab.x0 + slab.x1) / 2, (slab.z0 + slab.z1) / 2);
      slabEnt.setPosition((slab.x0 + slab.x1) / 2, cy2 + 0.03, (slab.z0 + slab.z1) / 2);
      accentEnt.setPosition((slab.x0 + slab.x1) / 2, cy2 + 0.075, GARAGE_LOT.aisleZ);
      const ey2 = heightAtFn(GARAGE_LOT.entrance.x, GARAGE_LOT.aisleZ - 4);
      signPole.setPosition(GARAGE_LOT.entrance.x - 1, ey2 + 1.3, GARAGE_LOT.aisleZ - 4);
      sign.setPosition(GARAGE_LOT.entrance.x - 1, ey2 + 2.9, GARAGE_LOT.aisleZ - 4);
      for (const bay of GARAGE_BAYS) {
        const g = root.findByName(`garage-bay-${bay.id}`);
        if (g) g.setPosition(bay.x, heightAtFn(bay.x, bay.z), bay.z);
        const plate = root.findByName(`garage-plate-${bay.id}`);
        if (plate) plate.setPosition(plate._px, heightAtFn(plate._px, plate._pz) + 1.72, plate._pz);
      }
    },
  };
}
