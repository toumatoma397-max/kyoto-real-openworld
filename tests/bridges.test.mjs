import assert from 'node:assert/strict';
import { bridgeChains, buildBridges } from '../src/bridges.js';
import { bridgeClass, pierOffsets, girderDepth } from '../src/world.js';

const line = (id, x0, x1, kind = 'road', extra = {}) => ({ id, kind, bridge: true, layer: 1, w: 6, p: [[x0, 0], [x1, 0]], y: [10, 10], ...extra });
const seg = (x, z, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return { dist: Math.hypot(x - ax - dx * t, z - az - dz * t) };
};
const run = (lines) => {
  const boxes = [];
  const stats = buildBridges({ lines, ground: () => 0, chunkOf: () => ({ bridge: { indices: [], n: 0 } }), boxMesh: (m, x, z) => boxes.push([+x.toFixed(2), +z.toFixed(2)]),
    vert: (m) => m.n++, lift: 0.08, closestOnSeg: seg, classOf: bridgeClass, offsetsOf: pierOffsets, depthOf: girderDepth });
  return { boxes: boxes.sort((a, b) => a[0] - b[0]), stats };
};
// 1本でも3分割でも(向き・順序が違っても)橋脚と橋台の位置は同じ
const whole = run([line('a', 0, 100)]);
const split = run([line('c', 100, 71), line('a', 0, 33), line('b', 33, 71)]);
assert.deepEqual(split.boxes, whole.boxes);
assert.equal(bridgeChains([line('a', 0, 33), line('b', 33, 71)]).values().next().value.total, 71);
// 分岐は線ごと
assert.equal([...bridgeChains([line('a', 0, 30), line('b', 30, 60), line('c', 30, 90)]).values()][0].total, 30);
// 鉄道橋に桁と橋脚。下を通る道路の上には立てない
const rail = run([line('r', 0, 100, 'rail')]);
assert(rail.stats.railGirders > 0 && rail.stats.railPiers > 0);
const under = { id: 'u', kind: 'road', bridge: false, w: 8, p: [[50, -20], [50, 20]], y: [0, 0] };
const avoided = run([line('r', 0, 100, 'rail'), under]);
assert(avoided.boxes.every(([x]) => Math.abs(x - 50) > 5.6));
// 並行する複線の橋は互いの橋脚を妨げない
const twin = run([line('r1', 0, 100, 'rail'), { ...line('r2', 0, 100, 'rail'), p: [[0, 3.8], [100, 3.8]] }]);
assert.equal(twin.stats.railPiers, rail.stats.railPiers * 2);
// 短い線・長さ0でも落ちない
run([line('z', 0, 0), line('s', 0, 2, 'rail')]);
console.log('PASS bridges');
// 桁の面の向き(表裏)が法線と一致する
{
  const P = [], N = [], m = { indices: [] };
  buildBridges({ lines: [line('r', 0, 40, 'rail')], ground: () => 0, chunkOf: () => ({ bridge: m }), boxMesh: () => {},
    vert: (_, x, y, z, nx, ny, nz) => { P.push([x, y, z]); N.push([nx, ny, nz]); return P.length - 1; },
    lift: 0.08, closestOnSeg: seg, classOf: bridgeClass, offsetsOf: pierOffsets, depthOf: girderDepth });
  for (let i = 0; i < m.indices.length; i += 3) {
    const [a, b, c] = m.indices.slice(i, i + 3).map((k) => P[k]), u = b.map((v, j) => v - a[j]), w = c.map((v, j) => v - a[j]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    assert(n.reduce((s, v, j) => s + v * N[m.indices[i]][j], 0) > 0, 'girder winding');
  }
  console.log('PASS girder winding');
}
