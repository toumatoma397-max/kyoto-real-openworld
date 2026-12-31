// 追加車両 (Sketchfab CC BY 4.0、減面なし原寸) の選択・読み込み・表示。
// 素材は tools/vehicle_pack.py が KMB4 へ変換したもの (assets/veh-*)。
// 読み込みは選択された車両だけ (全部同時には読まない)。
// 車の姿勢APIは gtr.js と同じ形 (entity/pose/setPose/place/setLights) で、
// main.js の乗り換え制御をそのまま使える。バイクAPIは bike.js と同じ形。
import { VEHICLE_DATA } from './vehicle-data.js?v=vehicles1';
import { CAR_GROUND, carGroundTarget, smoothGroundPose } from './grounding.js?v=carphys2';
import { GTR_PARK } from './gtr.js?v=garagefix1';
import { STEER_AXIS, STEER_PIVOT, WHEEL_R } from './bike.js?v=garagefix1';

export { VEHICLE_DATA };
const byId = Object.fromEntries(VEHICLE_DATA.map((v) => [v.id, v]));

// 車の選択肢。既定は Ciasny GT-R (現行)、Meshy GT-R も残す
export const CAR_OPTIONS = [
  { id: 'gtr-ciasny', label: 'GT-R R35' },
  { id: 'gtr-meshy', label: 'GT-R R35 (Meshy)' },
  ...VEHICLE_DATA.filter((v) => v.kind === 'car')
    .map((v) => ({ id: v.id, label: v.label })),
];
export const BIKE_OPTIONS = [
  { id: 'meshy', label: 'Meshyバイク' },
  { id: 'zx6r', label: 'Ninja ZX-6R' },
];
export function resolveCarId(params, stored) {
  const v = params?.get('car') || stored;
  return CAR_OPTIONS.some((o) => o.id === v) ? v : 'gtr-ciasny';
}
export function resolveBikeId(params, stored) {
  const v = params?.get('bikemodel') || stored;
  return BIKE_OPTIONS.some((o) => o.id === v) ? v : 'meshy';
}
export function carLabel(id) {
  return CAR_OPTIONS.find((o) => o.id === id)?.label || '車';
}
// 出典一覧 (設定画面に表示。CC BY 4.0)
export const VEHICLE_CREDITS = [
  'GT-R: "Nissan GTR R35" by Ciasny (CC BY 4.0)',
  'バイク・GT-R: Meshy AI (CC BY 4.0)',
  ...VEHICLE_DATA.map((v) => `${v.label}: "${v.title}" by ${v.author} (CC BY 4.0)`),
];

// KMB4バイナリを部品配列へ復号する (テスト可能な純粋関数)
export function parseKMB4(buffer) {
  const dv = new DataView(buffer);
  const magic = String.fromCharCode(...new Uint8Array(buffer, 0, 4));
  if (magic !== 'KMB4') throw new Error(`bad magic ${magic}`);
  const hlen = dv.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, hlen)));
  let off = 8 + hlen;
  const parts = header.parts.map((p) => {
    const qp = new Uint16Array(buffer.slice(off, off + p.nv * 6)); off += p.nv * 6;
    const qn = new Int8Array(buffer, off, p.nv * 3); off += p.nv * 3;
    const qu = p.uv ? new Uint16Array(buffer.slice(off, off + p.nv * 4)) : null;
    if (p.uv) off += p.nv * 4;
    const idx = p.idx === 4
      ? new Uint32Array(buffer.slice(off, off + p.ni * 4))
      : new Uint16Array(buffer.slice(off, off + p.ni * 2));
    off += p.ni * p.idx;
    const positions = new Float32Array(p.nv * 3);
    const normals = new Float32Array(p.nv * 3);
    const uvs = new Float32Array(p.nv * 2);
    for (let v = 0; v < p.nv * 3; v++) {
      const a = v % 3;
      positions[v] = p.lo[a] + (qp[v] / 65535) * (p.hi[a] - p.lo[a]);
      normals[v] = qn[v] / 127;
    }
    if (qu) for (let v = 0; v < p.nv * 2; v++) {
      const a = v % 2;
      uvs[v] = p.ulo[a] + (qu[v] / 65535) * (p.uhi[a] - p.ulo[a]);
    }
    return { bucket: p.b, mat: p.m, positions, normals, uvs, indices: new Uint32Array(idx) };
  });
  if (off !== buffer.byteLength) throw new Error(`size mismatch ${off} != ${buffer.byteLength}`);
  return { header, parts };
}

