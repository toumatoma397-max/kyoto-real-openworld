// 黒の200ccクラス・フルカウル（独自デザイン。ロゴなし・人なし）。前方は -Z
export function createBike(pc, app, parent) {
  const std = (r, g, b, metal, gloss, glow) => {
    const m = new pc.StandardMaterial();
    m.useMetalness = true; m.diffuse = new pc.Color(r, g, b); m.metalness = metal; m.gloss = gloss;
    if (glow) m.emissive = new pc.Color(...glow);
    m.update(); return m;
  };
  const paint = std(0.02, 0.022, 0.025, 0.35, 0.88), matte = std(0.035, 0.035, 0.04, 0, 0.35),
    tire = std(0.025, 0.025, 0.025, 0, 0.2), metal = std(0.6, 0.62, 0.65, 0.9, 0.7),
    glass = std(0.08, 0.1, 0.13, 0.6, 0.95), lamp = std(0.9, 0.95, 1, 0, 0.9, [1.6, 1.7, 1.8]),
    tail = std(0.5, 0.02, 0.02, 0, 0.8, [1.2, 0.05, 0.03]);
  const add = (geomOrType, mat, pos, scale = [1, 1, 1], rot = [0, 0, 0], to = parent) => {
    const e = new pc.Entity();
    if (typeof geomOrType === 'string') e.addComponent('render', { type: geomOrType, material: mat });
    else e.addComponent('render', { meshInstances: [new pc.MeshInstance(geomOrType, mat)] });
    e.setLocalPosition(...pos); e.setLocalScale(...scale); e.setLocalEulerAngles(...rot); to.addChild(e); return e;
  };
  // 断面 [z, 下y, 上y, 半幅] を連ねた面取り外装
  const hull = (secs, mat) => {
    const P = [], I = [];
    const ring = ([z, b, t, w]) => { const h = t - b; return [[-w * 0.6, b], [w * 0.6, b], [w, b + h * 0.3], [w, b + h * 0.65], [w * 0.5, t], [-w * 0.5, t], [-w, b + h * 0.65], [-w, b + h * 0.3]].map(([x, y]) => [x, y, z]); };
    const tri = (a, b, c) => { const n = P.length / 3; P.push(...a, ...b, ...c); I.push(n, n + 1, n + 2); };
    const R = secs.map(ring);
    for (let s = 0; s < R.length - 1; s++) for (let k = 0; k < 8; k++) {
      const a = R[s][k], b = R[s][(k + 1) % 8], c = R[s + 1][k], d = R[s + 1][(k + 1) % 8];
      tri(a, b, c); tri(b, d, c);
    }
    for (let k = 1; k < 7; k++) { tri(R[0][0], R[0][k + 1], R[0][k]); const L = R[R.length - 1]; tri(L[0], L[k], L[k + 1]); }
    const mesh = new pc.Mesh(app.graphicsDevice);
    mesh.setPositions(P); mesh.setNormals(pc.calculateNormals(P, I)); mesh.setIndices(I); mesh.update();
    return add(mesh, mat, [0, 0, 0]);
  };
  const bar = (mat, a, b, r) => { // 2点を結ぶ丸棒 (y,z は同一面、x指定)
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], len = Math.hypot(...d);
    const e = add('cylinder', mat, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], [r * 2, len, r * 2]);
    e.setLocalRotation(new pc.Quat().setFromDirections(pc.Vec3.UP, new pc.Vec3(...d).normalize()));
    return e;
  };
  const torus = pc.Mesh.fromGeometry(app.graphicsDevice, new pc.TorusGeometry({ ringRadius: 0.235, tubeRadius: 0.065, segments: 28, sides: 10 }));
  const wheels = [[-0.68, 0.11], [0.68, 0.14]].map(([z, width]) => {
    const w = new pc.Entity(); w.setLocalPosition(0, 0.3, z); parent.addChild(w);
    add(torus, tire, [0, 0, 0], [1, width / 0.13, 1], [0, 0, 90], w);
    add('cylinder', metal, [0, 0, 0], [0.09, width + 0.06, 0.09], [0, 0, 90], w);
    for (let i = 0; i < 5; i++) add('box', matte, [0, 0, 0], [0.035, 0.36, 0.028], [i * 36, 0, 0], w);
    add('cylinder', metal, [width / 2, 0, 0], [0.24, 0.012, 0.24], [0, 0, 90], w);
    return w;
  });
  for (const x of [-0.085, 0.085]) {
    bar(metal, [x, 0.3, -0.68], [x, 0.94, -0.4], 0.025);   // フロントフォーク
    bar(matte, [x, 0.3, 0.68], [x, 0.45, 0.12], 0.03);     // スイングアーム
    bar(matte, [x * 1.5, 0.98, -0.39], [x * 3.8, 0.95, -0.34], 0.017); // ハンドル
    bar(matte, [x * 2, 0.95, -0.56], [x * 3.6, 1.08, -0.56], 0.01);    // ミラー
    add('sphere', paint, [x * 3.8, 1.09, -0.56], [0.13, 0.07, 0.05]);
    bar(metal, [x * 1.5, 0.36, 0.2], [x * 2.7, 0.36, 0.2], 0.015);     // ステップ
  }
  hull([[-0.82, 0.66, 0.76, 0.05], [-0.66, 0.55, 0.92, 0.17], [-0.42, 0.42, 0.96, 0.21], [-0.12, 0.36, 0.78, 0.19], [0.08, 0.34, 0.6, 0.14]], paint); // 前カウル
  hull([[-0.42, 0.8, 0.95, 0.13], [-0.18, 0.76, 1.06, 0.18], [0.14, 0.72, 0.9, 0.1]], paint);   // タンク
  hull([[0.12, 0.72, 0.82, 0.12], [0.42, 0.73, 0.84, 0.11], [0.5, 0.78, 0.89, 0.08]], matte);   // シート
  hull([[0.38, 0.66, 0.82, 0.12], [0.72, 0.78, 0.95, 0.08], [0.94, 0.88, 0.95, 0.025]], paint); // テール
  hull([[-0.2, 0.2, 0.44, 0.1], [0, 0.18, 0.56, 0.15], [0.26, 0.26, 0.55, 0.11]], matte);       // エンジン
  hull([[-0.68, 0.91, 0.93, 0.13], [-0.52, 0.98, 1.14, 0.075]], glass);                        // スクリーン
  hull([[-0.64, 0.45, 0.51, 0.07], [-0.5, 0.45, 0.52, 0.09]], paint);                          // 前フェンダー
  add('box', lamp, [0, 0.74, -0.815], [0.13, 0.05, 0.03]);
  add('box', tail, [0, 0.91, 0.945], [0.07, 0.035, 0.02]);
  bar(matte, [0.12, 0.28, 0], [0.17, 0.34, 0.45], 0.028);
  bar(metal, [0.17, 0.34, 0.42], [0.2, 0.47, 0.86], 0.06);
  bar(matte, [0, 0.82, 0.8], [0, 0.58, 0.98], 0.015);
  return { spin(dist) { for (const w of wheels) w.rotateLocal(-dist / 0.3 * pc.math.RAD_TO_DEG, 0, 0); } };
}
