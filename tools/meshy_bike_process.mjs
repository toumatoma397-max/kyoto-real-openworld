// Meshy GLB抽出済みバイナリ(pos/normal/uv/idx) -> 車体/前輪/後輪に切り分け、
// meshoptimizerで軽量化し、ゲーム座標へ変換した独自バイナリを書く。
import fs from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';
await MeshoptSimplifier.ready;
const dir = '/tmp/meshy-out';
const read = (n, T) => { const b = fs.readFileSync(`${dir}/${n}`); return new T(b.buffer, b.byteOffset, b.byteLength / T.BYTES_PER_ELEMENT); };
const pos = read('pos.bin', Float32Array), nor = read('normal.bin', Float32Array);
const uv = read('uv.bin', Float32Array), idx = read('idx.bin', Uint32Array);
console.log('verts', pos.length / 3, 'tris', idx.length / 3);

// 車輪中心(モデル座標。前=-X)。外周極値から測定: 前(-0.683,-0.262) 後(0.602,-0.259)
const FRONT = { cx: -0.683, cy: -0.262, r: 0.292, zw: 0.098 };
const REAR = { cx: 0.602, cy: -0.259, r: 0.298, zw: 0.102 };
function partOf(cx, cy, cz) {
  for (const [name, W] of [['front', FRONT], ['rear', REAR]]) {
    const dx = cx - W.cx, dy = cy - W.cy;
    if (Math.hypot(dx, dy) >= W.r || Math.abs(cz) >= W.zw) continue;
    if (name === 'front') {
      // フォーク脚・キャリパー(軸より後ろ上、左右外側)は車体側に残す
      if (dx > 0.0 && dy > 0.04 && Math.abs(cz) > 0.042) continue;
      // フェンダー上部
      if (dy > 0.255 && Math.abs(dx) < 0.18) continue;
    } else {
      // スイングアーム(軸より前上、左右外側)は車体側
      if (dx < -0.02 && dy > 0.02 && Math.abs(cz) > 0.045) continue;
      // チェーン(左側=z正、軸より前で水平に伸びる)
      if (dx < -0.12 && Math.abs(dy) < 0.07 && cz > 0.05) continue;
    }
    return name;
  }
  return 'body';
}
const parts = { body: [], front: [], rear: [] };
for (let t = 0; t < idx.length; t += 3) {
  let cx = 0, cy = 0, cz = 0;
  for (let k = 0; k < 3; k++) { const v = idx[t + k] * 3; cx += pos[v]; cy += pos[v + 1]; cz += pos[v + 2]; }
  parts[partOf(cx / 3, cy / 3, cz / 3)].push(idx[t], idx[t + 1], idx[t + 2]);
}
for (const [n, a] of Object.entries(parts)) console.log(n, 'tris before', a.length / 3);

// 変換: scale1.04、x_game=-z_m*S, y_game=(y_m+0.549265)*S, z_game=x_m*S+0.035
const S = 1.04, Y0 = 0.549265, ZOFF = 0.035;
const AXLE = { front: [0, (FRONT.cy + Y0) * S, FRONT.cx * S + ZOFF], rear: [0, (REAR.cy + Y0) * S, REAR.cx * S + ZOFF] };
console.log('axles', AXLE);
function transform(v, part) {
  let x = -pos[v * 3 + 2] * S, y = (pos[v * 3 + 1] + Y0) * S, z = pos[v * 3] * S + ZOFF;
  if (part !== 'body') { x -= AXLE[part][0]; y -= AXLE[part][1]; z -= AXLE[part][2]; }
  return [x, y, z];
}
const TARGETS = JSON.parse(process.env.TARGETS || '{"body":22000,"front":3500,"rear":3500}');
const outParts = [];
for (const name of ['body', 'front', 'rear']) {
  const indices = new Uint32Array(parts[name]);
  const [simp, err] = TARGETS[name] * 3 >= indices.length
    ? [indices, 0]
    : MeshoptSimplifier.simplifyWithAttributes(
        indices, pos, 3, uv, 2, [8.0, 8.0], null, TARGETS[name] * 3, 0.02, ['LockBorder']);
  console.log(name, 'tris after', simp.length / 3, 'error', err);
  // 頂点コンパクト化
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
  // 寸法
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < P.length; i++) { const a = i % 3; lo[a] = Math.min(lo[a], P[i]); hi[a] = Math.max(hi[a], P[i]); }
  console.log(name, 'verts', verts.length, 'lo', lo.map((v) => v.toFixed(3)), 'hi', hi.map((v) => v.toFixed(3)));
  outParts.push({ name, P, N, U, idx: new Uint32Array(outIdx) });
}
// 独自バイナリKMB2: magic, u32 parts, 各部 u32 verts,u32 idxCount, lo/hi f32x6,
// pos u16x3(lo-hi量子化), normal i8x3, uv u16x2, idx u16
const chunks = [];
const head = Buffer.alloc(8); head.write(process.env.MAGIC || 'KMB2', 0); head.writeUInt32LE(outParts.length, 4); chunks.push(head);
for (const p of outParts) {
  const lo = [1e9,1e9,1e9], hi = [-1e9,-1e9,-1e9];
  for (let i=0;i<p.P.length;i++){const a=i%3; lo[a]=Math.min(lo[a],p.P[i]); hi[a]=Math.max(hi[a],p.P[i]);}
  const h = Buffer.alloc(8+24); h.writeUInt32LE(p.P.length/3,0); h.writeUInt32LE(p.idx.length,4);
  lo.forEach((v,i)=>h.writeFloatLE(v,8+i*4)); hi.forEach((v,i)=>h.writeFloatLE(v,20+i*4)); chunks.push(h);
  const qp = new Uint16Array(p.P.length);
  for (let i=0;i<p.P.length;i++){const a=i%3; qp[i]=Math.round((p.P[i]-lo[a])/(hi[a]-lo[a])*65535);}
  const qn = new Int8Array(p.N.length);
  for (let i=0;i<p.N.length;i++) qn[i]=Math.max(-127,Math.min(127,Math.round(p.N[i]*127)));
  const qu = new Uint16Array(p.U.length);
  for (let i=0;i<p.U.length;i++) qu[i]=Math.round(Math.min(1,Math.max(0,p.U[i]))*65535);
  chunks.push(Buffer.from(qp.buffer), Buffer.from(qn.buffer), Buffer.from(qu.buffer));
  chunks.push(Buffer.from((process.env.MAGIC==='KMB3'?new Uint32Array(p.idx):new Uint16Array(p.idx)).buffer));
}
const bin = Buffer.concat(chunks);
fs.writeFileSync(process.env.OUT || '/tmp/meshy-out/bike-meshy.bin', bin);
console.log('bin bytes', bin.length, 'total tris', outParts.reduce((s, p) => s + p.idx.length / 3, 0));
// 切り分け可視化用に部品別頂点を保存(モデル座標・簡略化前)
fs.writeFileSync('/tmp/meshy-out/parts.json', JSON.stringify(Object.fromEntries(
  Object.entries(parts).map(([n, a]) => [n, a.length / 3]))));
