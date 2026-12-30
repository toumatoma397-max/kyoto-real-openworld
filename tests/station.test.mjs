import fs from 'node:fs'; import assert from 'node:assert';
import { buildWorld, BIKE_RADIUS } from '../src/world.js';
import { buildStation, stationSolids, HORSE, BELL } from '../src/station.js';
const dir = new URL('../data/tiles/', import.meta.url);
const tiles = fs.readdirSync(dir).map((f) => JSON.parse(fs.readFileSync(new URL(f, dir))));
const w = buildWorld(tiles);
// 南口前の地上の歩道・車道を走り抜けられる（階段wayは除く）
const near = new Map();
for (const t of tiles) for (const f of t.features)
  if (f.kind === 'highway' && f.pts && f.tags.highway !== 'steps' && !f.tags.layer && f.pts.some(([x, z]) => Math.abs(x) < 70 && z > -150 && z < 20)) near.set(f.id, f.pts);
const hits = [];
for (const [id, pts] of near) for (let k = 1; k < pts.length; k++) {
  const [ax, az] = pts[k - 1], [bx, bz] = pts[k], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25);
  for (let s = 0; s <= n; s++) {
    const x = ax + (bx - ax) * s / n, z = az + (bz - az) * s / n;
    const h = w.collisionAt(x, z, w.heightAt(x, z), BIKE_RADIUS);
    if (h && String(h.id).startsWith('station/')) hits.push(`${id} ${h.id} ${x.toFixed(1)},${z.toFixed(1)}`);
  }
}
assert.deepStrictEqual(hits.slice(0, 5), []);
for (const s of stationSolids()) { // 全solidの中心で衝突する
  const c = [0, 1].map((i) => s.ring.reduce((a, p) => a + p[i], 0) / s.ring.length);
  assert(w.collisionAt(c[0], c[1], w.tri(...c), BIKE_RADIUS), s.id);
}
const clear = ([px, pz]) => Math.min(...w.lines.filter((l) => l.kind === 'road').flatMap((l) => l.p.map(([x, z]) => Math.hypot(x - px, z - pz) - l.w / 2)));
const M = buildStation(w);
const tri = Object.values(M).reduce((a, m) => a + m.indices.length / 3, 0);
for (const m of Object.values(M)) assert(m.positions.every(Number.isFinite) && m.positions.length / 3 < 65535);
console.log('PASS station. ways', near.size, 'clearance horse', clear(HORSE).toFixed(1), 'bell', clear(BELL).toFixed(1), 'tris', tri, 'generic', w.stats.buildings - stationSolids().length);
// 駐輪場・ロータリー: 汎用建物が残っていないこと、道路の線に新しい衝突が重ならないこと
assert(!w.buildings.some((b) => ['way/249203882', 'way/881035684'].includes(b.id)));
const added = /station\/(garage|nrack|nfence|nmachine|isle)/;
const blocked = w.lines.filter((l) => l.kind === 'road').flatMap((l) => l.p).filter(([x, z]) => {
  const h = w.collisionAt(x, z, w.heightAt(x, z), BIKE_RADIUS);
  return h && added.test(h.id);
});
assert.strictEqual(blocked.length, 0, JSON.stringify(blocked.slice(0, 4)));
console.log('PASS plaza');
