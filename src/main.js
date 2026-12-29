// 京都リアルオープンワールド 作り直し版
// 段階0〜1の土台: 500m区画 3x3読み込み / バイク走行 / 画質切替
// 地形・道路・建物の実データは段階1で区画データとして投入する（ここでは捏造しない）
import * as pc from '../vendor/playcanvas.min.mjs';
import { buildWorld, CHUNK, BIKE_RADIUS } from './world.js?v=shadowwhite1';
import { buildRoadside, createRoadsideLoader } from './roadside.js?v=landscape1';
import { createLanduseLoader, createHorizonLoader, buildHorizon } from './landuse.js?v=shadowwhite1';
import { createCityLoader } from './city.js?v=kyoto1';
import { buildStation, STATION_COLORS, SIGNS } from './station.js?v=openstairs1';
import { buildBuildings } from './buildings.js?v=landscape1';
import { createBike } from './bike.js?v=walk1';
import { loadRiderStore, saveRiderStore, normalizeRiderConfig, randomRiderConfig, DEFAULT_RIDER_CONFIG, RIDER_BODY_RANGES, RIDER_HEAD_OPTIONS, RIDER_OUTFIT_OPTIONS } from './rider.js?v=walk1';
import { createPerf } from './perf.js?v=stage6q';
import { createFx } from './fx.js?v=timeweather1';
import { lightingFor, nextPreset, TIME_PRESETS, WEATHER_PRESETS, TIME_LABELS, WEATHER_LABELS, fogEndCombined, HEADLIGHT_BEAM } from './timeweather.js?v=headlight1';
import { createMinimap } from './minimap.js?v=minimap2';
import { createPhysics } from './physics.js?v=counter1';
import { createExhaust } from './exhaust.js?v=exhaust1';
import { createSpeedFx, createEngineAudio, counterSteerDeg } from './speedfx.js?v=counter1';
import { createMotionBlur } from './motionblur.js?v=whitefix1';
import { createPlaceLookup } from './place.js?v=placewarp1';
import { STATIONS } from './stations.js?v=warp2';
import { createWalker, createWalkState, updateWalk, stickVector, WALK_RADIUS, MOUNT_RANGE } from './walk.js?v=stick1';


const canvas = document.getElementById('app');
const app = new pc.Application(canvas, {
  keyboard: new pc.Keyboard(window),
  mouse: new pc.Mouse(canvas),
  touch: new pc.TouchDevice(canvas),
});
app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
app.setCanvasResolution(pc.RESOLUTION_AUTO);
// 端末回転・アドレスバー伸縮でcanvasが旧サイズのまま残らないよう追従させる。
// iOS Safariは回転直後に寸法が確定しないため、少し遅らせてもう一度合わせる
let resizeQueued = false;
function fitCanvas() {
  if (resizeQueued) return;
  resizeQueued = true;
  requestAnimationFrame(() => { resizeQueued = false; app.resizeCanvas(); });
}
window.addEventListener('resize', fitCanvas);
window.addEventListener('orientationchange', () => { fitCanvas(); setTimeout(fitCanvas, 120); setTimeout(fitCanvas, 400); });
window.visualViewport?.addEventListener('resize', fitCanvas);
app.graphicsDevice.maxPixelRatio = 1.0; // 軽量
// 白飛び対策: 既定の線形トーンマップは明部が白へ張り付くため、
// 露出を少し落として中立トーンマップでハイライトを丸める
app.scene.exposure = 0.82;
app.scene.ambientLight = new pc.Color(0.28, 0.33, 0.42);
app.scene.fog.type = pc.FOG_LINEAR;
app.scene.fog.color = new pc.Color(0.30, 0.43, 0.60); // 明るすぎると遠景の山が雪山みたいに白くなる
app.scene.fog.start = 500; // 空気遠近法: 遠景の山並みを霞ませる
app.scene.fog.end = 6500;

const camera = new pc.Entity('camera');
camera.addComponent('camera', { clearColor: new pc.Color(0.5, 0.64, 0.78), nearClip: 0.7, farClip: 9500, fov: 65, toneMapping: pc.TONEMAP_NEUTRAL, gammaCorrection: pc.GAMMA_SRGB });
app.root.addChild(camera);

const sun = new pc.Entity('sun');
sun.addComponent('light', { type: 'directional', intensity: 1.22, castShadows: false, shadowResolution: 1024, shadowDistance: 40 });
sun.setEulerAngles(50, 35, 0);
app.root.addChild(sun);

function mat(r, g, b, opts = {}) {
  const m = new pc.StandardMaterial();
  m.diffuse = new pc.Color(r, g, b);
  m.emissive = new pc.Color(0, 0, 0); // 発光を足すと地形・道路が白く洗われる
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
roadMat.diffuseMap = asphaltTexture();
roadMat.update();
// 地面: 土地利用の頂点色 × 細かい粒テクスチャ
function groundTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#c9c9c0'; // 白に近いと頂点色まで洗われる g.fillRect(0, 0, 256, 256);
  let seed = 23;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 14000; i++) {
    const v = 140 + Math.floor(rnd() * 70);
    g.fillStyle = `rgb(${v},${v},${v - 6})`;
    g.fillRect(rnd() * 256, rnd() * 256, 2, 2);
  }
  const t = new pc.Texture(app.graphicsDevice, { format: pc.PIXELFORMAT_SRGBA8, mipmaps: true, anisotropy: 4 });
  t.setSource(c);
  return t;
}
const terrainMat = mat(1, 1, 1, { gloss: 0.03 }); // 地面は艶なし（環境反射で白くならない）
terrainMat.diffuseMap = groundTexture();
terrainMat.vertexColors = true;
terrainMat.update();
const horizonMat = mat(1, 1, 1, { gloss: 0.03 });
horizonMat.vertexColors = true;
horizonMat.update();
const MATS = {
  terrain: terrainMat,
  skirt: Object.assign(mat(0.3, 0.31, 0.27), { cull: pc.CULLFACE_NONE }),
  road: roadMat,
  roadLight: mat(0.62, 0.61, 0.58),           // 歩道・小径の明るい舗装
  roadDirt: mat(0.45, 0.38, 0.27),            // 農道の土
  rail: mat(0.42, 0.40, 0.37),                // バラスト
  sleeper: mat(0.30, 0.24, 0.18),             // 枕木
  steel: mat(0.62, 0.64, 0.66, { metalness: 0.9, gloss: 0.85 }), // レール
  water: mat(0.16, 0.34, 0.48, { gloss: 0.9, opacity: 0.94 }),
};