const fetchB64 = (urls) => Promise.all([].concat(urls).map((url) => fetch(url).then((r) => {
  if (!r.ok) throw new Error(`asset ${r.status}`);
  return r.text();
}))).then((parts) => parts.join('')).then((t) => {
  const bin = atob(t.replace(/\s/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
});

function loadVehicle(spec) {
  const binUrls = Array.from({ length: spec.binParts },
    (_, i) => new URL(`../assets/veh-${spec.id}.bin.gz.b64.part0${i}?v=vehicles1`, import.meta.url));
  const texUrls = spec.tex.map((f) => new URL(`../assets/${f}?v=vehicles1`, import.meta.url));
  return Promise.all([
    fetchB64(binUrls).then(async (b) => {
      const stream = new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Response(stream).arrayBuffer();
    }),
    Promise.all(texUrls.map((u) => fetchB64(u).then((bytes) => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = URL.createObjectURL(new Blob([bytes],
        { type: u.pathname.endsWith('.png.b64') ? 'image/png' : 'image/jpeg' }));
    })))),
  ]).then(([buffer, images]) => ({ ...parseKMB4(buffer), images }));
}


// 色なし車両の塗装（2026-12-31 透摩指示「色ない」）。
// Audi R8は素材名でボディが分かる（Carbody=ほぼ黒）ので素材単位で塗る。
// ライト（Emission）・ガラス（Glass/GlassTint）・タイヤ（BlackSpec）は元のまま。
const MATERIAL_PAINT = {
  audir8: {
    Carbody: { color: [0.62, 0.65, 0.68], metal: 0.55, rough: 0.35 }, // シルバー
    ChromeRims: { color: [0.45, 0.47, 0.50], metal: 0.8, rough: 0.3 },
    Chrome: { color: [0.50, 0.52, 0.55], metal: 0.8, rough: 0.3 },
  },
};
// McLaren P1はボディ全体が単一素材・単一部品（白）で、素材では分けられない。
// 三角形の重心位置でボディ/ガラス/ライト/下部エアロを推定して分ける。
// 判定が怪しい領域はボディ色に寄せる（ライトを黒で埋めないため、
// 前後端のライト帯だけ明色・赤色を残す）。
export function p1PaintClass(bucket, cx, cy, cz) {
  if (bucket !== 'body') { // 車輪: 外周タイヤ、内側リム
    return Math.hypot(cy, cz) > 0.27 ? 'tire' : 'rim';
  }
  const ax = Math.abs(cx);
  if (cz < -1.95 && cy > 0.32 && cy < 0.68 && ax > 0.42) return 'lamp';
  if (cz > 2.20 && cy > 0.50 && cy < 0.72) return 'tail';
  if (cy > 0.84 && ax < 0.72 && cz > -0.95 && cz < 1.25) return 'glass';
  if (cy < 0.20) return 'dark';
  return 'paint';
}
const P1_PAINT = {
  paint: { color: [0.95, 0.32, 0.02], metal: 0.1, gloss: 0.65 }, // オレンジ
  glass: { color: [0.05, 0.07, 0.09], metal: 0.2, gloss: 0.8 },
  dark: { color: [0.08, 0.08, 0.09], metal: 0.1, gloss: 0.4 },
  tire: { color: [0.07, 0.07, 0.075], metal: 0, gloss: 0.22 },
  rim: { color: [0.35, 0.36, 0.38], metal: 0.7, gloss: 0.5 },
  lamp: { color: [0.85, 0.88, 0.92], metal: 0.1, gloss: 0.7, emissive: [0.9, 0.92, 1.0] },
  tail: { color: [0.45, 0.03, 0.03], metal: 0.1, gloss: 0.6, emissive: [1.0, 0.08, 0.08] },
};
// 部品を塗装クラスごとに分割する（頂点はクラス内で再マップ）
export function splitP1Part(part) {
  const classes = new Map();
  const { positions, normals, uvs, indices } = part;
  for (let t = 0; t < indices.length; t += 3) {
    const vs = [indices[t], indices[t + 1], indices[t + 2]];
    let cx = 0, cy = 0, cz = 0;
    for (const v of vs) {
      cx += positions[v * 3] / 3; cy += positions[v * 3 + 1] / 3; cz += positions[v * 3 + 2] / 3;
    }
    const cls = p1PaintClass(part.bucket, cx, cy, cz);
    if (!classes.has(cls)) classes.set(cls, { map: new Map(), pos: [], nrm: [], uv: [], idx: [] });
    const c = classes.get(cls);
    for (const v of vs) {
      if (!c.map.has(v)) {
        c.map.set(v, c.pos.length / 3);
        c.pos.push(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]);
        c.nrm.push(normals[v * 3], normals[v * 3 + 1], normals[v * 3 + 2]);
        c.uv.push(uvs[v * 2], uvs[v * 2 + 1]);
      }
      c.idx.push(c.map.get(v));
    }
  }
  return [...classes.entries()].map(([cls, c]) => ({
    bucket: part.bucket, paintClass: cls,
    positions: new Float32Array(c.pos), normals: new Float32Array(c.nrm),
    uvs: new Float32Array(c.uv), indices: new Uint32Array(c.idx),
  }));
}
function buildP1Materials(pc, emissiveMats) {
  const mats = {};
  for (const [cls, def] of Object.entries(P1_PAINT)) {
    const mat = new pc.StandardMaterial();
    mat.useMetalness = true;
    mat.diffuse = new pc.Color(...def.color);
    mat.metalness = def.metal;
    mat.gloss = def.gloss;
    mat.cull = pc.CULLFACE_NONE;
    mat.twoSidedLighting = true;
    if (def.emissive) {
      mat.emissive = new pc.Color(...def.emissive);
      emissiveMats.push({ mat, base: def.emissive });
    }
    mat.update();
    mats[cls] = mat;
  }
  return mats;
}

