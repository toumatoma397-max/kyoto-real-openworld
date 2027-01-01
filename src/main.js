// 京都リアルオープンワールド 作り直し版
// 段階0〜1の土台: 500m区画 3x3読み込み / バイク走行 / 画質切替
// 地形・道路・建物の実データは段階1で区画データとして投入する（ここでは捏造しない）
import * as pc from '../vendor/playcanvas.min.mjs';
import { buildWorld, CHUNK, BIKE_RADIUS } from './world.js?v=bridge3';
import { buildRoadside, createRoadsideLoader } from './roadside.js?v=signalhang1';
import { selectHeroTrees, createHeroTrees } from './trees.js?v=treerealall1';
import { selectAltTrees, createAltTrees } from './trees-alt.js?v=alt2';
import { createFoliageSwap, makeLeafCardMaterial } from './trees-real.js?v=treerealall1';
import { createLanduseLoader, createHorizonLoader, buildHorizon } from './landuse.js?v=stage10';
import { createCityLoader } from './city.js?v=kyoto1';
import { buildStation, STATION_COLORS, SIGNS } from './station.js?v=stage10';
import { buildBuildings } from './buildings.js?v=kawara1';
import { buildFacilities, createFacilityLoader } from './facility.js?v=kawara1';
import { buildSangaStadium } from './sanga-stadium.js?v=sanga1';
import { buildLandmarks, landmarkSkipIds } from './landmarks.js?v=landmark1';
import { buildTunnelShell, createTunnelLoader } from './tunnel.js?v=bridge3';
import { buildCrossings, createCrossingLoader } from './crossing.js?v=crossing1';
import { createBike } from './bike.js?v=garagefix1';
import { CAR_OPTIONS, BIKE_OPTIONS, VEHICLE_CREDITS, resolveCarId, resolveBikeId,
  carLabel, createCarModel, createZx6rBike } from './vehicles.js?v=paint1';
import * as VEHICLES_NS from './vehicles.js?v=paint1';
// KMB4バイク一般化 (分担B契約): createKmbBike(pc,app,leanParent,root,id) /
// isKmbBike(id)。未着地の間は zx6r 専用実装へフォールバックし、
// 名前付きimport欠落でモジュール全体が落ちないよう namespace 経由で取る。
const createKmbBike = VEHICLES_NS.createKmbBike
  || ((pc_, app_, lean, root, id) => createZx6rBike(pc_, app_, lean, root));
const isKmbBike = VEHICLES_NS.isKmbBike || ((id) => id === 'zx6r');
import { createGtr, GTR_PARK } from './gtr.js?v=garagefix1'; // GT-R 駐車配置＋姿勢API (src/gtr.js)
import { createCarPhysics, createRideSwitch, CAR } from './car.js?v=vehadd1';
import { createMultiplayer, sanitizeName, MULTI } from './multi.js?v=multifix1';
import { createPerson } from './person.js?v=walkfix1';
import { createNpcSystem } from './npc.js?v=walkfix1';
import { stickVector, walkSpeedForStick, stepStickSpeed, turnTowardDeg } from './walk-stick.js?v=walkstick1';
import { updateSnowCover, snowMaterialParams, snowFrictionScale, snowNoiseTexture,
  createGroundAO } from './snow.js?v=bikefix2'; // みんなで走る試作（既定OFF） // GT-R運転物理・乗り換え
import { GARAGE_LOT, GARAGE_BAYS, bayFor, nearestBay, displayBays, summonPose, buildGarage } from './garage.js?v=vehadd1';
import { paginateOwned, assignBays, garageCapacityInfo } from './garage/garage-system.js?v=phase3';
import { createGarageUI } from './garage/garage-ui.js?v=devunlock1';
import { CREDIT_GROUPS } from './credits.js?v=walkfix1';
import { planKawaramachi, buildKawaramachi } from './kawaramachi.js?v=takase1';
import { planTakase, buildTakase } from './takase.js?v=catalog1';
import { buildSakyo } from './sakyo.js?v=catalog1';
import { createVehicleCatalog, formatSpecs, disposePreviewEntity } from './catalog.js?v=devunlock1';
import { createGameState, formatMoney } from './core/game-state.js?v=phase7';
import { MODEL_LRU_CAPS, lruTouch, lruEvict as lruEvictPure,
  createDisposeQueue } from './core/model-lru.js?v=openworldlife1';
import { createCustomUI } from './custom/custom-ui.js?v=phase4';
import { applyCustomVisual } from './custom/custom-apply.js?v=phase4';
import { tuneCarParams, tuneBikeParams, exhaustAudioScale, customSummary }
  from './custom/custom-catalog.js?v=phase4';
import { nearestFacilities, nearestFacilityText, bearingLabel }
  from './player/facility-info.js?v=phase5';
import { createActionPanel } from './player/action-panel.js?v=phase5';
import { createExplorePanel } from './explore/explore-ui.js?v=phase6';
import { renderEconomyTab, renderHistoryTab }
  from './economy/challenge-ui.js?v=phase7';
import { formatTime, MEDAL_LABELS } from './economy/challenges.js?v=phase7';
import { canUseVehicle, accessDeniedMessage, firstOwnedModel,
  DEV_UNLOCK_KEY, resolveDevUnlock, devGarageVehicles, isDevVehicleUid }
  from './vehicles/vehicle-access.js?v=devunlock1';
import { VEHICLE_SPECS, BIKE_SPECS, deriveCarParams, deriveBikeParams } from './vehicle-specs.js?v=vehadd1';
import { createPerf } from './perf.js?v=stage6q';
import { createFx } from './fx.js?v=bldg1';
import { lightingFor, nextPreset, TIME_PRESETS, WEATHER_PRESETS, TIME_LABELS, WEATHER_LABELS, fogEndCombined, HEADLIGHT_BEAM } from './timeweather.js?v=stage10';
import { createMinimap } from './minimap.js?v=openworldlife1';
import { createBigMap, destinationBearing, formatDistance, hasArrived } from './bigmap.js?v=openworldlife1';
import { createOrbit, orbitDistance } from './camera-orbit.js?v=batch2';
import { updateWetness, wetMaterialParams, wetFrictionScale } from './wetness.js?v=batch1';
import { createPhysics, createLegacyPhysics, PHYS } from './physics.js?v=vehadd1';
import { createExhaust } from './exhaust.js?v=exhaust1';
import { createSpeedFx, createEngineAudio, counterSteerDeg, rainIntensityForWeather, gearForKmh } from './speedfx.js?v=phase4';
import { urbanFactor, nearestWaterDistance } from './ambient.js?v=ambient1';
import { createMotionBlur } from './motionblur.js?v=whitefix1';
import { createPlaceLookup } from './place.js?v=placewarp1';
import { STATIONS } from './stations.js?v=warp2';
import { createPrecip } from './precip.js?v=precip3d1';
import { SEASON_PRESETS, SEASON_LABELS, resolveSeason, particleKindFor, particleCapFor,
  createSeasonParticles, waterFlowTexture } from './season.js?v=particlefix2';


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
app.scene.fog.color = new pc.Color(0.19, 0.31, 0.47); // 明るすぎると遠景の山が雪山みたいに白くなる
app.scene.fog.start = 500; // 空気遠近法: 遠景の山並みを霞ませる
app.scene.fog.end = 6500;

// ---- Phase 1 プレイヤー基盤 (所持金・所有車両・統計・セーブ) ----
// 初期所有はGT-R R35のみ・所持金100万円。未所有車両もPhase 1では
// 乗車を止めない (購入はPhase 2販売店)。表示上は未所有と明示する。
let gameState = null;
let refreshPlayerUI = () => {};
let refreshGarageOccupants = () => {}; // Phase 2ガレージ表示の更新 (後で実体)
const walletEl = document.createElement('div');
walletEl.id = 'walletHud';
walletEl.style.cssText = 'position:fixed;z-index:14;top:calc(env(safe-area-inset-top) + 66px);'
  + 'right:calc(env(safe-area-inset-right) + 12px);background:#0007;color:#fff;'
  + 'font-size:11px;padding:3px 9px;border-radius:999px;pointer-events:none;white-space:nowrap;opacity:.9';
walletEl.textContent = '所持金 …';
document.body.appendChild(walletEl);
// Phase 3: ゲーティング理由などの案内トースト
const toastEl = document.createElement('div');
toastEl.id = 'shopToast';
toastEl.style.cssText = 'position:fixed;z-index:32;left:50%;transform:translateX(-50%);'
  + 'top:calc(env(safe-area-inset-top) + 110px);background:#000c;color:#fff;'
  + 'font-size:14px;font-weight:700;padding:10px 18px;border-radius:14px;'
  + 'pointer-events:none;display:none;max-width:88vw;text-align:center';
document.body.appendChild(toastEl);
let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.style.display = 'none'; }, 4200);
}
// 開発用全車解放 (devunlock1): ?dev=1 で有効化・?dev=0 で解除でき、
// 状態は端末保存される。所有・所持金等のセーブには触れず判定だけ緩める。
let devUnlock = false;
try {
  devUnlock = resolveDevUnlock(location.search,
    localStorage.getItem(DEV_UNLOCK_KEY));
  if (new URLSearchParams(location.search).has('dev'))
    localStorage.setItem(DEV_UNLOCK_KEY, devUnlock ? 'on' : 'off');
} catch { /* 保存できなくてもURL指定は効く */ }
const devBadgeEl = document.createElement('div');
devBadgeEl.id = 'devBadge';
devBadgeEl.style.cssText = 'position:fixed;z-index:14;top:calc(env(safe-area-inset-top) + 92px);'
  + 'right:calc(env(safe-area-inset-right) + 12px);background:#7a4d00cc;color:#ffe9b0;'
  + 'font-size:11px;font-weight:700;padding:3px 9px;border-radius:999px;pointer-events:none;'
  + 'white-space:nowrap;display:none';
devBadgeEl.textContent = '開発：全車解放中';
document.body.appendChild(devBadgeEl);
function refreshDevBadge() {
  devBadgeEl.style.display = devUnlock ? 'block' : 'none';
}
refreshDevBadge();
// 未所有ゲーティングの入口判定。不可なら理由と価格を出して false。
// 開発モード中は未所有でも許可する (セーブの所有状態は不変)。
function gateVehicle(modelId) {
  const r = canUseVehicle(gameState?.player || null, modelId, { devUnlock });
  if (!r.ok) showToast(accessDeniedMessage(modelId));
  return r.ok;
}
// ---- Phase 4 カスタマイズ反映 ----
// モデルは非同期読込のため、部品がそろうまで再適用する。
// 素材は個体ごとに複製してから変更する (custom-apply.js)。
let lastCatalogPreview = null; // {entity, kind, id}
function watchCustom(entity, kind, modelId) {
  if (!entity) return;
  let lastCount = -1, stable = 0, tries = 0;
  const tick = () => {
    if (tries > 0 && !entity.parent) return; // 破棄済み
    const r = applyCustomVisual(pc, entity,
      gameState?.customOfModel(modelId), kind);
    if (r.instances === lastCount) stable++;
    else { stable = 0; lastCount = r.instances; }
    tries++;
    if (stable < 2 && tries < 40) setTimeout(tick, 500);
  };
  tick();
}
function refreshCustomVisuals(modelId = null) {
  for (const [id, m] of carModels)
    if (!modelId || id === modelId) watchCustom(m.entity, 'car', id);
  if (!modelId || modelId === 'meshy') watchCustom(body, 'bike', 'meshy');
  for (const [id, entry] of kmbBikeModels)
    if (!modelId || id === modelId) watchCustom(entry.holders[0], 'bike', id);
  for (const [uid, disp] of garageModels) {
    const bay = currentGarageBays.find((b) => b.uid === uid);
    if (bay && (!modelId || bay.id === modelId))
      watchCustom(disp.entity, bay.kind, bay.id);
  }
  if (lastCatalogPreview && vehicleCatalog.isOpen
    && (!modelId || lastCatalogPreview.id === modelId))
    watchCustom(lastCatalogPreview.entity,
      lastCatalogPreview.kind, lastCatalogPreview.id);
}
function refreshExhaust() {
  const id = inCar() ? carId : bikeId;
  const level = gameState?.customOfModel(id)?.exhaust || 0;
  engineAudio.setExhaust(exhaustAudioScale(level));
}
function refreshCustomAll(modelId = null) {
  refreshCustomVisuals(modelId);
  applyCarSpec(carId);
  applyBikeSpec(bikeId);
  refreshExhaust();
}
createGameState().then((gs) => {
  gameState = gs;
  refreshPlayerUI();
  refreshGarageOccupants(); // 所有車両だけを駐車場へ並べ直す
  applyOwnershipStart(); // Phase 3: 未所有車両に乗った開始状態を是正
  refreshCustomAll(); // Phase 4: 保存済みカスタムを見た目・物理・音へ反映
  checkDiscovery(); // Phase 6: 開始位置のスポットも即発見する
}).catch(() => { walletEl.textContent = 'セーブ読込失敗'; });
// 離脱時に保存 (自動保存は15秒周期。iOSでタブが落ちても統計を残す)
addEventListener('pagehide', () => { gameState?.saveNow(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') gameState?.saveNow();
});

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
  g.fillStyle = '#b4b4aa'; // 白に近いと頂点色まで洗われる
  g.fillRect(0, 0, 256, 256);
  let seed = 23;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 14000; i++) {
    const v = 118 + Math.floor(rnd() * 58);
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
  bridge: Object.assign(mat(0.55, 0.54, 0.5), { cull: pc.CULLFACE_NONE }),       // 橋桁・橋脚・橋台（コンクリート）
  bridgeRail: Object.assign(mat(0.62, 0.65, 0.68, { metalness: 0.6, gloss: 0.55 }), { cull: pc.CULLFACE_NONE }), // 欄干
  bridgeWood: Object.assign(mat(0.55, 0.48, 0.40), { cull: pc.CULLFACE_NONE }), // 渡月橋の桁側面（木桁風、色推定）
  bridgeRailWood: Object.assign(mat(0.60, 0.48, 0.32), { cull: pc.CULLFACE_NONE }), // 渡月橋の高欄（檜材風、色推定）
  tunnelRoad: mat(0.16, 0.16, 0.17, { gloss: 0.15 }), // トンネル内路面（暗い舗装）
};

// 水面（natural=water相当の水路リボン）: 流れテクスチャをUVスクロール
MATS.water.diffuseMap = waterFlowTexture(pc, app);
MATS.water.diffuseMapTiling = new pc.Vec2(1, 6);
MATS.water.update();
// 雪のでこぼこ（プロシージャルノイズbump）。積雪量で強さが変わる
const snowBumpTex = snowNoiseTexture(pc, app);
for (const m of [roadMat, terrainMat, MATS.roadLight, MATS.roadDirt]) {
  m.bumpMap = snowBumpTex; m.bumpMapFactor = 0; m.update();
}
let world = null;
function addMesh(data, material, name, castShadows = false, ownMaterial = false) {
  if (!data.indices.length) return null;
  const mesh = new pc.Mesh(app.graphicsDevice);
  mesh.setPositions(data.positions);
  mesh.setNormals(data.normals);
  mesh.setUvs(0, data.uvs);
  // whitefix2: 頂点色が頂点数と一致するメッシュは、素材側の
  // vertexColors フラグの有無にかかわらず diffuseVertexColor を有効に
  // する（フラグ漏れがあると diffuse 白のまま真っ白になる。街詳細化
  // モジュール含め全 addMesh 経路の共通防御）。頂点色なし素材は対象外。
  if (data.colors?.length && data.colors.length === data.positions.length / 3 * 4) {
    let colors = data.colors;
    // PlayCanvas 2.x は `vertexColors` を読まない（素材が真っ白になる）。diffuseVertexColor で有効にする。
    // エンジンは頂点色を sRGB として読むので、指定色はそのまま渡す。地形と遠景だけは
    // landuse.js が事前にリニア化(^2.2)しているので戻し、地形は模様テクスチャの暗さも補う。
    // 地形は暗い緑に寄りすぎるため、明るさ補正を強め(1.6倍)＋25%灰色寄せ（2026-12-31調整）。
    {
      if (!material.diffuseVertexColor) { material.diffuseVertexColor = true; material.update(); }
      const terrain = material === terrainMat, linear = terrain || material === horizonMat;
      if (linear) colors = Float32Array.from(data.colors, (v, i) => {
        if (i % 4 === 3) return v;
        let c = Math.pow(v, 1 / 2.2) * (terrain ? 1.6 : 1);
        if (terrain) {
          const j = i - (i % 4);
          const lum = (Math.pow(data.colors[j], 1 / 2.2) + Math.pow(data.colors[j + 1], 1 / 2.2) + Math.pow(data.colors[j + 2], 1 / 2.2)) / 3 * 1.6;
          c = c * 0.75 + lum * 0.25;
        }
        return Math.min(1, c);
      });
    }
    mesh.setColors(colors, 4);
  }
  mesh.setIndices(data.indices);
  mesh.update();
  const e = new pc.Entity(name);
  e.addComponent('render', { meshInstances: [new pc.MeshInstance(mesh, material)], castShadows });
  app.root.addChild(e);
  e._ownMaterial = ownMaterial ? material : null; // 窓ごとに作る素材だけ破棄対象
  return e;
}
// Entity破棄だけではMeshのGPUバッファが残るため、窓切替で明示解放する
// （長時間走行でメモリを圧迫し、iPhoneで落ちる/発熱する経路の対策）。
const destroyedOwn = new WeakSet(); // signBand等、複数chunkで共有する素材の二重破棄防止
// garagefix1: プリミティブ (plane/box等) のメッシュは全エンティティ共有
// キャッシュなので破棄禁止 (catalog.js disposePreviewEntity と同じ防御)。
// 共有メッシュを壊すと以後の描画が impl 参照で毎フレーム落ちる。
const PRIMITIVE_RENDER_TYPES = new Set(
  ['plane', 'box', 'cylinder', 'sphere', 'cone', 'capsule']);