let world = null;
function addMesh(data, material, name, castShadows = false) {
  if (!data.indices.length) return null;
  const mesh = new pc.Mesh(app.graphicsDevice);
  mesh.setPositions(data.positions);
  mesh.setNormals(data.normals);
  mesh.setUvs(0, data.uvs);
  if (data.colors?.length) mesh.setColors(data.colors, 4);
  mesh.setIndices(data.indices);
  mesh.update();
  const e = new pc.Entity(name);
  e.addComponent('render', { meshInstances: [new pc.MeshInstance(mesh, material)], castShadows });
  app.root.addChild(e);
  return e;
}
// 道路脇（電柱・信号・街灯・樹木・標識・柵等はOSM/PLATEAU実位置のみ。標示は道路中心線から生成）
const cullNone = (m) => Object.assign(m, { cull: pc.CULLFACE_NONE });
const ROADSIDE_MATS = {
  pole: mat(0.34, 0.32, 0.3), trunk: mat(0.32, 0.24, 0.17),
  canopy: mat(0.24, 0.42, 0.22), canopy2: mat(0.18, 0.36, 0.18), canopy3: mat(0.34, 0.50, 0.22),
  lamp: mat(0.95, 0.88, 0.62), signal: mat(0.12, 0.12, 0.13), sign: mat(0.85, 0.86, 0.88),
  barrier: cullNone(mat(0.55, 0.53, 0.5)), hedge: cullNone(mat(0.2, 0.36, 0.2)),
  guard: cullNone(mat(0.72, 0.74, 0.76, { metalness: 0.6, gloss: 0.6 })),
  marking: cullNone(mat(0.92, 0.92, 0.9)), markingY: cullNone(mat(0.92, 0.72, 0.18)),
};
const roadsideLoader = createRoadsideLoader();
let roadsideEntities = [], currentRoadside = null, roadsideToken = 0;
function addRoadside(objects) {
  for (const e of roadsideEntities) e.destroy();
  roadsideEntities = [];
  currentRoadside = buildRoadside(world, objects);
  for (const [key, c] of currentRoadside.chunks)
    for (const [kind, material] of Object.entries(ROADSIDE_MATS)) {
      const e = addMesh(c[kind], material, `roadside_${kind}_${key}`,
        kind === 'pole' || kind.startsWith('canopy') || kind === 'trunk' || kind === 'signal');
      if (e) roadsideEntities.push(e);
    }
}
// 区画窓のメッシュ群（窓を移るたびに破棄して作り直す）
let windowEntities = [];
function disposeWindow() {
  for (const e of windowEntities) e.destroy();
  windowEntities = [];
}
const landuseLoader = createLanduseLoader();
const horizonLoader = createHorizonLoader();
let horizonData = null, horizonEntity = null;
function refreshHorizon(center) {
  if (!horizonData) return;
  horizonEntity?.destroy();
  horizonEntity = addMesh(buildHorizon(horizonData, center.cx * CHUNK, center.cz * CHUNK),
    horizonMat, 'horizon');
}
function buildWindow(tiles, center, landSample = null) {
  disposeWindow();
  world = buildWorld(tiles, center, landSample);
  refreshHorizon(center);
  minimap?.markDirty();
  const addChunks = (chunks, mats, castShadows = false) => {
    for (const [key, c] of chunks)
      for (const [kind, material] of Object.entries(mats)) {
        const e = addMesh(c[kind], material, `${kind}_${key}`, castShadows);
        if (e) windowEntities.push(e);
      }
  };
  addChunks(world.chunks, MATS);
  addChunks(buildBuildings(world, CHUNK).chunks,
    { wall0: fx.walls[0], wall1: fx.walls[1], wall2: fx.walls[2], wall3: fx.walls[3], wall4: fx.walls[4],
      roof: fx.roofs[0], roof2: fx.roofs[1], roof3: fx.roofs[2] }, true);
  // 標示は即時、実位置オブジェクトは読み込み後に差し替える
  addRoadside({ points: [], lines: [] });
  const token = ++roadsideToken;
  roadsideLoader.getWindow(center.cx, center.cz).then((objects) => {
    if (token === roadsideToken) addRoadside(objects);
  }).catch(() => { /* 実位置分が読めなくても標示だけで走れる */ });
}
// 駅名の文字表示（ロゴなし）。書体・色・大きさは実物未確認の仮置き
function addStationName() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 102;
  const g2 = c.getContext('2d');
  g2.fillStyle = '#c9ccd1'; g2.fillRect(0, 0, 512, 102);
  g2.fillStyle = '#14223f'; g2.font = 'bold 62px "Hiragino Sans", sans-serif';
  g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.fillText('亀 岡 駅', 256, 38);
  g2.font = 'bold 28px sans-serif';
  g2.fillText('KAMEOKA STATION', 256, 82);
  const t = new pc.Texture(app.graphicsDevice, { width: 512, height: 102, format: pc.PIXELFORMAT_SRGBA8, mipmaps: true, anisotropy: 4 });
  t.flipY = true; // uv(0,1)を画像の左上にする
  t.setSource(c);
  const m = Object.assign(new pc.StandardMaterial(), { useLighting: false, diffuse: new pc.Color(0, 0, 0), emissive: new pc.Color(1, 1, 1), emissiveMap: t });
  m.update();
  for (const s of SIGNS) {
    const g = Math.max(...s.base.map(([x, z]) => world.tri(x, z))) + 4.8;
    const [ax, az] = s.a, [bx, bz] = s.b, y0 = g + s.y0, y1 = g + s.y1;
    const len = Math.hypot(bx - ax, bz - az), n = [-(bz - az) / len, 0, (bx - ax) / len];
    addMesh({ positions: [ax, y0, az, bx, y0, bz, ax, y1, az, bx, y1, bz], normals: [...n, ...n, ...n, ...n], uvs: [0, 0, 1, 0, 0, 1, 1, 1], indices: [0, 1, 2, 1, 3, 2] }, m, 'station_name');
  }
}

const city = createCityLoader();
// ミニマップ（半径25〜900m、＋/−・ピンチでズーム）
// 古いindex.htmlがキャッシュされて要素が無い場合でも表示できるよう、無ければDOMとCSSを自前で作る
if (!document.getElementById('minimap')) {
  const style = document.createElement('style');
  style.textContent = '#minimapWrap{position:fixed;z-index:15;top:calc(env(safe-area-inset-top) + 62px);left:calc(env(safe-area-inset-left) + 12px);width:min(34vw,148px);aspect-ratio:1}'
    + '@media (orientation:landscape) and (max-height:500px){#minimapWrap{top:calc(env(safe-area-inset-top) + 54px);width:min(30vh,112px)}}'
    + '#minimap{width:100%;height:100%;display:block;border-radius:50%;touch-action:none}'
    + '#minimapWrap button{position:absolute;right:-6px;width:34px;height:34px;border:0;border-radius:50%;background:#000a;color:#fff;font-size:19px;line-height:1;touch-action:manipulation}'
    + '#mapZoomIn{top:6px}#mapZoomOut{bottom:6px}'
    + '#mapRange{position:absolute;left:50%;bottom:-4px;transform:translateX(-50%);background:#000a;color:#fff;font-size:11px;padding:2px 8px;border-radius:999px;pointer-events:none;white-space:nowrap}';
  document.head.appendChild(style);
  const wrap = document.createElement('div');
  wrap.id = 'minimapWrap';
  wrap.innerHTML = '<canvas id="minimap" width="296" height="296"></canvas>'
    + '<button id="mapZoomIn" aria-label="地図を拡大">＋</button>'
    + '<button id="mapZoomOut" aria-label="地図を縮小">−</button>'
    + '<span id="mapRange">半径200m</span>';
  document.body.appendChild(wrap);
}
const minimap = createMinimap({
  canvas: document.getElementById('minimap'),
  label: document.getElementById('mapRange'),
  zoomIn: document.getElementById('mapZoomIn'),
  zoomOut: document.getElementById('mapZoomOut'),
  fetchTile: (cx, cz) => (city.ready() ? city.getTile(cx, cz) : Promise.resolve(null)),
});
let centerTile = { cx: 0, cz: 0 };
let loadingTile = null;
let coreTiles = null;

// 区画データと土地利用を並行読み込み（土地利用が失敗しても走れる）
async function loadTilesAndLand(cx, cz, tilesPromise) {
  const [tiles, land] = await Promise.all([
    tilesPromise,
    landuseLoader.getWindow(cx, cz).catch(() => null),
  ]);
  return { tiles, land };
}

async function loadWorld() {
  try {
    const f = (n) => (n < 0 ? 'm' + -n : 'p' + n);
    const names = [];
    for (const x of [-1, 0, 1]) for (const z of [-1, 0, 1]) names.push(`tile_${f(x)}_${f(z)}.json`);
    const corePromise = Promise.all(names.map(async (n) => {
      const res = await fetch(`./data/tiles/${n}`);
      if (!res.ok) throw new Error(`${n} ${res.status}`);
      return res.json();
    }));
    const loaded = await loadTilesAndLand(0, 0, corePromise);
    coreTiles = loaded.tiles;
    buildWindow(coreTiles, centerTile, loaded.land);
    // 遠景の山並みは裏で読んで、届いたら現在の窓の外側へ足す
    horizonLoader.load().then((data) => {
      horizonData = data;
      refreshHorizon(centerTile);
    }).catch(() => { /* 遠景が読めなくても窓内はそのまま */ });
    const std = (r, g, b, metalness, gloss) => {
      const m = Object.assign(new pc.StandardMaterial(), { useMetalness: true, diffuse: new pc.Color(r, g, b), metalness, gloss });
      m.update(); return m;
    };
    const sm = Object.fromEntries(Object.entries(STATION_COLORS).map(([k, c]) => [k, std(...c)]));
    for (const [kind, data] of Object.entries(buildStation(world))) addMesh(data, sm[kind], `station_${kind}`, kind !== 'brick');
    addStationName();
    pos.y = world.heightAt(pos.x, pos.z);
    // 亀岡＋京都市マップの目録を裏で読む（失敗しても駅周辺はそのまま遊べる）
    city.init().catch((err) => window.__showError?.(`マップ読込失敗: ${err.message}`));
  } catch (err) {
    window.__showError?.(`区画データ読込失敗: ${err.message}`);
  }
}

