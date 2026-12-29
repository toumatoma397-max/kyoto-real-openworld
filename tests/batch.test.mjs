import assert from 'node:assert';
import { screenToWorld, worldToScreen, destinationBearing, formatDistance, hasArrived, clampRadius } from '../src/bigmap.js';
import { updateWetness, wetMaterialParams, wetFrictionScale, WET_GLOSS_MAX, WET_METALNESS_MAX } from '../src/wetness.js';
import { rainIntensityForWeather, rainParams, landingParams } from '../src/speedfx.js';
import { bridgeClass, pierOffsets, girderDepth } from '../src/world.js';

// bigmap 純粋関数
const view = { cx: 100, cz: -50, radius: 1000, w: 800, h: 400 };
const [sx, sy] = worldToScreen(100, -50, view);
assert(Math.abs(sx - 400) < 1e-9 && Math.abs(sy - 200) < 1e-9);
const back = screenToWorld(sx + 100, sy, view);
assert(Math.abs(back.x - 600) < 1e-6, `screenToWorld ${back.x}`);
assert.equal(clampRadius(50), 200);
assert.equal(clampRadius(99999), 15000);
// 方位: 北向き(heading0)で北の目的地=正面0、東=右+90
let b = destinationBearing({ x: 0, z: 0 }, 0, { x: 0, z: -100 });
assert(Math.abs(b.dist - 100) < 1e-9 && Math.abs(b.bearingDeg) < 1e-9, JSON.stringify(b));
b = destinationBearing({ x: 0, z: 0 }, 0, { x: 100, z: 0 });
assert(Math.abs(b.bearingDeg - 90) < 1e-9, `east bearing ${b.bearingDeg}`);
b = destinationBearing({ x: 0, z: 0 }, -90, { x: 100, z: 0 }); // 東向き(heading-90)で東=正面
assert(Math.abs(b.bearingDeg) < 1e-9);
assert.equal(formatDistance(850), '850m');
assert.equal(formatDistance(2500), '2.5km');
assert(hasArrived({ x: 0, z: 0 }, { x: 20, z: 20 }));
assert(!hasArrived({ x: 0, z: 0 }, { x: 100, z: 0 }));

// wetness
assert(Math.abs(updateWetness(0, 'rain', 25) - 1) < 1e-9, 'rain 25s to max');
assert(updateWetness(1, 'clear', 180) < 0.37 && updateWetness(1, 'clear', 180) > 0.36, 'dry tau 180');
const dry = wetMaterialParams('road', 0);
assert.equal(dry.gloss, 0.2); assert.equal(dry.metalness, 0); assert.equal(dry.diffuseScale, 1);
const wet = wetMaterialParams('road', 1);
assert(wet.gloss <= WET_GLOSS_MAX && wet.metalness <= WET_METALNESS_MAX && wet.diffuseScale < 1);
assert(wetMaterialParams('roadDirt', 1).gloss < wet.gloss, 'dirt weaker');
assert(wetFrictionScale('road', 1) < 1 && wetFrictionScale('road', 0) === 1);

// rain / landing audio params
assert.equal(rainIntensityForWeather('rain'), 0.75);
assert.equal(rainIntensityForWeather('snow'), 0.04);
assert.equal(rainIntensityForWeather('clear'), 0);
assert(rainParams(0).lowGain === 0 && rainParams(0.75).lowGain > rainParams(0.75).highGain);
assert(landingParams(0.3).gain === 0, 'tiny landing silent');
assert(landingParams(6).gain > landingParams(2).gain, 'harder landing louder');
assert(landingParams(6, 'roadDirt').thudHz < landingParams(6, 'road').thudHz);

// bridge
assert.equal(bridgeClass(10, 5), 'small');
assert.equal(bridgeClass(100, 1), 'small');
assert.equal(bridgeClass(40, 5), 'medium');
assert.equal(bridgeClass(200, 8), 'large');
assert.deepEqual(pierOffsets(10, 5), []);
assert(pierOffsets(200, 8).length >= 4);
assert(girderDepth('large') > girderDepth('small'));

console.log('batch.test PASS');

// camera-orbit
import { createOrbit, orbitDistance, wrapDeg } from '../src/camera-orbit.js';
{
  const o = createOrbit();
  o.drag(-200, 0); // 左ドラッグでyaw+
  assert(o.state.yaw > 50, `orbit yaw ${o.state.yaw}`);
  o.drag(0, -500);
  assert(o.state.pitch <= 38, 'pitch clamp');
  o.pinch(2);
  assert(o.state.distScale < 1, 'pinch closer');
  assert.equal(orbitDistance(6, 0.1), 3);
  assert.equal(orbitDistance(6, 3), 12);
  assert.equal(wrapDeg(270), -90);
  // 停止中は保持、走行中は1.2秒後から戻る
  o.setDragging(false, 100);
  o.update(0.5, 0, 105);
  assert(Math.abs(o.state.yaw) > 50, 'kept while stopped');
  o.update(0.5, 10, 100.5);
  assert(Math.abs(o.state.yaw) > 50, 'kept during grace');
  for (let i = 0; i < 240; i++) o.update(1 / 60, 10, 102 + i / 60);
  assert(!o.state.active && o.state.yaw === 0, 'auto return while riding');
  o.drag(100, 100); o.reset();
  assert(o.state.yaw === 0 && o.state.distScale === 1, 'reset');
}
console.log('camera-orbit PASS');
