// 車種別実データ物理（vehsp1）と色なし車両の塗装判定
import { createCarPhysics } from '../src/car-physics.js';
import { createPhysics } from '../src/physics.js';
import { VEHICLE_SPECS, GAME_TOP_SPEED_CAP_MS } from '../src/vehicle-specs.js';
import { p1PaintClass, splitP1Part, parseKMB4 } from '../src/vehicles.js';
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
}
// P1塗装判定: ボディ=オレンジ、キャノピー=ガラス、前後ライト帯は残す
assert.equal(p1PaintClass('body', 0.8, 0.5, -1.0), 'paint');
assert.equal(p1PaintClass('body', 0, 1.0, 0), 'glass');
assert.equal(p1PaintClass('body', 0.7, 0.5, -2.1), 'lamp');
assert.equal(p1PaintClass('body', 0, 0.6, 2.25), 'tail');
assert.equal(p1PaintClass('wheelFL', 0, 0.33, 0), 'tire');
assert.equal(p1PaintClass('wheelFL', 0, 0.1, 0), 'rim');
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
console.log('vehicle-specs ok');
