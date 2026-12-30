// Meshy GLB抽出済みバイナリ + part.bin(tools/meshy_bike_parts.py) ->
// 7部品(body/frontTire/frontRim/rearTire/rearRim/steer/screen)に切り分け、
// meshoptimizerで軽量化し、ゲーム座標へ変換した独自バイナリKMB2/KMB3を書く。
// steer は操舵ピボット原点、車輪は車軸原点、body/screen は車体座標。
import fs from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';
await MeshoptSimplifier.ready;
const dir = '/tmp/meshy-out';
const read = (n, T) => { const b = fs.readFileSync(`${dir}/${n}`); return new T(b.buffer, b.byteOffset, b.byteLength / T.BYTES_PER_ELEMENT); };
const pos = read('pos.bin', Float32Array), nor = read('normal.bin', Float32Array);
const uv = read('uv.bin', Float32Array), idx = read('idx.bin', Uint32Array);
const partOf = read('part.bin', Uint8Array);
const NAMES = ['body', 'frontTire', 'frontRim', 'rearTire', 'rearRim', 'steer', 'screen'];
const parts = NAMES.map(() => []);
for (let t = 0; t < idx.length / 3; t++)
  parts[partOf[t]].push(idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]);
NAMES.forEach((n, i) => console.log(n, 'tris before', parts[i].length / 3));

// 変換: scale1.04、x_game=-z_m*S, y_game=(y_m+0.549265)*S, z_game=x_m*S+0.035
const S = 1.04, Y0 = 0.549265, ZOFF = 0.035;
const FRONT = { cx: -0.683, cy: -0.262 }, REAR = { cx: 0.602, cy: -0.259 };
const AXLE = { front: [0, (FRONT.cy + Y0) * S, FRONT.cx * S + ZOFF], rear: [0, (REAR.cy + Y0) * S, REAR.cx * S + ZOFF] };
const PIVOT = [0, 0.92, -0.43]; // src/bike.js STEER_PIVOT と一致させる
const ORIGIN = { body: [0, 0, 0], screen: [0, 0, 0], frontTire: AXLE.front, frontRim: AXLE.front,
  rearTire: AXLE.rear, rearRim: AXLE.rear, steer: PIVOT };
function transform(v, name) {
  const o = ORIGIN[name];
  return [-pos[v * 3 + 2] * S - o[0], (pos[v * 3 + 1] + Y0) * S - o[1], pos[v * 3] * S + ZOFF - o[2]];
}
const TARGETS = JSON.parse(process.env.TARGETS
  || '{"body":19000,"frontTire":1200,"frontRim":1800,"rearTire":1200,"rearRim":1500,"steer":4500,"screen":800}');
const outParts = [];
NAMES.forEach((name, pi) => {
  const indices = new Uint32Array(parts[pi]);
  const [simp, err] = TARGETS[name] * 3 >= indices.length
    ? [indices, 0]
    : MeshoptSimplifier.simplifyWithAttributes(
        indices, pos, 3, uv, 2, [8.0, 8.0], null, TARGETS[name] * 3, 0.02, ['LockBorder']);
  console.log(name, 'tris after', simp.length / 3, 'error', err);
  const remap = new Map(); const verts = []; const outIdx = [];
  for (const v of simp) {
    if (!remap.has(v)) { remap.set(v, verts.length); verts.push(v); }
    outIdx.push(remap.get(v));
  }
  const P = new Float32Array(verts.length * 3), N = new Float32Array(verts.length * 3), U = new Float32Array(verts.length * 2);
  verts.forEach((v, i) => {
    P.set(transform(v, name), i * 3);
    N.set([-nor[v * 3 + 2], nor[v * 3 + 1], nor[v * 3]], i * 3);
    U.set([uv[v * 2], uv[v * 2 + 1]], i * 2);
  });
  outParts.push({ name, P, N, U, idx: new Uint32Array(outIdx) });
});
const chunks = [];
const head = Buffer.alloc(8); head.write(process.env.MAGIC || 'KMB2', 0); head.writeUInt32LE(outParts.length, 4); chunks.push(head);
for (const p of outParts) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < p.P.length; i++) { const a = i % 3; lo[a] = Math.min(lo[a], p.P[i]); hi[a] = Math.max(hi[a], p.P[i]); }
  console.log(p.name, 'verts', p.P.length / 3, 'lo', lo.map((v) => v.toFixed(3)), 'hi', hi.map((v) => v.toFixed(3)));
  const h = Buffer.alloc(8 + 24); h.writeUInt32LE(p.P.length / 3, 0); h.writeUInt32LE(p.idx.length, 4);
  lo.forEach((v, i) => h.writeFloatLE(v, 8 + i * 4)); hi.forEach((v, i) => h.writeFloatLE(v, 20 + i * 4)); chunks.push(h);
  const qp = new Uint16Array(p.P.length);
  for (let i = 0; i < p.P.length; i++) { const a = i % 3; qp[i] = Math.round((p.P[i] - lo[a]) / (hi[a] - lo[a]) * 65535); }
  const qn = new Int8Array(p.N.length);
  for (let i = 0; i < p.N.length; i++) qn[i] = Math.max(-127, Math.min(127, Math.round(p.N[i] * 127)));
  const qu = new Uint16Array(p.U.length);
  for (let i = 0; i < p.U.length; i++) qu[i] = Math.round(Math.min(1, Math.max(0, p.U[i])) * 65535);
  chunks.push(Buffer.from(qp.buffer), Buffer.from(qn.buffer), Buffer.from(qu.buffer));
  chunks.push(Buffer.from((process.env.MAGIC === 'KMB3' ? new Uint32Array(p.idx) : new Uint16Array(p.idx)).buffer));
}
const bin = Buffer.concat(chunks);
fs.writeFileSync(process.env.OUT || '/tmp/meshy-out/bike-meshy.bin', bin);
console.log('bin bytes', bin.length, 'total tris', outParts.reduce((s, p) => s + p.idx.length / 3, 0));