// プレイヤーが隣の区画へ入ったら、その区画を中心に3x3を遅延読み込みして差し替える
function maybeRecenter(cx, cz) {
  if (!city.ready() || loadingTile) return;
  if (cx === centerTile.cx && cz === centerTile.cz) return;
  if (!city.has(cx, cz)) return; // 市域外へは窓を進めない（窓の端が市域の限界）
  loadingTile = { cx, cz };
  const load = loadTilesAndLand(cx, cz, (cx === 0 && cz === 0 && coreTiles)
    ? Promise.resolve(coreTiles)
    : city.getWindow(cx, cz));
  load.then(({ tiles, land }) => {
    loadingTile = null;
    const px = Math.round(pos.x / CHUNK), pz = Math.round(pos.z / CHUNK);
    if (Math.abs(px - cx) > 1 || Math.abs(pz - cz) > 1) return; // 通り過ぎていたら次フレームで再判定
    centerTile = { cx, cz };
    buildWindow(tiles, centerTile, land);
    pos.y = world.heightAt(pos.x, pos.z, pos.y);
  }).catch((err) => {
    loadingTile = null;
    window.__showError?.(`区画 ${cx},${cz} 読込失敗: ${err.message}`);
  });
}
box(app.root, MAT.marker, 0.5, 6, 0.5, 8, 3, 0); // 原点の目印（走行線から外す）

// ---- バイク（黒い250ccフルカウル風。ロゴなし・人は乗せない） ----
const bike = new pc.Entity('bike');
const body = new pc.Entity('body'); // 傾き用
bike.addChild(body);
app.root.addChild(bike);

const riderStore = loadRiderStore(localStorage); // 体格・色・プリセット（自動保存）
const bikeModel = createBike(pc, app, body, bike, riderStore.current);
// 降車・徒歩・走行（降りている間ヘルメットはバイクのミラーに掛ける）
const walker = createWalker(pc, app, riderStore.current);
let onFoot = false;
// 徒歩スティック: 指の位置（半径1で正規化）と、倒し始めた時のカメラ向き。
// カメラが後ろへ回っても、倒している間は画面通りの方向へ進み続ける
const stickState = { pointerId: null, x: 0, y: 0, camHeadingDeg: 0 };
let lastCamHeadingDeg = 0;
const walkState = createWalkState(0);
const bikePos = new pc.Vec3(0, 0, 8); // 降車中のバイクの駐車位置
let bikeHeading = 0;
const fx = createFx(pc, app, camera, sun, bike);
fx.setQuality(false, roadMat);

// ---- 時間帯・天候（端末時計の自動＋手動切替。外部APIなし） ----
// 昼・快晴の値は現行（whitefix後）と同等に保ち、白飛びを再発させない。
// 夜は前照灯と街灯の発光で道路が見えるようにする。雨雪のグリップは物理へ入れない。
const twStore = (k, list, fallback) => {
  try { const v = localStorage.getItem(k); return list.includes(v) ? v : fallback; } catch { return fallback; }
};
let mode = 'lite'; // 画質（切替は下の画質セクション。天候粒子数の判定にも使う）
let timePreset = twStore('kr-time', TIME_PRESETS, 'auto');
let weatherPreset = twStore('kr-weather', WEATHER_PRESETS, 'clear');
let twTarget = null, twCur = null, twTimer = 0, twLampApplied = -1;
// バイク前照灯（夜だけ点くスポットライト。車体と一緒に回る）
// PlayCanvas のスポットは -Y が光軸。X=87°で前方(-Z)・3°下向きになり、
// 光軸は約16m先の路面を照らす（-7°だと真下だけが明るくなっていた）。
const headlight = new pc.Entity('headlight');
headlight.addComponent('light', {
  type: 'spot', color: new pc.Color(1, 0.93, 0.78), intensity: 0,
  range: HEADLIGHT_BEAM.rangeM,
  innerConeAngle: HEADLIGHT_BEAM.innerConeDeg,
  outerConeAngle: HEADLIGHT_BEAM.outerConeDeg,
  castShadows: false,
});
headlight.setLocalPosition(0, HEADLIGHT_BEAM.heightM, -0.9);
headlight.setLocalEulerAngles(HEADLIGHT_BEAM.eulerXDeg, 0, 0);
bike.addChild(headlight);

function refreshTimeWeather(snap = false) {
  twTarget = lightingFor({ preset: timePreset, weather: weatherPreset, quality: mode });
  if (snap || !twCur) twCur = structuredClone(twTarget);
}
function applyTimeWeather(dt) {
  twTimer += dt;
  if (twTimer > 0.5) { twTimer = 0; refreshTimeWeather(); } // 自動は端末時計に追従
  const k = 1 - Math.pow(0.02, dt); // 約1秒でなめらかに移る（急変させない）
  const mix = (a, b) => a.map((v, i) => v + (b[i] - v) * k);
  const num = (key) => { twCur[key] += (twTarget[key] - twCur[key]) * k; return twCur[key]; };
  twCur.sky = mix(twCur.sky, twTarget.sky);
  twCur.fogColor = mix(twCur.fogColor, twTarget.fogColor);
  twCur.ambient = mix(twCur.ambient, twTarget.ambient);
  twCur.sunColor = mix(twCur.sunColor, twTarget.sunColor);
  twCur.sunEuler = mix(twCur.sunEuler, twTarget.sunEuler);
  camera.camera.clearColor.set(...twCur.sky);
  app.scene.fog.color.set(...twCur.fogColor);
  app.scene.fog.start = num('fogStart');
  num('fogEnd'); // 速度フォグと合成するため値だけ追従させる
  app.scene.ambientLight.set(...twCur.ambient);
  app.scene.exposure = num('exposure');
  sun.light.color.set(...twCur.sunColor);
  sun.light.intensity = num('sunIntensity');
  sun.setEulerAngles(...twCur.sunEuler);
  fx.setEnvIntensity(num('envIntensity'));
  const head = num('headlight');
  headlight.light.intensity = head > 0.02 ? head * HEADLIGHT_BEAM.intensity : 0;
  const lamp = num('streetlight');
  if (Math.abs(lamp - twLampApplied) > 0.03) {
    twLampApplied = lamp;
    ROADSIDE_MATS.lamp.emissive.set(0.95 * lamp, 0.78 * lamp, 0.42 * lamp);
    ROADSIDE_MATS.lamp.update();
  }
}
refreshTimeWeather(true);
applyTimeWeather(10); // 起動直後から現在の時間帯で描く

// ---- 入力 ----
const input = { gas: false, brake: false, left: false, right: false };
for (const key of Object.keys(input)) {
  const el = document.getElementById(key);
  const set = (v) => (e) => { e.preventDefault(); input[key] = v; };
  const on = set(true), off = set(false);
  el.addEventListener('pointerdown', on);
  el.addEventListener('pointerup', off);
  el.addEventListener('pointerleave', off);
  el.addEventListener('pointercancel', off);
}

// ---- 画質切替（軽量 / 標準 / 高画質）とFPS計測 ----
const MODES = ['lite', 'standard', 'high'];
const LABEL = { lite: '軽量', standard: '標準', high: '高画質' };
const DPR = { lite: 1.0, standard: 1.25, high: 1.5 };
const gd = app.graphicsDevice;
// 高画質はまず試し、失敗したら標準へ戻す（事前判定でiPhoneを弾かない）
let highOk = !!pc.CameraFrame;
let frame = null;
const perf = createPerf(MODES);
const qualityEl = document.getElementById('quality');
const perfEl = document.getElementById('perf');

function applyQuality(next) {
  mode = next;
  qualityEl.textContent = `画質：${LABEL[mode]}`;
  const rich = mode !== 'lite';
  gd.maxPixelRatio = DPR[mode];
  sun.light.castShadows = rich;
  bikeModel.setContactShadowVisible(!rich); // 実影がある画質では丸い接地影を消して二重影を防ぐ
  sun.light.shadowResolution = mode === 'high' ? 2048 : 1024;
  fx.setQuality(rich, roadMat);
  fx.setEnv(mode === 'high');
  refreshTimeWeather(); // 環境反射の強さと雨雪粒子数を画質に合わせ直す
  try { motionBlur.setSuspended(mode === 'high'); } catch { /* 初期化前は無視 */ }
  frame?.destroy();
  frame = null;
  if (mode === 'high') {
    try {
      frame = new pc.CameraFrame(app, camera.camera);
      frame.rendering.samples = 4;
      frame.rendering.toneMapping = pc.TONEMAP_NEUTRAL;
      frame.bloom.intensity = 0.008;
      frame.update();
    } catch (err) {
      highOk = false;
      window.__showError?.(`高画質を無効にしました: ${err.message}`);
      applyQuality('standard');
      return;
    }
  }
  app.resizeCanvas();
  perf.pause();
}
let lastQualityTap = 0;
const cycleQuality = (e) => {
  e.preventDefault();
  const now = Date.now();
  if (now - lastQualityTap < 350) return;
  lastQualityTap = now;
  const list = highOk ? MODES : MODES.slice(0, 2);
  applyQuality(list[(list.indexOf(mode) + 1) % list.length]);
};
qualityEl.addEventListener('pointerdown', cycleQuality);
qualityEl.addEventListener('click', cycleQuality);
canvas.addEventListener('webglcontextrestored', () => applyQuality('lite'));
document.addEventListener('visibilitychange', () => perf.pause());

