// GTA風「駐車場から引き出す」車両ガレージ (garage1、透摩提案)。
// Phase 2: 所有車両だけが並ぶ大型ガレージへ拡張。区画はページングで
// 使い回し (src/garage/garage-system.js が所有車両を割り当てる)、
// 未所有車両は並ばない。所有1台 (初期GT-Rのみ) でも成立する。
// vehicles43: 車38+バイク5=43台対応へ区画再設計。間隔6m→3.2m
// (実駐車場の区画幅2.5mより広い)、南側に第2通路+背中合わせの列を
// 追加 (北列/南列/南第2列、将来用に南第3列まで幾何容量あり)。
// 区画idは vehicles.js の CAR_OPTIONS/BIKE_OPTIONS から駆動し、
// 車両データが増えれば区画も自動で増える (ハードコード重複なし)。
// 場所は実在のワールドタワー駐車場 (OSM way/577842336、amenity=parking、
// parking=surface、亀岡駅南)。garagefix1で透摩指示「実際にある駐車場に
// してせめて」により、敷地外形はOSM実ポリゴンそのまま、区画列は
// 敷地長辺 (北側道路沿い、東へ約11度南へ傾く) に平行に並べ直した。
// 実データ: 敷地ポリゴン・位置・北側道路/西側クニッテルフェルト通り/
// 南・東の建物との関係。推定: 区画割り・並べ方・名札・入口の正確な位置
// (OSMに出入口ノードは無いため北西角の道路接続部に置いた)。
// 全車両を原寸モデルで常時並べると約270万面になるため、遠くは
// シルエット+名札、近づいた車両だけ実モデルへ差し替える (main.js側)。
// 駐車場固定ではなく、設定選択+どこでも呼び出しも併用する (透摩指摘)。
import earcut from '../vendor/earcut.mjs';
import { CAR_OPTIONS, BIKE_OPTIONS } from './vehicles.js?v=vehadd1';

// OSM way/577842336 の実ポリゴン (EPSG:6674原点=亀岡駅南口、m)
export const GARAGE_POLYGON = [
  [-16.5, 72.3], [-11.0, 69.4], [42.7, 76.4], [79.7, 86.7],
  [57.5, 114.3], [52.1, 111.9], [47.8, 112.4], [29.9, 134.7], [-30.1, 127.2],
];
// 敷地長辺の傾き (東向きから南へ)。区画列・通路はこれに平行
export const GARAGE_AXIS_DEG = 11;
const AXIS = GARAGE_AXIS_DEG * Math.PI / 180;
// 通路中心線上の基準点。区画はここから軸回転して配置する
export const GARAGE_CENTER = { x: 25, z: 94 };
const rot = (dx, dz) => ({
  x: GARAGE_CENTER.x + dx * Math.cos(AXIS) - dz * Math.sin(AXIS),
  z: GARAGE_CENTER.z + dx * Math.sin(AXIS) + dz * Math.cos(AXIS),
});

export const GARAGE_LOT = {
  name: 'ワールドタワー駐車場',
  osmWay: 577842336,
  polygon: GARAGE_POLYGON,
  // 入口 (西側、通路の延長上。正確な位置は推定)。ワープ着地点
  entrance: { x: -4, z: 87.6, headingDeg: -90 - GARAGE_AXIS_DEG },
  // 旧矩形スラブ (互換用。描画は実ポリゴン)
  slab: { x0: -30, x1: 80, z0: 69, z1: 135 },
  aisleZ: 94,
};

// 点が実ポリゴン内か (テスト・区画配置確認用)
export function inGarageLot(x, z) {
  let inside = false;
  const pts = GARAGE_POLYGON;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi)
      inside = !inside;
  }
  return inside;
}

// 区画レイアウト (推定): 敷地長辺に平行 (軸回転)、間隔3.2m。
// 第1通路 (dz=0) を挟んで北列 (南向き)・南列 (北向き)、南列の背後に
// 背中合わせの南第2列 (南向き) を置き、その南が第2通路 (dz≈20.7)。
// 車38台なら北13・南13・南第2列12。南第3列 (北向き、第2通路の南側)
// は車46台を超えたときだけ使う将来枠。バイクは東端に縦列。
// 各列の容量は区画コーナー (2.6×5.2m) が実ポリゴン内に収まる上限
// (tests/garage.test.mjs が合成43台+満容量で検証)。
export const GARAGE_LAYOUT = {
  spacingM: 3.2,
  carRows: [
    { row: 'north', dz: -9.5, headingDeg: 180 - GARAGE_AXIS_DEG, capacity: 16 },
    { row: 'south', dz: 9.5, headingDeg: -GARAGE_AXIS_DEG, capacity: 16 },
    { row: 'south2', dz: 15.3, headingDeg: 180 - GARAGE_AXIS_DEG, capacity: 14 },
    // 南第3列は敷地東側が狭まるため西寄せ (中央寄せだと東端が敷地外)
    { row: 'south3', dz: 26.5, headingDeg: -GARAGE_AXIS_DEG, capacity: 12, dxOffset: -3.2 },
  ],
  bikeColumn: { row: 'east', dx: 29.5, centerDz: -4, headingDeg: 90 - GARAGE_AXIS_DEG, capacity: 6 },
};
export const GARAGE_CAR_SLOT_CAPACITY =
  GARAGE_LAYOUT.carRows.reduce((s, r) => s + r.capacity, 0); // 58