function destroyMeshEntity(e) {
  if (!e) return;
  if (!PRIMITIVE_RENDER_TYPES.has(e.render?.type))
    for (const mi of e.render?.meshInstances || []) mi.mesh?.destroy();
  for (const r of [e._ownMaterial, e._ownTexture])
    if (r && !destroyedOwn.has(r)) { destroyedOwn.add(r); r.destroy(); }
  e.destroy();
}
// 道路脇（電柱・信号・街灯・樹木・標識・柵等はOSM/PLATEAU実位置のみ。標示は道路中心線から生成）
const cullNone = (m) => Object.assign(m, { cull: pc.CULLFACE_NONE });
const ROADSIDE_MATS = {
  pole: mat(0.34, 0.32, 0.3), trunk: mat(0.32, 0.24, 0.17),
  canopy: Object.assign(mat(1, 1, 1), { vertexColors: true }),
  leafcard: null, // treerealall1: 季節・雪で作る葉カードアトラス素材（addRoadsideで差し替え）
  lamp: mat(0.95, 0.88, 0.62), signal: mat(0.12, 0.12, 0.13), sign: Object.assign(mat(1, 1, 1), { vertexColors: true }),
  mirrorFrame: cullNone(mat(0.95, 0.30, 0.045)), // ChatGPT提案：橙色枠
  mirrorFace: cullNone(mat(0.72, 0.78, 0.82, { metalness: 0.85, gloss: 0.9 })), // 銀色鏡面
  barrier: cullNone(mat(0.55, 0.53, 0.5)), hedge: cullNone(mat(0.2, 0.36, 0.2)),
  guard: cullNone(mat(0.72, 0.74, 0.76, { metalness: 0.6, gloss: 0.6 })),
  marking: Object.assign(cullNone(mat(1, 1, 1)), { vertexColors: true, depthBias: -2, slopeDepthBias: -2 }), // 路面+5cmの標示チカチカ対策
  sidewalk: Object.assign(cullNone(mat(0.66, 0.65, 0.62)), { depthBias: -1, slopeDepthBias: -1 }), // 歩道舗装＋縁石
  glow: Object.assign(mat(1, 0.8, 0.52, { opacity: 0 }), { cull: pc.CULLFACE_NONE, depthWrite: false, vertexColors: true, useLighting: false, opacityVertexColor: true, opacityVertexColorChannel: 'a' }), // whitefix2: 頂点アルファの放射グラデーションを効かせる
  signalLamp: Object.assign(mat(1, 1, 1), { vertexColors: true }),
  bank: Object.assign(cullNone(mat(1, 1, 1)), { vertexColors: true }), // 河川敷・護岸（頂点色）
  detail: Object.assign(cullNone(mat(1, 1, 1)), { vertexColors: true }), // 擁壁・車止め・自販機等（実位置）
};
const roadsideLoader = createRoadsideLoader();
let roadsideEntities = [], currentRoadside = null, roadsideToken = 0;
let lastRoadsideObjects = { points: [], lines: [] };
// 推定配置（電柱・縁石・側溝・ガードレール・路面パッチ）: 実位置データが
// 無いため既定OFF。透摩の許可未確認のため勝手にONにしない。
let showEstimated = false;
try { showEstimated = localStorage.getItem('kr-estimated') === 'on'; } catch { /* 既定OFF */ }
// 季節（自動=端末日付 / 春夏秋冬手動）と推定森林（既定OFF）
const seasonStore = () => { try { const v = localStorage.getItem('kr-season'); return SEASON_PRESETS.includes(v) ? v : 'auto'; } catch { return 'auto'; } };
let seasonPreset = seasonStore();
let seasonNow = resolveSeason(seasonPreset).season;
let showForest = false;
try { showForest = localStorage.getItem('kr-forest') === 'on'; } catch { /* 既定OFF */ }
// 川辺植生（Module 10、推定植生。既定OFF、実在木は通常表示で分離）
let showRiverside = false;
try { showRiverside = localStorage.getItem('kr-riverside') === 'on'; } catch { /* 既定OFF */ }
let lastLandSample = null, lastBuildArgs = null;
// treerealall1（透摩指示「全部realのやつにしてや」）: 既定は全部real
// （近・中GLB+葉カード、その他・森林・川辺も葉カードLOD）。
// 比較用: ?tree=alt 原寸GLB / ?tree=cluster 従来クラスタ葉+hero。
const TREE_PARAM = new URLSearchParams(location.search).get('tree');
const TREE_MODE = ['alt', 'cluster'].includes(TREE_PARAM) ? TREE_PARAM : 'real';
const TREE_ALT = TREE_MODE === 'alt' || TREE_MODE === 'real';
const heroTrees = TREE_ALT ? createAltTrees(pc, app,
  TREE_MODE === 'real' ? createFoliageSwap(pc, app, () => seasonNow) : null) : createHeroTrees(pc, app);
const leafCardMats = new Map();
function leafCardMaterial() {
  const snow = Math.max(snowCover, seasonNow === 'winter' && weatherPreset === 'snow' ? 0.7 : 0);
  const key = `${seasonNow}_${snow > 0.25 ? 'snow' : 'dry'}`;
  if (!leafCardMats.has(key))
    leafCardMats.set(key, makeLeafCardMaterial(pc, app.graphicsDevice, seasonNow, snow));
  return leafCardMats.get(key);
}
function addRoadside(objects, useHero = true) {
  for (const e of roadsideEntities) destroyMeshEntity(e);
  roadsideEntities = [];
  lastRoadsideObjects = objects;
  // 近距離の実在木だけKYOTO TREE v8モデルへ差し替え（失敗時は既存樹冠で描き直す）
  const heroSel = useHero && world ? (TREE_ALT ? selectAltTrees : selectHeroTrees)(objects.points, world.center, seasonNow, mode, world) : [];
  ROADSIDE_MATS.leafcard = leafCardMaterial();
  currentRoadside = buildRoadside(world, objects, { showEstimated, season: seasonNow,
    showForest, showRiverside, landSample: lastLandSample, quality: mode, treeMode: TREE_MODE,
    heroKeys: new Set(heroSel.map((t) => t.key)),
    snowAmount: Math.max(snowCover, seasonNow === 'winter' && weatherPreset === 'snow' ? 0.7 : 0) });
  if (heroSel.length) heroTrees.set(heroSel, (x, z) => world.tri(x, z))
    .then((ok) => { if (!ok && lastRoadsideObjects === objects) addRoadside(objects, false); });
  else heroTrees.clear();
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
  for (const e of windowEntities) destroyMeshEntity(e);
  windowEntities = [];
}
// 観光名所（landmarks.js）。補助実位置データは一度だけ読み、届いたら現在の窓へ足す
let landmarkEntities = [], landmarkExtra = null;
const LANDMARK_MATS = {
  landmark: Object.assign(mat(1, 1, 1), { vertexColors: true, cull: pc.CULLFACE_NONE }),
  landmarkGold: Object.assign(mat(1, 1, 1, { metalness: 0.55, gloss: 0.6 }), { vertexColors: true, cull: pc.CULLFACE_NONE }),
};
function addLandmarks() {
  for (const e of landmarkEntities) destroyMeshEntity(e);
  landmarkEntities = [];
  if (!world) return;
  const lm = buildLandmarks(world, landmarkExtra);
  if (!lm) return;
  for (const [kind, data] of Object.entries(lm.kinds)) {
    const e = addMesh(data, LANDMARK_MATS[kind], kind, true);
    if (e) landmarkEntities.push(e);
  }
}
fetch('./data/landmarks.json?v=landmark1').then((r) => r.ok ? r.json() : null)
  .then((d) => { landmarkExtra = d; addLandmarks(); }).catch(() => { /* 補助データ無しでも本体は描く */ });
// 踏切設備（crossing.js、推定配置）。既定OFF、設定パネルで切替。
// 線路衝突の免除はworld側で常時有効で、この表示とは無関係
let crossingEntities = [], currentCrossings = [];
let showCrossing = false;
try { showCrossing = localStorage.getItem('kr-crossing') === 'on'; } catch { /* 既定OFF */ }
function addCrossings() {
  for (const e of crossingEntities) destroyMeshEntity(e);
  crossingEntities = [];
  if (!world) return;
  if (!showCrossing) { world.setCrossingColliders([]); return; }
  const built = buildCrossings(world, currentCrossings);
  if (!built) { world.setCrossingColliders([]); return; }
  world.setCrossingColliders(built.colliders);
  const e = addMesh(built.kinds.crossing,
    Object.assign(mat(1, 1, 1), { vertexColors: true, cull: pc.CULLFACE_NONE }), 'crossing', true, true);
  if (e) crossingEntities.push(e);
}
const landuseLoader = createLanduseLoader();
const horizonLoader = createHorizonLoader();
let horizonData = null, horizonEntity = null;
function refreshHorizon(center) {
  if (!horizonData) return;
  destroyMeshEntity(horizonEntity); horizonEntity = null;
  horizonEntity = addMesh(buildHorizon(horizonData, center.cx * CHUNK, center.cz * CHUNK, { season: seasonNow }),
    horizonMat, 'horizon');
}
// 施設詳細化（facility.js、OSM明示タグの実在施設のみ。推定施設は生成しない）
// 四条河原町の精密制作（kawaramachi.js）。?kawara=off で従来表示と比較できる
let kawaraPlan = null, takasePlan = null;
const KAWARA_MAT = Object.assign(mat(1, 1, 1), { diffuseVertexColor: true, cull: pc.CULLFACE_NONE });
KAWARA_MAT.update();
function addKawaramachi(w, points) {
  if (!kawaraPlan || world !== w) return;
  // 左京区4か所 (sakyo.js)。桜はreal葉カード、杉は点コライダで当たり判定
  const sakyo = buildSakyo(w, seasonNow);
  w.setPointColliders(sakyo.colliders);
  const se = addMesh(sakyo.kinds.sakyo, KAWARA_MAT, 'sakyo', true);
  if (se) windowEntities.push(se);
  const sl = addMesh(sakyo.kinds.sakyoLeaf, leafCardMaterial(), 'sakyo_sakura', true);
  if (sl) windowEntities.push(sl);
  if (kawaraPlan.plainIds.size) {
    const built = buildKawaramachi(w, kawaraPlan, points);
    const e = addMesh(built.kinds.kawaramachi, KAWARA_MAT, 'kawaramachi', true);
    if (e) windowEntities.push(e);
  }
  // 高瀬川・木屋町（takase.js）。桜はreal葉カード（アトラス桜セル）で描く
  if (!takasePlan?.segs.length) return;
  const river = buildTakase(w, takasePlan, seasonNow);
  const e = addMesh(river.kinds.takase, KAWARA_MAT, 'takase', true);
  if (e) windowEntities.push(e);
  const leaf = addMesh(river.kinds.takaseLeaf, leafCardMaterial(), 'takase_sakura', true);
  if (leaf) windowEntities.push(leaf);
}
const facilityLoader = createFacilityLoader();
let lastFacilityData = null; // Phase 5: 近くの施設表示用
let facilityEntities = [], facilityToken = 0;
function addFacilities() {
  for (const e of facilityEntities) destroyMeshEntity(e);
  facilityEntities = [];
  if (!world) return;
  const token = ++facilityToken, w = world;
  facilityLoader.getWindow(w.center.cx, w.center.cz).then((data) => {
    if (token !== facilityToken || world !== w) return;
    lastFacilityData = data; // Phase 5
    const built = buildFacilities(w, data, { quality: mode, skipIds: kawaraPlan?.facilitySkipIds });
    addKawaramachi(w, data.points);
    const e = addMesh(built.kinds.facility,
      Object.assign(mat(1, 1, 1), { vertexColors: true, cull: pc.CULLFACE_NONE }),
      'facility', true, true);
    if (e) facilityEntities.push(e);
  }).catch(() => { addKawaramachi(w, []); /* 施設データが読めなくても本体は描く */ });
}
function buildWindow(tiles, center, landSample = null, tunnels = [], crossings = []) {
  disposeWindow();
  lastLandSample = landSample;
  lastBuildArgs = { tiles, center, landSample, tunnels, crossings };
  world = buildWorld(tiles, center, landSample, { tunnels, crossings, season: seasonNow });
  world.setPointColliders([]); // 左京区の杉は addKawaramachi で窓ごとに設定
  currentCrossings = crossings;
  refreshHorizon(center);
  minimap?.markDirty();
  const addChunks = (chunks, mats, castShadows = false, ownKinds = null) => {
    for (const [key, c] of chunks)
      for (const [kind, material] of Object.entries(mats)) {
        const e = addMesh(c[kind], material, `${kind}_${key}`, castShadows, !!ownKinds?.has(kind));
        if (e) windowEntities.push(e);
      }
  };
  addChunks(world.chunks, MATS);
  const cityDetail = new URLSearchParams(location.search).get('city') !== 'plain';
  kawaraPlan = new URLSearchParams(location.search).get('kawara') === 'off' ? null : planKawaramachi(world);
  takasePlan = kawaraPlan ? planTakase(world, kawaraPlan.plainIds) : null;
  addChunks(buildBuildings(world, CHUNK, { plainIds: kawaraPlan ? new Set([...kawaraPlan.plainIds, ...(takasePlan?.plainIds ?? [])]) : undefined, detail: cityDetail, quality: mode, skipIds: landmarkSkipIds(world) }).chunks,
    { wall0: fx.walls[0], wall1: fx.walls[1], wall2: fx.walls[2], wall3: fx.walls[3], wall4: fx.walls[4],
      roof: fx.roofs[0], roof2: fx.roofs[1], roof3: fx.roofs[2],
      detail: fx.detail, detailDark: fx.detailDark,
      signBand: Object.assign(mat(1, 1, 1), { vertexColors: true }) }, true, new Set(['signBand']));
  // サンガスタジアム外観（仮置き。ChatGPT仕様を実footprintに合わせて自前実装）
  const sanga = buildSangaStadium(world);
  if (sanga) {
    const sm = {
      sangaWall: mat(0.78, 0.77, 0.74), sangaGlass: mat(0.16, 0.24, 0.34, { gloss: 0.85, metalness: 0.2 }),
      sangaRoof: Object.assign(mat(0.82, 0.83, 0.85, { gloss: 0.5 }), { cull: pc.CULLFACE_NONE }),
      sangaPurple: Object.assign(mat(0.32, 0.16, 0.55), { cull: pc.CULLFACE_NONE }),
      sangaPitch: mat(0.22, 0.48, 0.24), sangaSteel: mat(0.55, 0.57, 0.6, { metalness: 0.6, gloss: 0.6 }),
    };
    for (const [kind, data] of Object.entries(sanga.kinds)) {
      const e = addMesh(data, sm[kind], kind, true, true);
      if (e) windowEntities.push(e);
    }
    // 「SANGA STADIUM」文字（南面）
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 96;
    const g2 = c.getContext('2d');
    g2.fillStyle = '#2a1450'; g2.fillRect(0, 0, 1024, 96);
    g2.fillStyle = '#ffffff'; g2.font = 'bold 58px sans-serif';
    g2.textAlign = 'center'; g2.textBaseline = 'middle';
    g2.fillText('SANGA STADIUM', 512, 50);
    const t = new pc.Texture(app.graphicsDevice, { width: 1024, height: 96, format: pc.PIXELFORMAT_SRGBA8, mipmaps: true, anisotropy: 4 });
    t.flipY = true; t.setSource(c);
    const signMat = Object.assign(new pc.StandardMaterial(),
      { useLighting: false, diffuse: new pc.Color(0, 0, 0), emissive: new pc.Color(1, 1, 1), emissiveMap: t });
    signMat.update();
    const [sx, sy, sz] = sanga.south;
    const sign = addMesh({ positions: [sx - 26, sy - 2.4, sz, sx + 26, sy - 2.4, sz, sx - 26, sy + 2.4, sz, sx + 26, sy + 2.4, sz],
      normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], uvs: [0, 0, 1, 0, 0, 1, 1, 1], indices: [0, 1, 2, 1, 3, 2] },
      signMat, 'sanga_sign', false, true);
    if (sign) sign._ownTexture = t;
    if (sign) windowEntities.push(sign);
  }
  addLandmarks();
  addCrossings();
  const tunnelShell = buildTunnelShell(world);
  if (tunnelShell) {
    const tm = {
      tunnelShell: Object.assign(mat(1, 1, 1), { vertexColors: true, cull: pc.CULLFACE_NONE }),
      tunnelLight: Object.assign(mat(1, 1, 1), { vertexColors: true, cull: pc.CULLFACE_NONE, useLighting: false, depthBias: -1, slopeDepthBias: -1 }),
    };
    for (const [kind, data] of Object.entries(tunnelShell.kinds)) {
      const e = addMesh(data, tm[kind], kind, false, true);
      if (e) windowEntities.push(e);
    }
  }
  // 標示は即時、実位置オブジェクトは読み込み後に差し替える
  addRoadside({ points: [], lines: [] });
  addFacilities();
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
let bigmap = null;
const minimap = createMinimap({
  canvas: document.getElementById('minimap'),
  label: document.getElementById('mapRange'),
  zoomIn: document.getElementById('mapZoomIn'),
  zoomOut: document.getElementById('mapZoomOut'),
  fetchTile: (cx, cz) => (city.ready() ? city.getTile(cx, cz) : Promise.resolve(null)),
  onTap: () => { if (bigmap) bigmap.open(pos, heading, destination); },
  getSpots: () => gameState?.spotMarkers() || [], // Phase 6
});
let centerTile = { cx: 0, cz: 0 };
let loadingTile = null;
let coreTiles = null;