function showPerf() {
  const rows = MODES.map((m) => {
    const r = perf.summary(m);
    if (m === 'high' && !highOk) return `${LABEL[m]}: この端末では非対応`;
    if (!r) return `${LABEL[m]}: 未計測`;
    return `${LABEL[m]}: 平均${r.fps.toFixed(1)}FPS / 20ms超 ${r.slow.toFixed(1)}% / p95 ${r.p95}ms / ${Math.round(r.seconds)}秒 ${r.verdict}`;
  });
  perfEl.querySelector('pre').textContent = rows.join('\n');
}
document.getElementById('perfbtn').addEventListener('click', () => {
  perfEl.style.display = perfEl.style.display === 'block' ? 'none' : 'block';
  showPerf();
});
document.getElementById('perfreset').addEventListener('click', () => { perf.reset(); showPerf(); });

// ---- 走行 ----
let heading = 0;        // 度。0=北(-Z)
const phys = createPhysics(); // 前作の走行物理（リーン旋回・坂・ダイブ）
let speed = 0;          // m/s（phys.state.speed の写し）
let gasNow = false;
createExhaust(pc, app, bikeModel.sprung, camera, () => ({
  v: onFoot ? 0 : speed,
  gas: onFoot ? false : gasNow,
  weather: weatherPreset,
  hour: twTarget?.hour,
  night: twTarget?.headlight,
})); // 冷間時は白い水蒸気、暖機後はほぼ見えない排気
const speedFx = createSpeedFx(); // 疾走感: FOV/カメラ追従/ロール/微振動
const engineAudio = createEngineAudio(); // エンジン+風切り音（初回タップで開始）
const motionBlur = createMotionBlur(pc, app, camera.camera); // 高速時の周辺モーションブラー
motionBlur.setSuspended(mode === 'high'); // CameraFrame(HDR)と旧PostEffectの併用で白飛びさせない
// 高速時の周辺ビネット（ブラーと併用。操作は邪魔しない）
const vignetteEl = document.createElement('div');
vignetteEl.style.cssText = 'position:fixed;inset:0;z-index:5;pointer-events:none;opacity:0;'
  + 'background:radial-gradient(ellipse at center,transparent 52%,rgba(10,18,28,.55) 100%)';
document.body.appendChild(vignetteEl);
let lastVignette = -1;
// 高速時の周辺の流れ（75km/h超だけ・ブラー切で消える。道路脇の実物が流れるのが主で、これは補助）
const streakEl = document.createElement('canvas');
streakEl.style.cssText = 'position:fixed;inset:0;z-index:6;pointer-events:none;width:100%;height:100%';
document.body.appendChild(streakEl);
const streakCtx = streakEl.getContext('2d');
let streakSeed = 3;
const streakRnd = () => (streakSeed = (streakSeed * 16807) % 2147483647) / 2147483647;
const streaks = Array.from({ length: 26 }, () => ({ a: streakRnd() * Math.PI * 2, r: 0.55 + streakRnd() * 0.5, v: 0.7 + streakRnd() * 0.9 }));
let streakDrawn = false;
function drawStreaks(dt, strength) {
  // 出ていない間は毎フレームの全画面clearをしない（iPhoneの描画負荷対策）
  if (strength < 0.02 || !motionBlur.enabled) {
    if (streakDrawn) { streakCtx.clearRect(0, 0, streakEl.width, streakEl.height); streakDrawn = false; }
    return;
  }
  const w = streakEl.clientWidth, h = streakEl.clientHeight;
  if (streakEl.width !== w || streakEl.height !== h) { streakEl.width = w; streakEl.height = h; }
  streakCtx.clearRect(0, 0, w, h);
  streakDrawn = true;
  const cx = w / 2, cy = h / 2, R = Math.hypot(cx, cy);
  streakCtx.lineCap = 'round';
  for (const s of streaks) {
    s.r += dt * s.v * (0.35 + strength);
    if (s.r > 1.15) { s.r = 0.5 + streakRnd() * 0.15; s.a = streakRnd() * Math.PI * 2; }
    const len = 0.05 + strength * 0.13;
    const x0 = cx + Math.cos(s.a) * s.r * R, y0 = cy + Math.sin(s.a) * s.r * R;
    const x1 = cx + Math.cos(s.a) * (s.r + len) * R, y1 = cy + Math.sin(s.a) * (s.r + len) * R;
    streakCtx.strokeStyle = `rgba(235,242,248,${(0.08 * strength).toFixed(3)})`;
    streakCtx.lineWidth = 1.6;
    streakCtx.beginPath(); streakCtx.moveTo(x0, y0); streakCtx.lineTo(x1, y1); streakCtx.stroke();
  }
}
// 右上のボタン（音・ブラー・道に戻る共通）
function actionButton(text, top, onTap) {
  const el = document.createElement('button');
  el.textContent = text;
  el.style.cssText = `position:fixed;z-index:20;touch-action:manipulation;top:calc(env(safe-area-inset-top) + ${top}px);right:calc(env(safe-area-inset-right) + 12px);`
    + 'padding:8px 14px;border:0;border-radius:999px;background:#0008;color:#fff;font-size:13px';
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); onTap(el); });
  document.body.appendChild(el);
  return el;
}
function toggleButton(label, top, onTap) {
  actionButton(`${label}：入`, top, (el) => { el.textContent = `${label}：${onTap() ? '入' : '切'}`; });
}
toggleButton('音', 102, () => !engineAudio.toggleMute());
toggleButton('ブラー', 148, () => motionBlur.toggle());
// 時間帯・天候ボタン（右上スタックの続き。選択は端末に保存する）
const timeBtn = actionButton(`時間：${TIME_LABELS[timePreset]}`, 286, () => {
  timePreset = nextPreset(TIME_PRESETS, timePreset);
  timeBtn.textContent = `時間：${TIME_LABELS[timePreset]}`;
  try { localStorage.setItem('kr-time', timePreset); } catch { /* 保存できなくても切替は効く */ }
  refreshTimeWeather();
});
const weatherBtn = actionButton(`天候：${WEATHER_LABELS[weatherPreset]}`, 332, () => {
  weatherPreset = nextPreset(WEATHER_PRESETS, weatherPreset);
  weatherBtn.textContent = `天候：${WEATHER_LABELS[weatherPreset]}`;
  try { localStorage.setItem('kr-weather', weatherPreset); } catch { /* 保存できなくても切替は効く */ }
  refreshTimeWeather();
});

