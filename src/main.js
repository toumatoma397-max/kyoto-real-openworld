// 京都リアルオープンワールド 作り直し版
// 段階0〜1の土台: 500m区画 3x3読み込み / バイク走行 / 画質切替
// 地形・道路・建物の実データは段階1で区画データとして投入する（ここでは捏造しない）
import * as pc from '../vendor/playcanvas.min.mjs';

const CHUNK = 500;          // 区画サイズ(m)。中央区画の中心が原点
const LOAD_R = 1;           // 周囲3x3
const UNLOAD_R = 2;         // 外へ1列離れてから解放（ヒステリシス）

const canvas = document.getElementById('app');
const app = new pc.Application(canvas, {
  keyboard: new pc.Keyboard(window),
  mouse: new pc.Mouse(canvas),
  touch: new pc.TouchDevice(canvas),
});
app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
app.setCanvasResolution(pc.RESOLUTION_AUTO);
app.graphicsDevice.maxPixelRatio = 1.0; // 軽量
app.scene.ambientLight = new pc.Color(0.55, 0.6, 0.68);
app.scene.fog.type = pc.FOG_LINEAR;
app.scene.fog.color = new pc.Color(0.53, 0.66, 0.78);
app.scene.fog.start = 400;
app.scene.fog.end = 1400;

const camera = new pc.Entity('camera');
camera.addComponent('camera', { clearColor: new pc.Color(0.53, 0.66, 0.78), farClip: 3000, fov: 62 });
app.root.addChild(camera);

const sun = new pc.Entity('sun');
sun.addComponent('light', { type: 'directional', intensity: 1.6, castShadows: false, shadowResolution: 1024, shadowDistance: 40 });
sun.setEulerAngles(50, 35, 0);
app.root.addChild(sun);

function mat(r, g, b, opts = {}) {
  const m = new pc.StandardMaterial();
  m.diffuse = new pc.Color(r, g, b);
  m.emissive = new pc.Color(r * 0.35, g * 0.35, b * 0.35);
  if (opts.metalness !== undefined) m.metalness = opts.metalness;
  if (opts.gloss !== undefined) m.gloss = opts.gloss;
  if (opts.opacity !== undefined) { m.opacity = opts.opacity; m.blendType = pc.BLEND_NORMAL; }
  m.update();
  return m;
}
const MAT = {
  groundA: mat(0.42, 0.5, 0.38), groundB: mat(0.46, 0.54, 0.4),
  black: mat(0.03, 0.03, 0.04, { metalness: 0.4, gloss: 0.8 }),
  tire: mat(0.05, 0.05, 0.05), metal: mat(0.55, 0.57, 0.6, { metalness: 0.9, gloss: 0.7 }),
  screen: mat(0.15, 0.18, 0.22, { opacity: 0.55, gloss: 0.9 }),
  marker: mat(0.9, 0.25, 0.2),
};

function box(parent, material, sx, sy, sz, x, y, z, rx = 0, ry = 0, rz = 0) {
  const e = new pc.Entity();
  e.addComponent('render', { type: 'box', material });
  e.setLocalScale(sx, sy, sz);
  e.setLocalPosition(x, y, z);
  e.setLocalEulerAngles(rx, ry, rz);
  parent.addChild(e);
  return e;
}

// ---- 区画（段階2: DEM地形 + OSM道路。実データ） ----
const chunks = new Map();
const demCache = new Map(); // "cx,cz" -> {bounds, rows, step}
const ROAD_W = { motorway: 14, trunk: 12, primary: 10, secondary: 8, tertiary: 7, unclassified: 5.5, residential: 5, service: 3.5, living_street: 4, pedestrian: 4, footway: 2, path: 1.8, cycleway: 2, steps: 2, track: 3 };
const roadMat = mat(0.16, 0.16, 0.17);
const railMat = mat(0.35, 0.3, 0.26);
const waterMat = mat(0.2, 0.38, 0.52);

