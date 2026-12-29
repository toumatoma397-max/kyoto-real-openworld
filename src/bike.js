// 黒の200ccクラス・フルカウル（独自デザイン。ロゴ・文字・人なし）。前方は -Z
// 形状は素材ごとに1メッシュへ結合し、描画回数を抑える
const V = (a, b) => [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
const X = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const U = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };

export function bikeGeometry() {
  const parts = [];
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
      const a = pts[i - 1], b = pts[i], d = U(V(a, b)), u = U(X(Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], d)), v = X(d, u);
      skin(g, mat, [[a, r0], [b, r1]].map(([p, r]) => ang(10).map((t) => p.map((c, k) => c + r * (Math.cos(t) * u[k] + Math.sin(t) * v[k])))));
    }
  };
  // YZ面の輪（タイヤ・ディスク・フェンダー）。wx=幅の半分、rr=厚みの半分
  const hoop = (g, mat, c, R, wx, rr, from = 0, to = Math.PI * 2) => {
    const closed = to - from >= Math.PI * 2 - 1e-6, n = closed ? 32 : 16;
    skin(g, mat, Array.from({ length: closed ? n : n + 1 }, (_, i) => {
      const th = from + (to - from) * i / n;
      return ang(12).map((a) => { const r = R + rr * Math.sin(a); return [c[0] + wx * Math.cos(a), c[1] + r * Math.cos(th), c[2] + r * Math.sin(th)]; });
    }), closed);
  };

  const wheels = [[-0.68, 0.06, -0.064, 0.15], [0.68, 0.082, 0.09, 0.115]].map(([z, w, dx, dr]) => {
    const g = {};
    hoop(g, 'tire', [0, 0, 0], 0.233, w, 0.067);
    hoop(g, 'matte', [0, 0, 0], 0.172, w * 0.7, 0.014);
    tube(g, 'matte', [[-0.085, 0, 0], [0.085, 0, 0]], 0.036);
    for (const a of ang(6)) tube(g, 'matte', [[0, 0, 0], [0, 0.17 * Math.cos(a), 0.17 * Math.sin(a)]], 0.018, 0.012);
    hoop(g, 'metal', [dx, 0, 0], dr, 0.004, 0.022);
    for (const a of ang(6)) tube(g, 'metal', [[dx * 0.5, 0, 0], [dx, dr * Math.cos(a + 0.4), dr * Math.sin(a + 0.4)]], 0.008);
    return { z, g };
  });

  const s = {};
  parts.length = 0; // 以降は車体のみ接続を確認する
  hull(s, 'paint', [[-0.87, 0.73, 0.8, 0.03], [-0.8, 0.67, 0.91, 0.12], [-0.62, 0.62, 1.0, 0.19], [-0.4, 0.54, 0.98, 0.21], [-0.2, 0.5, 0.86, 0.19], [-0.02, 0.56, 0.74, 0.11]]); // 上カウル
  hull(s, 'paint', [[-0.37, 0.48, 0.66, 0.1], [-0.28, 0.25, 0.73, 0.18], [-0.04, 0.17, 0.67, 0.185], [0.16, 0.19, 0.48, 0.135], [0.3, 0.26, 0.34, 0.05]], 3); // 下カウル
  hull(s, 'matte', [[-0.28, 0.34, 0.72, 0.1], [0.04, 0.28, 0.78, 0.125], [0.24, 0.34, 0.66, 0.09]], 4); // エンジン
  hull(s, 'paint', [[-0.36, 0.8, 0.95, 0.1], [-0.21, 0.74, 1.03, 0.17], [-0.03, 0.72, 1.02, 0.165], [0.12, 0.69, 0.9, 0.11], [0.2, 0.69, 0.81, 0.08]], 2.3); // タンク
  hull(s, 'matte', [[0.12, 0.7, 0.81, 0.09], [0.26, 0.69, 0.79, 0.13], [0.42, 0.72, 0.82, 0.11], [0.52, 0.76, 0.87, 0.08]]); // シート
  hull(s, 'paint', [[0.06, 0.52, 0.73, 0.1], [0.3, 0.6, 0.73, 0.11], [0.54, 0.71, 0.81, 0.07]], 3); // シート下
  hull(s, 'paint', [[0.42, 0.71, 0.84, 0.09], [0.62, 0.74, 0.93, 0.11], [0.82, 0.83, 0.97, 0.075], [0.97, 0.9, 0.95, 0.025]]); // テール
  hull(s, 'matte', [[0.5, 0.86, 0.93, 0.05], [0.62, 0.89, 0.965, 0.07], [0.74, 0.92, 0.985, 0.045]]); // 後席
  hull(s, 'glass', [[-0.74, 0.9, 0.95, 0.11], [-0.62, 0.95, 1.08, 0.105], [-0.51, 1.03, 1.13, 0.075], [-0.46, 1.09, 1.135, 0.035]], 2.2); // スクリーン
  hull(s, 'lamp', [[-0.885, 0.745, 0.79, 0.055], [-0.825, 0.72, 0.81, 0.11]], 3);
  hull(s, 'tail', [[0.945, 0.905, 0.945, 0.035], [0.99, 0.915, 0.94, 0.022]], 3);
  hoop(s, 'paint', [0, 0.3, -0.68], 0.317, 0.072, 0.014, -1.0, 0.85); // 前フェンダー
  for (const k of [-1, 1]) {
    const x = (v) => v * k;
    tube(s, 'metal', [[x(0.095), 0.3, -0.68], [x(0.095), 0.58, -0.567]], 0.02);
    tube(s, 'matte', [[x(0.095), 0.54, -0.583], [x(0.095), 0.92, -0.43]], 0.028);
    tube(s, 'matte', [[x(0.06), 0.62, -0.68], [x(0.095), 0.54, -0.583]], 0.01);    // フェンダー支持
    tube(s, 'matte', [[x(0.11), 0.45, 0.12], [x(0.11), 0.3, 0.68]], 0.032, 0.026); // スイングアーム
    tube(s, 'matte', [[x(0.08), 0.86, -0.4], [x(0.12), 0.45, 0.12]], 0.03);       // フレーム
    tube(s, 'matte', [[x(0.09), 0.93, -0.43], [x(0.3), 0.93, -0.36]], 0.014);     // ハンドル
    tube(s, 'tire', [[x(0.28), 0.93, -0.366], [x(0.38), 0.93, -0.335]], 0.023);   // グリップ
    tube(s, 'matte', [[x(0.14), 0.9, -0.62], [x(0.29), 1.04, -0.57]], 0.011);     // ミラー支柱
    tube(s, 'paint', [[x(0.26), 1.05, -0.57], [x(0.36), 1.075, -0.56]], 0.028, 0.04);
    tube(s, 'metal', [[x(0.1), 0.36, 0.18], [x(0.23), 0.36, 0.2]], 0.016);        // ステップ
    tube(s, 'matte', [[x(0.07), 0.42, -0.62], [x(0.095), 0.4, -0.643]], 0.03);    // キャリパー
  }
  tube(s, 'matte', [[-0.12, 0.3, -0.68], [0.12, 0.3, -0.68]], 0.016);
  tube(s, 'matte', [[-0.12, 0.3, 0.68], [0.12, 0.3, 0.68]], 0.018);
  tube(s, 'matte', [[-0.11, 0.45, 0.12], [0.11, 0.45, 0.12]], 0.03);
  tube(s, 'matte', [[0, 0.42, 0.2], [0, 0.72, 0.3]], 0.03);                       // リアサス
  tube(s, 'matte', [[0, 0.42, 0.2], [0, 0.45, 0.12]], 0.03);
  tube(s, 'metal', [[0.08, 0.36, -0.24], [0.13, 0.21, -0.02], [0.14, 0.23, 0.22], [0.17, 0.31, 0.42]], 0.028); // 排気管
  tube(s, 'matte', [[0.17, 0.31, 0.4], [0.195, 0.45, 0.84]], 0.05, 0.068);        // マフラー
  tube(s, 'metal', [[0.195, 0.45, 0.84], [0.198, 0.46, 0.87]], 0.056);
  tube(s, 'matte', [[0.18, 0.4, 0.68], [0.08, 0.72, 0.5]], 0.012);                // マフラー吊り
  tube(s, 'matte', [[0, 0.84, 0.8], [0, 0.6, 0.99]], 0.02);                       // リアステー
  return { body: s, wheels, parts };
}