// ---- ライダーカスタマイズ（体格・色・保存・顔髪ヘルメット・服装装備。画面は簡易版、360度プレビューは次段階） ----
{
  const panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;z-index:30;top:calc(env(safe-area-inset-top) + 56px);'
    + 'right:calc(env(safe-area-inset-right) + 12px);width:min(300px,86vw);max-height:calc(100dvh - 80px);'
    + 'overflow:auto;background:#101418e8;color:#fff;border-radius:16px;padding:14px;'
    + 'font-size:13px;display:none;box-shadow:0 8px 30px #0008;touch-action:pan-y';
  const row = (label, control) => {
    const d = document.createElement('label');
    d.style.cssText = 'display:flex;align-items:center;gap:8px;margin:8px 0';
    const t = document.createElement('span'); t.textContent = label; t.style.width = '64px';
    d.append(t, control); return d;
  };
  const title = document.createElement('div');
  title.textContent = 'ライダー';
  title.style.cssText = 'font-size:16px;font-weight:700;margin-bottom:6px';
  panel.appendChild(title);
  const nameInput = document.createElement('input');
  nameInput.maxLength = 16;
  nameInput.style.cssText = 'flex:1;min-width:0;padding:7px;border:0;border-radius:8px;background:#fff2;color:#fff';
  panel.appendChild(row('名前', nameInput));
  const sliders = {}, colorInputs = {};
  const BODY_LABELS = { height: '身長', build: '体格', shoulder: '肩幅', hips: '腰幅' };
  for (const [key, [lo, hi]] of Object.entries(RIDER_BODY_RANGES)) {
    const input = document.createElement('input');
    input.type = 'range'; input.min = lo; input.max = hi; input.step = 0.01;
    input.style.cssText = 'flex:1;min-width:0';
    sliders[key] = input;
    panel.appendChild(row(BODY_LABELS[key], input));
  }
  const HEAD_LABELS = {
    helmet: ['頭', { full: 'フルフェイス', open: 'ジェット', half: '半キャップ', beanie: 'ビーニー', none: 'なし' }],
    hair: ['髪型', { none: 'なし', short: 'ショート', long: 'ロング', ponytail: 'ポニーテール', bun: 'お団子', mohawk: 'モヒカン' }],
    face: ['顔', { standard: '標準', round: '丸顔', slim: '細顔' }],
  };
  const headSelects = {};
  for (const [key, [label, labels]] of Object.entries(HEAD_LABELS)) {
    const select = document.createElement('select');
    select.style.cssText = 'flex:1;min-width:0;padding:7px;border:0;border-radius:8px;background:#fff2;color:#fff';
    for (const value of RIDER_HEAD_OPTIONS[key]) {
      const opt = document.createElement('option');
      opt.value = value; opt.textContent = labels[value]; opt.style.color = '#111';
      select.appendChild(opt);
    }
    headSelects[key] = select;
    panel.appendChild(row(label, select));
  }
  const OUTFIT_LABELS = {
    top: ['上着', { racing: 'レーシングスーツ', jacket: 'ジャケット', hoodie: 'パーカー', tee: 'Tシャツ', vest: 'ベスト', longcoat: 'ロングコート', sweat: 'スウェット' }],
    bottom: ['下', { racing: 'レーシングスーツ', denim: 'ジーンズ', cargo: 'カーゴパンツ', shorts: '短パン', wide: 'ワイドパンツ' }],
    gloves: ['グローブ', { racing: 'ロング', short: 'ショート', mesh: 'メッシュ' }],
    boots: ['靴', { racing: 'レーシングブーツ', touring: 'ツーリングブーツ', sneakers: 'スニーカー', loafers: 'ローファー' }],
    gear: ['装備', { none: 'なし', backpack: 'リュック', waist: 'ウエストバッグ', protector: 'プロテクター' }],
  };
  const outfitSelects = {};
  for (const [key, [label, labels]] of Object.entries(OUTFIT_LABELS)) {
    const select = document.createElement('select');
    select.style.cssText = 'flex:1;min-width:0;padding:7px;border:0;border-radius:8px;background:#fff2;color:#fff';
    for (const value of RIDER_OUTFIT_OPTIONS[key]) {
      const opt = document.createElement('option');
      opt.value = value; opt.textContent = labels[value]; opt.style.color = '#111';
      select.appendChild(opt);
    }
    outfitSelects[key] = select;
    panel.appendChild(row(label, select));
  }
  const COLOR_LABELS = { suit: '上着', pants: 'パンツ', accent: 'ライン/バッグ', helmet: 'ヘルメット色', visor: 'シールド', boot: 'ブーツ/グローブ', skin: '肌', hair: '髪色' };
  for (const key of Object.keys(COLOR_LABELS)) {
    const input = document.createElement('input');
    input.type = 'color';
    input.style.cssText = 'width:52px;height:30px;border:0;background:none;padding:0';
    colorInputs[key] = input;
    panel.appendChild(row(COLOR_LABELS[key], input));
  }
  let selectedSlot = 0;
  const slotBtns = [];
  const slotRow = document.createElement('div');
  slotRow.style.cssText = 'display:flex;gap:6px;margin:12px 0 8px';
  for (let i = 0; i < riderStore.presets.length; i++) {
    const b = document.createElement('button');
    b.textContent = String(i + 1);
    b.style.cssText = 'flex:1;padding:8px 0;border:0;border-radius:9px;background:#fff2;color:#fff';
    b.addEventListener('click', () => { selectedSlot = i; paintSlots(); });
    slotBtns.push(b); slotRow.appendChild(b);
  }
  panel.appendChild(slotRow);
  const paintSlots = () => slotBtns.forEach((b, i) => {
    b.style.background = i === selectedSlot ? '#d7dde6' : '#fff2';
    b.style.color = i === selectedSlot ? '#111' : '#fff';
    b.textContent = riderStore.presets[i] ? `${i + 1}●` : String(i + 1);
  });
  const btnRow = document.createElement('div');
  btnRow.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap';
  const mkBtn = (text, fn) => {
    const b = document.createElement('button');
    b.textContent = text;
    b.style.cssText = 'flex:1;padding:9px 4px;border:0;border-radius:9px;background:#fff2;color:#fff;white-space:nowrap';
    b.addEventListener('click', fn); btnRow.appendChild(b); return b;
  };
  let rebuildTimer = 0;
  const applyCurrent = (rebuild = true) => {
    riderStore.current = normalizeRiderConfig(riderStore.current);
    saveRiderStore(localStorage, riderStore); // 自動保存
    clearTimeout(rebuildTimer);
    const apply = () => {
      bikeModel.setRiderConfig(riderStore.current);
      walker.setConfig(riderStore.current);
      bikeModel.setHelmetHung(onFoot);
    };
    if (rebuild) rebuildTimer = setTimeout(apply, 90);
    else apply();
  };
  const syncInputs = () => {
    nameInput.value = riderStore.current.name;
    for (const [k, el] of Object.entries(headSelects)) el.value = riderStore.current.head[k];
    for (const [k, el] of Object.entries(outfitSelects)) el.value = riderStore.current.outfit[k];
    for (const [k, el] of Object.entries(sliders)) el.value = riderStore.current.body[k];
    for (const [k, el] of Object.entries(colorInputs)) el.value = riderStore.current.colors[k];
    paintSlots();
  };
  nameInput.addEventListener('input', () => { riderStore.current.name = nameInput.value; applyCurrent(false); });
  for (const [k, el] of Object.entries(sliders))
    el.addEventListener('input', () => { riderStore.current.body[k] = Number(el.value); applyCurrent(); });
  for (const [k, el] of Object.entries(colorInputs))
    el.addEventListener('input', () => { riderStore.current.colors[k] = el.value; applyCurrent(false); });
  for (const [k, el] of Object.entries(headSelects))
    el.addEventListener('change', () => { riderStore.current.head[k] = el.value; applyCurrent(false); });
  for (const [k, el] of Object.entries(outfitSelects))
    el.addEventListener('change', () => { riderStore.current.outfit[k] = el.value; applyCurrent(false); });
  mkBtn('枠に保存', () => {
    riderStore.presets[selectedSlot] = normalizeRiderConfig(riderStore.current);
    saveRiderStore(localStorage, riderStore); paintSlots();
  });
  mkBtn('枠を読込', () => {
    if (!riderStore.presets[selectedSlot]) return;
    riderStore.current = normalizeRiderConfig(riderStore.presets[selectedSlot]);
    syncInputs(); applyCurrent(false);
  });
  mkBtn('ランダム', () => {
    const name = riderStore.current.name;
    riderStore.current = { ...randomRiderConfig(), name };
    syncInputs(); applyCurrent(false);
  });
  mkBtn('初期化', () => {
    riderStore.current = normalizeRiderConfig(DEFAULT_RIDER_CONFIG);
    syncInputs(); applyCurrent(false);
  });
  panel.appendChild(btnRow);
  const note = document.createElement('div');
  note.textContent = '変更は自動保存。手と足はグリップ・ステップに固定したまま体格が変わる。'
    + 'フルフェイスでは顔・短髪は隠れ、ロング／ポニーテール／お団子だけ後ろに出る。'
    + '流行の私服（ロングコート・スウェット・ワイドパンツ・ローファー・ビーニー）も選べる。';
  note.style.cssText = 'opacity:.75;margin-top:10px;line-height:1.5';
  panel.appendChild(note);
  document.body.appendChild(panel);
  syncInputs();
  actionButton('ライダー', 378, () => {
    panel.style.display = panel.style.display === 'block' ? 'none' : 'block';
  });
}