// 区画データと土地利用を並行読み込み（土地利用が失敗しても走れる）
const tunnelLoader = createTunnelLoader();
const crossingLoader = createCrossingLoader();
async function loadTilesAndLand(cx, cz, tilesPromise) {
  const [tiles, land, tunnels, crossings] = await Promise.all([
    tilesPromise,
    landuseLoader.getWindow(cx, cz).catch(() => null),
    tunnelLoader.getWindow(cx, cz).catch(() => []), // 読めなくても従来どおり走れる
    crossingLoader.getWindow(cx, cz).catch(() => []),
  ]);
  return { tiles, land, tunnels, crossings };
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
    buildWindow(coreTiles, centerTile, loaded.land, loaded.tunnels, loaded.crossings);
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
    gtr.place((x, z) => world.heightAt(x, z));
    garage.reground((x, z) => world.heightAt(x, z));
    applyOwnershipStart(); // Phase 3: ワールド読込後にも開始状態を是正
    // 検証用: ?start=near-gtr でGT-Rの横、?start=gtr で乗った状態から始める
    const startParam = new URLSearchParams(location.search).get('start');
    if (startParam === 'garage') { // 検証用: 駐車場入口から徒歩で開始
      pos.set(GARAGE_LOT.entrance.x, 0, GARAGE_LOT.entrance.z);
      pos.y = world.heightAt(pos.x, pos.z);
      heading = GARAGE_LOT.entrance.headingDeg;
      walkMode = true; parkedBike = { x: pos.x - 2, z: pos.z + 3, y: pos.y, heading };
      bike.setPosition(parkedBike.x, parkedBike.y, parkedBike.z);
      bike.setEulerAngles(0, heading, 0);
      person.setMode('walk');
      person.updateWalk(pos.x, pos.y, pos.z, heading, 0);
      snapCameraBehind(5.76, 1.935);
    }
    if (startParam === 'near-gtr' || startParam === 'gtr') {
      pos.set(GTR_PARK.x - 3.2, 0, GTR_PARK.z + 1.5);
      pos.y = world.heightAt(pos.x, pos.z);
      heading = 0;
      if (phys.reset) phys.reset(pos.x, pos.z, pos.y, heading);
      bike.setPosition(pos); bike.setEulerAngles(0, heading, 0);
      snapCameraBehind(5.76, 1.935);
      if (startParam === 'gtr') boardCar();
    }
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
  load.then(({ tiles, land, tunnels, crossings }) => {
    loadingTile = null;
    const px = Math.round(pos.x / CHUNK), pz = Math.round(pos.z / CHUNK);
    if (Math.abs(px - cx) > 1 || Math.abs(pz - cz) > 1) return; // 通り過ぎていたら次フレームで再判定
    centerTile = { cx, cz };
    buildWindow(tiles, centerTile, land, tunnels, crossings);
    pos.y = world.heightAt(pos.x, pos.z, pos.y);
  }).catch((err) => {
    loadingTile = null;
    window.__showError?.(`区画 ${cx},${cz} 読込失敗: ${err.message}`);
  });
}
box(app.root, MAT.marker, 0.5, 6, 0.5, 8, 3, 0); // 原点の目印（走行線から外す）

// ---- 車両モデル LRU 破棄 (vehicles43、Phase 8で純粋ロジック化) ----
// 保持上限 (車4・KMBバイク2・ガレージ6) を超えた古いモデルから
// 破棄し、43台カタログ切替でメモリが膨らみ続けないようにする。
// 破棄は catalog.js の disposePreviewEntity (共有プリミティブ
// メッシュは壊さず、車両固有メッシュ/素材/テクスチャだけ解放)。
// 読み込み中モデル対策で6秒遅延し、破棄待ちは最大3件。
const disposeQueue = createDisposeQueue({ dispose: disposePreviewEntity });
const queueModelDispose = (entity) => disposeQueue.queue(entity);
function lruEvict(map, cap, protectedKeys, entityOf) {
  for (const value of lruEvictPure(map, cap, protectedKeys))
    queueModelDispose(entityOf(value));
}

// ---- バイク（黒い250ccフルカウル風。ロゴなし・人は乗せない） ----
const bike = new pc.Entity('bike');
const body = new pc.Entity('body'); // 傾き用
bike.addChild(body);
app.root.addChild(bike);

const meshyBike = createBike(pc, app, body, bike);
let bikeId = resolveBikeId(new URLSearchParams(location.search),
  (() => { try { return localStorage.getItem('kr-bike-model'); } catch { return null; } })());
// KMB4バイク (zx6r/yzfr1/panigalev4/yzfr1m 等) は id ごとに保持し
// LRU上限2台で破棄。meshyバイクは排気・人物の取り付け先のため常駐。
// 破棄単位にするため各KMBバイクは専用ホルダー2つ (傾き用/影用) に入れる。
const kmbBikeModels = new Map(); // id -> { model, holders: [leanHolder, rootHolder] }
let applyBikeSpec = () => {}; // phys生成後に実体を入れる（車種別実データ物理）
const activeBike = () => (isKmbBike(bikeId) && kmbBikeModels.get(bikeId)?.model)
  || meshyBike;
const bikeModel = {
  get sprung() { return meshyBike.sprung; }, // 排気の取り付け先は固定
  setContactShadowVisible(v) {
    meshyBike.setContactShadowVisible(v);
    for (const { model } of kmbBikeModels.values())
      model.setContactShadowVisible(v);
  },
  setSuspension: (f, r) => activeBike().setSuspension(f, r),
  spin: (d, slip) => activeBike().spin(d, slip),
  setSteer: (deg) => activeBike().setSteer(deg),
  setLights: (level, brake) => activeBike().setLights(level, brake),
};
function createKmbBikeEntry(id) {
  const leanHolder = new pc.Entity(`kmb-bike-lean-${id}`);
  body.addChild(leanHolder); // 傾きは body に追従 (従来zx6rと同じ)
  const rootHolder = new pc.Entity(`kmb-bike-root-${id}`);
  bike.addChild(rootHolder); // 接地影は傾かない (従来zx6rと同じ)
  const model = createKmbBike(pc, app, leanHolder, rootHolder, id);
  return { model, holders: [leanHolder, rootHolder] };
}
function switchBike(id, opts = {}) {
  if (!BIKE_OPTIONS.some((o) => o.id === id)) return false;
  // Phase 3ゲーティング: 未所有バイクへは切り替えられない
  if (!opts.allowUnowned && !gateVehicle(id)) return false;
  bikeId = id;
  applyBikeSpec(id);
  if (isKmbBike(id) && !kmbBikeModels.has(id))
    kmbBikeModels.set(id, createKmbBikeEntry(id));
  lruTouch(kmbBikeModels, id);
  meshyBike.setVisible(!isKmbBike(id));
  for (const [mid, { model }] of kmbBikeModels)
    model.setVisible(mid === id);
  // 乗車中バイクは守り、古いKMBバイクを上限まで破棄
  lruEvict(kmbBikeModels, MODEL_LRU_CAPS.kmbBike, new Set([bikeId]),
    (entry) => { entry.model.setVisible(false);
      queueModelDispose(entry.holders[1]); return entry.holders[0]; });
  gameState?.noteCurrentModel(id); // 所有バイクなら現在車両を合わせる
  refreshCustomVisuals(id); // Phase 4: カスタム見た目
  refreshExhaust();
  refreshGarageOccupants();
  try { localStorage.setItem('kr-bike-model', id); } catch { /* 保存できなくても切替は効く */ }
  // 設定選択はどこでも有効: 徒歩/車運転中は選択バイクを現在地近くへ出す
  if (opts.summon && (walkMode || inCar())) summonBike();
  return true;
}
if (isKmbBike(bikeId)) switchBike(bikeId);
// 人物 Street Runner（vinish.dev、CC BY 4.0）。乗車姿勢・徒歩・ヘルメット。
// GT-R運転中は非表示（ガラス不透明で車内が見えないため）。
const person = createPerson(pc, app);
person.anchor.setLocalEulerAngles(0, 180, 0); // 人物+Z向き→バイク-Z前へ
body.addChild(person.anchor);
person.load();
// NPC (npc1): medium/real/full交流。実在施設・駅アンカー周辺に配置。
const npcSystem = createNpcSystem(pc, app, {
  earn: (amount, o) => gameState?.earn(amount, o),
  spend: (amount, o) => gameState?.spend(amount, o),
  toast: (msg) => showToast(msg),
  setDestination: (d) => setDestination(d),
  openCatalog: () => vehicleCatalog.open(),
  refresh: () => { refreshPlayerUI(); gameState?.saveNow(); },
});
let walkMode = false;
let walkSpeed = 0;
let parkedBike = null; // 徒歩中のバイク駐車位置
// nosnowcap1: 車体の雪付着は削除。bikefix2（透摩指示「この仕様いらん
// から削除」）: タイヤ跡・雪煙も仕様ごと削除。降雪・路面積雪・摩擦は維持。
const groundAO = createGroundAO(pc, app);
let carId = resolveCarId(new URLSearchParams(location.search),
  (() => { try { return localStorage.getItem('kr-car-model'); } catch { return null; } })());
const carModels = new Map(); // id -> 作成済みモデル (未選択の車は読み込まない、LRU上限4台)
let applyCarSpec = () => {}; // carPhys生成後に実体を入れる（車種別実データ物理）
function createCarById(id) {
  if (id === 'gtr-ciasny') return createGtr(pc, app, app.root, { model: 'ciasny' });
  if (id === 'gtr-meshy') return createGtr(pc, app, app.root, { model: 'meshy' });
  return createCarModel(pc, app, app.root, id);
}
let gtr = createCarById(carId); // 駅ロータリーに駐車。乗り換えで運転可能
carModels.set(carId, gtr);
function switchCar(id, opts = {}) {
  if (!CAR_OPTIONS.some((o) => o.id === id)) return false;
  // Phase 3ゲーティング: 未所有車へは切り替えられない
  if (!opts.allowUnowned && !gateVehicle(id)) return false;
  if (id === carId) { if (opts.summon && !inCar()) summonCar(); return true; }
  let next = carModels.get(id);
  if (!next) { next = createCarById(id); carModels.set(id, next); }
  lruTouch(carModels, id);
  next.entity.enabled = true;
  next.setPose({ ...gtr.pose }, world ? (x, z, refY) => world.heightAt(x, z, refY) : null, true);
  next.setLights(gtr.lightLevel || 0);
  gtr.entity.enabled = false;
  gtr = next;
  carId = id;
  // 乗車中 (carId) は守り、古い車モデルを上限4台まで破棄
  lruEvict(carModels, MODEL_LRU_CAPS.car, new Set([carId]), (m) => m.entity);
  gameState?.noteCurrentModel(id); // 所有車なら現在車両を合わせる
  refreshGarageOccupants();
  applyCarSpec(id);
  refreshCustomVisuals(id); // Phase 4: カスタム見た目
  refreshExhaust();
  try { localStorage.setItem('kr-car-model', id); } catch { /* 保存できなくても切替は効く */ }
  // 設定選択はどこでも有効: 乗車中でなければ選択車を現在地近くへ呼び出す
  if (opts.summon && !inCar()) summonCar();
  updateRideButton(true);
  return true;
}

// ---- 大型ガレージ (garage1 + Phase 2) ----
// 実在ワールドタワー駐車場に所有車両だけを並べ、近づいて引き出す。
// 未所有は並ばない。区画43面 (車38+バイク5) を超える所有は
// ページングで切り替える (容量60台対応)。遠くはシルエット+名札、近い車両だけ
// 実モデル表示 (全車原寸同時表示は重すぎるため既存LOD方針を維持)。
// 設定選択+どこでも呼び出しも併用する (駐車場固定にしない)。
const garageLabels = Object.fromEntries([
  ...CAR_OPTIONS.map((o) => [o.id, o.label]),
  ...BIKE_OPTIONS.map((o) => [o.id, o.label]),
]);
const garage = buildGarage(pc, app, garageLabels, null);
const garageModels = new Map(); // uid -> {entity, model} 実モデル表示用 (LRU上限6台)
let garageTimer = 0;
let garagePage = 0; // 表示中ページ (マイガレージUIと連動)
let currentGarageBays = []; // 現在ページの区画割り当て (assignBays結果)
refreshGarageOccupants = () => {
  // 読込前は初期所有GT-Rだけを暫定表示 (読込後に所有一覧へ差し替え)。
  // 開発モード中は全車種を並べる (未所有は疑似レコード・セーブ不変)。
  const owned = gameState
    ? (devUnlock ? devGarageVehicles(gameState.player)
      : gameState.ownedVehicles())
    : [{ uid: 'provisional-gtr', modelId: 'gtr-ciasny', owned: true, acquiredAt: 0 }];
  const page = paginateOwned(owned, garagePage, GARAGE_BAYS.length);
  garagePage = page.page;
  currentGarageBays = assignBays(page.items, GARAGE_BAYS, {
    currentVehicleUid: gameState?.player.currentVehicleUid
      || (gameState ? null : 'provisional-gtr'),
  }).map((bay) => (isDevVehicleUid(bay.uid)
    ? { ...bay, label: `${bay.label}（開発）` } : bay));
  garage.setOccupants(currentGarageBays);
};
refreshGarageOccupants();
function createGarageDisplay(bay) {
  if (bay.kind === 'car') {
    const m = bay.id === 'gtr-ciasny' ? createGtr(pc, app, app.root, { model: 'ciasny' })
      : bay.id === 'gtr-meshy' ? createGtr(pc, app, app.root, { model: 'meshy' })
      : createCarModel(pc, app, app.root, bay.id);
    m.setPose({ x: bay.x, z: bay.z, y: 0, headingDeg: bay.headingDeg, steerDeg: 0, spinDeg: 0 },
      world ? (x, z, refY) => world.heightAt(x, z, refY) : null, true);
    return { entity: m.entity, model: m };
  }
  const root = new pc.Entity(`garage-bike-${bay.id}`);
  root.setPosition(bay.x, world ? world.heightAt(bay.x, bay.z) : 0, bay.z);
  root.setEulerAngles(0, bay.headingDeg, 0);
  app.root.addChild(root);
  const lean = new pc.Entity('garage-bike-lean');
  root.addChild(lean);
  const m = isKmbBike(bay.id)
    ? createKmbBike(pc, app, lean, root, bay.id) : createBike(pc, app, lean, root);
  return { entity: root, model: m };
}
function updateGarage(dt) {
  garageTimer += dt;
  if (garageTimer < 0.4 || !world) return;
  garageTimer = 0;
  const nearLot = Math.hypot(pos.x - 25, pos.z - GARAGE_LOT.aisleZ) < 90;
  // 使用中 (選択中の車/バイク) の区画は実モデルを出さない (重複回避)。
  // 実モデルは近い順に上限まで (既存LOD方針)。
  const outIds = [carId, bikeId];
  const show = nearLot ? displayBays(pos.x, pos.z, {
    maxDist: 34, maxCount: mode === 'lite' ? 2 : 3, outIds,
    bays: currentGarageBays,
  }) : [];
  const showUids = new Set(show.map((b) => b.uid));
  for (const bay of currentGarageBays) {
    // 選択中車両の区画もシルエットは出す (空区画に見えて引き出せないと
    // 誤解されるため。実モデル表示だけ重複読み込み回避で外す)
    garage.setSilhouetteVisible(bay.slot, !showUids.has(bay.uid));
    let disp = garageModels.get(bay.uid);
    if (showUids.has(bay.uid) && !disp) {
      disp = createGarageDisplay(bay);
      garageModels.set(bay.uid, disp);
      watchCustom(disp.entity, bay.kind, bay.id); // Phase 4
    }
    if (showUids.has(bay.uid)) lruTouch(garageModels, bay.uid);
    if (disp) {
      disp.entity.enabled = showUids.has(bay.uid);
      if (disp.entity.enabled) { // ページ切替で区画が変わったら追従
        if (bay.kind === 'car') disp.model.setPose(
          { x: bay.x, z: bay.z, y: 0, headingDeg: bay.headingDeg, steerDeg: 0, spinDeg: 0 },
          (x, z, refY) => world.heightAt(x, z, refY), true);
        else {
          disp.entity.setPosition(bay.x, world.heightAt(bay.x, bay.z), bay.z);
          disp.entity.setEulerAngles(0, bay.headingDeg, 0);
        }
      }
    }
  }
  // 現在ページに無い車両の実モデルは隠す
  const pageUids = new Set(currentGarageBays.map((b) => b.uid));
  for (const [uid, disp] of garageModels)
    if (!pageUids.has(uid)) disp.entity.enabled = false;
  // 表示中 (showUids) は守り、保持は表示分+α=6台まで。超過分は破棄
  lruEvict(garageModels, MODEL_LRU_CAPS.garage, showUids, (d) => d.entity);
}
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
    ROADSIDE_MATS.glow.opacity = lamp * 0.26; // 街灯の光だまり（頂点アルファで放射状に消える）
    ROADSIDE_MATS.glow.emissive.set(0, 0, 0);
    ROADSIDE_MATS.glow.update();
    const sl = 0.3 + lamp * 0.7;
    ROADSIDE_MATS.signalLamp.emissive.set(sl, sl, sl); // 頂点色×発光で灯色が光る
    ROADSIDE_MATS.signalLamp.update();
    fx.setNight(lamp); // 窓明かり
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

