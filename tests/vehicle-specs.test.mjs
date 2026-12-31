// 車種別実データ物理（vehsp1）と色なし車両の塗装判定
import { createCarPhysics } from '../src/car-physics.js';
import { createPhysics } from '../src/physics.js';
import { VEHICLE_SPECS, BIKE_SPECS, GAME_TOP_SPEED_CAP_MS,
  deriveCarParams, deriveBikeParams } from '../src/vehicle-specs.js';
import { splitP1Part, parseKMB4, MATERIAL_PAINT,
  isKmbBike, kmbBikeGeometry, VEHICLE_DATA } from '../src/vehicles.js';
import assert from 'node:assert';
import fs from 'node:fs';
import zlib from 'node:zlib';

const flat = () => ({ y: 0, onRoad: true, surface: 'road' });
const measure = (make) => {
  const c = make(); c.reset(0, 0, 0, 0);
  let t = 0;
  while (c.state.speed < 27.778 && t < 30) {
    c.update(1 / 60, { gas: true, steer: 0 }, { ground: flat, frictionScale: 1 });
    t += 1 / 60;
  }
  const c2 = make(); c2.reset(0, 0, 0, 0);
  for (let i = 0; i < 60 * 90; i++) {
    c2.update(1 / 60, { gas: true, steer: 0 }, { ground: flat, frictionScale: 1 });
  }
  return { t100: t, topKmh: c2.state.speed * 3.6 };
};

// vehadd1: 車38台・バイク5台 (既存15+新規28)
assert.equal(Object.keys(VEHICLE_SPECS).length, 38, 'car specs 38');
assert.equal(Object.keys(BIKE_SPECS).length, 5, 'bike specs 5');
// FF (Integra DB8) はFF特性、追加AWDは前輪配分が入る
{
  const ff = deriveCarParams('integradb8');
  assert.equal(ff.drive, 'FF');
  assert.equal(ff.tractionAccel, 7.5, 'FF traction');
  assert.equal(ff.frontDriveMax, 0, 'FF front torque');
  assert.deepEqual([deriveCarParams('chiron').frontDriveMin,
    deriveCarParams('chiron').frontDriveMax], [0.20, 0.50], 'chiron AWD front');
  assert.deepEqual([deriveCarParams('impreza2006').frontDriveMin,
    deriveCarParams('impreza2006').frontDriveMax], [0.41, 0.50], 'impreza AWD front');
  assert.deepEqual([deriveCarParams('evo9').frontDriveMin,
    deriveCarParams('evo9').frontDriveMax], [0.50, 0.50], 'evo9 AWD front');
  assert.deepEqual([deriveCarParams('urus').frontDriveMin,
    deriveCarParams('urus').frontDriveMax], [0.40, 0.70], 'urus AWD front');
  for (const id of ['aventador', 'aventadorsvj'])
    assert.equal(deriveCarParams(id).frontDriveMin, 0.30, `${id} AWD front`);
}
// バイク物理一般化: zx6rは従来値と一致、meshyは空、リッターは出力比例
{
  const zx = deriveBikeParams('zx6r');
  assert.equal(zx.engineForce, 9500, 'zx6r engineForce');
  assert.equal(zx.brakeForce, 5200, 'zx6r brakeForce');
  assert.ok(Math.abs(zx.muRoad - 1.05) < 1e-9, 'zx6r muRoad');
  assert.ok(Math.abs(zx.launchBase - 0.9) < 1e-9, 'zx6r launchBase');
  assert.equal(zx.topSpeedMs, 55, 'zx6r top cap');
  assert.deepEqual(deriveBikeParams('meshy'), {}, 'meshy unchanged');
  for (const id of ['yzfr1', 'panigalev4', 'yzfr1m']) {
    const bp = deriveBikeParams(id);
    assert.ok(bp.engineForce > zx.engineForce, `${id} engineForce`);
    assert.ok(bp.brakeForce > zx.brakeForce, `${id} brakeForce`);
    assert.equal(bp.topSpeedMs, 55, `${id} top cap`);
    assert.equal(bp.wheelbase, BIKE_SPECS[id].wheelbase, `${id} wheelbase`);
  }
}
// 色なし車両の塗装: ボディ素材に実車色が入っている (ライトは塗り潰さない)
{
  const e36 = MATERIAL_PAINT.bmwm3e36['Material.001'].color;
  assert.ok(e36[2] > e36[0], 'e36 body blue');
  const m5 = MATERIAL_PAINT.bmwm5e39.body.color;
  assert.ok(m5[0] > 0.5 && Math.abs(m5[0] - m5[2]) < 0.1, 'm5 body silver');
  assert.ok(MATERIAL_PAINT.bmwm5e39.black_glass.color[0] < 0.1, 'm5 glass dark');
  const av = MATERIAL_PAINT.aventador.Body.color;
  assert.ok(av[0] > av[1] && av[1] > av[2], 'aventador body orange');
  assert.ok(MATERIAL_PAINT.aventador.Glass.color[0] < 0.1, 'aventador glass dark');
  assert.ok(MATERIAL_PAINT.aventador.LICHTER2.color[0] > 0.4
    && MATERIAL_PAINT.aventador.LICHTER2.color[1] < 0.1, 'aventador tail red');
  const gr = MATERIAL_PAINT.gr86.Procedural_vehicle_paint.color;
  assert.ok(gr[0] > 0.5 && gr[1] < 0.2, 'gr86 body red');
  assert.ok(MATERIAL_PAINT.gr86.Black_leather.color[0] < 0.1, 'gr86 leather black');
  assert.ok(MATERIAL_PAINT.audir8.Carbody.color[0] > 0.5, 'audir8 paint kept');
}
// KMB4バイク判定とzx6r幾何 (現行ピボット/影を再現)
{
  assert.ok(isKmbBike('zx6r') && !isKmbBike('meshy') && !isKmbBike('nsx'), 'isKmbBike');
  const geo = kmbBikeGeometry(VEHICLE_DATA.find((v) => v.id === 'zx6r'));
  assert.ok(Math.abs(geo.steerPivot[1] - 0.92) < 0.01, `zx6r pivot y ${geo.steerPivot}`);
  assert.ok(Math.abs(geo.steerPivot[2] + 0.43) < 0.01, `zx6r pivot z ${geo.steerPivot}`);
  assert.ok(Math.abs(geo.shadowScale[0] - 0.68) < 0.01
    && Math.abs(geo.shadowScale[2] - 2.04) < 0.01, `zx6r shadow ${geo.shadowScale}`);
  assert.ok(Math.abs(geo.wheelR - 0.3) < 0.01, `zx6r wheelR ${geo.wheelR}`);
}