// 雨・雪の粒子（2Dキャンバス。3D粒子より軽く、画質で量が変わる）
const precipEl = document.createElement('canvas');
precipEl.style.cssText = 'position:fixed;inset:0;z-index:6;pointer-events:none;width:100%;height:100%';
document.body.appendChild(precipEl);
const precipCtx = precipEl.getContext('2d');
let precipSeed = 17;
const precipRnd = () => (precipSeed = (precipSeed * 16807) % 2147483647) / 2147483647;
const precip = Array.from({ length: 340 }, () => ({
  x: precipRnd(), y: precipRnd(), v: 0.55 + precipRnd() * 0.7, s: 0.6 + precipRnd() * 0.9, ph: precipRnd() * 6.28,
}));
let precipDrawn = false;
function drawPrecip(dt, kmh) {
  const kind = twTarget?.weather;
  const count = (kind === 'rain' || kind === 'snow')
    ? Math.min(precip.length, Math.round(twTarget.particleCount / 3)) : 0;
  if (!count) {
    if (precipDrawn) { precipCtx.clearRect(0, 0, precipEl.width, precipEl.height); precipDrawn = false; }
    return;
  }
  const w = precipEl.clientWidth, h = precipEl.clientHeight;
  if (precipEl.width !== w || precipEl.height !== h) { precipEl.width = w; precipEl.height = h; }
  precipCtx.clearRect(0, 0, w, h);
  precipDrawn = true;
  const slant = Math.min(0.35, Math.abs(kmh) / 320); // 走ると雨が斜めに流れる
  if (kind === 'rain') {
    precipCtx.strokeStyle = 'rgba(190,210,230,0.45)';
    precipCtx.lineWidth = 1.2;
    precipCtx.beginPath();
    for (let i = 0; i < count; i++) {
      const p = precip[i];
      p.y += dt * p.v * 1.5; p.x -= dt * slant * p.v;
      if (p.y > 1.05) { p.y = -0.05; p.x = precipRnd(); }
      if (p.x < -0.05) p.x += 1.1;
      const x = p.x * w, y = p.y * h, len = 14 * p.s;
      precipCtx.moveTo(x, y); precipCtx.lineTo(x - slant * len, y + len);
    }
    precipCtx.stroke();
  } else {
    precipCtx.fillStyle = 'rgba(245,248,252,0.85)';
    const t = performance.now() / 1000;
    for (let i = 0; i < count; i++) {
      const p = precip[i];
      p.y += dt * p.v * 0.16; p.x -= dt * slant * p.v * 0.4;
      if (p.y > 1.03) { p.y = -0.03; p.x = precipRnd(); }
      if (p.x < -0.03) p.x += 1.06;
      const x = (p.x + Math.sin(t * 1.6 + p.ph) * 0.008) * w, y = p.y * h;
      precipCtx.beginPath(); precipCtx.arc(x, y, 1.9 * p.s, 0, 6.29); precipCtx.fill();
    }
  }
}
let pitchDeg = 0;       // 坂に合わせた車体の前後傾き（度）
const pos = new pc.Vec3(0, 0, 8);
let fpsAcc = 0, fpsN = 0, slowN = 0, hudTimer = 0;
let lastHitKind = null, hitTimer = 0;
const HIT_LABEL = { building: '建物', rail: '線路', water: '水路', bridge_edge: '橋欄干', pole: '電柱', tree: '樹木', tower: '鉄塔', barrier: '柵・壁' };
const speedEl = document.getElementById('speed');
const statEl = document.getElementById('stat');
const camPos = new pc.Vec3(0, 3, 16);

// ---- 降車・乗車（徒歩・走行） ----
const mountBtn = document.createElement('button');
mountBtn.textContent = '降りる';
mountBtn.style.cssText = 'position:fixed;z-index:20;touch-action:manipulation;left:50%;transform:translateX(-50%);'
  + 'bottom:calc(env(safe-area-inset-bottom) + 104px);padding:10px 22px;border:0;border-radius:999px;'
  + 'background:#000a;color:#fff;font-size:15px';
document.body.appendChild(mountBtn);
// 徒歩は左下スティック1本。軽く倒すと歩き、外側の破線の輪まで倒すとダッシュ
const stickWrap = document.getElementById('stickWrap');
const stickEl = document.getElementById('stick');
const stickKnob = document.getElementById('stickKnob');
function resetStick() {
  stickState.pointerId = null; stickState.x = 0; stickState.y = 0;
  stickKnob.style.transform = '';
  stickWrap.classList.remove('dash');
}
function moveStick(e) {
  const r = stickEl.getBoundingClientRect();
  const radius = r.width / 2;
  let x = (e.clientX - (r.left + radius)) / radius;
  let y = (e.clientY - (r.top + radius)) / radius;
  const len = Math.hypot(x, y);
  if (len > 1) { x /= len; y /= len; }
  stickState.x = x; stickState.y = y;
  const knobTravel = radius - stickKnob.offsetWidth / 2 - 2;
  stickKnob.style.transform = `translate(${x * knobTravel}px, ${y * knobTravel}px)`;
  stickWrap.classList.toggle('dash', stickVector(x, y).running);
}
stickEl.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (stickState.pointerId !== null) return;
  stickState.pointerId = e.pointerId;
  stickState.camHeadingDeg = lastCamHeadingDeg; // 倒し始めた画面の向きを基準にする
  stickEl.setPointerCapture?.(e.pointerId);
  moveStick(e);
});
stickEl.addEventListener('pointermove', (e) => {
  if (e.pointerId !== stickState.pointerId) return;
  e.preventDefault();
  moveStick(e);
});
for (const ev of ['pointerup', 'pointercancel'])
  stickEl.addEventListener(ev, (e) => { if (e.pointerId === stickState.pointerId) resetStick(); });
function setPadLabels() {
  // 徒歩中はバイク用パッドを隠してスティックだけ出す
  document.getElementById('padL').style.display = onFoot ? 'none' : 'flex';
  document.getElementById('padR').style.display = onFoot ? 'none' : 'flex';
  stickWrap.style.display = onFoot ? 'block' : 'none';
  if (!onFoot) resetStick();
}
function updateMountButton() {
  const dist = Math.hypot(pos.x - bikePos.x, pos.z - bikePos.z);
  const label = !onFoot ? (Math.abs(speed) > 1 ? '止まって降りる' : '降りる')
    : dist <= MOUNT_RANGE ? '乗る' : 'バイクの所へ';
  if (mountBtn.textContent !== label) mountBtn.textContent = label;
}
// 徒歩モードを終わらせる（乗車・ワープ・道に戻る共通。位置は呼び出し側が決める）
function exitFootMode() {
  onFoot = false; resetStick();
  walker.setVisible(false);
  bikeModel.setRiderVisible(true);
  bikeModel.setHelmetHung(false);
  setPadLabels();
}
function toggleMount() {
  if (!world) return;
  if (!onFoot) {
    if (Math.abs(speed) > 1) return; // 走行中は降りられない
    bikePos.copy(pos); bikeHeading = heading;
    const rad = heading * pc.math.DEG_TO_RAD;
    // 左側（サイドスタンド側）へ降りる。右ベクトルは (cos, -sin)
    pos.x -= Math.cos(rad) * 0.9;
    pos.z += Math.sin(rad) * 0.9;
    pos.y = world.heightAt(pos.x, pos.z, pos.y);
    walkState.headingDeg = heading; walkState.speed = 0;
    onFoot = true;
    phys.impact(0); speed = 0;
    walker.root.setPosition(pos);
    walker.root.setEulerAngles(0, heading, 0);
    walker.animate(walkState.phase, 0);
    walker.setVisible(true);
    bikeModel.setRiderVisible(false);
    bikeModel.setHelmetHung(true); // メットは左ミラーへ掛ける
    setPadLabels();
  } else if (Math.hypot(pos.x - bikePos.x, pos.z - bikePos.z) <= MOUNT_RANGE) {
    pos.copy(bikePos); heading = bikeHeading;
    phys.impact(0); speed = 0;
    exitFootMode();
  } else {
    // 離れすぎたらバイクの横まで戻る（徒歩のまま）
    const rad = bikeHeading * pc.math.DEG_TO_RAD;
    pos.set(bikePos.x - Math.cos(rad) * 0.9, bikePos.y, bikePos.z + Math.sin(rad) * 0.9);
    pos.y = world.heightAt(pos.x, pos.z, bikePos.y);
    heading = bikeHeading; walkState.headingDeg = heading; walkState.speed = 0;
    const back = heading * pc.math.DEG_TO_RAD;
    camPos.set(pos.x + Math.sin(back) * 4.4, pos.y + 1.95, pos.z + Math.cos(back) * 4.4);
  }
  updateMountButton();
}
mountBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); toggleMount(); });
window.addEventListener('keydown', (e) => { if (e.code === 'KeyF' || e.code === 'KeyE') toggleMount(); });

