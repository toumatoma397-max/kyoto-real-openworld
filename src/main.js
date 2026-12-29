// 京都リアルオープンワールド 作り直し版
// 段階0〜1の土台: 500m区画 3x3読み込み / バイク走行 / 画質切替
// 地形・道路・建物の実データは段階1で区画データとして投入する（ここでは捏造しない）
import * as pc from '../vendor/playcanvas.min.mjs';
import { buildWorld, CHUNK, BIKE_RADIUS } from './world.js?v=stage5';
import { buildStation } from './station.js';
import { buildBuildings } from './buildings.js?v=stage5';
import { createBike } from './bike.js?v=stage5b';
import { createFx } from './fx.js?v=stage4';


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
app.scene.fog.start = 90;
app.scene.fog.end = 600;

const camera = new pc.Entity('camera');
camera.addComponent('camera', { clearColor: new pc.Color(0.53, 0.66, 0.78), nearClip: 0.5, farClip: 800, fov: 62 });
app.root.addChild(camera);

const sun = new pc.Entity('sun');
sun.addComponent('light', { type: 'directional', intensity: 1.6, castShadows: false, shadowResolution: 1024, shadowDistance: 40 });
sun.setEulerAngles(50, 35, 0);
app.root.addChild(sun);

function mat(r, g, b, opts = {}) {
  const m = new pc.StandardMaterial();
  m.diffuse = new pc.Color(r, g, b);
  m.emissive = new pc.Color(r * 0.1, g * 0.1, b * 0.1);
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
function asphaltTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#4a4b4e'; g.fillRect(0, 0, 256, 256);
  let seed = 7; // 毎回同じ模様
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 9000; i++) {
    const v = 50 + Math.floor(rnd() * 60);
    g.fillStyle = `rgb(${v},${v},${v + 3})`;
    g.fillRect(rnd() * 256, rnd() * 256, 2, 2);
  }
  const t = new pc.Texture(app.graphicsDevice, { format: pc.PIXELFORMAT_SRGBA8, mipmaps: true, anisotropy: 4 });
  t.setSource(c);
  return t;
}
const roadMat = mat(1, 1, 1, { gloss: 0.2 });
roadMat.diffuseMap = roadMat.emissiveMap = asphaltTexture();
roadMat.update();
const MATS = { terrain: MAT.groundA, skirt: Object.assign(mat(0.3, 0.31, 0.27), { cull: pc.CULLFACE_NONE }), road: roadMat, rail: mat(0.35, 0.3, 0.26), water: mat(0.2, 0.38, 0.52) };

let world = null;
function addMesh(data, material, name, castShadows = false) {
  if (!data.indices.length) return;
  const mesh = new pc.Mesh(app.graphicsDevice);
  mesh.setPositions(data.positions);
  mesh.setNormals(data.normals);
  mesh.setUvs(0, data.uvs);
  mesh.setIndices(data.indices);
  mesh.update();
  const e = new pc.Entity(name);
  e.addComponent('render', { meshInstances: [new pc.MeshInstance(mesh, material)], castShadows });
  app.root.addChild(e);
}
async function loadWorld() {
  try {
    const f = (n) => (n < 0 ? 'm' + -n : 'p' + n);
    const names = [];
    for (const x of [-1, 0, 1]) for (const z of [-1, 0, 1]) names.push(`tile_${f(x)}_${f(z)}.json`);
    const tiles = await Promise.all(names.map(async (n) => {
      const res = await fetch(`./data/tiles/${n}`);
      if (!res.ok) throw new Error(`${n} ${res.status}`);
      return res.json();
    }));
    world = buildWorld(tiles);
    for (const [key, c] of world.chunks)
      for (const kind of Object.keys(MATS)) addMesh(c[kind], MATS[kind], `${kind}_${key}`);
    const built = buildBuildings(world, CHUNK);
    const bm = { wall0: fx.walls[0], wall1: fx.walls[1], wall2: fx.walls[2], roof: fx.roof };
    for (const [key, c] of built.chunks)
      for (const kind of Object.keys(bm)) addMesh(c[kind], bm[kind], `${kind}_${key}`, true);
    const std = (r, g, b, metalness, gloss) => {
      const m = Object.assign(new pc.StandardMaterial(), { useMetalness: true, diffuse: new pc.Color(r, g, b), metalness, gloss });
      m.update(); return m;
    };
    const sm = { brown: std(0.33, 0.19, 0.1, 0, 0.35), glass: std(0.42, 0.58, 0.68, 0.7, 0.92), stone: std(0.66, 0.65, 0.62, 0, 0.3), dark: std(0.1, 0.11, 0.12, 0.3, 0.5), bronze: std(0.36, 0.24, 0.12, 0.75, 0.6) };
    for (const [kind, data] of Object.entries(buildStation(world))) addMesh(data, sm[kind], `station_${kind}`, true);
    pos.y = world.heightAt(pos.x, pos.z);
  } catch (err) {
    window.__showError?.(`区画データ読込失敗: ${err.message}`);
  }
}
box(app.root, MAT.marker, 0.5, 6, 0.5, 8, 3, 0); // 原点の目印（走行線から外す）

