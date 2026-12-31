import assert from 'node:assert/strict';
import { famousOf, buildFamousBridges, FAMOUS } from '../src/famousbridges.js';

assert.equal(famousOf('way/28640677#17,1#0').name, 'togetsu');
assert.equal(famousOf('way/273471585').role, 'walk');
assert.equal(famousOf('way/1'), null);
for (const name of Object.keys(FAMOUS)) {
  const verts = [], meshes = {};
  const ch = new Proxy(meshes, { get: (t, k) => t[k] || (t[k] = { indices: [] }) });
  const lines = [[FAMOUS[name].road[0], 0], [FAMOUS[name].walk[0], 8]].map(([id, z]) => ({ id, bridge: true, w: 5, p: [[0, z], [60, z]], y: [5, 5] }));
  const stats = buildFamousBridges({ lines, chunkOf: () => ch, vert: (_, x, y, z) => { verts.push([x, y, z]); return verts.length - 1; }, lift: 0.08 });
  assert.equal(stats[name], 2);
  assert(verts.length > 0 && verts.every((v) => v.every(Number.isFinite)));
  // 高欄は歩道の外側(車道と反対側)だけ: 路面より上の頂点が歩道の内側に入らない
  assert(!verts.some(([, y, z]) => y > 5.2 && z > 5 && z < 7.5), name);
}
buildFamousBridges({ lines: [], chunkOf: () => null, vert: () => 0, lift: 0 }); // データ欠落でも落ちない
// 柱の面は外向き
{
  const P = [], m = { indices: [] };
  buildFamousBridges({ lines: [{ id: FAMOUS.sanjo.walk[0], bridge: true, w: 2, p: [[0, 0], [3.7, 0]], y: [5, 5] }], chunkOf: () => new Proxy({}, { get: () => m }),
    vert: (_, x, y, z) => { P.push([x, y, z]); return P.length - 1; }, lift: 0 });
  for (let i = 0; i < m.indices.length; i += 3) {
    const t = m.indices.slice(i, i + 3).map((k) => P[k]);
    // 上桟(高さ6.0〜6.1)の面: 法線が桟の中心から外を向く
    if (!t.every(([, y, z]) => y >= 5.99 && y <= 6.11 && Math.abs(z - 0.96) < 0.071)) continue;
    const [a, b, c] = t, u = b.map((v, j) => v - a[j]), w = c.map((v, j) => v - a[j]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const mid = [0, (a[1] + b[1] + c[1]) / 3 - 6.05, (a[2] + b[2] + c[2]) / 3 - 0.96];
    if (Math.abs(n[0]) < 1e-9) assert(n[1] * mid[1] + n[2] * mid[2] > 0, 'rail winding');
  }
}
console.log('PASS famousbridges');