// 近くの道へ戻る（草地・建物の裏等で詰まった時の復帰。速度0・道の向きに合わせる）
function returnToRoad() {
  if (!world) return;
  if (onFoot) exitFootMode(); // バイクごと戻る
  const r = world.nearestRoad(pos.x, pos.z, heading);
  if (!r) return;
  pos.set(r.x, r.y, r.z);
  heading = r.headingDeg;
  bikePos.copy(pos); bikeHeading = heading;
  phys.impact(0);
  speed = 0;
  const rad = heading * pc.math.DEG_TO_RAD;
  camPos.set(pos.x + Math.sin(rad) * 5.76, pos.y + 1.935, pos.z + Math.cos(rad) * 5.76); // カメラも後ろへ瞬間移動
}
actionButton('道に戻る', 194, returnToRoad);
window.addEventListener('keydown', (e) => { if (e.code === 'KeyR') returnToRoad(); });

// 現在地名（OSM Nominatim逆ジオ。120m以上動いた時だけ・5秒に1回まで問い合わせ）
const placeEl = document.getElementById('place');
const placeLookup = createPlaceLookup();
let placeTimer = 1; // 起動直後に1回取得する
function updatePlace() {
  placeLookup.update(pos.x, pos.z, (name) => { placeEl.textContent = name; });
}

// 駅ワープ: 目的地区画を読み込んでから最寄りの車道へ着地する
const stationPanel = document.getElementById('stationPanel');
const stationList = document.getElementById('stationList');
const stationFilter = document.getElementById('stationFilter');
let warping = false;
async function warpToStation(st) {
  if (warping) return;
  warping = true;
  if (onFoot) exitFootMode(); // バイクごとワープする
  stationPanel.style.display = 'none';
  placeEl.textContent = `${st.name}へ移動中…`;
  try {
    if (!city.ready()) await city.init();
    const cx = Math.round(st.x / CHUNK), cz = Math.round(st.z / CHUNK);
    if (!city.has(cx, cz)) throw new Error(`${st.name}はマップ範囲外です`);
    loadingTile = { cx, cz }; // 読み込み中の区画切替と競合させない
    const { tiles, land } = await loadTilesAndLand(cx, cz,
      (cx === 0 && cz === 0 && coreTiles) ? Promise.resolve(coreTiles) : city.getWindow(cx, cz));
    centerTile = { cx, cz };
    buildWindow(tiles, centerTile, land);
    const r = world.nearestRoad(st.x, st.z, heading);
    if (r) { pos.set(r.x, r.y, r.z); heading = r.headingDeg; }
    else pos.set(st.x, world.heightAt(st.x, st.z), st.z);
    bikePos.copy(pos); bikeHeading = heading;
    phys.impact(0);
    speed = 0;
    const rad = heading * pc.math.DEG_TO_RAD;
    camPos.set(pos.x + Math.sin(rad) * 5.76, pos.y + 1.935, pos.z + Math.cos(rad) * 5.76);
    placeEl.textContent = st.name;
    placeTimer = 1; // 着地先の地名を取り直す
  } catch (err) {
    window.__showError?.(`駅ワープ失敗: ${err.message}`);
  } finally {
    loadingTile = null;
    warping = false;
  }
}
function renderStationList() {
  const q = stationFilter.value.trim();
  stationList.innerHTML = '';
  for (const st of STATIONS) {
    if (q && !st.name.includes(q)) continue;
    const b = document.createElement('button');
    b.textContent = st.name;
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); warpToStation(st); });
    stationList.appendChild(b);
  }
}
stationFilter.addEventListener('input', renderStationList);
document.getElementById('stationClose').addEventListener('click', () => { stationPanel.style.display = 'none'; });
actionButton('駅ワープ', 240, () => {
  renderStationList();
  stationPanel.style.display = stationPanel.style.display === 'block' ? 'none' : 'block';
});