// ---- 徒歩レバー（ジョイスティック）。徒歩中だけ左下に出し、乗車ボタンと置き換える ----
const walkStickEl = document.getElementById('walkStick');
const walkKnobEl = document.getElementById('walkKnob');
const walkStick = { active: false, pointerId: null, x: 0, y: 0, mag: 0, angleDeg: 0 };
let lastCamHeading = 0; // レバーの画面方向をワールド方向へ変換する基準（前フレームのカメラ向き）
let walkCamHeading = null; // 徒歩カメラ向き (車両用より速く追従し人物を画面内に保つ)
function resetWalkStick() {
  walkStick.active = false; walkStick.pointerId = null;
  walkStick.x = 0; walkStick.y = 0; walkStick.mag = 0; walkStick.angleDeg = 0;
  if (walkKnobEl) walkKnobEl.style.transform = 'translate(-50%,-50%)';
}
function moveWalkStick(e) {
  const r = walkStickEl.getBoundingClientRect();
  const v = stickVector(e.clientX - (r.left + r.width / 2),
    e.clientY - (r.top + r.height / 2), r.width / 2 - 6);
  walkStick.x = v.x; walkStick.y = v.y; walkStick.mag = v.mag; walkStick.angleDeg = v.angleDeg;
  const travel = r.width / 2 - 30;
  walkKnobEl.style.transform =
    `translate(calc(-50% + ${v.x * travel}px), calc(-50% + ${v.y * travel}px))`;
}
walkStickEl.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  walkStick.active = true; walkStick.pointerId = e.pointerId;
  walkStickEl.setPointerCapture?.(e.pointerId);
  moveWalkStick(e);
});
walkStickEl.addEventListener('pointermove', (e) => {
  if (walkStick.active && e.pointerId === walkStick.pointerId) moveWalkStick(e);
});
for (const ev of ['pointerup', 'pointercancel']) {
  walkStickEl.addEventListener(ev, (e) => {
    if (e.pointerId === walkStick.pointerId) resetWalkStick();
  });
}
let walkControlsShown = null;
function syncWalkControls() {
  if (walkControlsShown === walkMode) return;
  walkControlsShown = walkMode;
  walkStickEl.style.display = walkMode ? 'block' : 'none';
  // 徒歩中は車両用速度・ギア表示を隠す (レバーと重なり24km/h等が出ていた)
  document.getElementById('hud').style.display = walkMode ? 'none' : 'block';
  document.getElementById('padL').style.display = walkMode ? 'none' : 'flex';
  document.getElementById('padR').style.display = walkMode ? 'none' : 'flex';
  if (!walkMode) resetWalkStick();
}

// ---- HUDメニュー（道に戻る等の6ボタンは普段隠して☰で開く） ----
const menuBtn = document.getElementById('menuBtn');
const roadBtnsEl = document.getElementById('roadBtns');
menuBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  roadBtnsEl.classList.toggle('open');
});
roadBtnsEl.addEventListener('pointerdown', () => roadBtnsEl.classList.remove('open'));

// ---- 視点移動（キャンバス上のドラッグ/ピンチ/ホイール。ボタン上では開始しない） ----
const orbit = createOrbit();
{
  const pointers = new Map();
  let pinchDist = 0, lastTapAt = 0, downAt = 0, movedPx = 0;
  const nowSec = () => performance.now() / 1000;
  canvas.addEventListener('pointerdown', (e) => {
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    orbit.setDragging(true, nowSec());
    if (pointers.size === 1) { downAt = Date.now(); movedPx = 0; }
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchDist = Math.hypot(a[0] - b[0], a[1] - b[1]);
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    const prev = pointers.get(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinchDist > 0 && d > 0) orbit.pinch(d / pinchDist);
      pinchDist = d;
      movedPx = 99;
    } else if (pointers.size === 1) {
      const dx = e.clientX - prev[0], dy = e.clientY - prev[1];
      movedPx += Math.abs(dx) + Math.abs(dy);
      if (movedPx > 4) orbit.drag(dx, dy);
    }
  });
  const endPointer = (e) => {
    const wasTap = pointers.size === 1 && movedPx <= 4 && Date.now() - downAt < 350;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchDist = 0;
    if (pointers.size === 0) orbit.setDragging(false, nowSec());
    if (wasTap && e.type === 'pointerup') {
      const now = Date.now();
      if (now - lastTapAt < 350) orbit.reset(); // ダブルタップで後方視点へ
      lastTapAt = now;
    }
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); orbit.wheel(e.deltaY); }, { passive: false });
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
  sun.light.shadowResolution = 2048; // 標準でも影のピクセル帯を出さない
  fx.setQuality(rich, roadMat);
  fx.setEnv(mode === 'high');
  refreshTimeWeather(); // 環境反射の強さと雨雪粒子数を画質に合わせ直す
  if (world) addRoadside(lastRoadsideObjects); // 推定森林・川辺植生・近距離木の密度を画質に合わせる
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
// 設定パネル内: スクロール開始で切り替わらないようclickのみ（スクロール後は発火しない）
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
  const on = perfEl.style.display !== 'block';
  perfEl.style.display = on ? 'block' : 'none';
  document.getElementById('stat').style.display = on ? 'block' : 'none'; // 計測表示はON時のみ
  showPerf();
});
document.getElementById('perfreset').addEventListener('click', () => { perf.reset(); showPerf(); });

// ---- 走行 ----
let heading = -17.4;    // 度。0=北(-Z)。開始道路（駅南口T字路から南へ延びる道）の北向きに合わせる
const LEGACY_PHYS = new URLSearchParams(location.search).get('phys') === 'legacy';
const phys = LEGACY_PHYS ? createLegacyPhysics() : createPhysics(bikeId); // 剛体物理（?phys=legacyで旧物理へ退避）
applyBikeSpec = (id) => {
  if (!phys.setSpec) return;
  const base = { ...PHYS, topSpeedMs: 44, powerFadeTopMs: 50,
    ...deriveBikeParams(id) };
  phys.setSpec(tuneBikeParams(base, gameState?.customOfModel(id)));
};
let speed = 0;          // m/s（phys.state.speed の写し）
let gasNow = false;
createExhaust(pc, app, bikeModel.sprung, camera, () => ({
  v: speed,
  gas: gasNow,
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
const settingsPanel = document.getElementById('settingsPanel');
document.getElementById('settingsBtn').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  settingsPanel.style.display = settingsPanel.style.display === 'flex' ? 'none' : 'flex';
});
function actionButton(text, top, onTap) { // 設定パネル内ボタン（topは旧配置互換で未使用）
  const el = document.createElement('button');
  el.textContent = text;
  // パネルは縦スクロール可能。スクロール開始のpointerdownで項目が
  // 切り替わらないよう、移動量が小さいタップだけpointerupで発火する
  let downX = 0, downY = 0;
  el.addEventListener('pointerdown', (e) => { downX = e.clientX; downY = e.clientY; });
  el.addEventListener('pointerup', (e) => {
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > 12) return; // スクロール
    e.preventDefault(); onTap(el);
  });
  settingsPanel.appendChild(el);
  return el;
}
// パネル上のタッチ/ホイールをゲーム操作（視点ドラッグ等）へ渡さない
for (const ev of ['touchstart', 'touchmove', 'wheel'])
  settingsPanel.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