export const GARAGE_BIKE_SLOT_CAPACITY = GARAGE_LAYOUT.bikeColumn.capacity; // 6

// id一覧 → 区画一覧。車は必要最小の列数へ均等配分し、各列は中央寄せ。
// 容量超過分は区画なし (呼び出し側はページング/カタログで扱う)。
export function layoutBays(carIds, bikeIds) {
  const { spacingM, carRows, bikeColumn } = GARAGE_LAYOUT;
  const cars = carIds.slice(0, GARAGE_CAR_SLOT_CAPACITY);
  let rowCount = 1;
  while (rowCount < carRows.length
    && carRows.slice(0, rowCount).reduce((s, r) => s + r.capacity, 0) < cars.length)
    rowCount++;
  const rows = carRows.slice(0, rowCount);
  const counts = rows.map(() => 0);
  // 容量を守りつつ均等に (列ごとに1台ずつ回す)
  for (let placed = 0, i = 0; placed < cars.length; i = (i + 1) % rows.length) {
    if (counts[i] >= rows[i].capacity) continue;
    counts[i]++; placed++;
  }
  const bays = [];
  let next = 0;
  rows.forEach((r, ri) => {
    const n = counts[ri];
    for (let i = 0; i < n; i++) {
      bays.push({
        id: cars[next++], kind: 'car',
        ...rot((r.dxOffset || 0) - (n - 1) * spacingM / 2 + i * spacingM, r.dz),
        headingDeg: r.headingDeg, row: r.row,
      });
    }
  });
  const bikes = bikeIds.slice(0, bikeColumn.capacity);
  bikes.forEach((id, i) => {
    bays.push({
      id, kind: 'bike',
      ...rot(bikeColumn.dx,
        bikeColumn.centerDz - (bikes.length - 1) * spacingM / 2 + i * spacingM),
      headingDeg: bikeColumn.headingDeg, row: bikeColumn.row,
    });
  });
  return bays;
}

// 現行ラインナップ分の区画。idは CAR_OPTIONS/BIKE_OPTIONS 駆動なので
// vehicle-data.js が43台分になれば区画も43面になる。
export const GARAGE_BAYS = layoutBays(
  CAR_OPTIONS.map((o) => o.id), BIKE_OPTIONS.map((o) => o.id));

export const bayFor = (id) => GARAGE_BAYS.find((b) => b.id === id) || null;

// 近づいた区画 (引き出しプロンプト用)。dist以内で最も近いもの。
// garagefix1: 旧4.2mは区画中心までの距離で、通路側の区画前面に立っても
// 届かず「右側が引き出せない」状態だった (透摩報告)。通路から前面に
// 近づいた位置 (中心から約5-7m) でも出るよう7.5mへ。通路中央 (9.5m)
// では出ず、隣区画とは近い方が選ばれる。
export function nearestBay(x, z, maxDist = 7.5, bays = GARAGE_BAYS) {
  let best = null;
  for (const b of bays) {
    const d = Math.hypot(x - b.x, z - b.z);
    if (d <= maxDist && (!best || d < best.dist)) best = { ...b, dist: d };
  }
  return best;
}

