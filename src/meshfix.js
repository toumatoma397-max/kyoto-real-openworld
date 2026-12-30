// Meshy由来の車輪の透けを読み込み時に裏打ちする（gapfix2: タイヤ断面ソリッド芯）（light/mid/full共通。アセットと既存の形状は変えない）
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

// タイヤ断面に沿う閉じたソリッド芯＋ハブ遮蔽板（車軸=X、原点=車軸中心）。
// gapfix1の芯は幅がタイヤの約55%しかなく、サイドウォール内側の空洞が
// 斜め視点で透けて見えた（透摩実機報告）。ここではタイヤ頂点から半径ごとの
// 左右端を測って断面プロファイルを作り、側面のすぐ内側まで芯を広げる。
// 芯はタイヤ部品に結合するので描画回数は増えず、素材もタイヤの艶なし黒。
function liner(tire, rim, inset, seg = 36) {
  const sorted = (p, f) => Array.from({ length: p.positions.length / 3 }, (_, v) => f(p.positions, v * 3)).sort((a, b) => a - b);
  const q = (arr, f) => arr[Math.floor((arr.length - 1) * f)];
  const rad = (p, i) => Math.hypot(p[i + 1], p[i + 2]);
  const T = tire.positions;
  const xs = sorted(tire, (p, i) => p[i]);
  const xLo = q(xs, 0.01), xHi = q(xs, 0.99), cx = (xLo + xHi) / 2;
  // 内径: タイヤ内周とリム外周の小さい方からさらに内側へ（リムと重ねて隙間を消す）
  const r0 = Math.min(q(sorted(tire, rad), 0.01), q(sorted(rim, rad), 0.98)) - inset;
  // 外径は角度ごとのタイヤ外周に合わせる（偏心や欠けがあっても輪郭からはみ出さない）
  const outer = new Array(seg).fill(0);
  for (let v = 0; v < T.length; v += 3) {
    const i = Math.round((Math.atan2(T[v + 2], T[v + 1]) / (Math.PI * 2) + 1) * seg) % seg;
    outer[i] = Math.max(outer[i], rad(T, v));
  }
  const outerSorted = [...outer].filter((r) => r > 0).sort((a, b) => a - b);
  const outerMed = q(outerSorted, 0.5);
  for (let i = 0; i < seg; i++) if (!outer[i]) outer[i] = outerMed;
  // 半径ビンごとにタイヤの左右端を測る（GT-Rの左右非対称もそのまま拾う）
  const step = 0.015, bins = [];
  for (let rb = r0 + step / 2; rb < outerMed; rb += step) {
    const xa = [];
    for (let v = 0; v < T.length; v += 3) if (Math.abs(rad(T, v) - rb) < step * 0.8) xa.push(T[v]);
    xa.sort((a, b) => a - b);
    bins.push(xa.length >= 8 ? { r: rb, lo: q(xa, 0.02), hi: q(xa, 0.98) } : { r: rb, lo: null, hi: null });
  }
  // 欠けたビンは補間し、左右端は3mm内側へ寄せて表面からのはみ出しを抑える
  const known = bins.filter((b) => b.lo !== null);
  for (const b of bins) {
    if (b.lo !== null) continue;
    const near = known.reduce((a, k) => (Math.abs(k.r - b.r) < Math.abs(a.r - b.r) ? k : a), known[0]);
    b.lo = near.lo; b.hi = near.hi;
  }
  for (let i = 0; i < bins.length; i++) {
    const w = [bins[Math.max(0, i - 1)], bins[i], bins[Math.min(bins.length - 1, i + 1)]];
    bins[i].loS = Math.min(...w.map((b) => b.lo)) + 0.003;
    bins[i].hiS = Math.max(...w.map((b) => b.hi)) - 0.003;
    if (bins[i].hiS - bins[i].loS < 0.02) { bins[i].loS = cx - 0.01; bins[i].hiS = cx + 0.01; }
  }
  // 断面プロファイル（閉ループ）: 左側面を上がり、トレッドを渡り、右側面を下り、内周で閉じる
  const top = bins[bins.length - 1];
  const prof = [
    ...bins.map((b) => [b.loS, b.r]),
    [cx - (cx - top.loS) * 0.45, outerMed - 0.004],
    [cx + (top.hiS - cx) * 0.45, outerMed - 0.004],
    ...[...bins].reverse().map((b) => [b.hiS, b.r]),
    [cx + (bins[0].hiS - cx) * 0.55, r0 - 0.012],
    [cx - (cx - bins[0].loS) * 0.55, r0 - 0.012],
  ];
  const n = prof.length, rc = (r0 + outerMed) / 2;
  // プロファイル法線（外向き）
  const profN = prof.map(([x, r], k) => {
    const [px, pr] = prof[(k - 1 + n) % n], [nx, nr] = prof[(k + 1) % n];
    let vx = nr - pr, vr = -(nx - px);
    const l = Math.hypot(vx, vr) || 1; vx /= l; vr /= l;
    if (vx * (x - cx) + vr * (r - rc) < 0) { vx = -vx; vr = -vr; }
    return [vx, vr];
  });
  const pos = [], nrm = [], uv = [], idx = [], base = T.length / 3;
  let floor = Infinity;
  for (let v = 1; v < T.length; v += 3) floor = Math.min(floor, T[v] + 0.002);
  for (let i = 0; i < seg; i++) {
    const c = Math.cos(i / seg * Math.PI * 2), s = Math.sin(i / seg * Math.PI * 2);
    const near = [-2, -1, 0, 1, 2].map((d) => outer[(i + d + seg) % seg]).sort((a, b) => a - b);
    // 外周のスパイク頂点に芯が引っ張られて膨らまないよう中央値で均す
    const rTop = Math.min(Math.max(near[2], outerMed * 0.97), outerMed * 1.04) - 0.005;
    const scale = (rTop - r0) / Math.max(0.01, outerMed - 0.005 - r0);
    for (let k = 0; k < n; k++) {
      const [x, rb] = prof[k];
      const r = rb > r0 ? r0 + (rb - r0) * scale : rb;
      pos.push(x, Math.max(floor, r * c), r * s); // 接地面より下へ出さない
      nrm.push(profN[k][0], profN[k][1] * c, profN[k][1] * s);
      uv.push(0, 0);
      const v0 = base + i * n + k, v1 = base + i * n + (k + 1) % n;
      const w0 = base + ((i + 1) % seg) * n + k, w1 = base + ((i + 1) % seg) * n + (k + 1) % n;
      idx.push(v0, v1, w0, v1, w1, w0);
    }
  }
  // ハブ遮蔽板: 芯の内径まで届く薄い円盤（閉じた円柱）。スポーク間から
  // 反対側へ抜ける視線をブレーキディスク状に遮る。タイヤ部品と一緒に回る
  const discR = r0 + 0.01, discBase = base + seg * n;
  for (const dx of [-0.005, 0.005]) {
    pos.push(cx + dx, 0, 0); nrm.push(Math.sign(dx), 0, 0); uv.push(0, 0);
    for (let i = 0; i < seg; i++) {
      const c = Math.cos(i / seg * Math.PI * 2), s = Math.sin(i / seg * Math.PI * 2);
      pos.push(cx + dx, Math.max(floor, discR * c), discR * s);
      nrm.push(Math.sign(dx), 0, 0); uv.push(0, 0);
    }
  }
  const c0 = discBase, c1 = discBase + seg + 1;
  for (let i = 0; i < seg; i++) {
    const j = (i + 1) % seg;
    idx.push(c0, c0 + 1 + j, c0 + 1 + i);            // 左キャップ
    idx.push(c1, c1 + 1 + i, c1 + 1 + j);            // 右キャップ
    idx.push(c0 + 1 + i, c0 + 1 + j, c1 + 1 + i);    // 外周帯
    idx.push(c0 + 1 + j, c1 + 1 + j, c1 + 1 + i);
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
