// 追加車両の塗り分け・回らない部品の分離・タイヤの裏打ち（形状の頂点は動かさない）

// 位置で溶接した連結部品ごとの三角形番号
export function components(part, q = 0.002) {
  const { positions: P, indices: I } = part, id = new Map(), par = [];
  const w = new Int32Array(P.length / 3);
  for (let v = 0; v < w.length; v++) {
    const k = `${Math.round(P[v * 3] / q)},${Math.round(P[v * 3 + 1] / q)},${Math.round(P[v * 3 + 2] / q)}`;
    let n = id.get(k);
    if (n === undefined) { n = par.length; par.push(n); id.set(k, n); }
    w[v] = n;
  }
  const find = (x) => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
  for (let t = 0; t < I.length; t += 3) {
    const a = find(w[I[t]]);
    par[find(w[I[t + 1]])] = a;
    par[find(w[I[t + 2]])] = a;
  }
  const out = new Map();
  for (let t = 0; t < I.length; t += 3) {
    const r = find(w[I[t]]);
    let c = out.get(r);
    if (!c) out.set(r, (c = { tris: [], lo: [9, 9, 9], hi: [-9, -9, -9] }));
    c.tris.push(t);
    for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) {
      const x = P[I[t + k] * 3 + a];
      if (x < c.lo[a]) c.lo[a] = x;
      if (x > c.hi[a]) c.hi[a] = x;
    }
  }
  return { list: [...out.values()], weld: w };
}

// 三角形の集合を新しい部品にする
export function subset(part, tris, extra = {}) {
  const map = new Map(), pos = [], nrm = [], uv = [], idx = [];
  for (const t of tris) for (let k = 0; k < 3; k++) {
    const v = part.indices[t + k];
    let n = map.get(v);
    if (n === undefined) {
      n = map.size;
      map.set(v, n);
      for (let a = 0; a < 3; a++) { pos.push(part.positions[v * 3 + a]); nrm.push(part.normals[v * 3 + a]); }
      uv.push(part.uvs[v * 2], part.uvs[v * 2 + 1]);
    }
    idx.push(n);
  }
  return { bucket: part.bucket, mat: part.mat, ...extra, positions: new Float32Array(pos), normals: new Float32Array(nrm), uvs: new Float32Array(uv), indices: new Uint32Array(idx) };
}

const groupBy = (part, entries) => {
  const by = new Map();
  for (const [cls, t] of entries) { if (!by.has(cls)) by.set(cls, []); by.get(cls).push(t); }
  return [...by].map(([cls, tris]) => subset(part, tris, cls === null ? {} : { paintClass: cls }));
};
// 車軸(原点)から外れた大きな部品 = 車輪と一緒に回ってはいけない（アーチ内張り・泥よけ・キャリパー）
const offAxle = (c) => Math.hypot(c.lo[1] + c.hi[1], c.lo[2] + c.hi[2]) / 2 > 0.07
  && Math.max(c.hi[1] - c.lo[1], c.hi[2] - c.lo[2]) > 0.2;

export const STATIC_IN_WHEEL = ['ferrari348', 'porsche911', 'mclarenp1', 'zx6r'];
export function splitStatic(part) {
  if (!part.bucket.startsWith('wheel')) return [part];
  const { list } = components(part);
  if (!list.some(offAxle)) return [part];
  const pick = (v) => list.filter((c) => offAxle(c) === v).flatMap((c) => c.tris);
  return [[false, pick(false)], [true, pick(true)]].filter(([, t]) => t.length)
    .map(([still, t]) => subset(part, t, still ? { still: true } : {}));
}

