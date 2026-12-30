// Meshy由来の車輪の透けを読み込み時に裏打ちする（light/mid/full共通。アセットと既存の形状は変えない）
// boundaryEdges は検査用
const key = (p, v, q) => `${Math.round(p[v * 3] / q)},${Math.round(p[v * 3 + 1] / q)},${Math.round(p[v * 3 + 2] / q)}`;

// 位置で溶接したときの境界辺（片側にしか面がない辺）。戻り値は元の頂点番号の組
export function boundaryEdges(part, q = 0.0015) {
  const id = new Map(), rep = [];
  const w = Array.from({ length: part.positions.length / 3 }, (_, v) => {
    const k = key(part.positions, v, q);
    if (!id.has(k)) { id.set(k, rep.length); rep.push(v); }
    return id.get(k);
  });
  const E = new Map();
  for (let t = 0; t < part.indices.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = w[part.indices[t + e]], b = w[part.indices[t + (e + 1) % 3]];
    if (a === b) continue;
    const k = a < b ? a * 1e7 + b : b * 1e7 + a;
    const s = E.get(k);
    if (s) s.n++; else E.set(k, { n: 1, a, b });
  }
  return [...E.values()].filter((e) => e.n === 1).map((e) => [rep[e.a], rep[e.b]]);
}

const append = (part, pos, nrm, uv, idx) => {
  const join = (T, a, b) => { const out = new T(a.length + b.length); out.set(a); out.set(b, a.length); return out; };
  part.positions = join(Float32Array, part.positions, pos);
  part.normals = join(Float32Array, part.normals, nrm);
  part.uvs = join(Float32Array, part.uvs, uv);
  part.indices = join(Uint32Array, part.indices, idx);
};

// タイヤの内側に収まる閉じたドーナツ形の芯（車軸=X、原点=車軸中心）。
// 切り分けや減面で開いた穴の奥が、背景ではなくゴム色になる
function liner(tire, rim, inset, seg = 32, sides = 6) {
  const sorted = (p, f) => Array.from({ length: p.positions.length / 3 }, (_, v) => f(p.positions, v * 3)).sort((a, b) => a - b);
  const q = (arr, f) => arr[Math.floor((arr.length - 1) * f)];
  const rad = (p, i) => Math.hypot(p[i + 1], p[i + 2]);
  const r0 = q(sorted(rim, rad), 0.98) - inset;
  // 外径は角度ごとのタイヤ外周に合わせる（偏心や欠けがあっても輪郭からはみ出さない）
  const outer = new Array(seg).fill(0), T = tire.positions;
  for (let v = 0; v < T.length; v += 3) {
    const i = Math.round((Math.atan2(T[v + 2], T[v + 1]) / (Math.PI * 2) + 1) * seg) % seg;
    outer[i] = Math.max(outer[i], rad(T, v));
  }
  const xs = sorted(tire, (p, i) => p[i]);
  const cx = (q(xs, 0.04) + q(xs, 0.96)) / 2, a = (q(xs, 0.96) - q(xs, 0.04)) * 0.3;
  const pos = [], nrm = [], uv = [], idx = [], base = tire.positions.length / 3, n = sides;
  let floor = Infinity;
  for (let v = 1; v < T.length; v += 3) floor = Math.min(floor, T[v] + 0.002);
  for (let i = 0; i < seg; i++) {
    const c = Math.cos(i / seg * Math.PI * 2), s = Math.sin(i / seg * Math.PI * 2);
    const near = [-2, -1, 0, 1, 2].map((d) => outer[(i + d + seg) % seg]);
    const r1 = Math.max(r0 + 0.004, Math.max(...near) - 0.016);
    const rc = (r0 + r1) / 2, b = (r1 - r0) / 2;
    for (let k = 0; k < n; k++) {
      const t = k / n * Math.PI * 2, r = rc + b * Math.sin(t);
      pos.push(cx + a * Math.cos(t), Math.max(floor, r * c), r * s); // 接地面より下へ出さない
      nrm.push(Math.cos(t), Math.sin(t) * c, Math.sin(t) * s);
      uv.push(0, 0);
      const v0 = base + i * n + k, v1 = base + i * n + (k + 1) % n;
      const w0 = base + ((i + 1) % seg) * n + k, w1 = base + ((i + 1) % seg) * n + (k + 1) % n;
      idx.push(v0, v1, w0, v1, w1, w0);
    }
  }
  append(tire, pos, nrm, uv, idx);
  return idx.length / 3;
}

// inset: リム外周より内側へ芯を広げる量(m)。GT-Rはリムを縮める補正で隙間が大きい
export const BIKE_LAYOUT = { wheels: [[1, 2], [3, 4]], inset: 0.012 };
export const GTR_LAYOUT = { wheels: [[4, 5], [6, 7], [8, 9], [10, 11]], inset: 0.03 };

export function fixParts(parts, { wheels, inset }) {
  let added = 0;
  for (const [t, r] of wheels) added += liner(parts[t], parts[r], inset);
  return { parts, linerTris: added };
}