// 素材の透明分類: blend=ガラス等の半透明 / cutout=テクスチャalpha切り抜き
// (BLEND・MASKでも色alpha=1なら不透明として描く) / opaque=不透明
export function classifyAlpha(m) {
  if (m.alpha === 'MASK') return 'cutout';
  if (m.alpha === 'BLEND' || m.color[3] < 0.99)
    return m.color[3] >= 0.99 ? 'cutout' : 'blend';
  return 'opaque';
}

// 発光の扱い (bikefix2、透摩報告「バイク白く発光してます」):
// ZX-6Rは全4素材 (Mesh/Engine/Panels/Decal、計335,509面=車体全部) が
// emissiveFactor=[1,1,1] で、元GLBでは emissiveTexture と組になって
// いた。KMB4変換で発光テクスチャは落ち、係数だけ残ったため、白い
// 平坦発光が車体全体に乗り、昼でも夜 (setLights増光) でも白く光って
// いた。Ferrari 348「Parts」(73%) も同種。ライト素材は車体比で小さい
// ので、面積比が大きい素材の発光はボディ用とみなして無効化し、小さい
// 素材 (ヘッド/テールランプ等) の発光だけ残す。
export const LAMP_EMISSIVE_MAX_SHARE = 0.05;
export function effectiveEmissive(m, triShare) {
  if (!m.emissive?.some((c) => c > 0.01)) return [0, 0, 0];
  // 小面積でも、テクスチャ付きBLEND素材の白発光は発光テクスチャ落ちの
  // 残り（ZX-6R Decal等）なので無効。無地のライト素材は残す。
  const droppedEmissiveTex = m.tex >= 0 && m.alpha === 'BLEND'
    && m.emissive.every((c) => c >= 0.99);
  return triShare > LAMP_EMISSIVE_MAX_SHARE || droppedEmissiveTex
    ? [0, 0, 0] : m.emissive;
}