// McLaren P1: 単一素材なので連結部品の形と位置で分類する（前方は -Z）
export function p1ComponentClass(bucket, c) {
  const [lx, ly, lz] = c.lo, [hx, hy, hz] = c.hi;
  const mx = Math.abs(lx + hx) / 2, cx = (lx + hx) / 2, cy = (ly + hy) / 2, cz = (lz + hz) / 2, w = hx - lx;
  if (bucket !== 'body') {
    if (offAxle(c)) return 'caliper';
    if (Math.max(-ly, hy, -lz, hz) >= 0.32) return 'tire';
    return w < 0.005 ? 'dark' : 'rim';
  }
  if (w > 1.0 && ly > 0.7 && cz < 0) return 'glass'; // フロントガラス
  if (mx > 0.5 && mx < 0.7 && cy > 0.9 && cz > 0.2 && cz < 0.5) return 'glass'; // 後方の小窓
  if (mx > 0.85 && cy > 0.6 && w > 0.15) return 'paint'; // ミラー
  if (cz < -1.55 && cy > 0.5 && cy < 0.66 && mx > 0.6) return 'lamp';
  if (cz > 2.1 && cy > 0.44 && cy < 0.52 && mx > 0.45 && mx < 0.7) return 'tail';
  if (cz > 1.9 && Math.abs(cx) < 0.05 && cy > 0.5 && cy < 0.66 && w < 0.4) return 'rim'; // 中央排気口
  if (cz > 1.8 && cz < 2.2 && cy > 0.55 && cy < 0.7 && mx > 0.3 && mx < 0.6 && w > 0.5) return 'rearPanel';
  return 'dark'; // ディフューザー・吸気口・ワイパーほか
}

// 一体の外板: 折れ目で区切った面のうち、側面上部で法線が横を向くものが側窓
function shellClasses(part, shell, weld) {
  const P = part.positions, I = part.indices, par = new Map(), N = new Map(), edges = new Map();
  const find = (x) => { while (par.get(x) !== x) { par.set(x, par.get(par.get(x))); x = par.get(x); } return x; };
  for (const t of shell.tris) {
    const [a, b, c] = [0, 1, 2].map((k) => I[t + k] * 3);
    const u = [0, 1, 2].map((j) => P[b + j] - P[a + j]), v = [0, 1, 2].map((j) => P[c + j] - P[a + j]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    N.set(t, n.map((x) => x / l));
    par.set(t, t);
  }
  const cos = Math.cos(22 * Math.PI / 180);
  for (const t of shell.tris) for (let k = 0; k < 3; k++) {
    const a = weld[I[t + k]], b = weld[I[t + (k + 1) % 3]], key = a < b ? a * 1e6 + b : b * 1e6 + a, o = edges.get(key);
    if (o === undefined) edges.set(key, t);
    else if (Math.abs(N.get(t).reduce((s, x, j) => s + x * N.get(o)[j], 0)) > cos) par.set(find(t), find(o));
  }
  const seg = new Map();
  for (const t of shell.tris) {
    const r = find(t);
    let s = seg.get(r);
    if (!s) seg.set(r, (s = { tris: [], lo: [9, 9, 9], hi: [-9, -9, -9], nx: 0 }));
    s.tris.push(t);
    s.nx += Math.abs(N.get(t)[0]);
    for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) {
      const x = P[I[t + k] * 3 + j];
      s.lo[j] = Math.min(s.lo[j], x);
      s.hi[j] = Math.max(s.hi[j], x);
    }
  }
  return [...seg.values()].flatMap((s) => {
    const mx = Math.abs(s.lo[0] + s.hi[0]) / 2;
    const window = mx > 0.45 && mx < 0.75 && s.lo[1] > 0.75 && s.hi[1] < 1.1 && s.lo[2] > -0.75 && s.hi[2] < 0.85 && s.nx / s.tris.length > 0.5;
    // 前照灯のレンズ面（C字の灯体。このモデル固有の位置）
    const lens = mx > 0.55 && mx < 0.8 && Math.abs(s.lo[1] - 0.38) < 0.012 && s.lo[2] < -1.95 && s.hi[2] < -1.55;
    return s.tris.map((t) => [lens ? 'lamp' : window ? 'glass' : (P[I[t] * 3 + 1] + P[I[t + 1] * 3 + 1] + P[I[t + 2] * 3 + 1]) / 3 < 0.2 ? 'dark' : 'paint', t]);
  });
}