// ---- バイク（黒い250ccフルカウル風。ロゴなし・人は乗せない） ----
const bike = new pc.Entity('bike');
const body = new pc.Entity('body'); // 傾き用
bike.addChild(body);
app.root.addChild(bike);

const bikeModel = createBike(pc, app, body);
const fx = createFx(pc, app, camera, sun, bike);
fx.setQuality(false, roadMat);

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
  fx.setQuality(standard, roadMat);
  app.resizeCanvas();
});

// ---- 走行 ----
let heading = 0;        // 度。0=北(-Z)
let speed = 0;          // m/s
const pos = new pc.Vec3(0, 0, 8);
let fpsAcc = 0, fpsN = 0, slowN = 0, hudTimer = 0;
let lastHitKind = null, hitTimer = 0;
const HIT_LABEL = { building: '建物', rail: '線路', water: '水路', bridge_edge: '橋欄干' };
const speedEl = document.getElementById('speed');
const statEl = document.getElementById('stat');
const camPos = new pc.Vec3(0, 3, 16);

app.on('update', (dt) => {
  const rawDt = dt;
  dt = Math.min(dt, 0.05);
  if (!world) return;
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
  const nextX = pos.x + fwd.x * speed * dt;
  const nextZ = pos.z + fwd.z * speed * dt;
  const res = world.resolveMove(pos.x, pos.z, nextX, nextZ, pos.y, BIKE_RADIUS);
  pos.set(res.x, res.y, res.z);
  if (res.hit) {
    const vn = fwd.x * res.nx + fwd.z * res.nz;
    if (speed * vn < 0) {
      const impact = Math.abs(vn);
      speed *= impact > 0.7 ? 0.15 : Math.max(0.25, 1 - impact * 0.7);
      if (Math.abs(speed) < 0.3) speed = 0;
    }
    lastHitKind = res.kind;
    hitTimer = 0.6;
  } else if (hitTimer > 0) {
    hitTimer -= rawDt;
    if (hitTimer <= 0) lastHitKind = null;
  }

  bikeModel.spin(speed * dt);
  fx.update(dt, speed);
  bike.setPosition(pos);
  bike.setEulerAngles(0, heading, 0);
  body.setLocalEulerAngles(0, 0, steer * pc.math.clamp(Math.abs(speed) / 38, 0, 1) * 28);

  const cx = Math.round(pos.x / CHUNK), cz = Math.round(pos.z / CHUNK);

  const want = pos.clone().sub(fwd.clone().scale(7.5)).add(new pc.Vec3(0, 3.1, 0));
  camPos.lerp(camPos, want, 1 - Math.pow(0.001, dt));
  camPos.y = Math.max(camPos.y, world.heightAt(camPos.x, camPos.z, pos.y) + 1.2);
  camera.setPosition(camPos);
  camera.lookAt(pos.clone().add(fwd.clone().scale(6)).add(new pc.Vec3(0, 1, 0)));

  fpsAcc += rawDt; fpsN++; hudTimer += rawDt; if (rawDt > 0.02) slowN++;
  if (hudTimer > 0.25) {
    if (fpsAcc < 2) { speedEl.textContent = Math.round(Math.abs(speed) * 3.6); hudTimer = 0; return; }
    speedEl.textContent = Math.round(Math.abs(speed) * 3.6);
    const hitLabel = lastHitKind ? ` / 衝突:${HIT_LABEL[lastHitKind] || lastHitKind}` : '';
    statEl.textContent = `${Math.round(fpsN / fpsAcc)} FPS / 20ms超 ${Math.round(100 * slowN / fpsN)}% / 区画 ${cx},${cz} / cam ${camPos.x.toFixed(1)},${camPos.y.toFixed(1)},${camPos.z.toFixed(1)} / bike ${pos.x.toFixed(1)},${pos.z.toFixed(1)}${hitLabel}`;
    fpsAcc = 0; fpsN = 0; slowN = 0; hudTimer = 0;
  }
});

loadWorld();
camera.setPosition(camPos);
camera.lookAt(0, 1, 2);
app.start();