// 素材をPlayCanvas素材へ。発光素材はライト点灯で増光できるよう保持する
function buildMaterials(pc, app, header, images, vehicleId) {
  const triByMat = header.mats.map(() => 0);
  let triTotal = 0;
  for (const p of header.parts) {
    const tris = p.ni / 3;
    triTotal += tris;
    if (p.m >= 0) triByMat[p.m] += tris;
  }
  const textures = images.map((img) => {
    const t = new pc.Texture(app.graphicsDevice, {
      format: pc.PIXELFORMAT_SRGBA8, mipmaps: true, anisotropy: 4, flipY: false,
      addressU: pc.ADDRESS_REPEAT, addressV: pc.ADDRESS_REPEAT,
    });
    t.setSource(img);
    return t;
  });
  const emissiveMats = [];
  const paintOverride = MATERIAL_PAINT[vehicleId] || {};
  const mats = header.mats.map((m, mi) => {
    const ov = paintOverride[m.name];
    const mat = new pc.StandardMaterial();
    mat.useMetalness = true;
    mat.diffuse = ov ? new pc.Color(...ov.color)
      : new pc.Color(m.color[0], m.color[1], m.color[2]);
    if (m.tex >= 0) mat.diffuseMap = textures[m.tex];
    mat.metalness = Math.min(0.9, ov ? ov.metal : m.metal);
    mat.gloss = Math.max(0.08, 1 - (ov ? ov.rough : m.rough));
    mat.cull = pc.CULLFACE_NONE; // 裏面も描く (車体に隠れた面の透け防止)
    mat.twoSidedLighting = true;
    const emissive = effectiveEmissive(m, triTotal ? triByMat[mi] / triTotal : 0);
    if (emissive.some((c) => c > 0.01)) {
      mat.emissive = new pc.Color(...emissive);
      emissiveMats.push({ mat, base: emissive });
    }
    // garagefix1: BLENDでも色alpha=1の素材 (Huracán lambert15/16SG等、
    // ボディ178k面) を半透明扱いにすると depthWrite=false で描画順序が
    // 崩れ、ボディが透けて見える。テクスチャalphaの切り抜き (cutout)
    // として不透明+alphaTestで描く。ガラス (色alpha<1) だけ半透明。
    const alphaKind = classifyAlpha(m);
    if (alphaKind === 'blend') {
      mat.opacity = Math.max(0.08, m.color[3]);
      mat.blendType = pc.BLEND_NORMAL;
      mat.depthWrite = false;
    } else if (alphaKind === 'cutout') {
      if (m.tex >= 0) { mat.opacityMap = textures[m.tex]; mat.opacityMapChannel = 'a'; }
      mat.alphaTest = 0.5;
    }
    mat.update();
    return mat;
  });
  const fallback = new pc.StandardMaterial();
  fallback.diffuse = new pc.Color(0.5, 0.5, 0.5);
  fallback.cull = pc.CULLFACE_NONE;
  fallback.update();
  return { mats, fallback, emissiveMats };
}

function makeEnt(pc, app, part, material) {
  const mesh = new pc.Mesh(app.graphicsDevice);
  mesh.setPositions(part.positions);
  mesh.setNormals(part.normals);
  mesh.setUvs(0, part.uvs);
  mesh.setIndices(part.indices);
  mesh.update();
  const e = new pc.Entity();
  e.addComponent('render', {
    meshInstances: [new pc.MeshInstance(mesh, material)],
    castShadows: true, receiveShadows: true,
  });
  return e;
}