app.on('update', (dt) => {
  const rawDt = dt;
  dt = Math.min(dt, 0.05);
  if (!world) return;
  perf.add(mode, rawDt);
  const k = app.keyboard;
  const gas = input.gas || k.isPressed(pc.KEY_W) || k.isPressed(pc.KEY_UP);
  const brake = input.brake || k.isPressed(pc.KEY_S) || k.isPressed(pc.KEY_DOWN);
  const steer = (input.left || k.isPressed(pc.KEY_A) || k.isPressed(pc.KEY_LEFT) ? 1 : 0)
              - (input.right || k.isPressed(pc.KEY_D) || k.isPressed(pc.KEY_RIGHT) ? 1 : 0);

  let pr = { leanDeg: 0, driftDeg: 0, wheelieDeg: 0, suspFront: 0.025, suspRear: 0.025, slip: 0 };
  let steerDeg = 0;
  if (onFoot) {
    gasNow = false;
    const wr = updateWalk(walkState, stickState.pointerId !== null
      ? { stick: { x: stickState.x, y: stickState.y }, camHeadingDeg: stickState.camHeadingDeg }
      : { gas, brake, left: steer > 0, right: steer < 0, run: k.isPressed(pc.KEY_SHIFT) }, dt);
    heading = wr.headingDeg;
    speed = wr.speed;
    const res = world.resolveMove(pos.x, pos.z, pos.x + wr.dx, pos.z + wr.dz, pos.y, WALK_RADIUS);
    pos.set(res.x, res.y, res.z);
    const rsHit = currentRoadside?.collide(pos.x, pos.z, WALK_RADIUS);
    if (rsHit) {
      pos.x += rsHit.nx * (rsHit.depth + 0.005);
      pos.z += rsHit.nz * (rsHit.depth + 0.005);
      pos.y = world.heightAt(pos.x, pos.z, pos.y);
      lastHitKind = rsHit.kind; hitTimer = 0.6;
    }
    if (res.hit) { lastHitKind = res.kind; hitTimer = 0.6; }
    else if (hitTimer > 0) { hitTimer -= rawDt; if (hitTimer <= 0) lastHitKind = null; }
    // 駐車中のバイクにはぶつかる（すり抜けない）
    const bdx = pos.x - bikePos.x, bdz = pos.z - bikePos.z;
    const bd = Math.hypot(bdx, bdz);
    if (bd > 1e-4 && bd < 0.62) {
      pos.x = bikePos.x + bdx / bd * 0.62;
      pos.z = bikePos.z + bdz / bd * 0.62;
      pos.y = world.heightAt(pos.x, pos.z, pos.y);
    }
    walker.root.setPosition(pos);
    walker.root.setEulerAngles(0, heading, 0);
    walker.animate(wr.phase, wr.speed);
    bikeModel.setSteer(0);
    bikeModel.setSuspension(0.025, 0.025);
    body.setLocalEulerAngles(pitchDeg, 0, 8); // サイドスタンドで少し傾けて駐車
  } else {
  gasNow = gas;
  const rad0 = heading * pc.math.DEG_TO_RAD;
  const fx0 = -Math.sin(rad0), fz0 = -Math.cos(rad0);
  const yAhead0 = world.heightAt(pos.x + fx0 * 0.72, pos.z + fz0 * 0.72, pos.y);
  const yBehind0 = world.heightAt(pos.x - fx0 * 0.72, pos.z - fz0 * 0.72, pos.y);
  const grade = (yAhead0 - yBehind0) / 1.44;
  const rough = Math.abs(yAhead0 - 2 * pos.y + yBehind0); // 路面の凹凸（サスペンション用）
  const onRoad = !!world.roadAt(pos.x, pos.z, pos.y);
  pr = phys.update(dt, { gas, brake, steer }, { onRoad, grade, rough });
  speed = phys.state.speed;
  heading += pr.yawRateDeg * dt;
  const rad = heading * pc.math.DEG_TO_RAD;
  const fwd = new pc.Vec3(-Math.sin(rad), 0, -Math.cos(rad));
  const nextX = pos.x + fwd.x * speed * dt;
  const nextZ = pos.z + fwd.z * speed * dt;
  const res = world.resolveMove(pos.x, pos.z, nextX, nextZ, pos.y, BIKE_RADIUS);
  pos.set(res.x, res.y, res.z);
  // 道路脇（電柱・樹木・柵等）との衝突: 法線方向へ押し出す
  const rsHit = currentRoadside?.collide(pos.x, pos.z, BIKE_RADIUS);
  if (rsHit) {
    pos.x += rsHit.nx * (rsHit.depth + 0.005);
    pos.z += rsHit.nz * (rsHit.depth + 0.005);
    pos.y = world.heightAt(pos.x, pos.z, pos.y);
    const vn = fwd.x * rsHit.nx + fwd.z * rsHit.nz;
    if (speed * vn < 0) { phys.impact(Math.abs(vn) > 0.7 ? 0.15 : 0.4); speed = phys.state.speed; }
    lastHitKind = rsHit.kind;
    hitTimer = 0.6;
  }
  if (res.hit) {
    const vn = fwd.x * res.nx + fwd.z * res.nz;
    if (speed * vn < 0) {
      const impact = Math.abs(vn);
      phys.impact(impact > 0.7 ? 0.15 : Math.max(0.25, 1 - impact * 0.7));
      speed = phys.state.speed;
    }
    lastHitKind = res.kind;
    hitTimer = 0.6;
  } else if (hitTimer > 0) {
    hitTimer -= rawDt;
    if (hitTimer <= 0) lastHitKind = null;
  }

  bikeModel.spin(speed * dt, pr.slip); // 後輪は発進時に少し空転する
  // カウンターステア: 倒し込みで前輪が逆へ切れる。ドリフト中は進行方向へ戻す
  steerDeg = counterSteerDeg(phys.state.steer, speed, pr.leanRateDeg) - pr.driftDeg * 0.7;
  bikeModel.setSteer(steerDeg); // 前輪・フォーク・ハンドル連動
  bikeModel.setRider(pr.leanDeg, steerDeg, speed * 3.6, dt); // 頭を曲げるライダー
  bikeModel.setSuspension(pr.suspFront, pr.suspRear); // 車体だけ沈む（車輪は接地したまま）
  fx.update(dt, speed);
  bikePos.copy(pos); bikeHeading = heading;
  bike.setPosition(pos);
  bike.setEulerAngles(0, heading + pr.driftDeg, 0); // リアが滑ると車体が内を向く（進行方向は不変）
  // 登りで車体が水平のままだと坂が真っ直ぐな平坦路に見えるため、
  // 前後輪位置の高さ差からピッチを付ける（ホイールベース約1.44m）
  const yAhead = world.heightAt(pos.x + fwd.x * 0.72, pos.z + fwd.z * 0.72, pos.y);
  const yBehind = world.heightAt(pos.x - fwd.x * 0.72, pos.z - fwd.z * 0.72, pos.y);
  const wantPitch = Math.atan2(yAhead - yBehind, 1.44) * pc.math.RAD_TO_DEG;
  pitchDeg += (pc.math.clamp(wantPitch, -18, 18) - pitchDeg) * (1 - Math.pow(0.001, dt));
  body.setLocalEulerAngles(pitchDeg + pr.wheelieDeg, 0, pr.leanDeg); // リーン+坂+ウィリー/ストッピー
  }
  if (onFoot) {
    fx.update(dt, 0);
    bike.setPosition(bikePos);
    bike.setEulerAngles(0, bikeHeading, 0);
  }

  const cx = Math.round(pos.x / CHUNK), cz = Math.round(pos.z / CHUNK);
  maybeRecenter(cx, cz);
  minimap.update(rawDt, pos, heading, world);
  placeTimer += rawDt;
  if (placeTimer > 0.5) { placeTimer = 0; updatePlace(); }

  // 疾走感: 低いチェイス視点。高速ほど後方へ下がりFOVが開く（65→85度）。
  // カメラの向きは車体より遅れて追い、リーンに合わせてロールする
  const sf = speedFx.update(dt, { speed: onFoot ? 0 : speed, accel: onFoot ? 0 : phys.state.accel, leanDeg: pr.leanDeg, heading });
  lastCamHeadingDeg = sf.camHeading;
  if (onFoot) { // 徒歩は近く・少し高く・演出なしで人物を見る
    sf.fov = 62; sf.height = 1.95; sf.lookAhead = 1.6;
    sf.dist = Math.abs(speed) > 2.5 ? 5.0 : 4.4;
    sf.rollDeg = 0; sf.vignette = 0; sf.streak = 0; sf.blur = 0;
    sf.sideOffset = 0; sf.shakeX = 0; sf.shakeY = 0;
  }
  camera.camera.fov = sf.fov;
  // ビネットは変化が小さい間DOMを触らない
  if (Math.abs(sf.vignette - lastVignette) > 0.004) { lastVignette = sf.vignette; vignetteEl.style.opacity = sf.vignette.toFixed(3); }
  drawStreaks(dt, sf.streak); // 75km/h超で周辺の流れ（補助）
  motionBlur.update(sf.kmh, sf.blur); // 55km/h超で周辺ブラー有効化
  engineAudio.update(onFoot ? 0 : speed, onFoot ? false : gas); // 降車中はアイドリング
  applyTimeWeather(rawDt); // 時間帯・天候（自動は端末時計に追従）
  // 高速でだけ遠景が流れて消える（40km/h以下は通常）。雨雪では天候側の近さが勝つ
  app.scene.fog.end = fogEndCombined(sf.fogEnd, twCur.fogEnd);
  drawPrecip(rawDt, sf.kmh);
  body.setLocalPosition(sf.shakeX * 0.4, sf.shakeY * 0.5, 0); // 微振動のみ（沈み込みはサスペンション）
  const camRad = sf.camHeading * pc.math.DEG_TO_RAD;
  const camFwd = new pc.Vec3(-Math.sin(camRad), 0, -Math.cos(camRad));
  const camRight = new pc.Vec3(-camFwd.z, 0, camFwd.x);
  const want = pos.clone().sub(camFwd.clone().scale(sf.dist))
    .add(camRight.scale(sf.sideOffset)) // コーナー外側へ少し膨らむ
    .add(new pc.Vec3(sf.shakeX, sf.height + sf.shakeY, 0));
  camPos.lerp(camPos, want, 1 - Math.pow(0.0005, dt));
  camPos.y = Math.max(camPos.y, world.heightAt(camPos.x, camPos.z, pos.y) + 1.0);
  camera.setPosition(camPos);
  // 注視点も勾配に沿わせる（登りで路面の先が下に逃げて平らに見えるのを防ぐ）
  const lookY = onFoot ? pos.y + 1.25
    : pos.y + Math.tan(pitchDeg * pc.math.DEG_TO_RAD) * sf.lookAhead + 1;
  const rollRad = sf.rollDeg * pc.math.DEG_TO_RAD;
  // upベクトルを進行方向まわりに倒してロールさせる
  const upX = -Math.cos(camRad) * Math.sin(rollRad), upZ = Math.sin(camRad) * Math.sin(rollRad);
  const lookRad = heading * pc.math.DEG_TO_RAD;
  camera.lookAt(pos.x - Math.sin(lookRad) * sf.lookAhead, lookY,
    pos.z - Math.cos(lookRad) * sf.lookAhead, upX, Math.cos(rollRad), upZ);

  fpsAcc += rawDt; fpsN++; hudTimer += rawDt; if (rawDt > 0.02) slowN++;
  if (hudTimer > 0.25) {
    updateMountButton();
    if (perfEl.style.display === 'block') showPerf();
    speedEl.textContent = Math.round(Math.abs(speed) * 3.6);
    if (fpsAcc < 2) { hudTimer = 0; return; }
    const hitLabel = lastHitKind ? ` / 衝突:${HIT_LABEL[lastHitKind] || lastHitKind}` : '';
    statEl.textContent = `${loadingTile ? '区画読込中 / ' : ''}${Math.round(fpsN / fpsAcc)} FPS / 20ms超 ${Math.round(100 * slowN / fpsN)}% / 区画 ${cx},${cz} / cam ${camPos.x.toFixed(1)},${camPos.y.toFixed(1)},${camPos.z.toFixed(1)} / bike ${pos.x.toFixed(1)},${pos.z.toFixed(1)}${hitLabel}`;
    fpsAcc = 0; fpsN = 0; slowN = 0; hudTimer = 0;
  }
});

loadWorld();
camera.setPosition(camPos);
camera.lookAt(0, 1, 2);
app.start();
