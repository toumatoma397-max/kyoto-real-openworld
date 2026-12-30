import assert from 'node:assert';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { parseMeshyBike } from '../src/bike.js';
import { fixParts, boundaryEdges, BIKE_LAYOUT, GTR_LAYOUT } from '../src/meshfix.js';

const dir = new URL('../assets/', import.meta.url);
for (const [name, layout] of [['bike-meshy', BIKE_LAYOUT], ['gtr-r35', GTR_LAYOUT]]) {
  for (const v of ['light', 'mid', 'full']) {
    const files = fs.readdirSync(dir).filter((f) => f.startsWith(`${name}-${v}.bin.gz.b64`)).sort();
    const b = zlib.gunzipSync(Buffer.from(files.map((f) => fs.readFileSync(new URL(f, dir), 'utf8')).join('').replace(/\s/g, ''), 'base64'));
    const parts = parseMeshyBike(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    const tris = () => parts.reduce((a, p) => a + p.indices.length / 3, 0);
    const t0 = tris(), coreOnly = parts.map((p) => p.indices.length);
    const { linerTris } = fixParts(parts, layout);
    assert.strictEqual(tris(), t0 + linerTris);
    for (const [t] of layout.wheels) {
      const p = parts[t];
      assert(p.positions.every(Number.isFinite) && p.indices.every((i) => i < p.positions.length / 3));
      const core = { positions: p.positions, indices: p.indices.slice(coreOnly[t]) };
      assert.strictEqual(boundaryEdges(core).length, 0); // 芯は閉じている
      const radius = (ids) => Math.max(...ids.map((i) => Math.hypot(p.positions[i * 3 + 1], p.positions[i * 3 + 2])));
      assert(radius([...core.indices]) <= radius([...p.indices.slice(0, coreOnly[t])])); // 外周を超えない
      const low = (ids) => Math.min(...ids.map((i) => p.positions[i * 3 + 1]));
      assert(low([...core.indices]) >= low([...p.indices.slice(0, coreOnly[t])]), `${name} ${v} tire ${t} 下へはみ出し`);
      // gapfix2: 芯の幅がタイヤ最大幅の8割以上（gapfix1は約55%）あること（側面内側の空洞を塞ぐ）
      const xw = (ids) => { const xs = ids.map((i) => p.positions[i * 3]); return Math.max(...xs) - Math.min(...xs); };
      assert(xw([...core.indices]) >= xw([...p.indices.slice(0, coreOnly[t])]) * 0.8,
        `${name} ${v} tire ${t} 芯が細い ${xw([...core.indices])} vs ${xw([...p.indices.slice(0, coreOnly[t])])}`);
    }
    console.log(`PASS ${name} ${v}: 面 ${t0} -> ${tris()} (+${linerTris})`);
  }
}