function normals(m) {
  const P = m.positions, N = new Array(P.length).fill(0);
  for (let i = 0; i < m.indices.length; i += 3) {
    const t = m.indices.slice(i, i + 3), [a, b, c] = t.map((q) => P.slice(q * 3, q * 3 + 3)), n = X(V(a, b), V(a, c));
    for (const q of t) for (let k = 0; k < 3; k++) N[q * 3 + k] += n[k];
  }
  for (let i = 0; i < N.length; i += 3) N.splice(i, 3, ...U(N.slice(i, i + 3)));
  return N;
}

export function createBike(pc, app, parent) {
  const std = (r, g, b, metalness, gloss, glow) => {
    const m = Object.assign(new pc.StandardMaterial(), { useMetalness: true, diffuse: new pc.Color(r, g, b), metalness, gloss });
    if (glow) m.emissive = new pc.Color(...glow);
    m.update(); return m;
  };
  const mats = {
    paint: std(0.025, 0.027, 0.032, 0.5, 0.86), matte: std(0.045, 0.046, 0.05, 0.3, 0.45), tire: std(0.022, 0.022, 0.022, 0, 0.18),
    metal: std(0.32, 0.33, 0.35, 0.9, 0.7), glass: std(0.12, 0.16, 0.2, 0.7, 0.95),
    lamp: std(0.9, 0.95, 1, 0, 0.9, [1.3, 1.4, 1.5]), tail: std(0.5, 0.02, 0.02, 0, 0.8, [1, 0.04, 0.03]),
  };
  const attach = (group, to) => {
    const list = Object.entries(group).map(([k, d]) => {
      const mesh = new pc.Mesh(app.graphicsDevice);
      mesh.setPositions(d.positions); mesh.setNormals(normals(d)); mesh.setIndices(d.indices); mesh.update();
      return new pc.MeshInstance(mesh, mats[k]);
    });
    const e = new pc.Entity();
    e.addComponent('render', { meshInstances: list });
    to.addChild(e); return e;
  };
  const geo = bikeGeometry();
  attach(geo.body, parent);
  // 車輪は操舵ピボット（Y回転）の中にスピン用エンティティ（X回転）を入れる
  const wheels = geo.wheels.map(({ z, g }) => {
    const pivot = new pc.Entity();
    pivot.setLocalPosition(0, 0.3, z);
    parent.addChild(pivot);
    return { pivot, spinE: attach(g, pivot) };
  });
  return {
    spin(dist) { for (const w of wheels) w.spinE.rotateLocal(-dist / 0.3 * pc.math.RAD_TO_DEG, 0, 0); },
    // 前輪だけ見た目の操舵角を付ける（物理・衝突には影響しない）
    setSteer(deg) { wheels[0].pivot.setLocalEulerAngles(0, deg, 0); },
  };
}