// ---- 車 (gtr.js と同じ姿勢API) ----
export function createCarModel(pc, app, parent, id) {
  const spec = byId[id];
  if (!spec || spec.kind !== 'car') throw new Error(`unknown car ${id}`);
  const root = new pc.Entity(`car-${id}`);
  root.setPosition(GTR_PARK.x, 0, GTR_PARK.z);
  root.setEulerAngles(0, GTR_PARK.headingDeg, 0);
  parent.addChild(root);
  const pose = { x: GTR_PARK.x, z: GTR_PARK.z, y: 0, headingDeg: GTR_PARK.headingDeg, steerDeg: 0, spinDeg: 0 };
  const steerPivots = [], spinPivots = [];
  let groundPose = null, lastPoseMs = 0, lastPoseX = 0, lastPoseZ = 0;
  function setPose(next, heightAt, snap = false) {
    Object.assign(pose, next);
    pose.pitchOffsetDeg = next.pitchOffsetDeg ?? 0;
    pose.rollOffsetDeg = next.rollOffsetDeg ?? 0;
    pose.heaveM = next.heaveM ?? 0; // carphys2: サスペンション沈み込み
    const { x, z, headingDeg } = pose;
    if (heightAt) {
      const rad = headingDeg * Math.PI / 180;
      const fwd = [-Math.sin(rad), -Math.cos(rad)];
      const right = [Math.cos(rad), -Math.sin(rad)];
      const at = (along, side) => heightAt(x + fwd[0] * along + right[0] * side,
        z + fwd[1] * along + right[1] * side, pose.y);
      const G = CAR_GROUND;
      const heights = {
        fl: at(G.frontAxle, -G.halfTrack), fr: at(G.frontAxle, G.halfTrack),
        rl: at(-G.rearAxle, -G.halfTrack), rr: at(-G.rearAxle, G.halfTrack),
        center: heightAt(x, z, pose.y),
        noseL: at(G.noseAlong, -G.noseSide), noseR: at(G.noseAlong, G.noseSide),
        tailL: at(G.tailAlong, -G.noseSide), tailR: at(G.tailAlong, G.noseSide),
      };
      const now = typeof performance !== 'undefined' ? performance.now() : 0;
      const dt = Math.min(0.05, Math.max(0, (now - lastPoseMs) / 1000));
      const jumped = Math.hypot(x - lastPoseX, z - lastPoseZ) > 4 || now - lastPoseMs > 300;
      groundPose = smoothGroundPose(groundPose, carGroundTarget(heights), heights, dt, snap || jumped);
      lastPoseMs = now; lastPoseX = x; lastPoseZ = z;
      pose.y = groundPose.y;
      pose.pitchDeg = groundPose.pitchDeg;
      pose.rollDeg = groundPose.rollDeg;
      root.setPosition(x, pose.y + pose.heaveM, z);
      const q = new pc.Quat().setFromEulerAngles(0, headingDeg, 0);
      q.mul(new pc.Quat().setFromEulerAngles(pose.pitchDeg - pose.pitchOffsetDeg, 0, 0));
      q.mul(new pc.Quat().setFromEulerAngles(0, 0, pose.rollDeg + pose.rollOffsetDeg));
      root.setRotation(q);
    } else {
      root.setPosition(x, pose.y, z);
      root.setEulerAngles(0, headingDeg, 0);
    }
    for (const p of steerPivots) p.setLocalEulerAngles(0, pose.steerDeg, 0);
    for (const p of spinPivots) p.setLocalEulerAngles(pose.spinDeg, 0, 0);
    return pose;
  }
  // 前照灯スポット2灯 (位置は車体寸法から推定)
  const spots = [];
  let emissiveMats = [];
  const lampState = { level: 0, brake: false };
  function applyLights() {
    const { level, brake } = lampState;
    for (const spot of spots) spot.light.intensity = level > 0.02 ? level * 1.7 : 0;
    for (const { mat, base } of emissiveMats) {
      const k = 0.25 + level * (brake ? 2.4 : 1.6);
      mat.emissive.set(base[0] * k, base[1] * k, base[2] * k);
      mat.update();
    }
  }
  if (typeof fetch !== 'undefined') {
    for (const side of [-1, 1]) {
      const spot = new pc.Entity('car-headlight');
      spot.addComponent('light', {
        type: 'spot', color: new pc.Color(1, 0.94, 0.80), intensity: 0,
        range: 65, innerConeAngle: 10, outerConeAngle: 38, castShadows: false,
      });
      spot.setLocalPosition(side * spec.dims[0] * 0.36, 0.62, -spec.dims[2] / 2 + 0.05);
      spot.setLocalEulerAngles(87.5, 0, 0);
      root.addChild(spot);
      spots.push(spot);
    }
    // 接地影
    const shadowMat = new pc.StandardMaterial();
    shadowMat.diffuse = new pc.Color(0, 0, 0);
    shadowMat.opacity = 0.32;
    shadowMat.blendType = pc.BLEND_NORMAL;
    shadowMat.depthWrite = false;
    shadowMat.update();
    const shadow = new pc.Entity('car-contact-shadow');
    shadow.addComponent('render', { type: 'plane', material: shadowMat, castShadows: false });
    shadow.setLocalScale(spec.dims[0] * 1.05, 1, spec.dims[2] * 1.02);
    shadow.setLocalPosition(0, 0.02, 0);
    root.addChild(shadow);
    loadVehicle(spec).then(({ header, parts: rawParts, images }) => {
      if (!root.parent) return; // 破棄済みプレビューへ部品を足さない (garagefix1)
      const built = buildMaterials(pc, app, header, images, id);
      emissiveMats = built.emissiveMats;
      const p1Mats = id === 'mclarenp1' ? buildP1Materials(pc, emissiveMats) : null;
      const parts = p1Mats ? rawParts.flatMap((p) => splitP1Part(p)) : rawParts;
      const matOf = (p) => (p1Mats ? p1Mats[p.paintClass]
        : p.mat >= 0 ? built.mats[p.mat] : built.fallback);
      for (const part of parts) {
        if (part.bucket === 'body' || part.bucket === 'steer') {
          root.addChild(makeEnt(pc, app, part, matOf(part)));
        }
      }
      for (const bucket of ['wheelFL', 'wheelFR', 'wheelRL', 'wheelRR']) {
        const axle = spec.axles[bucket];
        let holder = root;
        if (bucket.startsWith('wheelF')) {
          const pivot = new pc.Entity(`steer-${bucket}`);
          pivot.setLocalPosition(...axle.c);
          pivot.setLocalEulerAngles(0, pose.steerDeg, 0);
          steerPivots.push(pivot);
          root.addChild(pivot);
          holder = pivot;
        }
        const spin = new pc.Entity(`spin-${bucket}`);
        if (holder === root) spin.setLocalPosition(...axle.c);
        spin.setLocalEulerAngles(pose.spinDeg, 0, 0);
        spinPivots.push(spin);
        holder.addChild(spin);
        for (const part of parts.filter((p) => p.bucket === bucket)) {
          spin.addChild(makeEnt(pc, app, part, matOf(part)));
        }
      }
      applyLights();
    }).catch((err) => console.warn(`${spec.label} load failed`, err));
  }
  return {
    entity: root, variant: 'full', model: id, pose, setPose,
    place(heightAt) { if (heightAt) setPose({}, heightAt, true); },
    setLights(level, brake = false) {
      lampState.level = Math.max(0, Math.min(1, level));
      lampState.brake = !!brake;
      applyLights();
    },
    get lightLevel() { return lampState.level; },
  };
}

