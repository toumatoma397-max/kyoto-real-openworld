// 形状生成の共通プリミティブ（バイク・ライダー共用）。
// 素材ごとに1メッシュへ結合する前提で、group[素材名] = {positions, indices} を育てる。
// parts には各プリミティブの bbox を積む（接続確認用）。
const V = (a, b) => [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
const X = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };

export function createGeometryKit(parts = []) {
  // 断面の列を面で結ぶ。断面は進行方向から見て反時計回り
  const skin = (g, mat, rings, closed = false) => {
    const m = g[mat] || (g[mat] = { positions: [], indices: [] });
    const n = rings[0].length, base = m.positions.length / 3, R = rings.length;
    rings.forEach((r) => r.forEach((p) => m.positions.push(...p)));
    for (let s = 0; s < (closed ? R : R - 1); s++) for (let k = 0; k < n; k++) {
      const a = base + s * n + k, b = base + s * n + (k + 1) % n, c = base + ((s + 1) % R) * n + k, d = base + ((s + 1) % R) * n + (k + 1) % n;
      m.indices.push(a, b, c, b, d, c);
    }
    if (!closed) for (const [r, front] of [[rings[0], true], [rings[R - 1], false]]) {
      const q = m.positions.length / 3;
      r.forEach((p) => m.positions.push(...p));
      for (let k = 1; k < n - 1; k++) m.indices.push(q, q + (front ? k + 1 : k), q + (front ? k : k + 1));
    }
    const pts = rings.flat();
    parts.push({ g, lo: [0, 1, 2].map((i) => Math.min(...pts.map((p) => p[i]))), hi: [0, 1, 2].map((i) => Math.max(...pts.map((p) => p[i]))) });
  };
  const ang = (n) => Array.from({ length: n }, (_, i) => i / n * Math.PI * 2);
  // 曲面の外装。断面 [z, 下y, 上y, 半幅] をCatmull-Romで補間。e が大きいほど角張る
  const hull = (g, mat, secs, e = 2.6) => {
    const S = [];
    for (let i = 0; i < secs.length - 1; i++) {
      const p = [secs[i - 1] || secs[i], secs[i], secs[i + 1], secs[i + 2] || secs[i + 1]];
      for (let j = 0; j < 4; j++) {
        const t = j / 4;
        S.push(p[1].map((_, k) => 0.5 * (2 * p[1][k] + (p[2][k] - p[0][k]) * t + (2 * p[0][k] - 5 * p[1][k] + 4 * p[2][k] - p[3][k]) * t * t + (3 * p[1][k] - p[0][k] - 3 * p[2][k] + p[3][k]) * t ** 3)));
      }
    }
    S.push(secs[secs.length - 1]);
    const pw = (v) => Math.sign(v) * Math.abs(v) ** (2 / e);
    skin(g, mat, S.map(([z, b, t, w]) => ang(20).map((a) => [w * pw(Math.cos(a)), (b + t) / 2 + (t - b) / 2 * pw(Math.sin(a)), z])));
  };
  const tube = (g, mat, pts, r0, r1 = r0) => {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], d = unit(V(a, b)), u = unit(X(Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], d)), v = X(d, u);
      skin(g, mat, [[a, r0], [b, r1]].map(([p, r]) => ang(10).map((t) => p.map((c, k) => c + r * (Math.cos(t) * u[k] + Math.sin(t) * v[k])))));
    }
  };
  // YZ面の輪（タイヤ・ディスク・フェンダー）。wx=幅の半分、rr=厚みの半分
  const hoop = (g, mat, c, R, wx, rr, from = 0, to = Math.PI * 2, seg = 36, crossSeg = 12) => {
    const closed = to - from >= Math.PI * 2 - 1e-6, n = closed ? seg : Math.ceil(seg / 2);
    skin(g, mat, Array.from({ length: closed ? n : n + 1 }, (_, i) => {
      const th = from + (to - from) * i / n;
      return ang(crossSeg).map((a) => { const r = R + rr * Math.sin(a); return [c[0] + wx * Math.cos(a), c[1] + r * Math.cos(th), c[2] + r * Math.sin(th)]; });
    }), closed);
  };
  // 楕円体（ヘルメット・肩・膝など）
  const ball = (g, mat, c, r, scale = [1, 1, 1]) => {
    const rings = [];
    for (let i = 0; i <= 10; i++) {
      const phi = i / 10 * Math.PI, rr = Math.max(Math.sin(phi), 0.001);
      rings.push(ang(16).map((a) => [c[0] + r * scale[0] * rr * Math.cos(a),
        c[1] + r * scale[1] * Math.cos(phi), c[2] + r * scale[2] * rr * Math.sin(a)]));
    }
    skin(g, mat, rings);
  };
  // 向き付き直方体。basis は [x軸, y軸, z軸]（単位ベクトル）、size は各軸の半分
  const box = (g, mat, c, size, basis = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) => {
    const corner = (sx, sy, sz) => c.map((v, k) => v + sx * size[0] * basis[0][k] + sy * size[1] * basis[1][k] + sz * size[2] * basis[2][k]);
    const ring = (sx) => [corner(sx, -1, -1), corner(sx, 1, -1), corner(sx, 1, 1), corner(sx, -1, 1)];
    skin(g, mat, [ring(-1), ring(1)]);
  };
  const boxX = (g, mat, c, sx, sy, sz, rx = 0) => { // X軸まわり回転（前後傾き）
    const co = Math.cos(rx), si = Math.sin(rx);
    box(g, mat, c, [sx / 2, sy / 2, sz / 2], [[1, 0, 0], [0, co, si], [0, -si, co]]);
  };
  return { skin, hull, tube, hoop, ball, box, boxX, ang, parts };
}

// 頂点法線（面法線の面積重み平均を正規化）
export function geometryNormals(m) {
  const P = m.positions, N = new Array(P.length).fill(0);
  for (let i = 0; i < m.indices.length; i += 3) {
    const t = m.indices.slice(i, i + 3), [a, b, c] = t.map((q) => P.slice(q * 3, q * 3 + 3)), n = X(V(a, b), V(a, c));
    for (const q of t) for (let k = 0; k < 3; k++) N[q * 3 + k] += n[k];
  }
  for (let i = 0; i < N.length; i += 3) N.splice(i, 3, ...unit(N.slice(i, i + 3)));
  return N;
}