function toggleButton(label, top, onTap) {
  actionButton(`${label}：入`, top, (el) => { el.textContent = `${label}：${onTap() ? '入' : '切'}`; });
}
toggleButton('音', 102, () => !engineAudio.toggleMute());
// 音が出ない時の切り分け用: 押すと確認音が鳴り、状態（再生中/ミュート中/suspended等）を表示
actionButton('音テスト：押して確認', 0, (el) => {
  const st = engineAudio.playTestTone();
  el.textContent = `音テスト：${st}`;
  setTimeout(() => { el.textContent = `音テスト：${engineAudio.state}`; }, 600);
});
// 環境音（鳥・虫・ざわめき・川・市街の生活音）。選択は端末に保存する
try { engineAudio.setAmbientEnabled(localStorage.getItem('kr-ambient') !== 'off'); } catch { /* 保存が無くても既定で鳴る */ }
actionButton(`環境音：${engineAudio.ambientEnabled ? '入' : '切'}`, 0, (el) => {
  const on = engineAudio.toggleAmbient();
  el.textContent = `環境音：${on ? '入' : '切'}`;
  try { localStorage.setItem('kr-ambient', on ? 'on' : 'off'); } catch { /* 保存できなくても切替は効く */ }
});
toggleButton('ブラー', 148, () => motionBlur.toggle());
actionButton('ヘルメット：入', 0, (el) => {
  person.setHelmet(!person.helmetOn);
  el.textContent = `ヘルメット：${person.helmetOn ? '入' : '切'}`;
});
actionButton(`推定配置：${showEstimated ? '入' : '切'}`, 0, (el) => {
  showEstimated = !showEstimated;
  el.textContent = `推定配置：${showEstimated ? '入' : '切'}`;
  try { localStorage.setItem('kr-estimated', showEstimated ? 'on' : 'off'); } catch { /* 保存できなくても切替は効く */ }
  if (world) addRoadside(lastRoadsideObjects);
});
let lightMode = 'auto';
let selfLightLevel = 0; // マルチ送信・相手表示用
try { const v = localStorage.getItem('kr-gtr-light'); if (['auto', 'on', 'off'].includes(v)) lightMode = v; } catch { /* 既定は自動 */ }
const LIGHT_LABELS = { auto: '自動', on: '入', off: '切' };
actionButton(`車ライト：${LIGHT_LABELS[lightMode]}`, 0, (el) => {
  lightMode = lightMode === 'auto' ? 'on' : lightMode === 'on' ? 'off' : 'auto';
  el.textContent = `車ライト：${LIGHT_LABELS[lightMode]}`;
  try { localStorage.setItem('kr-gtr-light', lightMode); } catch { /* 保存できなくても切替は効く */ }
});
actionButton(`踏切設備（推定配置）：${showCrossing ? '入' : '切'}`, 0, (el) => {
  showCrossing = !showCrossing;
  el.textContent = `踏切設備（推定配置）：${showCrossing ? '入' : '切'}`;
  try { localStorage.setItem('kr-crossing', showCrossing ? 'on' : 'off'); } catch { /* 保存できなくても切替は効く */ }
  addCrossings();
});
// みんなで走る試作（multi1）。既定OFF: ONにした時だけ接続・位置送信する。
// 名前・合言葉は端末内保存のみ。相手は近い順に最大4台まで軽量モデルで表示
const multiStatusEl = document.createElement('div');
multiStatusEl.style.cssText = 'color:#fffc;font-size:12px;padding:0 6px;max-width:220px';
const multiNameEl = document.createElement('input');
multiNameEl.placeholder = '名前（任意）'; multiNameEl.maxLength = 12;
multiNameEl.style.cssText = 'min-height:40px;padding:6px 12px;border:0;border-radius:999px;background:#fff2;color:#fff;font-size:14px';
const multiPassEl = document.createElement('input');
multiPassEl.placeholder = '合言葉（任意・空で全体部屋）'; multiPassEl.maxLength = 24;
multiPassEl.style.cssText = multiNameEl.style.cssText;
try {
  multiNameEl.value = localStorage.getItem('kr-multi-name') || '';
  multiPassEl.value = localStorage.getItem('kr-multi-pass') || '';
} catch { /* 保存が無くても使える */ }
const remoteVehicles = new Map(); // peerId -> {kind, root, bike?, gtr?, label, name}
function makeNameLabel(name) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.font = 'bold 34px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor = '#000'; ctx.shadowBlur = 6; ctx.fillStyle = '#fff';
  ctx.fillText(name || 'ライダー', 128, 32);
  const tex = new pc.Texture(app.graphicsDevice, { format: pc.PIXELFORMAT_SRGBA8, mipmaps: true });
  tex.setSource(c);
  const mat = Object.assign(new pc.StandardMaterial(), {
    useLighting: false, diffuse: new pc.Color(0, 0, 0),
    emissive: new pc.Color(1, 1, 1), emissiveMap: tex,
    opacityMap: tex, blendType: pc.BLEND_NORMAL, depthWrite: false, cull: pc.CULLFACE_NONE,
  });
  mat.update();
  const e = new pc.Entity('remote-name');
  e.addComponent('render', { type: 'plane', material: mat, castShadows: false });
  e.setLocalScale(1.6, 1, 0.4);
  return e;
}
function ensureRemote(id, state) {
  let r = remoteVehicles.get(id);
  if (r && r.kind !== state.kind) { r.root.destroy(); remoteVehicles.delete(id); r = null; }
  if (!r) {
    const root = new pc.Entity('remote-vehicle');
    app.root.addChild(root);
    r = { kind: state.kind, root, name: state.name };
    if (state.kind === 'gtr') {
      r.gtr = createGtr(pc, app, root);
    } else if (state.kind === 'walk') {
      // 相手の徒歩は名前ラベルのみ（人物57,290三角形×4人は負荷が大きいため）
    } else {
      const bodyE = new pc.Entity('remote-bike-body');
      root.addChild(bodyE);
      r.bike = createBike(pc, app, bodyE, root);
    }
    r.label = makeNameLabel(state.name);
    root.addChild(r.label);
    remoteVehicles.set(id, r);
  }
  if (r.name !== state.name) { // 名前変更はラベルだけ作り直す
    r.name = state.name;
    const old = r.label; r.label = makeNameLabel(state.name);
    r.root.addChild(r.label); old.destroy();
  }
  return r;
}
let multiOn = false, multiSendTimer = 0;
const multiplayer = createMultiplayer({ onStatus: (t) => { multiStatusEl.textContent = t; } });
const multiBtn = actionButton('みんなで走る：切', 0, async (el) => {
  multiOn = !multiOn;
  el.textContent = `みんなで走る：${multiOn ? '入' : '切'}`;
  const name = sanitizeName(multiNameEl.value);
  const passphrase = multiPassEl.value.trim().slice(0, 24);
  try {
    localStorage.setItem('kr-multi-name', name);
    localStorage.setItem('kr-multi-pass', passphrase);
  } catch { /* 保存できなくても接続はできる */ }
  if (multiOn) {
    const ok = await multiplayer.start({ name, passphrase });
    if (!ok && multiOn) { multiOn = false; el.textContent = 'みんなで走る：切'; }
  } else {
    await multiplayer.stop();
    for (const r of remoteVehicles.values()) r.root.destroy();
    remoteVehicles.clear();
  }
});
settingsPanel.append(multiNameEl, multiPassEl, multiStatusEl);
// 車両選択 (catalog1): ChatGPT「車両選択方法」計画の3Dガレージ＋カタログ方式。
// カテゴリー→横スワイプ一覧→詳細(360度・スペック)→乗車。全車種最初から選択可。
// 駐車場引き出し・どこでも呼び出し・クレジット一覧 (garage1) はそのまま残す。
let refreshVehicleUI = () => {};
const vehicleCatalog = createVehicleCatalog({
  pc, app, camera,
  carOptions: CAR_OPTIONS, bikeOptions: BIKE_OPTIONS,
  carSpecs: VEHICLE_SPECS, bikeSpecs: BIKE_SPECS,
  // phase1: 所有/未所有と所持金 (読込前は表示なし)
  getOwnership: (kind, id) => (gameState ? gameState.isOwned(id) : null),
  // 開発用全車解放: 未所有でも乗車可能 (所有表示は残す)
  getDevUnlock: () => devUnlock,
  getWallet: () => (gameState
    ? `所持金 ${formatMoney(gameState.money)}・所有${gameState.ownedCount}台` : null),
  // Phase 3販売店 (カタログ内ショップ): 価格は推定。購入後は所有登録+
  // ガレージ保管され、そのまま乗車できる。売却は購入価格の60%目安。
  getPrice: (kind, id) => (gameState ? {
    price: gameState.priceOf(id),
    sellPrice: gameState.sellPriceOf(id),
    canAfford: gameState.money >= gameState.priceOf(id),
  } : null),
  onBuy(kind, id) {
    if (!gameState) return { ok: false, reason: 'loading' };
    const r = gameState.buyPricedVehicle(id);
    if (r.ok) {
      refreshGarageOccupants();
      refreshVehicleUI();
      gameState.saveNow();
    }
    return r;
  },
  onSell(kind, id) {
    if (!gameState) return { ok: false, reason: 'loading' };
    // 現在乗車中の売却は安全に処理: 走行中は拒否、停車中は降りてから
    if (kind === 'car' && inCar() && carId === id) {
      if (Math.abs(carPhys.state.speed) > CAR.alightMaxSpeed)
        return { ok: false, reason: 'driving' };
      alightCar();
    }
    if (kind === 'bike' && !walkMode && !inCar() && bikeId === id) {
      if (Math.abs(speed) >= 0.5) return { ok: false, reason: 'driving' };
      dismountBike();
    }
    const r = gameState.sellVehicle(id);
    if (r.ok) {
      // 選択中だった車種を売ったら所有車両へ選択を移す (無ければ隠す)
      if (kind === 'car' && carId === id) {
        const next = firstOwnedModel(gameState.player, 'CAR');
        if (next) switchCar(next); else gtr.entity.enabled = false;
      }
      if (kind === 'bike' && bikeId === id) {
        const next = firstOwnedModel(gameState.player, 'MOTORCYCLE');
        if (next) { bike.enabled = true; switchBike(next); }
        else if (walkMode) bike.enabled = false;
      }
      refreshGarageOccupants();
      refreshVehicleUI();
      gameState.saveNow();
    }
    return r;
  },
  getCurrent: () => ({ kind: inCar() ? 'car' : 'bike', carId, bikeId }),
  createPreview(kind, id, holder) {
    if (kind === 'car') {
      const m = id === 'gtr-ciasny' ? createGtr(pc, app, holder, { model: 'ciasny' })
        : id === 'gtr-meshy' ? createGtr(pc, app, holder, { model: 'meshy' })
        : createCarModel(pc, app, holder, id);
      m.setPose({ x: 0, y: 0, z: 0, headingDeg: 0, steerDeg: 0, spinDeg: 0 }, null, true);
      // setPoseはワールド座標指定のため、舞台 (z=10000) の子として
      // ローカル原点へ戻す (garagefix1: プレビュー車が舞台に出なかった)
      m.entity.setLocalPosition(0, 0, 0);
      m.entity.setLocalEulerAngles(0, 0, 0);
      m.setLights(0.7, false);
      lastCatalogPreview = { entity: m.entity, kind, id };
      watchCustom(m.entity, kind, id); // Phase 4: 所有車両はカスタム反映
      return m;
    }
    const root = new pc.Entity(`catalog-bike-${id}`);
    holder.addChild(root);
    const lean = new pc.Entity('catalog-bike-lean');
    root.addChild(lean);
    const m = isKmbBike(id)
      ? createKmbBike(pc, app, lean, root, id) : createBike(pc, app, lean, root);
    m.setLights(0.7, false);
    lastCatalogPreview = { entity: root, kind, id };
    watchCustom(root, kind, id); // Phase 4: 所有車両はカスタム反映
    return m;
  },
  // Phase 4: 所有車両のカスタマイズを開く (未所有はボタンが出ない)
  onCustom(kind, id) {
    const v = gameState?.ownedVehicles().find((x) => x.modelId === id);
    if (!v) { showToast('未所有車両はカスタムできません（購入後に可能です）'); return; }
    customUI.open({ uid: v.uid, modelId: id, kind,
      label: garageLabels[id] || id });
  },
  onRide(kind, id) {
    // 乗車切替。最後に乗っていた車両の保存は switchCar/switchBike が行う
    if (kind === 'car') switchCar(id, { summon: true });
    else switchBike(id, { summon: true });
    refreshVehicleUI();
  },
});
// マイガレージUI (Phase 2): 所有車両の一覧・詳細・お気に入り・乗り換え。
// ページは実在駐車場の区画表示と連動する。
const garageUI = createGarageUI({
  getView() {
    if (!gameState) return null;
    const list = devUnlock ? devGarageVehicles(gameState.player)
      : gameState.ownedVehicles();
    const page = paginateOwned(list, garagePage, GARAGE_BAYS.length);
    const cap = garageCapacityInfo(gameState.player);
    return {
      ...page,
      capacity: cap.capacity,
      summaryText: devUnlock
        ? `全${page.total}台（所有${gameState.ownedCount}台・開発解放中）`
          + ` / 容量 ${cap.capacity}台・所持金 ${formatMoney(gameState.money)}`
        : null,
      moneyText: `所持金 ${formatMoney(gameState.money)}`,
      items: page.items.map((v) => {
        const kind = v.category === 'MOTORCYCLE' ? 'bike' : 'car';
        const spec = (kind === 'car' ? VEHICLE_SPECS : BIKE_SPECS)[v.modelId];
        return {
          uid: v.uid, id: v.modelId, kind,
          label: (garageLabels[v.modelId] || v.modelId)
            + (v.devUnlocked ? '（開発解放）' : ''),
          devUnlocked: v.devUnlocked === true,
          favorite: v.favorite === true,
          current: v.uid === gameState.player.currentVehicleUid,
          detailRows: [
            ...formatSpecs(kind, spec),
            v.devUnlocked
              ? ['状態', '開発解放（未所有・セーブには保存されません）']
              : ['保管先', 'ワールドタワー駐車場（マイガレージ）'],
            ['取得日', v.devUnlocked ? '—'
              : v.acquiredAt
                ? new Date(v.acquiredAt).toLocaleDateString('ja-JP') : '不明'],
            ['カスタム', v.devUnlocked ? 'なし（未所有）' : customSummary(v.custom)],
          ],
        };
      }),
    };
  },
  onPage(delta) {
    garagePage += delta;
    refreshGarageOccupants(); // 駐車場の区画表示も同じページへ
  },
  onRide(item) {
    gameState?.setCurrentVehicle(item.uid);
    if (item.kind === 'car') switchCar(item.id, { summon: true });
    else switchBike(item.id, { summon: true });
    refreshGarageOccupants();
    refreshVehicleUI();
  },
  onToggleFavorite(uid) {
    gameState?.toggleFavorite(uid);
    refreshGarageOccupants();
    gameState?.saveNow();
  },
  onWarp() { warpToGarage(); },
  // Phase 4: 所有車両のカスタマイズ (マイガレージから)
  onCustom(item) {
    customUI.open({ uid: item.uid, modelId: item.id, kind: item.kind,
      label: item.label });
  },
});
// カスタマイズUI (Phase 4)。支払い・保存は gameState 経由、
// 反映は見た目 (カタログ/ガレージ/乗車中)・物理チューン・マフラー音。
const customUI = createCustomUI({
  getState(uid) {
    if (!gameState) return null;
    const custom = gameState.customOf(uid);
    return custom ? { custom, money: gameState.money } : null;
  },
  onApply(uid, patch) {
    if (!gameState) return { ok: false, reason: 'loading' };
    const r = gameState.applyCustom(uid, patch);
    if (r.ok) {
      refreshCustomAll(r.vehicle.modelId);
      refreshVehicleUI();
      vehicleCatalog.refresh();
      garageUI.refresh();
      gameState.saveNow();
    }
    return r;
  },
  onReset(uid) {
    if (!gameState) return { ok: false, reason: 'loading' };
    const r = gameState.resetCustom(uid);
    if (r.ok) {
      refreshCustomAll(r.vehicle.modelId);
      refreshVehicleUI();
      vehicleCatalog.refresh();
      garageUI.refresh();
      gameState.saveNow();
    }
    return r;
  },
  // 選択中の仮プレビュー (カタログ表示中のみ。確定前は保存しない)
  onPreview(custom, target) {
    if (!lastCatalogPreview || !vehicleCatalog.isOpen) return;
    if (lastCatalogPreview.id !== target.modelId) return;
    applyCustomVisual(pc, lastCatalogPreview.entity,
      custom ?? gameState?.customOfModel(target.modelId),
      lastCatalogPreview.kind);
  },
});
{
  const section = document.createElement('div');
  section.style.cssText = 'display:flex;flex-direction:column;gap:8px';
  const title = document.createElement('div');
  title.textContent = '車両選択';
  title.style.cssText = 'color:#fff;font-weight:700;letter-spacing:.08em;padding:2px 6px';
  section.appendChild(title);
  const mkBtn = (label, onTap) => {
    const el = document.createElement('button');
    el.textContent = label;
    el.addEventListener('click', () => onTap(el));
    section.appendChild(el);
    return el;
  };
  const catalogBtn = mkBtn('', () => {
    settingsPanel.style.display = 'none';
    vehicleCatalog.open();
  });
  mkBtn('マイガレージ（所有車両）', () => {
    settingsPanel.style.display = 'none';
    garageUI.open();
  });
  mkBtn('駐車場へ行く（車両を引き出す）', () => {
    settingsPanel.style.display = 'none';
    warpToGarage();
  });
  mkBtn('選択中の車を呼び出す', () => { summonCar(); });
  mkBtn('選択中のバイクを呼び出す', () => { summonBike(); });
  // 開発用全車解放トグル (?dev=1/0 でも切替可。セーブは不変)
  const devBtn = mkBtn('', () => {
    devUnlock = !devUnlock;
    try { localStorage.setItem(DEV_UNLOCK_KEY, devUnlock ? 'on' : 'off'); }
    catch { /* 保存できなくても切替は効く */ }
    refreshDevBadge();
    refreshGarageOccupants();
    vehicleCatalog.refresh();
    garageUI.refresh();
    refresh();
    if (!devUnlock) applyOwnershipStart(); // 未所有に乗っていたら是正
    showToast(devUnlock
      ? '開発用：全車解放を有効にしました（セーブの所有状態は不変）'
      : '開発用：全車解放を解除しました');
  });
  // phase1: プレイヤー情報 (所持金・所有台数・走行統計) と手動セーブ
  const playerInfo = document.createElement('div');
  playerInfo.style.cssText = 'color:#fffc;font-size:12px;padding:0 6px;line-height:1.7';
  section.appendChild(playerInfo);
  const saveBtn = mkBtn('セーブする', async () => {
    if (!gameState) return;
    await gameState.saveNow();
    saveBtn.textContent = 'セーブ済み';
    setTimeout(() => { saveBtn.textContent = 'セーブする'; }, 1500);
    refresh();
  });
  const refresh = () => {
    catalogBtn.textContent = `車両カタログ・販売店を開く（車：${carLabel(carId)} / バイク：${BIKE_OPTIONS.find((o) => o.id === bikeId)?.label || ''}）`;
    devBtn.textContent = `開発用：全車解放 ${devUnlock ? '入' : '切'}`;
    if (gameState) {
      const s = gameState.player.stats;
      walletEl.textContent = `所持金 ${formatMoney(gameState.money)}・所有${gameState.ownedCount}台`
        + (devUnlock ? '・開発解放中' : '');
      playerInfo.textContent = `所持金 ${formatMoney(gameState.money)} / 所有 ${gameState.ownedCount}台`
        + (devUnlock ? '（開発解放中）' : '')
        + ` / 総走行 ${(s.totalDistanceM / 1000).toFixed(1)}km`
        + ` / 最高速 ${Math.round(s.topSpeedKmh)}km/h`
        + ` / 走行時間 ${Math.floor(s.driveTimeSec / 60)}分`;
    }
  };
  refresh();
  refreshVehicleUI = refresh;
  refreshPlayerUI = refresh;
  settingsPanel.insertBefore(section, multiNameEl);
}
function updateMultiplayer(dt) {
  if (!multiOn) return;
  multiSendTimer += dt;
  if (multiSendTimer >= 1 / MULTI.sendHz) {
    multiSendTimer = 0;
    multiplayer.send({
      x: pos.x, y: pos.y, z: pos.z, heading, speed,
      kind: walkMode ? 'walk' : inCar() ? 'gtr' : 'bike', light: selfLightLevel,
      brake: input.brake, name: sanitizeName(multiNameEl.value),
    });
  }
  const peers = multiplayer.tracker.snapshot(performance.now())
    .sort((a, b) => Math.hypot(a.state.x - pos.x, a.state.z - pos.z)
      - Math.hypot(b.state.x - pos.x, b.state.z - pos.z))
    .slice(0, MULTI.maxRender);
  const seen = new Set();
  for (const { id, state } of peers) {
    seen.add(id);
    const r = ensureRemote(id, state);
    if (r.gtr) {
      r.gtr.setPose({ x: state.x, z: state.z, y: state.y, headingDeg: state.heading,
        steerDeg: 0, spinDeg: (r.spin = (r.spin || 0) + state.speed * dt / 0.344 * 57.3) },
        world ? (x, z, refY) => world.heightAt(x, z, refY) : null);
      r.gtr.setLights(state.light, state.brake);
      r.label.setLocalPosition(state.x, state.y + 1.9, state.z);
    } else {
      r.root.setPosition(state.x, state.y, state.z);
      r.root.setEulerAngles(0, state.heading, 0);
      if (r.bike) { r.bike.spin(state.speed * dt, 0); r.bike.setLights(state.light, state.brake); }
      r.label.setLocalPosition(0, 1.7, 0);
    }
    r.label.lookAt(camera.getPosition());
    r.label.rotateLocal(90, 0, 0); // planeを立ててカメラへ向ける
  }
  for (const [id, r] of remoteVehicles) {
    if (!seen.has(id)) { r.root.destroy(); remoteVehicles.delete(id); }
  }
  multiStatusEl.textContent = `${multiplayer.statusText()}（表示${peers.length}台）`;
}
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
  engineAudio.setRain(rainIntensityForWeather(weatherPreset));
  refreshTimeWeather();
});
engineAudio.setRain(rainIntensityForWeather(weatherPreset));
const seasonBtn = actionButton(`季節：${SEASON_LABELS[seasonPreset]}`, 0, () => {
  seasonPreset = nextPreset(SEASON_PRESETS, seasonPreset);
  seasonNow = resolveSeason(seasonPreset).season;
  seasonBtn.textContent = `季節：${SEASON_LABELS[seasonPreset]}`;
  try { localStorage.setItem('kr-season', seasonPreset); } catch { /* 保存できなくても切替は効く */ }
  if (lastBuildArgs) { // 地形色・樹冠・河川敷を季節で作り直す
    const a = lastBuildArgs;
    buildWindow(a.tiles, a.center, a.landSample, a.tunnels, a.crossings);
    pos.y = world.heightAt(pos.x, pos.z, pos.y);
  }
});
actionButton(`推定森林：${showForest ? '入' : '切'}`, 0, (el) => {
  showForest = !showForest;
  el.textContent = `推定森林：${showForest ? '入' : '切'}`;
  try { localStorage.setItem('kr-forest', showForest ? 'on' : 'off'); } catch { /* 保存できなくても切替は効く */ }
  if (world) addRoadside(lastRoadsideObjects);
});
actionButton(`川辺植生：${showRiverside ? '入' : '切'}`, 0, (el) => {
  showRiverside = !showRiverside;
  el.textContent = `川辺植生：${showRiverside ? '入' : '切'}`;
  try { localStorage.setItem('kr-riverside', showRiverside ? 'on' : 'off'); } catch { /* 保存できなくても切替は効く */ }
  if (world) addRoadside(lastRoadsideObjects);
});
const seasonParticles = createSeasonParticles(pc, app);
// クレジット一覧 (garage1): 出典表示を設定画面へまとめる。最下部は短い1行のみ。
{
  const section = document.createElement('div');
  section.style.cssText = 'display:flex;flex-direction:column;gap:8px';
  const toggle = document.createElement('button');
  toggle.textContent = 'クレジット（出典一覧）';
  const body = document.createElement('div');
  body.style.cssText = 'display:none;color:#fffc;font-size:11px;line-height:1.65;'
    + 'padding:2px 6px;white-space:pre-line;max-width:280px';
  const groups = [
    { title: '車両3Dモデル', lines: VEHICLE_CREDITS },
    ...CREDIT_GROUPS,
  ];
  body.textContent = groups
    .map((g) => `【${g.title}】\n${g.lines.join('\n')}`)
    .join('\n\n');
  toggle.addEventListener('click', () => {
    body.style.display = body.style.display === 'none' ? 'block' : 'none';
  });
  section.append(toggle, body);
  settingsPanel.appendChild(section);
}

// 雨・雪は実空間の3D粒子（src/precip.js）。近い粒は大きく速く、遠い粒は小さく、
// 建物の後ろでは隠れる。雪は揺れ・回転・個体差、雨は落下方向の筋＋地面の水しぶき
const precip3d = createPrecip(pc, app, camera);
let pitchDeg = 0;       // 坂に合わせた車体の前後傾き（度）
// 開始位置: 駅南口T字路の南の道（幅7m、中心線は(-2.28,7.29)付近）を北向きに走る左車線。
// 旧(0,8)は中心線の東2.39m＝右車線だった（2026-12-30実機指摘「右車線になってない？」）
const pos = new pc.Vec3(-3.95, 0, 6.76);
let fpsAcc = 0, fpsN = 0, slowN = 0, hudTimer = 0;
let lastHitKind = null, hitTimer = 0;
const HIT_LABEL = { building: '建物', rail: '線路', water: '水路', bridge_edge: '橋欄干', pole: '電柱', tree: '樹木', tower: '鉄塔', barrier: '柵・壁' };
const speedEl = document.getElementById('speed');
const statEl = document.getElementById('stat');
const camPos = new pc.Vec3(-5.7, 3, 12.3); // 開始位置の後方（南側）

// ---- バイク⇔GT-R乗り換え ----
// pos/heading/speed は「今乗っている車両」の状態。降りた車両は駐車位置に残る。
const carPhys = createCarPhysics(carId); // 選択車種の実データ物理
applyCarSpec = (id) => {
  const base = { ...CAR, ...deriveCarParams(id) };
  carPhys.setSpec(tuneCarParams(base, gameState?.customOfModel(id)));
};
const ride = createRideSwitch(
  { x: pos.x, z: pos.z, y: pos.y, heading },
  { x: GTR_PARK.x, z: GTR_PARK.z, y: 0, heading: GTR_PARK.headingDeg });