// ---- ZX-6Rバイク (bike.js と同じAPI) ----
export function createZx6rBike(pc, app, leanParent, root) {
  const spec = byId.zx6r;
  const sprung = new pc.Entity('zx6r-sprung');
  leanParent.addChild(sprung);
  const steerPivot = new pc.Entity('zx6r-steer');
  steerPivot.setLocalPosition(...STEER_PIVOT);
  leanParent.addChild(steerPivot);
  const frontAxle = new pc.Entity('zx6r-front-axle');
  frontAxle.setLocalPosition(
    spec.axles.wheelF.c[0] - STEER_PIVOT[0],
    spec.axles.wheelF.c[1] - STEER_PIVOT[1],
    spec.axles.wheelF.c[2] - STEER_PIVOT[2]);
  steerPivot.addChild(frontAxle);
  const frontSpin = new pc.Entity('zx6r-front-spin');
  frontAxle.addChild(frontSpin);
  const rearAxle = new pc.Entity('zx6r-rear-axle');
  rearAxle.setLocalPosition(...spec.axles.wheelR.c);
  leanParent.addChild(rearAxle);
  const rearSpin = new pc.Entity('zx6r-rear-spin');
  rearAxle.addChild(rearSpin);
  // 接地影 (軽量モード用。表示切替は main の画質側)
  let contactShadow = null;
  if (root) {
    const m = Object.assign(new pc.StandardMaterial(), {
      useLighting: false, diffuse: new pc.Color(0, 0, 0), opacity: 0.34,
      blendType: pc.BLEND_NORMAL, depthWrite: false, cull: pc.CULLFACE_NONE,
    });
    m.update();
    contactShadow = new pc.Entity('zx6r-contact-shadow');
    contactShadow.addComponent('render', { type: 'plane', material: m, castShadows: false });
    contactShadow.setLocalScale(0.68, 1, 2.04);
    contactShadow.setLocalPosition(0, 0.025, 0);
    root.addChild(contactShadow);
  }
  const entities = [sprung, steerPivot, rearAxle];
  let emissiveMats = [];
  const lampState = { level: 0, brake: false };
  const applyLights = () => {
    const { level, brake } = lampState;
    for (const { mat, base } of emissiveMats) {
      const k = 0.25 + level * (brake ? 2.4 : 1.6);
      mat.emissive.set(base[0] * k, base[1] * k, base[2] * k);
      mat.update();
    }
  };
  let distTotal = 0, rearDistTotal = 0, steerDeg = 0;
  const axis = new pc.Vec3(...STEER_AXIS);
  const applySteer = () => {
    steerPivot.setLocalRotation(new pc.Quat().setFromAxisAngle(axis, steerDeg));
  };
  if (typeof fetch !== 'undefined') {
    loadVehicle(spec).then(({ header, parts, images }) => {
      if (!sprung.parent) return; // 破棄済みプレビューへ部品を足さない (garagefix1)
      const built = buildMaterials(pc, app, header, images, 'zx6r');
      emissiveMats = built.emissiveMats;
      const matOf = (p) => (p.mat >= 0 ? built.mats[p.mat] : built.fallback);
      for (const part of parts) {
        const ent = makeEnt(pc, app, part, matOf(part));
        if (part.bucket === 'body') sprung.addChild(ent);
        else if (part.bucket === 'steer') steerPivot.addChild(ent);
        else if (part.bucket === 'wheelF') frontSpin.addChild(ent);
        else if (part.bucket === 'wheelR') rearSpin.addChild(ent);
      }
      frontSpin.setLocalEulerAngles(-distTotal / WHEEL_R * pc.math.RAD_TO_DEG, 0, 0);
      rearSpin.setLocalEulerAngles(-rearDistTotal / WHEEL_R * pc.math.RAD_TO_DEG, 0, 0);
      applySteer();
      applyLights();
    }).catch((err) => console.warn('ZX-6R load failed', err));
  }
  return {
    sprung,
    setVisible(v) {
      for (const e of entities) e.enabled = !!v;
      if (contactShadow) contactShadow.enabled = !!v;
    },
    setContactShadowVisible(v) { if (contactShadow) contactShadow.enabled = !!v; },
    setLights(level, brake = false) {
      lampState.level = Math.max(0, Math.min(1, level));
      lampState.brake = !!brake;
      applyLights();
    },
    setSuspension(front, rear) {
      const base = 0.025;
      sprung.setLocalPosition(0, -((front + rear) / 2 - base), 0);
      sprung.setLocalEulerAngles(Math.atan2(rear - front, 1.36) * pc.math.RAD_TO_DEG, 0, 0);
    },
    spin(dist, rearSlip = 0) {
      distTotal += dist;
      rearDistTotal += dist * (1 + rearSlip);
      frontSpin.rotateLocal(-dist / WHEEL_R * pc.math.RAD_TO_DEG, 0, 0);
      rearSpin.rotateLocal(-dist * (1 + rearSlip) / WHEEL_R * pc.math.RAD_TO_DEG, 0, 0);
    },
    setSteer(deg) {
      steerDeg = deg;
      applySteer();
    },
  };
}