export function splitP1Part(part) {
  const { list, weld } = components(part);
  const shell = part.bucket === 'body' ? list.reduce((a, c) => (c.tris.length > a.tris.length ? c : a)) : null;
  const P = part.positions, I = part.indices;
  return groupBy(part, list.flatMap((c) => {
    if (c === shell) return shellClasses(part, c, weld);
    const cls = p1ComponentClass(part.bucket, c);
    // 後部パネルは上端の細い帯だけを尾灯にする
    if (cls === 'rearPanel') return c.tris.map((t) => [(P[I[t] * 3 + 1] + P[I[t + 1] * 3 + 1] + P[I[t + 2] * 3 + 1]) / 3 > c.hi[1] - 0.05 ? 'tail' : 'dark', t]);
    return c.tris.map((t) => [cls, t]);
  })).map((p) => (p.bucket !== 'body' && p.paintClass === 'caliper' ? { ...p, still: true } : p));
}

// Audi R8: 前後の格子の桟(Carbodyの小部品)を黒に、後ろのレンズ(Glass)を赤に
export function splitR8Part(part, matName) {
  if (part.bucket !== 'body') return [part];
  if (matName === 'Carbody') {
    const { list } = components(part);
    return groupBy(part, list.flatMap((c) => {
      const grille = c.tris.length <= 1000 && Math.abs(c.lo[2] + c.hi[2]) / 2 > 1.4;
      return c.tris.map((t) => [grille ? 'grille' : null, t]);
    }));
  }
  if (matName === 'Glass') {
    const P = part.positions, I = part.indices;
    return groupBy(part, Array.from({ length: I.length / 3 }, (_, i) => [P[I[i * 3] * 3 + 2] > 0 ? 'tail' : null, i * 3]));
  }
  return [part];
}

// タイヤに隙間がある車種だけ、内側に艶なし黒の閉じた芯を足す（meshfixと同じ手法）
export const CORE_VEHICLES = ['audir8', 'ferrari348'];
export function wheelCore(wheelParts, seg = 36, sides = 6) {
  const V = wheelParts.flatMap((p) => Array.from({ length: p.positions.length / 3 }, (_, v) => [p.positions[v * 3], p.positions[v * 3 + 1], p.positions[v * 3 + 2]]));
  const R = V.reduce((m, [, y, z]) => Math.max(m, Math.hypot(y, z)), 0);
  const xs = V.filter(([, y, z]) => Math.hypot(y, z) > R * 0.85).map(([x]) => x).sort((a, b) => a - b);
  const q = (f) => xs[Math.floor((xs.length - 1) * f)];
  const cx = (q(0.04) + q(0.96)) / 2, half = (q(0.96) - q(0.04)) * 0.32;
  const r0 = R * 0.70, r1 = R * 0.945, rc = (r0 + r1) / 2, b = (r1 - r0) / 2;
  const pos = [], nrm = [], idx = [];
  for (let i = 0; i < seg; i++) {
    const c = Math.cos(i / seg * Math.PI * 2), s = Math.sin(i / seg * Math.PI * 2);
    for (let k = 0; k < sides; k++) {
      const t = k / sides * Math.PI * 2, r = rc + b * Math.sin(t);
      pos.push(cx + half * Math.cos(t), r * c, r * s);
      nrm.push(Math.cos(t), Math.sin(t) * c, Math.sin(t) * s);
      const v0 = i * sides + k, v1 = i * sides + (k + 1) % sides, w0 = ((i + 1) % seg) * sides + k, w1 = ((i + 1) % seg) * sides + (k + 1) % sides;
      idx.push(v0, v1, w0, v1, w1, w0);
    }
  }
  return { bucket: wheelParts[0].bucket, mat: -1, paintClass: 'core', positions: new Float32Array(pos), normals: new Float32Array(nrm), uvs: new Float32Array(pos.length / 3 * 2), indices: new Uint32Array(idx) };
}