// 実モデル表示の対象: 近い順に maxCount 台まで (負荷対策)。
// 使用中 (outIds) の区画は空として扱い、表示対象から外す。
export function displayBays(x, z,
  { maxDist = 34, maxCount = 3, outIds = [], outUids = [], bays = GARAGE_BAYS } = {}) {
  const out = new Set(outIds);
  const outUid = new Set(outUids);
  return bays
    .filter((b) => !out.has(b.id) && !(b.uid && outUid.has(b.uid)))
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

// 名札テクスチャ。43区画分でも重くならないよう384×72 (旧512×96)。
// 空区画分は作らず、所有車両が並んだ区画だけ setOccupants で生成する。
function plateTexture(pc, app, label) {
  const c = document.createElement('canvas');
  c.width = 384; c.height = 72;
  const g = c.getContext('2d');
  g.fillStyle = '#10141acc'; g.fillRect(0, 0, 384, 72);
  g.strokeStyle = '#ffffff88'; g.lineWidth = 3; g.strokeRect(3, 3, 378, 66);
  g.fillStyle = '#fff'; g.font = 'bold 33px sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(label, 192, 38, 366);
  const t = new pc.Texture(app.graphicsDevice, {
    width: 384, height: 72, format: pc.PIXELFORMAT_SRGBA8, mipmaps: true, anisotropy: 4,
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
  // アスファルトは実ポリゴン形 (OSM way/577842336)。矩形スラブは置かない
  const flat = GARAGE_POLYGON.flat();
  const tris = earcut(flat);
  const slabMesh = new pc.Mesh(app.graphicsDevice);
  const slabIndices = [];
  for (let i = 0; i < tris.length; i += 3) {
    const [a, b, c] = [tris[i], tris[i + 1], tris[i + 2]];
    const cross = (flat[b * 2 + 1] - flat[a * 2 + 1]) * (flat[c * 2] - flat[a * 2])
      - (flat[b * 2] - flat[a * 2]) * (flat[c * 2 + 1] - flat[a * 2 + 1]);
    slabIndices.push(a, ...(cross >= 0 ? [b, c] : [c, b]));
  }
  const setSlabY = (fn) => {
    const pos = [];
    for (const [x, z] of GARAGE_POLYGON) pos.push(x, fn(x, z) + 0.09, z);
    slabMesh.setPositions(pos);
    slabMesh.setNormals(GARAGE_POLYGON.flatMap(() => [0, 1, 0]));
    slabMesh.setUvs(0, GARAGE_POLYGON.flatMap(([x, z]) => [x / 4, z / 4]));
    slabMesh.setIndices(slabIndices);
    slabMesh.update();
  };
  setSlabY(groundY);
  const slabEnt = new pc.Entity('garage-lot-polygon');
  slabEnt.addComponent('render', {
    meshInstances: [new pc.MeshInstance(slabMesh, mats.asphalt)], castShadows: false,
  });
  root.addChild(slabEnt);
  // 通路の中央線 (赤アクセント、敷地長辺に平行)。第1通路と第2通路
  const cy = groundY(GARAGE_CENTER.x, GARAGE_CENTER.z);
  const accentEnt = box(root, mats.accent, 56, 0.02, 0.18,
    GARAGE_CENTER.x, cy + 0.11, GARAGE_CENTER.z, -GARAGE_AXIS_DEG);
  const aisle2 = rot(0, 20.7);
  const accent2Ent = box(root, mats.accent, 48, 0.02, 0.18,
    aisle2.x, groundY(aisle2.x, aisle2.z) + 0.11, aisle2.z, -GARAGE_AXIS_DEG);
  // 空区画の名札用に共有する空白テクスチャ (区画ごとの生成を避ける)
  const blankTex = plateTexture(pc, app, '');

  const silhouettes = new Map(); // slot -> シルエットEntity
  const bayViews = []; // slot -> { sil, plate, plateMat, plateTex, pole }
  for (const [slot, bay] of GARAGE_BAYS.entries()) {
    const y = groundY(bay.x, bay.z);
    const g = new pc.Entity(`garage-bay-${slot}`);
    g.setPosition(bay.x, y, bay.z);
    g.setEulerAngles(0, bay.headingDeg, 0);
    root.addChild(g);
    // 区画線 (車は2.6x5.2m、バイクは1.4x2.6m)
    const [bw, bl] = bay.kind === 'car' ? [2.6, 5.2] : [1.4, 2.6];
    for (const s of [-1, 1]) box(g, mats.line, 0.12, 0.02, bl, s * bw / 2, 0.075, 0);
    box(g, mats.line, bw, 0.02, 0.12, 0, 0.075, bl / 2); // 奥の線 (頭側は開ける)
    // シルエット (実モデル表示時はmain側で隠す)
    const sil = new pc.Entity(`garage-sil-${slot}`);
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
    silhouettes.set(slot, sil);
    // 名札 (区画の奥、通路から読める向き)。テクスチャは所有車両が
    // 並んだときに setOccupants が生成する (初期は共有空白)。
    const tex = blankTex;
    const pm = Object.assign(new pc.StandardMaterial(), {
      useLighting: false, diffuse: new pc.Color(0, 0, 0),
      emissive: new pc.Color(1, 1, 1), emissiveMap: tex,
      opacityMap: tex, blendType: pc.BLEND_NORMAL, depthWrite: false,
      cull: pc.CULLFACE_NONE,
    });
    pm.update();
    const pole = box(g, mats.pole, 0.07, 1.5, 0.07, 0, 0.75, bl / 2 + 0.35);
    const plate = new pc.Entity(`garage-plate-${slot}`);
    plate.addComponent('render', { type: 'plane', material: pm, castShadows: false });
    plate.setLocalScale(2.6, 1, 0.49);
    // 区画の奥 (車両後方) に置き、通路側 (車両前方) へ向ける
    const hr = bay.headingDeg * Math.PI / 180;
    const fx = -Math.sin(hr), fz = -Math.cos(hr); // 車両前方
    const px = bay.x - fx * (bl / 2 + 0.35);
    const pz = bay.z - fz * (bl / 2 + 0.35);
    plate.setPosition(px, y + 1.72, pz);
    root.addChild(plate);
    plate.lookAt(px + fx * 10, y + 1.72, pz + fz * 10);
    plate.rotateLocal(90, 0, 0); // planeを立てて通路へ向ける
    plate._bay = bay; plate._px = px; plate._pz = pz;
    bayViews[slot] = { sil, plate, plateMat: pm, plateTex: tex, pole, label: null };
    // Phase 2: 初期状態は空区画。所有車両は setOccupants で並べる
    sil.enabled = false; plate.enabled = false; pole.enabled = false;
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
  const signPole = box(root, mats.pole, 0.09, 2.6, 0.09,
    GARAGE_LOT.entrance.x - 2, ey + 1.3, GARAGE_LOT.entrance.z - 2);
  const sign = new pc.Entity('garage-sign');
  sign.addComponent('render', { type: 'plane', material: sm, castShadows: false });
  sign.setLocalScale(3.4, 1, 0.64);
  sign.setPosition(GARAGE_LOT.entrance.x - 2, ey + 2.9, GARAGE_LOT.entrance.z - 2);
  root.addChild(sign);
  sign.lookAt(GARAGE_LOT.entrance.x - 12, ey + 2.9, GARAGE_LOT.entrance.z - 4);
  sign.rotateLocal(90, 0, 0);

  let occupants = []; // assignBays の結果 (slot付き)。空区画は並ばない
  return {
    root,
    // Phase 2: 所有車両 (現在ページ分) を区画へ並べる。未所有は渡されない。
    // occupants: [{ slot, uid, id, label, favorite, current }]
    setOccupants(next) {
      occupants = next || [];
      const bySlot = new Map(occupants.map((o) => [o.slot, o]));
      for (const [slot, view] of bayViews.entries()) {
        const occ = bySlot.get(slot);
        view.sil.enabled = !!occ;
        view.plate.enabled = !!occ;
        view.pole.enabled = !!occ;
        if (occ) {
          const label = `${occ.favorite ? '★' : ''}${occ.label || occ.id}`
            + `${occ.current ? ' ●' : ''}`;
          if (label !== view.label) {
            const tex = plateTexture(pc, app, label);
            view.plateMat.emissiveMap = tex;
            view.plateMat.opacityMap = tex;
            view.plateMat.update();
            if (view.plateTex !== blankTex) view.plateTex.destroy();
            view.plateTex = tex;
            view.label = label;
          }
        }
      }
    },
    get occupants() { return occupants; },
    // 使用中・実モデル表示中の区画はシルエットを隠す (slot番号で指定)
    setSilhouetteVisible(slot, visible) {
      const s = silhouettes.get(slot);
      if (s) s.enabled = !!visible && occupants.some((o) => o.slot === slot);
    },
    // 地形読み込み後に接地し直す (起動時はworld未読込のため)
    reground(heightAtFn) {
      setSlabY(heightAtFn);
      accentEnt.setPosition(GARAGE_CENTER.x,
        heightAtFn(GARAGE_CENTER.x, GARAGE_CENTER.z) + 0.11, GARAGE_CENTER.z);
      accent2Ent.setPosition(aisle2.x,
        heightAtFn(aisle2.x, aisle2.z) + 0.11, aisle2.z);
      const ey2 = heightAtFn(GARAGE_LOT.entrance.x - 2, GARAGE_LOT.entrance.z - 2);
      signPole.setPosition(GARAGE_LOT.entrance.x - 2, ey2 + 1.3, GARAGE_LOT.entrance.z - 2);
      sign.setPosition(GARAGE_LOT.entrance.x - 2, ey2 + 2.9, GARAGE_LOT.entrance.z - 2);
      for (const [slot, bay] of GARAGE_BAYS.entries()) {
        const g = root.findByName(`garage-bay-${slot}`);
        if (g) g.setPosition(bay.x, heightAtFn(bay.x, bay.z), bay.z);
        const plate = root.findByName(`garage-plate-${slot}`);
        if (plate) plate.setPosition(plate._px, heightAtFn(plate._px, plate._pz) + 1.72, plate._pz);
      }
    },
  };
}