const inCar = () => ride.state.mode === 'car';
function snapCameraBehind(dist, height) {
  const rad = heading * pc.math.DEG_TO_RAD;
  camPos.set(pos.x + Math.sin(rad) * dist, pos.y + height, pos.z + Math.cos(rad) * dist);
  orbit.reset();
}
function parkBikeVisual() { // 倒れない駐車姿勢（リーン・操舵・沈み込みを戻す）
  bikeModel.setSteer(0);
  bikeModel.setSuspension(0.025, 0.025);
  body.setLocalEulerAngles(0, 0, 0);
  body.setLocalPosition(0, 0, 0);
}
function boardCar() {
  if (!world || gtr.variant === 'off' || inCar()) return false;
  if (!gateVehicle(carId)) return false; // Phase 3: 未所有車は乗車不可
  const carPose = ride.board({ x: pos.x, z: pos.z, y: pos.y, heading });
  if (!carPose) return false;
  parkBikeVisual();
  heading = carPose.heading;
  pos.set(carPose.x, world.heightAt(carPose.x, carPose.z, carPose.y), carPose.z);
  carPhys.reset(pos.x, pos.z, pos.y, heading);
  gtr.setPose({ x: pos.x, z: pos.z, y: pos.y, headingDeg: heading, steerDeg: 0 },
    (x, z, refY) => world.heightAt(x, z, refY));
  speed = 0;
  walkMode = false; person.setMode('hidden');
  refreshExhaust(); // Phase 4: 車のマフラー音へ
  snapCameraBehind(9.8, 2.9);
  updateRideButton(true);
  return true;
}
function alightCar() {
  if (!world || !inCar()) return false;
  const bikePose = ride.alight(
    { x: pos.x, z: pos.z, y: pos.y, heading }, carPhys.state.speed);
  if (!bikePose) return false; // 走行中は降りられない
  gtr.setPose({ x: pos.x, z: pos.z, y: pos.y, headingDeg: heading, steerDeg: carPhys.state.steerDeg },
    (x, z, refY) => world.heightAt(x, z, refY));
  heading = bikePose.heading;
  pos.set(bikePose.x, world.heightAt(bikePose.x, bikePose.z, bikePose.y), bikePose.z);
  if (phys.reset) phys.reset(pos.x, pos.z, pos.y, heading); else phys.impact(0);
  bike.setPosition(pos);
  bike.setEulerAngles(0, heading, 0);
  parkBikeVisual();
  speed = 0;
  person.setMode('ride');
  refreshExhaust(); // Phase 4: バイクのマフラー音へ
  snapCameraBehind(5.76, 1.935);
  updateRideButton(true);
  return true;
}
// どこでも呼び出し (garage1): 選択車/バイクを現在地近くの道路へ出す。
// 駐車場固定にしないための併用方式 (透摩指摘「その方式やとどこでも出せへんやん？」)
function summonCar() {
  if (!world || inCar()) return false;
  if (!gateVehicle(carId)) return false; // Phase 3: 未所有車は呼び出し不可
  const pose = summonPose(pos, heading, world.nearestRoad(pos.x, pos.z, heading));
  const rad = pose.heading * pc.math.DEG_TO_RAD;
  pose.x += Math.sin(rad) * 4.5; pose.z += Math.cos(rad) * 4.5; // 自分の後方へ
  pose.y = world.heightAt(pose.x, pose.z, pose.y);
  ride.state.carPark = { x: pose.x, z: pose.z, y: pose.y, heading: pose.heading };
  gtr.entity.enabled = true;
  gtr.setPose({ x: pose.x, z: pose.z, y: pose.y, headingDeg: pose.heading, steerDeg: 0, spinDeg: 0 },
    (x, z, refY) => world.heightAt(x, z, refY), true);
  updateRideButton(true);
  return true;
}
function summonBike() {
  if (!world || (!walkMode && !inCar())) return false; // 乗車中は不要
  if (!gateVehicle(bikeId)) return false; // Phase 3: 未所有バイクは呼び出し不可
  if (inCar() && Math.abs(carPhys.state.speed) > CAR.alightMaxSpeed) return false;
  const pose = summonPose(pos, heading, world.nearestRoad(pos.x, pos.z, heading));
  const rad = heading * pc.math.DEG_TO_RAD;
  pose.x += Math.cos(rad) * 2.5; pose.z += -Math.sin(rad) * 2.5; // 左脇へ
  pose.y = world.heightAt(pose.x, pose.z, pose.y);
  parkedBike = { x: pose.x, z: pose.z, y: pose.y, heading: pose.heading };
  ride.state.bikePark = { ...parkedBike };
  bike.setPosition(pose.x, pose.y, pose.z);
  bike.setEulerAngles(0, pose.heading, 0);
  parkBikeVisual();
  updateRideButton(true);
  return true;
}
// 駐車場の区画から引き出す (GTA風)。車はそのまま乗車、バイクは跨る
function boardFromGarage(bay) {
  if (!world || !bay || inCar()) return false;
  if (!gateVehicle(bay.id)) return false; // Phase 3: 未所有は引き出し不可
  if (bay.kind === 'car') {
    if (!walkMode && Math.abs(speed) >= 0.5) return false;
    switchCar(bay.id);
    const y = world.heightAt(bay.x, bay.z);
    ride.state.carPark = { x: bay.x, z: bay.z, y, heading: bay.headingDeg };
    gtr.entity.enabled = true;
    gtr.setPose({ x: bay.x, z: bay.z, y, headingDeg: bay.headingDeg, steerDeg: 0, spinDeg: 0 },
      (x, z, refY) => world.heightAt(x, z, refY), true);
    const ok = boardCar();
    if (ok) {
      if (bay.uid) gameState?.setCurrentVehicle(bay.uid);
      refreshGarageOccupants();
      refreshVehicleUI();
    }
    return ok;
  }
  if (!walkMode && Math.abs(speed) >= 0.5) return false;
  switchBike(bay.id);
  walkMode = false; walkSpeed = 0; speed = 0;
  heading = bay.headingDeg;
  pos.set(bay.x, world.heightAt(bay.x, bay.z), bay.z);
  parkedBike = null;
  ride.state.bikePark = { x: pos.x, z: pos.z, y: pos.y, heading };
  if (phys.reset) phys.reset(pos.x, pos.z, pos.y, heading);
  bike.setPosition(pos);
  bike.setEulerAngles(0, heading, 0);
  parkBikeVisual();
  person.setMode('ride');
  snapCameraBehind(5.76, 1.935);
  if (bay.uid) gameState?.setCurrentVehicle(bay.uid);
  refreshGarageOccupants();
  refreshVehicleUI();
  updateRideButton(true);
  return true;
}
const garageBayNear = () => nearestBay(pos.x, pos.z, 7.5, currentGarageBays);
// 選択中車両の区画からも引き出せる (その車両がここへ出てくる)
// 駐車場へワープ (駅ワープと同じく区画を読み込んでから着地)
async function warpToGarage() {
  if (warping) return;
  warping = true;
  try {
    if (centerTile.cx !== 0 || centerTile.cz !== 0) {
      if (!city.ready()) await city.init();
      loadingTile = { cx: 0, cz: 0 };
      const loaded = await loadTilesAndLand(0, 0,
        coreTiles ? Promise.resolve(coreTiles) : city.getWindow(0, 0));
      centerTile = { cx: 0, cz: 0 };
      buildWindow(loaded.tiles, centerTile, loaded.land, loaded.tunnels, loaded.crossings);
      loadingTile = null;
      garage.reground((x, z) => world.heightAt(x, z));
    }
    const e = GARAGE_LOT.entrance;
    heading = e.headingDeg;
    pos.set(e.x, world.heightAt(e.x, e.z), e.z);
    speed = 0; walkSpeed = 0;
    if (inCar()) {
      carPhys.reset(pos.x, pos.z, pos.y, heading);
      gtr.setPose({ x: pos.x, z: pos.z, y: pos.y, headingDeg: heading, steerDeg: 0 },
        (x, z, refY) => world.heightAt(x, z, refY), true);
    } else if (walkMode) {
      person.updateWalk(pos.x, pos.y, pos.z, heading, 0);
    } else {
      if (phys.reset) phys.reset(pos.x, pos.z, pos.y, heading);
      bike.setPosition(pos);
      bike.setEulerAngles(0, heading, 0);
    }
    snapCameraBehind(inCar() ? 9.8 : 5.76, inCar() ? 2.9 : 1.935);
    placeEl.textContent = '車両駐車場';
    updateRideButton(true);
  } catch (err) {
    window.__showError?.(`駐車場ワープ失敗: ${err.message}`);
  } finally {
    loadingTile = null;
    warping = false;
  }
}
// 乗り換えボタン（下中央・速度表示の上。近づいた時とGT-R運転中だけ出す）
const rideBtn = document.createElement('button');
rideBtn.id = 'rideBtn';
rideBtn.style.cssText = 'position:fixed;z-index:16;right:calc(env(safe-area-inset-right) + 16px);'
  + 'bottom:calc(env(safe-area-inset-bottom) + 108px);min-height:40px;padding:8px 18px;border:0;'
  + 'border-radius:999px;background:#b3001bcc;color:#fff;font-size:14px;font-weight:700;'
  + 'touch-action:manipulation;display:none;box-shadow:0 2px 10px #0008';
document.body.appendChild(rideBtn);
let rideBtnShown = '';
function updateRideButton(force = false) {
  let label = '';
  if (world) {
    const bay = garageBayNear();
    if (walkMode) {
      if (bay) label = `${bay.label || garageLabels[bay.id]}を引き出す`;
      else if (parkedBike && Math.hypot(pos.x - parkedBike.x, pos.z - parkedBike.z) < 3.2) label = 'バイクに乗る';
      else if (gtr.variant !== 'off' && ride.nearCar(pos.x, pos.z)) label = `${carLabel(carId)}に乗る`;
    } else if (inCar()) label = Math.abs(carPhys.state.speed) <= CAR.alightMaxSpeed ? '降りる' : '降りる（停車して）';
    else if (bay && Math.abs(speed) < 0.5) label = `${bay.label || garageLabels[bay.id]}を引き出す`;
    else if (gtr.variant !== 'off' && ride.nearCar(pos.x, pos.z)) label = `${carLabel(carId)}に乗る`;
    else if (Math.abs(speed) < 0.5) label = '降りる';
  }
  if (!force && label === rideBtnShown) return;
  rideBtnShown = label;
  rideBtn.textContent = label;
  rideBtn.style.display = label ? 'block' : 'none';
  rideBtn.style.opacity = label === '降りる（停車して）' ? '0.55' : '1';
}
function dismountBike() { // バイクから降りて徒歩へ（停車時のみ）
  if (walkMode || inCar() || Math.abs(speed) >= 0.5) return false;
  parkedBike = { x: pos.x, z: pos.z, y: pos.y, heading };
  parkBikeVisual();
  walkMode = true; walkSpeed = 0; speed = 0;
  person.setMode('walk');
  const rad = heading * pc.math.DEG_TO_RAD;
  pos.x += Math.cos(rad) * 0.9; pos.z += -Math.sin(rad) * 0.9; // バイク左脇に立つ
  pos.y = world.heightAt(pos.x, pos.z, pos.y);
  person.updateWalk(pos.x, pos.y, pos.z, heading, 0);
  updateRideButton(true);
  return true;
}
function mountBike() { // 駐車中のバイクへ戻る
  if (!walkMode || !parkedBike) return false;
  if (!gateVehicle(bikeId)) return false; // Phase 3: 未所有バイクは乗車不可
  if (Math.hypot(pos.x - parkedBike.x, pos.z - parkedBike.z) >= 3.2) return false;
  walkMode = false; walkSpeed = 0; speed = 0;
  heading = parkedBike.heading;
  pos.set(parkedBike.x, parkedBike.y, parkedBike.z);
  if (phys.reset) phys.reset(pos.x, pos.z, pos.y, heading);
  bike.setPosition(pos); bike.setEulerAngles(0, heading, 0);
  person.setMode('ride');
  snapCameraBehind(5.76, 1.935);
  updateRideButton(true);
  return true;
}
rideBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (!inCar() && boardFromGarage(garageBayNear())) return;
  if (walkMode) { if (!mountBike()) boardCar(); }
  else if (inCar()) alightCar();
  else if (gtr.variant !== 'off' && ride.nearCar(pos.x, pos.z)) boardCar();
  else dismountBike();
});
window.addEventListener('keydown', (e) => {
  if (e.code !== 'KeyE' && e.code !== 'KeyF') return;
  if (!inCar() && boardFromGarage(garageBayNear())) return;
  if (walkMode) { if (!mountBike()) boardCar(); }
  else if (inCar()) alightCar();
  else if (ride.nearCar(pos.x, pos.z)) boardCar();
  else dismountBike();
});
window.__ride = { ride, carPhys, boardCar, alightCar, get mode() { return ride.state.mode; } };

// Phase 3: 開始状態の是正。初期所有はGT-Rのみのため、未所有バイクに
// 乗った状態で始まらないよう徒歩へ移し、所有車を近くへ呼び出す。
// 選択中の車/バイクが未所有なら所有車両へ選択を移す (無ければ隠す)。
// セーブ読込時とワールド読込時の両方から呼んでよい (冪等)。
let pendingOwnedSummon = false;
function applyOwnershipStart() {
  if (!gameState || devUnlock) return; // 開発モード中は未所有でも是正しない
  try {
    const ownedCar = firstOwnedModel(gameState.player, 'CAR');
    const ownedBike = firstOwnedModel(gameState.player, 'MOTORCYCLE');
    if (ownedCar && !gameState.isOwned(carId)) switchCar(ownedCar);
    if (!ownedCar && !inCar()) gtr.entity.enabled = false;
    if (ownedBike && !gameState.isOwned(bikeId)) {
      bike.enabled = true;
      switchBike(ownedBike);
    }
    if (!gameState.isOwned(bikeId) && !inCar()) {
      if (!walkMode) {
        walkMode = true; walkSpeed = 0; speed = 0; parkedBike = null;
        person.setMode('walk');
        person.updateWalk(pos.x, pos.y, pos.z, heading, 0);
        showToast(`${accessDeniedMessage(bikeId)}。所有車両を呼び出します`);
      }
      bike.enabled = false;
      if (ownedCar) {
        if (world) summonCar(); else pendingOwnedSummon = true;
      }
    }
    updateRideButton(true);
  } catch { /* 読込順序で未初期化でもゲーティング自体は効く */ }
}

// 近くの道へ戻る（草地・建物の裏等で詰まった時の復帰。速度0・道の向きに合わせる）
function returnToRoad() {
  if (!world) return;
  const r = world.nearestRoad(pos.x, pos.z, heading);
  if (!r) return;
  pos.set(r.x, r.y, r.z);
  heading = r.headingDeg;
  if (inCar()) {
    carPhys.reset(pos.x, pos.z, pos.y, heading);
    gtr.setPose({ x: pos.x, z: pos.z, y: pos.y, headingDeg: heading, steerDeg: 0 },
      (x, z, refY) => world.heightAt(x, z, refY));
  } else if (phys.reset) phys.reset(pos.x, pos.z, pos.y, heading); else phys.impact(0);
  orbit.reset();
  speed = 0;
  const rad = heading * pc.math.DEG_TO_RAD;
  const back = inCar() ? 9.8 : 5.76;
  camPos.set(pos.x + Math.sin(rad) * back, pos.y + (inCar() ? 2.9 : 1.935), pos.z + Math.cos(rad) * back); // カメラも後ろへ瞬間移動
}
document.getElementById('returnRoad').addEventListener('pointerdown', (e) => { e.preventDefault(); returnToRoad(); });
document.getElementById('garageWarp')?.addEventListener('pointerdown', (e) => { e.preventDefault(); warpToGarage(); });
document.getElementById('summonVehicle')?.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (inCar()) summonBike(); else summonCar(); // どこでも呼び出し
});
window.addEventListener('keydown', (e) => { if (e.code === 'KeyR') returnToRoad(); });

// 現在地名（OSM Nominatim逆ジオ。120m以上動いた時だけ・5秒に1回まで問い合わせ）
const placeEl = document.getElementById('place');
const placeLookup = createPlaceLookup();
let placeTimer = 1; // 起動直後に1回取得する
let ambTimer = 1; // 環境音の条件更新タイマー（起動直後に1回）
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
  stationPanel.style.display = 'none';
  placeEl.textContent = `${st.name}へ移動中…`;
  try {
    if (!city.ready()) await city.init();
    const cx = Math.round(st.x / CHUNK), cz = Math.round(st.z / CHUNK);
    if (!city.has(cx, cz)) throw new Error(`${st.name}はマップ範囲外です`);
    loadingTile = { cx, cz }; // 読み込み中の区画切替と競合させない
    const { tiles, land, tunnels, crossings } = await loadTilesAndLand(cx, cz,
      (cx === 0 && cz === 0 && coreTiles) ? Promise.resolve(coreTiles) : city.getWindow(cx, cz));
    centerTile = { cx, cz };
    buildWindow(tiles, centerTile, land, tunnels, crossings);
    const r = world.nearestRoad(st.x, st.z, heading);
    if (r) { pos.set(r.x, r.y, r.z); heading = r.headingDeg; }
    else pos.set(st.x, world.heightAt(st.x, st.z), st.z);
    if (inCar()) {
      carPhys.reset(pos.x, pos.z, pos.y, heading);
      gtr.setPose({ x: pos.x, z: pos.z, y: pos.y, headingDeg: heading, steerDeg: 0 },
        (x, z, refY) => world.heightAt(x, z, refY));
    } else if (phys.reset) phys.reset(pos.x, pos.z, pos.y, heading); else phys.impact(0);
  orbit.reset();
    speed = 0;
    const rad = heading * pc.math.DEG_TO_RAD;
    const back = inCar() ? 9.8 : 5.76;
    camPos.set(pos.x + Math.sin(rad) * back, pos.y + (inCar() ? 2.9 : 1.935), pos.z + Math.cos(rad) * back);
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
document.getElementById('stationWarp').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  renderStationList();
  stationPanel.style.display = stationPanel.style.display === 'block' ? 'none' : 'block';
});

// ---- 目的地（全体マップで設定、localStorage保存、到着で解除） ----
let destination = null;
try {
  const saved = JSON.parse(localStorage.getItem('kr-destination') || 'null');
  if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.z)) destination = saved;
} catch { /* 壊れた保存は無視 */ }
const destHud = document.getElementById('destHud');
function setDestination(dest) {
  destination = dest;
  try {
    if (dest) localStorage.setItem('kr-destination', JSON.stringify(dest));
    else localStorage.removeItem('kr-destination');
  } catch { /* 保存できなくても設定は効く */ }
  minimap.setDestination(dest);
  bigmap?.setDestination(dest);
  destHud.style.display = dest ? 'block' : 'none';
}
bigmap = createBigMap({
  fetchTile: (cx, cz) => (city.ready() ? city.getTile(cx, cz) : Promise.resolve(null)),
  stations: STATIONS,
  onSetDestination: setDestination,
  onClose: () => {},
  getSpots: () => gameState?.spotMarkers() || [], // Phase 6
});
if (destination) setDestination(destination);

// ---- Phase 5 プレイヤー行動 ----
// 近くの実在施設HUD (施設データは既存 facilityLoader のもの)
const facilityHud = document.createElement('div');
facilityHud.id = 'facilityHud';
facilityHud.style.cssText = 'position:fixed;z-index:14;'
  + 'top:calc(env(safe-area-inset-top) + 214px);'
  + 'left:calc(env(safe-area-inset-left) + 12px);max-width:44vw;'
  + 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'
  + 'background:#0007;color:#fff;font-size:11px;padding:3px 9px;'
  + 'border-radius:999px;pointer-events:none;display:none;opacity:.9';