// 全車種: 0-100が実車値の±25%以内、最高速はキャップ以下
for (const [id, spec] of Object.entries(VEHICLE_SPECS)) {
  const { t100, topKmh } = measure(() => createCarPhysics(id));
  assert(Math.abs(t100 - spec.zero100) / spec.zero100 < 0.25,
    `${id} 0-100 sim ${t100.toFixed(2)} real ${spec.zero100}`);
  assert(topKmh <= GAME_TOP_SPEED_CAP_MS * 3.6 + 1, `${id} top ${topKmh}`);
  assert(topKmh > 150, `${id} top too slow ${topKmh}`);
}
// GT-R既定は0-100約3.2秒を維持し、最高速は他車と同じ209km/h級
{
  const { t100, topKmh } = measure(() => createCarPhysics());
  assert(t100 > 3.0 && t100 < 3.5, `gtr default 0-100 ${t100}`);
  assert(topKmh > 205 && topKmh <= GAME_TOP_SPEED_CAP_MS * 3.6 + 1,
    `gtr default top ${topKmh}`);
}
// 車種切替: setSpecで加速が変わる（P1はNSXより速い）
{
  const c = createCarPhysics('nsx');
  const slow = measure(() => c).t100;
  c.setSpec('mclarenp1');
  const fast = measure(() => c).t100;
  assert(fast < slow - 2, `setSpec ${slow} -> ${fast}`);
  assert.equal(c.params.specId, 'mclarenp1');
}
// 駆動方式: RWDは前輪トルク0、AWDは配分が入る
{
  const rwd = createCarPhysics('rx7'); rwd.reset(0, 0, 0, 0);
  const awd = createCarPhysics('huracan'); awd.reset(0, 0, 0, 0);
  for (let i = 0; i < 120; i++) {
    rwd.update(1 / 60, { gas: true, steer: 1 }, { ground: flat });
    awd.update(1 / 60, { gas: true, steer: 1 }, { ground: flat });
  }
  assert.equal(rwd.state.frontTorqueRatio, 0, 'FR front torque');
  assert(awd.state.frontTorqueRatio >= 0.3, `AWD front torque ${awd.state.frontTorqueRatio}`);
}
// ZX-6RはMeshyバイク（250cc）より速く、最高速も高い
{
  const meshy = measure(() => createPhysics('meshy'));
  const zx = measure(() => createPhysics('zx6r'));
  assert(zx.t100 < meshy.t100, `zx6r 0-100 ${zx.t100} vs ${meshy.t100}`);
  assert(zx.t100 > 2.8 && zx.t100 < 3.8, `zx6r 0-100 ${zx.t100}`);
  assert(zx.topKmh > meshy.topKmh + 30, `zx6r top ${zx.topKmh} vs ${meshy.topKmh}`);
  // 追加リッターバイク: zx6rより速く、0-100は実車値±25%級、最高速はキャップ
  for (const id of ['yzfr1', 'panigalev4', 'yzfr1m']) {
    const b = measure(() => createPhysics(id));
    assert(b.t100 < zx.t100, `${id} 0-100 ${b.t100} vs zx6r ${zx.t100}`);
    assert(Math.abs(b.t100 - BIKE_SPECS[id].zero100) / BIKE_SPECS[id].zero100 < 0.25,
      `${id} 0-100 sim ${b.t100.toFixed(2)} real ${BIKE_SPECS[id].zero100}`);
    assert(b.topKmh > 190 && b.topKmh <= 55 * 3.6 + 1, `${id} top ${b.topKmh}`);
  }
}
// P1塗装判定: ボディ=オレンジ、キャノピー=ガラス、前後ライト帯は残す
// 実データ分割: 全クラスが出て、三角形数が保存される
{
  let b64 = '';
  for (let i = 0; ; i++) {
    const f = new URL(`../assets/veh-mclarenp1.bin.gz.b64.part0${i}`, import.meta.url);
    if (!fs.existsSync(f)) break;
    b64 += fs.readFileSync(f, 'utf8');
  }
  const buf = zlib.gunzipSync(Buffer.from(b64.replace(/\s/g, ''), 'base64'));
  const { parts } = parseKMB4(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  for (const part of parts) {
    const subs = splitP1Part(part);
    const tris = subs.reduce((a, s) => a + s.indices.length / 3, 0);
    assert.equal(tris, part.indices.length / 3, `${part.bucket} tris preserved`);
  }
  const bodyClasses = splitP1Part(parts[0]).map((s) => s.paintClass);
  for (const cls of ['paint', 'glass', 'lamp', 'tail', 'dark']) {
    assert(bodyClasses.includes(cls), `P1 body has ${cls}`);
  }
}
// 回らない部品の分離とタイヤの芯
{
  const { splitStatic, wheelCore } = await import('../src/vehicle-paint.js');
  const quad = (cy, size) => ({ bucket: 'wheelFL', mat: 0, positions: new Float32Array([0, cy - size, -size, 0, cy + size, -size, 0, cy - size, size]), normals: new Float32Array(9), uvs: new Float32Array(6), indices: new Uint32Array([0, 1, 2]) });
  assert.equal(splitStatic(quad(0, 0.3)).length, 1); // 車軸中心の部品は回る
  assert.equal(splitStatic(quad(0.2, 0.2))[0].still, true); // 外れた大きな部品は回さない
  const core = wheelCore([quad(0, 0.3)]);
  assert.equal(core.indices.length / 3, 432);
  const r = Math.hypot(0.3, 0.3);
  for (let v = 0; v < core.positions.length; v += 3) assert(Math.hypot(core.positions[v + 1], core.positions[v + 2]) < r);
}
console.log('vehicle-specs ok');