function tileName(cx, cz) {
  const f = (n) => (n < 0 ? 'm' + (-n) : 'p' + n);
  return `tile_${f(cx)}_${f(cz)}.json`;
}
function demHeight(cx, cz, x, z) {
  const d = demCache.get(`${cx},${cz}`);
  if (!d) return 0;
  const [xmin, zmin, xmax, zmax] = d.bounds;
  const fx = pc.math.clamp((x - xmin) / (xmax - xmin), 0, 1) * (d.rows[0].length - 1);
  const fz = pc.math.clamp((z - zmin) / (zmax - zmin), 0, 1) * (d.rows.length - 1);
  const ix = Math.floor(fx), iz = Math.floor(fz);
  const jx = Math.min(ix + 1, d.rows[0].length - 1), jz = Math.min(iz + 1, d.rows.length - 1);
  const tx = fx - ix, tz = fz - iz;
  const a = d.rows[iz][ix] * (1 - tx) + d.rows[iz][jx] * tx;
  const b = d.rows[jz][ix] * (1 - tx) + d.rows[jz][jx] * tx;
  return a * (1 - tz) + b * tz;
}
function groundY(x, z) {
  const cx = Math.round(x / CHUNK), cz = Math.round(z / CHUNK);
  return demHeight(cx, cz, x, z);
}
function meshEntity(positions, normals, indices, material) {
  const mesh = new pc.Mesh(app.graphicsDevice);
  mesh.setPositions(positions);
  mesh.setNormals(normals);
  mesh.setIndices(indices);
  mesh.update();
  const e = new pc.Entity();
  e.addComponent('render', { meshInstances: [new pc.MeshInstance(mesh, material)] });
  return e;
}
function buildTerrain(cx, cz, data) {
  const rows = data.dem.rows_z_asc;
  const [xmin, zmin, xmax, zmax] = data.bounds_xz;
  const step = 2; // 10m間隔
  const nx = Math.floor((rows[0].length - 1) / step) + 1;
  const nz = Math.floor((rows.length - 1) / step) + 1;
  const positions = [], normals = [], indices = [];
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const gx = i * step, gz = j * step;
      const x = xmin + (xmax - xmin) * gx / (rows[0].length - 1);
      const z = zmin + (zmax - zmin) * gz / (rows.length - 1);
      positions.push(x - cx * CHUNK, rows[gz][gx], z - cz * CHUNK);
      normals.push(0, 1, 0);
    }
  }
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  return meshEntity(positions, normals, indices, (cx + cz) % 2 === 0 ? MAT.groundA : MAT.groundB);
}
function buildRibbon(cx, cz, pts, width, material, yOff) {
  const positions = [], normals = [], indices = [];
  for (let i = 0; i < pts.length; i++) {
    const [x, z] = pts[i];
    const [px, pz] = pts[Math.max(0, i - 1)];
    const [qx, qz] = pts[Math.min(pts.length - 1, i + 1)];
    let dx = qx - px, dz = qz - pz;
    const len = Math.hypot(dx, dz) || 1; dx /= len; dz /= len;
    const hw = width / 2;
    const y = demHeight(cx, cz, x, z) + yOff;
    positions.push(x - dz * hw - cx * CHUNK, y, z + dx * hw - cz * CHUNK);
    positions.push(x + dz * hw - cx * CHUNK, y, z - dx * hw - cz * CHUNK);
    normals.push(0, 1, 0, 0, 1, 0);
    if (i > 0) {
      const a = (i - 1) * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  return meshEntity(positions, normals, indices, material);
}
async function loadChunk(cx, cz, e) {
  try {
    const res = await fetch(`./data/tiles/${tileName(cx, cz)}`);
    if (!res.ok) return;
    const data = await res.json();
    demCache.set(`${cx},${cz}`, { bounds: data.bounds_xz, rows: data.dem.rows_z_asc, step: data.dem.step_m });
    if (!chunks.has(`${cx},${cz}`)) return;
    e.addChild(buildTerrain(cx, cz, data));
    for (const f of data.features) {
      if (!f.pts || f.pts.length < 2) continue;
      const mid = f.pts[Math.floor(f.pts.length / 2)];
      if (Math.round(mid[0] / CHUNK) !== cx || Math.round(mid[1] / CHUNK) !== cz) continue; // 重複防止
      if (f.kind === 'highway') {
        const w = ROAD_W[f.tags?.highway] || 5;
        e.addChild(buildRibbon(cx, cz, f.pts, w, roadMat, 0.06));
      } else if (f.kind === 'railway') {
        e.addChild(buildRibbon(cx, cz, f.pts, 3.6, railMat, 0.08));
      } else if (f.kind === 'waterway') {
        e.addChild(buildRibbon(cx, cz, f.pts, 4, waterMat, 0.04));
      }
    }
  } catch (err) {
    window.__showError?.(`区画データ読込失敗 ${cx},${cz}: ${err.message}`);
  }
}
function makeChunk(cx, cz) {
  const e = new pc.Entity(`chunk_${cx}_${cz}`);
  if (cx === 0 && cz === 0) box(e, MAT.marker, 2, 6, 2, 0, 3, 0); // 原点=亀岡駅南口T字路中心
  e.setPosition(cx * CHUNK, 0, cz * CHUNK);
  app.root.addChild(e);
  chunks.set(`${cx},${cz}`, e);
  loadChunk(cx, cz, e);
}
function updateChunks(x, z) {
  const cx = Math.round(x / CHUNK), cz = Math.round(z / CHUNK);
  for (let dx = -LOAD_R; dx <= LOAD_R; dx++)
    for (let dz = -LOAD_R; dz <= LOAD_R; dz++)
      if (!chunks.has(`${cx + dx},${cz + dz}`)) makeChunk(cx + dx, cz + dz);
  for (const [key, e] of chunks) {
    const [kx, kz] = key.split(',').map(Number);
    if (Math.max(Math.abs(kx - cx), Math.abs(kz - cz)) > UNLOAD_R) { e.destroy(); chunks.delete(key); }
  }
  return [cx, cz];
}

// ---- バイク（黒い250ccフルカウル風。ロゴなし・人は乗せない） ----
const bike = new pc.Entity('bike');
const body = new pc.Entity('body'); // 傾き用
bike.addChild(body);
app.root.addChild(bike);

function wheel(z) {
  const w = new pc.Entity();
  w.addComponent('render', { type: 'cylinder', material: MAT.tire });
  w.setLocalScale(0.62, 0.13, 0.62);
  w.setLocalEulerAngles(0, 0, 90);
  w.setLocalPosition(0, 0.31, z);
  body.addChild(w);
  const hub = new pc.Entity();
  hub.addComponent('render', { type: 'cylinder', material: MAT.metal });
  hub.setLocalScale(0.3, 0.14, 0.3);
  hub.setLocalEulerAngles(0, 0, 90);
  hub.setLocalPosition(0, 0.31, z);
  body.addChild(hub);
  return w;
}
wheel(-0.72); wheel(0.72);
box(body, MAT.black, 0.34, 0.42, 0.85, 0, 0.62, -0.42, -18);       // フロントカウル
box(body, MAT.screen, 0.3, 0.34, 0.04, 0, 0.98, -0.58, -32);       // スクリーン
box(body, MAT.black, 0.4, 0.34, 0.72, 0, 0.78, 0.02, 6);           // タンク
box(body, MAT.black, 0.32, 0.16, 0.62, 0, 0.86, 0.52, -10);        // シート〜テール
box(body, MAT.black, 0.3, 0.4, 0.7, 0, 0.42, 0.05);                // エンジン周り
box(body, MAT.metal, 0.5, 0.05, 0.05, 0, 0.92, -0.34);             // ハンドル
const exhaust = new pc.Entity();
exhaust.addComponent('render', { type: 'cylinder', material: MAT.metal });
exhaust.setLocalScale(0.13, 0.55, 0.13);
exhaust.setLocalEulerAngles(90, 0, 0);
exhaust.setLocalPosition(0.24, 0.42, 0.55);
body.addChild(exhaust);

// ---- 入力 ----
const input = { gas: false, brake: false, left: false, right: false };
for (const [id, key] of [['gas', 'gas'], ['brake', 'brake'], ['left', 'left'], ['right', 'right']]) {
  const el = document.getElementById(id);
  const on = (e) => { e.preventDefault(); input[key] = true; };
  const off = (e) => { e.preventDefault(); input[key] = false; };
  el.addEventListener('pointerdown', on);
  el.addEventListener('pointerup', off);
  el.addEventListener('pointerleave', off);
  el.addEventListener('pointercancel', off);
}

// ---- 画質切替（軽量 / 標準） ----
let standard = false;
document.getElementById('quality').addEventListener('click', (e) => {
  standard = !standard;
  app.graphicsDevice.maxPixelRatio = standard ? 1.25 : 1.0;
  sun.light.castShadows = standard;
  e.target.textContent = standard ? '画質：標準' : '画質：軽量';
  app.resizeCanvas();
});

// ---- 走行 ----
let heading = 0;        // 度。0=北(-Z)
let speed = 0;          // m/s
const pos = new pc.Vec3(0, 0, 8);
let fpsAcc = 0, fpsN = 0, hudTimer = 0;
const speedEl = document.getElementById('speed');
const statEl = document.getElementById('stat');
const camPos = new pc.Vec3(0, 3, 16);

app.on('update', (dt) => {
  dt = Math.min(dt, 0.05);
  const k = app.keyboard;
  const gas = input.gas || k.isPressed(pc.KEY_W) || k.isPressed(pc.KEY_UP);
  const brake = input.brake || k.isPressed(pc.KEY_S) || k.isPressed(pc.KEY_DOWN);
  const steer = (input.left || k.isPressed(pc.KEY_A) || k.isPressed(pc.KEY_LEFT) ? 1 : 0)
              - (input.right || k.isPressed(pc.KEY_D) || k.isPressed(pc.KEY_RIGHT) ? 1 : 0);

  if (gas) speed += 11 * dt;
  if (brake) speed -= (speed > 0.5 ? 16 : 6) * dt;
  speed -= speed * 0.35 * dt;                       // 空気抵抗・転がり
  speed = pc.math.clamp(speed, -6, 38);

  const steerRate = 55 * pc.math.clamp(Math.abs(speed) / 10, 0, 1) * Math.sign(speed || 1);
  heading += steer * steerRate * dt;
  const rad = heading * pc.math.DEG_TO_RAD;
  const fwd = new pc.Vec3(-Math.sin(rad), 0, -Math.cos(rad));
  pos.add(fwd.clone().scale(speed * dt));
  pos.y = groundY(pos.x, pos.z);

  bike.setPosition(pos);
  bike.setEulerAngles(0, heading, 0);
  body.setLocalEulerAngles(0, 0, steer * pc.math.clamp(Math.abs(speed) / 38, 0, 1) * 28);

  const [cx, cz] = updateChunks(pos.x, pos.z);

  const want = pos.clone().sub(fwd.clone().scale(7.5)).add(new pc.Vec3(0, 3.1, 0));
  camPos.lerp(camPos, want, 1 - Math.pow(0.001, dt));
  camera.setPosition(camPos);
  camera.lookAt(pos.clone().add(fwd.clone().scale(6)).add(new pc.Vec3(0, 1, 0)));

  fpsAcc += dt; fpsN++; hudTimer += dt;
  if (hudTimer > 0.25) {
    speedEl.textContent = Math.round(Math.abs(speed) * 3.6);
    statEl.textContent = `${Math.round(fpsN / fpsAcc)} FPS / 区画 ${cx},${cz} / 読込 ${chunks.size}区画 / cam ${camPos.x.toFixed(1)},${camPos.y.toFixed(1)},${camPos.z.toFixed(1)} / bike ${pos.x.toFixed(1)},${pos.z.toFixed(1)}`;
    fpsAcc = 0; fpsN = 0; hudTimer = 0;
  }
});

updateChunks(pos.x, pos.z);
camera.setPosition(camPos);
camera.lookAt(0, 1, 2);
app.start();