document.body.appendChild(facilityHud);
function updateFacilityHud() {
  const text = nearestFacilityText(lastFacilityData, pos.x, pos.z, heading);
  facilityHud.textContent = text;
  facilityHud.style.display = text ? 'block' : 'none';
}
// 周辺・目的地パネル: 施設/駅/駐車場/駐車中車両を目的地にできる。
// 目的地は既存の全体マップ・目的地HUDと統合する。
const actionPanel = createActionPanel({
  getView() {
    const parked = [];
    if (!inCar() && gtr.entity.enabled) {
      const c = ride.state.carPark;
      parked.push({ kind: 'car', label: carLabel(carId), x: c.x, z: c.z,
        dist: Math.hypot(c.x - pos.x, c.z - pos.z),
        bearing: bearingLabel(c.x - pos.x, c.z - pos.z, heading) });
    }
    if (walkMode && parkedBike) {
      parked.push({ kind: 'bike',
        label: BIKE_OPTIONS.find((o) => o.id === bikeId)?.label || 'バイク',
        x: parkedBike.x, z: parkedBike.z,
        dist: Math.hypot(parkedBike.x - pos.x, parkedBike.z - pos.z),
        bearing: bearingLabel(parkedBike.x - pos.x, parkedBike.z - pos.z, heading) });
    }
    return {
      modeLabel: walkMode ? '徒歩' : inCar() ? `${carLabel(carId)}運転中` : 'バイク運転中',
      parked,
      facilities: nearestFacilities(lastFacilityData, pos.x, pos.z,
        { maxDist: 400, limit: 12, headingDeg: heading }),
      stations: STATIONS.map((st) => ({ ...st,
        dist: Math.hypot(st.x - pos.x, st.z - pos.z) }))
        .sort((a, b) => a.dist - b.dist),
      destination: destination ? { ...destination,
        dist: Math.hypot(destination.x - pos.x, destination.z - pos.z) } : null,
    };
  },
  onFacilityDestination: (f) => setDestination({ x: f.x, z: f.z, label: f.name }),
  onStationDestination: (st) => setDestination({ x: st.x, z: st.z, label: st.name }),
  onGarageDestination: () => setDestination({
    x: GARAGE_LOT.entrance.x, z: GARAGE_LOT.entrance.z, label: '車両駐車場' }),
  onParkedDestination: (p) => setDestination({ x: p.x, z: p.z, label: p.label }),
  onClearDestination: () => setDestination(null),
  onWarpGarage: () => warpToGarage(),
  onOpenGarage: () => garageUI.open(),
  onOpenCatalog: () => vehicleCatalog.open(),
  onOpenMap: () => bigmap?.open(pos, heading, destination),
  onSummonCar: () => summonCar(),
  onSummonBike: () => summonBike(),
});
document.getElementById('actionBtn')?.addEventListener('pointerdown', (e) => {
  e.preventDefault(); actionPanel.open();
});
// ---- Phase 6 京都探索 ----
// 実在スポットへ近づくと発見を記録して通知する。判定は0.5秒間引き
// (placeTimer と同じ周期) で、スポット一覧UI・全体/ミニマップ表示と
// セーブ連携を持つ。未発見は既定でヒントのみ (名前を伏せる)。
const explorePanel = createExplorePanel({
  getView: () => gameState ? { ...gameState.explorationView(pos.x, pos.z),
    economy: gameState.economyView(pos.x, pos.z) } : null,
  extraTabs: [
    { id: 'economy', label: '巡り・チャレンジ',
      render: (body, view, refresh) => renderEconomyTab(body, view, refresh, {
        onStartChallenge: (id) => startChallenge(id),
        onCancelChallenge: () => { gameState?.cancelChallenge();
          updateChallengeHud(); showToast('チャレンジを中止しました'); },
        onDestination: (s) => { setDestination({ x: s.x, z: s.z, label: s.name });
          explorePanel.close(); },
      }) },
    { id: 'history', label: '取引履歴',
      render: (body, view) => renderHistoryTab(body, view) },
  ],
  onDestination: (s) => setDestination({ x: s.x, z: s.z,
    label: s.discovered ? s.name : '未発見スポット' }),
  onToggleFavorite: (id) => gameState?.toggleSpotFavorite(id),
  onHintMode: (mode) => { gameState?.setHintMode(mode); minimap.refreshSpots(); },
});
document.getElementById('exploreBtn')?.addEventListener('pointerdown', (e) => {
  e.preventDefault(); checkDiscovery(); explorePanel.open();
});
function checkDiscovery() {
  if (!gameState) return;
  const { found, rewards } = gameState.checkDiscovery(pos.x, pos.z);
  if (!found.length && rewards.total <= 0) return;
  const view = gameState.explorationView(pos.x, pos.z);
  const parts = [];
  if (found.length)
    parts.push(`★ 発見: ${found.map((s) => s.name).join('・')}`
      + `（探索率 ${Math.round(view.rate * 100)}% ${view.found}/${view.total}）`);
  for (const { tour, amount } of rewards.tours)
    parts.push(`巡り制覇: ${tour.name} +${formatMoney(amount)}`);
  if (rewards.total > 0 && !rewards.tours.length)
    parts.push(`報酬 +${formatMoney(rewards.total)}`);
  else if (rewards.total > 0)
    parts.push(`報酬合計 +${formatMoney(rewards.total)}`);
  showToast(parts.join('　'));
  minimap.refreshSpots();
  refreshPlayerUI();
  gameState.saveNow();
}
// ---- Phase 7 チャレンジ計測 ----
// 開始スポット半径内で開始し、到着スポット半径内でゴール。
// 判定は発見と同じ0.5秒間引き。ワープ (瞬間移動) で中止になる。
const challengeHud = document.createElement('div');
challengeHud.id = 'challengeHud';
challengeHud.style.cssText = 'position:fixed;z-index:15;'
  + 'top:calc(env(safe-area-inset-top) + 64px);left:50%;'
  + 'transform:translateX(-50%);background:rgba(160,20,40,.88);color:#fff;'
  + 'font-size:14px;font-weight:700;padding:7px 16px;border-radius:999px;'
  + 'pointer-events:none;display:none;white-space:nowrap';
document.body.appendChild(challengeHud);
function updateChallengeHud() {
  const eco = gameState?.economyView(pos.x, pos.z);
  const active = eco?.activeChallenge;
  challengeHud.style.display = active ? 'block' : 'none';
  if (active)
    challengeHud.textContent = `⏱ ${active.name} ${formatTime(active.elapsedSec)}`
      + `（ゴールまで直線${active.goalDist >= 1000
        ? `${(active.goalDist / 1000).toFixed(1)}km`
        : `${Math.round(active.goalDist)}m`}）`;
}
function startChallenge(id) {
  if (!gameState) return;
  const r = gameState.startChallenge(id, pos.x, pos.z);
  if (!r.ok) { showToast('開始スポットの近くで開始してください'); return; }
  const c = gameState.economyView(pos.x, pos.z).challenges
    .find((x) => x.id === id);
  setDestination({ x: c.to.x, z: c.to.z, label: c.to.name });
  explorePanel.close();
  updateChallengeHud();
  showToast(`チャレンジ開始: ${c.name}（金 ${formatTime(c.targets.gold)}）`);
}
function updateChallenge() {
  if (!gameState?.activeChallengeRun) return;
  const r = gameState.updateChallenge(pos.x, pos.z);
  updateChallengeHud();
  if (!r || r.state === 'running') return;
  if (r.state === 'cancelled') {
    showToast(r.reason === 'teleport'
      ? 'ワープしたためチャレンジを中止しました'
      : 'チャレンジを中止しました');
    return;
  }
  const res = r.result;
  if (res?.ok) {
    showToast(`ゴール! ${r.challenge.name} ${formatTime(r.timeSec)}`
      + (res.medal ? `（${MEDAL_LABELS[res.medal]}）` : '')
      + (res.isBest ? ' 自己ベスト更新' : '')
      + (res.amount > 0 ? ` 報酬 +${formatMoney(res.amount)}` : ''));
    refreshPlayerUI();
    gameState.saveNow();
  }
}
// ---- 濡れ路面 ----
let wetness = weatherPreset === 'rain' ? 0.6 : 0, wetApplied = -1;
let snowCover = weatherPreset === 'snow' ? 0.55 : 0, snowApplied = -1;
const wetBase = { road: [1, 1, 1], roadLight: [0.62, 0.61, 0.58], roadDirt: [0.45, 0.38, 0.27], terrain: [1, 1, 1] };
function applyWetness() { // 雨濡れ+積雪を合成（乾・雪なしは従来と完全一致）
  if (Math.abs(wetness - wetApplied) < 0.01 && Math.abs(snowCover - snowApplied) < 0.01) return;
  wetApplied = wetness; snowApplied = snowCover;
  const daylight = Math.min(1, (twCur?.sunIntensity ?? 1) / 1.2);
  for (const kind of ['road', 'roadLight', 'roadDirt', 'terrain']) {
    const wet = kind === 'terrain' ? null : wetMaterialParams(kind, wetness);
    const p = snowMaterialParams(kind, snowCover, wet, wetBase[kind]);
    const m = MATS[kind];
    m.gloss = p.gloss; m.metalness = p.metalness;
    m.diffuse.set(p.diffuse[0], p.diffuse[1], p.diffuse[2]);
    // 雪の透け感（簡易SSS）: 昼だけわずかに青白く
    const e = p.emissiveScale * daylight;
    m.emissive.set(e * 0.85, e * 0.92, e);
    m.bumpMapFactor = p.bumpFactor;
    m.update();
  }
}
applyWetness();

app.on('update', (dt) => {
  syncWalkControls();
  const rawDt = dt;
  dt = Math.min(dt, 0.05);
  if (!world) return;
  if (pendingOwnedSummon) { pendingOwnedSummon = false; summonCar(); }
  if (npcSystem.panelOpen) { // NPC会話中は走行入力停止
    applyTimeWeather(rawDt);
    return;
  }
  if (actionPanel.isOpen) { // 周辺・目的地パネル表示中は走行入力停止
    applyTimeWeather(rawDt);
    return;
  }
  if (explorePanel.isOpen) { // 探索パネル表示中は走行入力停止
    applyTimeWeather(rawDt);
    return;
  }
  if (bigmap?.isOpen()) { // マップ表示中は走行入力停止
    applyTimeWeather(rawDt);
    return;
  }
  if (garageUI.isOpen) { // マイガレージ表示中は走行入力停止
    applyTimeWeather(rawDt);
    return;
  }
  if (vehicleCatalog.isOpen) { // カタログ表示中は走行入力停止、プレビューだけ描く
    applyTimeWeather(rawDt);
    sun.intensity = 1.25;
    app.scene.ambientLight.set(0.45, 0.48, 0.55);
    app.scene.fog.start = 500; app.scene.fog.end = 6500;
    vehicleCatalog.update();
    return;
  }
  wetness = updateWetness(wetness, weatherPreset, rawDt);
  snowCover = updateSnowCover(snowCover, weatherPreset, rawDt);
  applyWetness();
  perf.add(mode, rawDt);
  const k = app.keyboard;
  const gas = input.gas || k.isPressed(pc.KEY_W) || k.isPressed(pc.KEY_UP);
  const brake = input.brake || k.isPressed(pc.KEY_S) || k.isPressed(pc.KEY_DOWN);
  const steer = (input.left || k.isPressed(pc.KEY_A) || k.isPressed(pc.KEY_LEFT) ? 1 : 0)
              - (input.right || k.isPressed(pc.KEY_D) || k.isPressed(pc.KEY_RIGHT) ? 1 : 0);

  // pitchDeg必須: 徒歩分岐はprを上書きしないため、無いとwantPitchが
  // undefined→pitchDegがNaN→camera.lookAtがNaN回転になり空だけ描かれる
  // (pitchfix1。初期所有GT-Rのみで徒歩開始する新規プレイヤーで発生)
  let pr = { leanDeg: 0, driftDeg: 0, wheelieDeg: 0, pitchDeg: 0, suspFront: 0.025, suspRear: 0.025, slip: 0 };
  gasNow = gas && !inCar() && !walkMode; // 排気演出はバイクのみ
  if (walkMode) {
    // 徒歩レバー: 倒した方向へ向き直り、倒し量で歩く→走る→全力疾走。
    // キーボード(WASD/矢印)はレバー代わりの方向入力として残す。
    let stickMag = walkStick.mag, stickAngle = walkStick.angleDeg;
    if (stickMag <= 0) {
      const kx = (input.right || k.isPressed(pc.KEY_D) || k.isPressed(pc.KEY_RIGHT) ? 1 : 0)
        - (input.left || k.isPressed(pc.KEY_A) || k.isPressed(pc.KEY_LEFT) ? 1 : 0);
      const ky = (brake ? 1 : 0) - (gas ? 1 : 0);
      if (kx || ky) {
        stickMag = 0.85;
        stickAngle = Math.atan2(kx, -ky) * 180 / Math.PI;
      }
    }
    if (stickMag > 0) {
      // 画面上=カメラの向き。右倒しは右へ（headingは左回り+のため符号反転）
      const targetHeading = lastCamHeading + orbit.state.yaw - stickAngle;
      heading = turnTowardDeg(heading, targetHeading, (walkSpeed > 4.6 ? 300 : 460) * dt);
    }
    walkSpeed = stepStickSpeed(walkSpeed, walkSpeedForStick(stickMag), dt);
    const radW = heading * pc.math.DEG_TO_RAD;
    const nx = pos.x - Math.sin(radW) * walkSpeed * dt;
    const nz = pos.z - Math.cos(radW) * walkSpeed * dt;
    const res = world.resolveMove(pos.x, pos.z, nx, nz, pos.y, 0.35);
    pos.set(res.x, world.heightAt(res.x, res.z, pos.y), res.z);
    speed = walkSpeed;
    person.updateWalk(pos.x, pos.y, pos.z, heading, walkSpeed);
  } else if (inCar()) {
    // GT-R運転: 車物理 -> 車体3円（前・中央・後、半径0.95m）で統一衝突を解決
    const prevX = pos.x, prevZ = pos.z, prevHeading = heading;
    pr = { ...pr, ...carPhys.update(dt, { gas, brake, steer }, {
      ground: (x, z, refY) => world.surfaceAt(x, z, refY),
      frictionScale: wetFrictionScale(carPhys.state.surface, wetness) * snowFrictionScale(snowCover),
    }) };
    speed = carPhys.state.speed;
    heading = carPhys.state.heading;
    pos.set(carPhys.state.x, carPhys.state.y, carPhys.state.z);
    const circleAt = (cx, cz, hDeg, along) => {
      const r = hDeg * pc.math.DEG_TO_RAD;
      return [cx - Math.sin(r) * along, cz - Math.cos(r) * along];
    };
    for (let iter = 0; iter < 2; iter++) {
      let corrected = false;
      for (const along of CAR.circleOffsets) {
        const [pcx, pcz] = circleAt(prevX, prevZ, prevHeading, along);
        const [ncx, ncz] = circleAt(pos.x, pos.z, heading, along);
        const res = world.resolveMove(pcx, pcz, ncx, ncz, carPhys.state.y, CAR.halfWidth);
        if (!res.hit) continue;
        pos.x += res.x - ncx;
        pos.z += res.z - ncz;
        corrected = true;
        const radC = heading * pc.math.DEG_TO_RAD;
        const vn = -Math.sin(radC) * res.nx - Math.cos(radC) * res.nz;
        if (speed * vn < 0) {
          carPhys.impact(Math.abs(vn) > 0.7 ? 0.12 : Math.max(0.25, 1 - Math.abs(vn) * 0.7));
          speed = carPhys.state.speed;
        }
        lastHitKind = res.kind; hitTimer = 0.6;
      }
      if (!corrected) break;
    }
    carPhys.syncPosition(pos.x, pos.z, world.heightAt(pos.x, pos.z, carPhys.state.y));
    pos.y = carPhys.state.y;
    if (hitTimer > 0) { hitTimer -= rawDt; if (hitTimer <= 0) lastHitKind = null; }
  } else if (LEGACY_PHYS) {
    const rad0 = heading * pc.math.DEG_TO_RAD;
    const fx0 = -Math.sin(rad0), fz0 = -Math.cos(rad0);
    const yAhead0 = world.heightAt(pos.x + fx0 * 0.72, pos.z + fz0 * 0.72, pos.y);
    const yBehind0 = world.heightAt(pos.x - fx0 * 0.72, pos.z - fz0 * 0.72, pos.y);
    const grade = (yAhead0 - yBehind0) / 1.44;
    const rough = Math.abs(yAhead0 - 2 * pos.y + yBehind0);
    const onRoad = !!world.roadAt(pos.x, pos.z, pos.y);
    pr = phys.update(dt, { gas, brake, steer }, { onRoad, grade, rough });
    speed = phys.state.speed;
    heading += pr.yawRateDeg * dt;
    const radL = heading * pc.math.DEG_TO_RAD;
    const fwdL = new pc.Vec3(-Math.sin(radL), 0, -Math.cos(radL));
    const res = world.resolveMove(pos.x, pos.z, pos.x + fwdL.x * speed * dt, pos.z + fwdL.z * speed * dt, pos.y, BIKE_RADIUS);
    pos.set(res.x, res.y, res.z);
    if (res.hit) {
      const vn = fwdL.x * res.nx + fwdL.z * res.nz;
      if (speed * vn < 0) { phys.impact(Math.abs(vn) > 0.7 ? 0.15 : Math.max(0.25, 1 - Math.abs(vn) * 0.7)); speed = phys.state.speed; }
      lastHitKind = res.kind; hitTimer = 0.6;
    }
  } else {
    // 剛体物理: 位置・速度・姿勢はphysが持ち、衝突だけresolveMoveで補正する
    if (!phys.state.initialized) { phys.reset(pos.x, pos.z, pos.y, heading); phys.state.initialized = true; }
    const prevX = pos.x, prevZ = pos.z;
    pr = phys.update(dt, { gas, brake, steer }, {
      ground: (x, z, refY) => world.surfaceAt(x, z, refY),
      frictionScale: wetFrictionScale(phys.state.surface, wetness) * snowFrictionScale(snowCover),
    });
    speed = phys.state.speed;
    heading = phys.state.heading;
    pos.set(phys.state.x, phys.state.displayY, phys.state.z);
    if (pr.landing) engineAudio.playLanding(pr.landing.impactSpeed, pr.landing.surface);
    // 建物・線路・水路・橋欄干との衝突（滞空中は橋欄干の落下防止を適用しない）
    const res = world.resolveMove(prevX, prevZ, pos.x, pos.z, phys.state.y, BIKE_RADIUS);
    if (res.hit && !(pr.airborne && res.kind === 'bridge_edge')) {
      const radC = heading * pc.math.DEG_TO_RAD;
      const vn = -Math.sin(radC) * res.nx - Math.cos(radC) * res.nz;
      pos.set(res.x, pr.airborne ? pos.y : res.y, res.z);
      phys.syncPosition(res.x, res.z, pr.airborne ? undefined : res.y);
      if (speed * vn < 0) { phys.impact(Math.abs(vn) > 0.7 ? 0.15 : Math.max(0.25, 1 - Math.abs(vn) * 0.7)); speed = phys.state.speed; }
      lastHitKind = res.kind; hitTimer = 0.6;
    } else if (hitTimer > 0) {
      hitTimer -= rawDt;
      if (hitTimer <= 0) lastHitKind = null;
    }
  }
  const rad = heading * pc.math.DEG_TO_RAD;
  const fwd = new pc.Vec3(-Math.sin(rad), 0, -Math.cos(rad));
  // 道路脇（電柱・樹木・柵等）との衝突: 法線方向へ押し出す。
  // GT-Rは車体長方向3円、バイクは従来どおり中心1円
  const rsCircles = walkMode ? [] : inCar()
    ? CAR.circleOffsets.map((along) => [pos.x + fwd.x * along, pos.z + fwd.z * along, CAR.halfWidth])
    : [[pos.x, pos.z, BIKE_RADIUS]];
  for (const [ccx, ccz, cr] of rsCircles) {
    const rsHit = currentRoadside?.collide(ccx, ccz, cr);
    if (!rsHit) continue;
    pos.x += rsHit.nx * (rsHit.depth + 0.005);
    pos.z += rsHit.nz * (rsHit.depth + 0.005);
    if (!pr.airborne) pos.y = world.heightAt(pos.x, pos.z, pos.y);
    if (inCar()) carPhys.syncPosition(pos.x, pos.z, pos.y);
    else if (phys.syncPosition) phys.syncPosition(pos.x, pos.z, pr.airborne ? undefined : pos.y);
    const vn = fwd.x * rsHit.nx + fwd.z * rsHit.nz;
    if (speed * vn < 0) {
      if (inCar()) { carPhys.impact(Math.abs(vn) > 0.7 ? 0.12 : 0.4); speed = carPhys.state.speed; }
      else { phys.impact(Math.abs(vn) > 0.7 ? 0.15 : 0.4); speed = phys.state.speed; }
    }
    lastHitKind = rsHit.kind;
    hitTimer = 0.6;
  }
  if (inCar()) {
    // GT-R姿勢: 接地傾き・前輪操舵・車輪回転を連動。バイクは駐車位置に残す
    gtr.setPose({ x: pos.x, z: pos.z, y: pos.y, headingDeg: heading,
      steerDeg: carPhys.state.steerDeg, spinDeg: carPhys.state.spinDeg,
      pitchOffsetDeg: carPhys.state.pitchOffsetDeg, rollOffsetDeg: carPhys.state.rollOffsetDeg,
      heaveM: carPhys.state.heaveM },
      (x, z, refY) => world.heightAt(x, z, refY));
    pos.y = gtr.pose.y;
    carPhys.syncPosition(pos.x, pos.z, pos.y);
  }

  if (!inCar() && !walkMode) {
    bikeModel.spin(speed * dt, pr.slip); // 後輪は発進時に少し空転する
    // カウンターステア: 倒し込みで前輪が逆へ切れる。ドリフト中は進行方向へ戻す
    const steerDeg = counterSteerDeg(phys.state.steer, speed, pr.leanRateDeg) - pr.driftDeg * 0.7;
    bikeModel.setSteer(steerDeg); // 前輪・フォーク・ハンドル連動
    bikeModel.setSuspension(pr.suspFront, pr.suspRear); // 車体だけ沈む（車輪は接地したまま）
    bike.setPosition(pos);
    bike.setEulerAngles(0, heading + pr.driftDeg, 0); // リアが滑ると車体が内を向く（進行方向は不変）
  }
  fx.update(dt, speed);
  // 登りで車体が水平のままだと坂が真っ直ぐな平坦路に見えるため、
  // 前後輪位置の高さ差からピッチを付ける（ホイールベース約1.44m）
  const yAhead = world.heightAt(pos.x + fwd.x * 0.72, pos.z + fwd.z * 0.72, pos.y);
  const yBehind = world.heightAt(pos.x - fwd.x * 0.72, pos.z - fwd.z * 0.72, pos.y);
  const wantPitchRaw = inCar() ? carPhys.state.pitchDeg
    : (LEGACY_PHYS || walkMode)
      ? Math.atan2(yAhead - yBehind, 1.44) * pc.math.RAD_TO_DEG
      : pr.pitchDeg;
  // NaN防御: 一度NaNになると平滑化では戻らずカメラが死ぬため有限値へ戻す
  const wantPitch = Number.isFinite(wantPitchRaw) ? wantPitchRaw : 0;
  if (!Number.isFinite(pitchDeg)) pitchDeg = wantPitch;
  pitchDeg += (pc.math.clamp(wantPitch, -25, 25) - pitchDeg) * (1 - Math.pow(0.001, dt));
  if (!inCar() && !walkMode) body.setLocalEulerAngles(pitchDeg + pr.wheelieDeg, 0, pr.leanDeg);
  person.update(); // 乗車姿勢CCD（徒歩・非表示時は内部で何もしない） // リーン+坂+ウィリー/ストッピー
  updateGarage(rawDt);
  updateRideButton();

  const cx = Math.round(pos.x / CHUNK), cz = Math.round(pos.z / CHUNK);
  maybeRecenter(cx, cz);
  minimap.update(rawDt, pos, heading, world);
  if (destination) {
    if (hasArrived(pos, destination)) setDestination(null);
    else {
      const b = destinationBearing(pos, heading, destination);
      const arrow = Math.abs(b.bearingDeg) < 20 ? '⬆' : b.bearingDeg > 160 || b.bearingDeg < -160 ? '⬇'
        : b.bearingDeg > 0 ? '➡' : '⬅';
      destHud.textContent = `${arrow} ${destination.label || '目的地'}まで${formatDistance(b.dist)}（直線）`;
    }
  }
  placeTimer += rawDt;
  if (placeTimer > 0.5) { placeTimer = 0; updatePlace(); updateFacilityHud(); checkDiscovery(); updateChallenge(); }

  // 疾走感: 低いチェイス視点。高速ほど後方へ下がりFOVが開く（65→85度）。
  // カメラの向きは車体より遅れて追い、リーンに合わせてロールする
  const sf = speedFx.update(dt, { speed, accel: inCar() ? carPhys.state.accel : phys.state.accel,
    leanDeg: inCar() ? 0 : pr.leanDeg, heading }); // GT-Rはロールなし
  camera.camera.fov = sf.fov;
  // ビネットは変化が小さい間DOMを触らない
  if (Math.abs(sf.vignette - lastVignette) > 0.004) { lastVignette = sf.vignette; vignetteEl.style.opacity = sf.vignette.toFixed(3); }
  drawStreaks(dt, sf.streak); // 75km/h超で周辺の流れ（補助）
  motionBlur.update(sf.kmh, sf.blur); // 55km/h超で周辺ブラー有効化
  engineAudio.update(walkMode ? 0 : speed, gas && !walkMode);
  // 環境音の条件更新（0.5秒ごと。川までの距離は水路ラインから実測）
  ambTimer += rawDt;
  if (ambTimer > 0.5) {
    ambTimer = 0;
    engineAudio.setAmbient({
      hour: twTarget?.hour ?? 12,
      weather: weatherPreset,
      urban: urbanFactor(placeEl.textContent || '', world?.buildings?.length || 0),
      waterDist: world ? nearestWaterDistance(world.lines, pos.x, pos.z) : Infinity,
    });
  }
  applyTimeWeather(rawDt); // 時間帯・天候（自動は端末時計に追従）
  if (inCar()) headlight.light.intensity = 0; // バイク前照灯は駐車中消灯
  {
    const autoLevel = Math.max(twCur.headlight,
      (weatherPreset === 'rain' || weatherPreset === 'snow') ? 0.85 : 0);
    const level = lightMode === 'on' ? 1 : lightMode === 'off' ? 0
      : inCar() ? autoLevel : 0;
    gtr.setLights(level, inCar() && input.brake);
    selfLightLevel = walkMode ? 0 : inCar() ? level : autoLevel;
    // バイクも元モデルのライト面が光る（夜・雨雪で点灯、ブレーキでテール増光。
    // GT-R乗車中は駐車中として消灯）
    bikeModel.setLights(inCar() || walkMode ? 0 : autoLevel,
      !inCar() && (input.brake || app.keyboard.isPressed(pc.KEY_S) || app.keyboard.isPressed(pc.KEY_DOWN)));
  }
  updateMultiplayer(rawDt);
  { // 雪: AO接地影・カラーグレーディング（露出微調整）。タイヤ跡・雪煙は削除済み
    groundAO.update(pos.x, pos.y, pos.z, heading,
      inCar() ? 5.2 : walkMode ? 1.1 : 2.6,
      inCar() ? 2.6 : walkMode ? 1.1 : 1.5,
      0.35 + snowCover * 0.65); // 雪面では接地影を強める（AO的）
    app.scene.exposure += snowCover * 0.045; // 雪の明るさに合わせた露出
  }
  // 高速でだけ遠景が流れて消える（40km/h以下は通常）。雨雪では天候側の近さが勝つ
  app.scene.fog.end = fogEndCombined(sf.fogEnd, twCur.fogEnd);
  if (!inCar() && !walkMode) body.setLocalPosition(sf.shakeX * 0.4, sf.shakeY * 0.5, 0); // 微振動のみ（沈み込みはサスペンション）
  orbit.update(rawDt, speed, performance.now() / 1000);
  const orb = orbit.state;
  // 徒歩は専用三人称カメラ (walkfix1)。車両用チェイスカメラは注視点が
  // 約5m前方で向き追従も遅く、旋回時に人物が画面外へ出て一人称風に
  // 見えていた。徒歩は人物の胸元を注視し、向きは速く追従させる。
  if (walkMode) {
    if (walkCamHeading === null) walkCamHeading = heading;
    const dhW = ((heading - walkCamHeading + 540) % 360) - 180;
    walkCamHeading += dhW * (1 - Math.exp(-10 * dt));
    camera.camera.fov = 62;
  } else walkCamHeading = null;
  const camHeading = walkMode ? walkCamHeading : sf.camHeading;
  lastCamHeading = camHeading;
  const camRad = (camHeading + orb.yaw) * pc.math.DEG_TO_RAD;
  const camFwd = new pc.Vec3(-Math.sin(camRad), 0, -Math.cos(camRad));
  const camRight = new pc.Vec3(-camFwd.z, 0, camFwd.x);
  // GT-Rは車体が大きい分、カメラを後ろ・高くする（三人称のみ。運転席カメラなし）
  const camDist = walkMode ? orbitDistance(4.6, orb.distScale)
    : orbitDistance(sf.dist, orb.distScale) * (inCar() ? 1.45 : 1) + (inCar() ? 1.4 : 0);
  const camHeight = Math.max(0.6, (walkMode ? 2.45 : sf.height + (inCar() ? 0.95 : 0))
    + Math.sin(orb.pitch * pc.math.DEG_TO_RAD) * camDist * 0.7);
  const want = pos.clone().sub(camFwd.clone().scale(camDist * Math.cos(orb.pitch * pc.math.DEG_TO_RAD * 0.6)))
    .add(camRight.scale(orb.active || walkMode ? 0 : sf.sideOffset)) // コーナー外側へ少し膨らむ
    .add(new pc.Vec3(walkMode ? 0 : sf.shakeX, camHeight + (walkMode ? 0 : sf.shakeY), 0));
  camPos.lerp(camPos, want, 1 - Math.pow(walkMode ? 0.00005 : 0.0005, dt));
  camPos.y = Math.max(camPos.y, world.heightAt(camPos.x, camPos.z, pos.y) + 1.0);
  camera.setPosition(camPos);
  // 注視点も勾配に沿わせる（登りで路面の先が下に逃げて平らに見えるのを防ぐ）
  const lookBlend = Math.max(0, Math.cos(orb.yaw * pc.math.DEG_TO_RAD)); // 横・前視点ではバイク中心を見る
  const lookAheadEff = (walkMode ? 0.7 : sf.lookAhead) * lookBlend;
  const lookY = pos.y + Math.tan(pitchDeg * pc.math.DEG_TO_RAD) * lookAheadEff
    + (walkMode ? 1.25 : inCar() ? 1.35 : 1);
  const rollRad = (walkMode ? 0 : sf.rollDeg) * pc.math.DEG_TO_RAD;
  // upベクトルを進行方向まわりに倒してロールさせる
  const upX = -Math.cos(camRad) * Math.sin(rollRad), upZ = Math.sin(camRad) * Math.sin(rollRad);
  const lookRad = (walkMode ? camHeading : heading) * pc.math.DEG_TO_RAD;
  camera.lookAt(pos.x - Math.sin(lookRad) * lookAheadEff, lookY,
    pos.z - Math.cos(lookRad) * lookAheadEff, upX, Math.cos(rollRad), upZ);
  // 季節の舞い（桜・紅葉・枯れ葉）と水面の流れ
  heroTrees.update(rawDt, weatherPreset);
  npcSystem.update(dt, {
    x: pos.x, z: pos.z, y: pos.y, walkMode,
    hour: twTarget?.hour ?? 12, quality: mode, world,
    anchors: [
      ...nearestFacilities(lastFacilityData, pos.x, pos.z, { maxDist: 220, limit: 24 }),
      ...STATIONS.filter((st) => Math.hypot(st.x - pos.x, st.z - pos.z) < 220)
        .map((st) => ({ name: st.name, cat: 'station', kind: 'station', x: st.x, z: st.z })),
    ],
  });
  seasonParticles.update(rawDt, { kind: particleKindFor(seasonNow), cap: particleCapFor(mode),
    x: pos.x, y: pos.y, z: pos.z, camera, weather: weatherPreset });
  MATS.water.diffuseMapOffset = new pc.Vec2(0, (performance.now() / 1000 * 0.035) % 1);
  // 雨雪3D粒子: 中心は少し前方。明るさは環境光と太陽から、夜は前照灯の範囲で濃くなる
  const ambAvg = (twCur.ambient[0] + twCur.ambient[1] + twCur.ambient[2]) / 3;
  const bikeRad = heading * pc.math.DEG_TO_RAD;
  precip3d.update(rawDt, {
    kind: twTarget?.weather,
    count: twTarget?.particleCount || 0,
    center: [pos.x + camFwd.x * 7, pos.y, pos.z + camFwd.z * 7],
    brightness: Math.min(1, 0.34 + ambAvg * 1.15 + twCur.sunIntensity * 0.2),
    beam: twCur.headlight > 0.02 ? {
      origin: [pos.x, pos.y + HEADLIGHT_BEAM.heightM, pos.z],
      dir: [-Math.sin(bikeRad), -Math.tan(HEADLIGHT_BEAM.downDeg * pc.math.DEG_TO_RAD), -Math.cos(bikeRad)],
      range: 26, cosOuter: Math.cos(HEADLIGHT_BEAM.outerConeDeg * pc.math.DEG_TO_RAD),
      intensity: twCur.headlight,
    } : null,
    groundAt: (x, z) => world.heightAt(x, z, pos.y),
  });

  // phase1: 走行統計 (車・バイク運転中のみ。ワープ/呼び出しの移動は数えない)
  if (gameState && !walkMode) gameState.recordDriving({
    distanceM: Math.abs(speed) * dt, speedKmh: Math.abs(speed) * 3.6, dtSec: dt,
  });
  fpsAcc += rawDt; fpsN++; hudTimer += rawDt; if (rawDt > 0.02) slowN++;
  if (hudTimer > 0.25) {
    if (perfEl.style.display === 'block') showPerf();
    speedEl.textContent = Math.round(Math.abs(speed) * 3.6);
    document.getElementById('gear').textContent = speed < -0.3 ? 'R' : Math.abs(speed) < 0.3 ? 'N' : String(gearForKmh(Math.abs(speed) * 3.6) + 1);
    if (fpsAcc < 2) { hudTimer = 0; return; }
    const hitLabel = lastHitKind ? ` / 衝突:${HIT_LABEL[lastHitKind] || lastHitKind}` : '';
    statEl.textContent = `${loadingTile ? '区画読込中 / ' : ''}${Math.round(fpsN / fpsAcc)} FPS / 20ms超 ${Math.round(100 * slowN / fpsN)}% / 区画 ${cx},${cz} / cam ${camPos.x.toFixed(1)},${camPos.y.toFixed(1)},${camPos.z.toFixed(1)} / bike ${pos.x.toFixed(1)},${pos.z.toFixed(1)}${hitLabel}`;
    fpsAcc = 0; fpsN = 0; slowN = 0; hudTimer = 0;
  }
});

loadWorld().then(() => {
  const at = new URLSearchParams(location.search).get('at');
  if (at) { const [x, z] = at.split(',').map(Number); if (Number.isFinite(x) && Number.isFinite(z)) warpToStation({ name: 'verify', x, z }); }
});
camera.setPosition(camPos);
camera.lookAt(0, 1, 2);
app.start();
