// 黒の200ccクラス・フルカウル＋黒いライダー（独自デザイン。ロゴ・文字なし）。前方は -Z
// 形状は素材ごとに1メッシュへ結合し、描画回数を抑える。
// 構造: sprung（車体・タンク・シート・排気・フォーク上部。サスペンションで沈む）
//       steerUpper / steerLower（操舵軸まわりに前輪・フォーク・ハンドル・ミラーが連動）
//       swing（スイングアーム・チェーン）/ wheels（回転）/ 接地影（車体ルート直下）
const V = (a, b) => [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
const X = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const U = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
// 操舵軸: トップブリッジ付近を通り、キャスター角約22度で前輪接地点の少し前へ抜ける
export const STEER_PIVOT = [0, 0.92, -0.43];
export const STEER_AXIS = U([0, 0.62, 0.25]); // 上向き（正の回転で左へ切れる）
export const WHEEL_R = 0.3;
export const RIDER_HIP = [0, 0.88, 0.34];   // 上体の支点（シート上）
export const RIDER_NECK = [0, 1.31, -0.07]; // 頭の支点
// ライダーの姿勢: コーナーで上体を内側へ入れ、頭は水平に戻しつつ
// 進行方向（コーナーの先）へ曲げる。高速では伏せる
export function riderPose(leanDeg = 0, steerDeg = 0, kmh = 0) {
  const lean = Math.max(-42, Math.min(42, leanDeg));
  const tuck = Math.max(0, Math.min(1, (Math.abs(kmh) - 40) / 100));
  return {
    upperRoll: lean * 0.16,                                   // ハングオフ
    upperShiftX: -Math.sin(lean * Math.PI / 180) * 0.14,      // 内側へ腰をずらす（左旋回=左=-X）
    upperPitch: -tuck * 7,                                    // 高速で伏せる
    headRoll: -lean * 0.52,                                   // 頭は水平に近づける
    headYaw: Math.max(-38, Math.min(38, steerDeg * 0.9 + lean * 0.38)), // コーナーの先を見る
    headPitch: 9 - tuck * 5,                                  // 伏せても前を見る
  };
}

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

  // ---- 車輪（前: 細め+大径ディスク / 後: 太め+スプロケット） ----
  const wheels = [[-0.68, 0.058, -0.066, 0.15, false], [0.68, 0.082, 0.088, 0.115, true]].map(([z, w, dx, dr, rear]) => {
    const g = {};
    hoop(g, 'tire', [0, 0, 0], 0.228, w, 0.072, 0, Math.PI * 2, 60, 18); // 細分化して丸く
    // トレッドブロック（左右交互に少し振って溝らしく見せる。回転が見える）
    for (let i = 0; i < 40; i++) {
      const th = i / 40 * Math.PI * 2, r = [0, Math.cos(th), Math.sin(th)], t = [0, -Math.sin(th), Math.cos(th)];
      for (const k of [-1, 1]) {
        const c = [k * w * 0.5, r[1] * 0.297, r[2] * 0.297];
        box(g, 'tire', c, [w * 0.44, 0.005, 0.02], [[1, 0, 0], r, t]);
      }
    }
    // サイドウォールとリムの境目（わずかに明るい輪でタイヤの丸みを読む）
    for (const k of [-1, 1]) hoop(g, 'rubber2', [k * w * 0.92, 0, 0], 0.205, 0.006, 0.02);
    hoop(g, 'darkMetal', [0, 0, 0], 0.172, w * 0.72, 0.016); // リム
    for (const k of [-1, 1]) hoop(g, 'metal', [k * w * 0.72, 0, 0], 0.186, 0.004, 0.008); // リムの縁
    tube(g, 'darkMetal', [[-0.085, 0, 0], [0.085, 0, 0]], 0.037); // ハブ
    for (let i = 0; i < 5; i++) { // 5本スポーク（2股）
      const a = i / 5 * Math.PI * 2;
      for (const off of [-0.16, 0.16])
        tube(g, 'darkMetal', [[0, 0.02 * Math.cos(a), 0.02 * Math.sin(a)],
          [0, 0.168 * Math.cos(a + off), 0.168 * Math.sin(a + off)]], 0.017, 0.011);
    }
    hoop(g, 'metal', [dx, 0, 0], dr, 0.004, 0.024); // ブレーキディスク
    hoop(g, 'darkMetal', [dx, 0, 0], dr - 0.045, 0.006, 0.012); // ディスクの内周（キャリア）
    for (const a of ang(6)) tube(g, 'darkMetal', [[dx * 0.45, 0, 0], [dx, (dr - 0.04) * Math.cos(a + 0.4), (dr - 0.04) * Math.sin(a + 0.4)]], 0.009);
    if (rear) { // スプロケット（左側）とチェーンの噛み合い部
      hoop(g, 'darkMetal', [-0.102, 0, 0], 0.088, 0.005, 0.014);
      for (const a of ang(5)) tube(g, 'darkMetal', [[-0.07, 0, 0], [-0.102, 0.08 * Math.cos(a), 0.08 * Math.sin(a)]], 0.01);
    }
    return { z, g };
  });

  // ---- 車体（サスペンションで沈む側） ----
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
  // 左右2灯のヘッドライト + 上の細いデイライト
  for (const k of [-1, 1]) {
    tube(s, 'lamp', [[k * 0.075, 0.775, -0.845], [k * 0.085, 0.765, -0.885]], 0.038, 0.032);
    tube(s, 'matte', [[k * 0.075, 0.775, -0.83], [k * 0.075, 0.775, -0.852]], 0.046);
  }
  tube(s, 'lamp', [[-0.1, 0.845, -0.815], [0.1, 0.845, -0.815]], 0.011);
  hull(s, 'tail', [[0.945, 0.905, 0.945, 0.035], [0.99, 0.915, 0.94, 0.022]], 3);
  boxX(s, 'matte', [0, 0.52, -0.47], 0.24, 0.3, 0.05, 0.35); // ラジエーター
  for (let i = 0; i < 4; i++) boxX(s, 'darkMetal', [0, 0.44 + i * 0.055, -0.492 + i * 0.019], 0.22, 0.012, 0.012, 0.35);
  tube(s, 'darkMetal', [[0, 1.028, -0.1], [0, 1.045, -0.1]], 0.032); // タンクキャップ
  for (const z of [0.2, 0.3, 0.4]) tube(s, 'rubber2', [[-0.1, 0.795 - Math.abs(z - 0.3) * 0.1, z], [0.1, 0.795 - Math.abs(z - 0.3) * 0.1, z]], 0.004); // シートの縫い目
  // ナンバープレートとステー（文字なし。後ろから見た実在感）
  tube(s, 'matte', [[0, 0.84, 0.82], [0, 0.66, 0.97]], 0.018);
  boxX(s, 'plate', [0, 0.6, 1.0], 0.2, 0.11, 0.012, 0.5);
  boxX(s, 'matte', [0, 0.6, 0.993], 0.215, 0.125, 0.008, 0.5);
  hoop(s, 'paint', [0, 0.3, 0.68], 0.325, 0.085, 0.012, -0.5, 0.75); // リアハガー
  for (const k of [-1, 1]) {
    const x = (v) => v * k;
    tube(s, 'matte', [[x(0.08), 0.86, -0.4], [x(0.12), 0.45, 0.12]], 0.03);       // フレーム
    tube(s, 'matte', [[x(0.1), 0.62, -0.18], [x(0.12), 0.45, 0.12]], 0.02);       // フレーム下
    tube(s, 'matte', [[x(0.09), 0.68, 0.2], [x(0.07), 0.84, 0.72]], 0.016);       // サブフレーム
    tube(s, 'metal', [[x(0.1), 0.36, 0.18], [x(0.23), 0.36, 0.2]], 0.016);        // ステップ
    tube(s, 'matte', [[x(0.1), 0.44, 0.1], [x(0.16), 0.36, 0.19]], 0.014);        // ステップブラケット
    // カウル側面の排熱スリット
    for (let i = 0; i < 3; i++)
      tube(s, 'matte', [[x(0.185), 0.58 - i * 0.05, -0.16 + i * 0.02], [x(0.175), 0.55 - i * 0.05, 0.02 + i * 0.02]], 0.009);
    // ウインカー（前: カウル脇 / 後: テール脇）
    tube(s, 'matte', [[x(0.17), 0.72, -0.55], [x(0.23), 0.72, -0.55]], 0.009);
    tube(s, 'amber', [[x(0.23), 0.72, -0.55], [x(0.27), 0.72, -0.55]], 0.02, 0.016);
    tube(s, 'matte', [[x(0.07), 0.82, 0.88], [x(0.14), 0.82, 0.92]], 0.008);
    tube(s, 'amber', [[x(0.14), 0.82, 0.92], [x(0.18), 0.82, 0.94]], 0.018, 0.014);
  }
  tube(s, 'matte', [[0, 0.42, 0.2], [0, 0.72, 0.3]], 0.03);                       // リアサス
  tube(s, 'metal', [[0, 0.5, 0.235], [0, 0.66, 0.285]], 0.013);                   // リアサスのロッド
  tube(s, 'metal', [[0.08, 0.36, -0.24], [0.13, 0.21, -0.02], [0.14, 0.23, 0.22], [0.17, 0.31, 0.42]], 0.028); // 排気管
  tube(s, 'carbon', [[0.17, 0.31, 0.4], [0.195, 0.45, 0.84]], 0.05, 0.068);       // マフラー（カーボン調）
  tube(s, 'metal', [[0.195, 0.45, 0.84], [0.198, 0.46, 0.87]], 0.056);            // 出口の縁
  tube(s, 'matte', [[0.198, 0.46, 0.862], [0.198, 0.46, 0.872]], 0.04);           // 出口の穴
  tube(s, 'matte', [[0.18, 0.4, 0.68], [0.08, 0.72, 0.5]], 0.012);                // マフラー吊り

  // ---- 操舵上部（沈む側。ハンドル・ミラー・フォーク上部・メーター） ----
  const su = {};
  boxX(su, 'darkMetal', [0, 0.905, -0.438], 0.24, 0.035, 0.09, -0.38); // トップブリッジ
  boxX(su, 'darkMetal', [0, 0.74, -0.505], 0.23, 0.04, 0.08, -0.38);   // アンダーブラケット
  boxX(su, 'matte', [0, 0.93, -0.5], 0.15, 0.025, 0.1, -0.7);          // メーター
  boxX(su, 'dash', [0, 0.942, -0.508], 0.125, 0.008, 0.075, -0.7);     // メーター画面（弱く光る）
  for (const k of [-1, 1]) {
    const x = (v) => v * k;
    tube(su, 'matte', [[x(0.095), 0.54, -0.583], [x(0.095), 0.92, -0.43]], 0.028); // フォーク上部（アウター）
    tube(su, 'darkMetal', [[x(0.06), 0.9, -0.44], [x(0.13), 0.925, -0.4]], 0.016); // ハンドルポスト
    tube(su, 'darkMetal', [[x(0.1), 0.925, -0.4], [x(0.3), 0.93, -0.36]], 0.013);  // ハンドル
    tube(su, 'tire', [[x(0.28), 0.93, -0.366], [x(0.38), 0.93, -0.335]], 0.023);   // グリップ
    tube(su, 'metal', [[x(0.385), 0.93, -0.334], [x(0.405), 0.93, -0.33]], 0.02);  // バーエンド
    boxX(su, 'matte', [x(0.24), 0.935, -0.385], 0.07, 0.04, 0.05);                // スイッチボックス
    tube(su, 'metal', [[x(0.26), 0.925, -0.4], [x(0.35), 0.9, -0.44]], 0.006);     // レバー
    tube(su, 'matte', [[x(0.14), 0.9, -0.62], [x(0.29), 1.04, -0.57]], 0.011);     // ミラー支柱
    tube(su, 'paint', [[x(0.26), 1.05, -0.57], [x(0.36), 1.075, -0.56]], 0.028, 0.04); // ミラー筐体
    boxX(su, 'mirror', [x(0.315), 1.062, -0.538], 0.13, 0.055, 0.008, -0.15);      // ミラー面（ライダー側）
  }

  // ---- 操舵下部（沈まない側。フォーク下部・フェンダー・キャリパー） ----
  const sl = {};
  hoop(sl, 'paint', [0, 0.3, -0.68], 0.32, 0.075, 0.014, -1.05, 0.9); // 前フェンダー
  for (const k of [-1, 1]) {
    const x = (v) => v * k;
    tube(sl, 'metal', [[x(0.095), 0.3, -0.68], [x(0.095), 0.6, -0.558]], 0.019);   // インナーチューブ（光る）
    tube(sl, 'paint', [[x(0.095), 0.3, -0.68], [x(0.095), 0.44, -0.623]], 0.026);   // フォークガード
    tube(sl, 'matte', [[x(0.06), 0.62, -0.68], [x(0.095), 0.54, -0.583]], 0.01);    // フェンダー支持
    boxX(sl, 'darkMetal', [x(0.075), 0.42, -0.6], 0.045, 0.11, 0.07, 0.38);         // キャリパー
    tube(sl, 'matte', [[x(0.1), 0.3, -0.68], [x(0.14), 0.3, -0.68]], 0.024);        // アクスルスライダー
  }
  tube(sl, 'darkMetal', [[-0.12, 0.3, -0.68], [0.12, 0.3, -0.68]], 0.016);          // 前アクスル

  // ---- スイングアームとチェーン（沈まない側） ----
  const sw = {};
  for (const k of [-1, 1]) {
    const x = (v) => v * k;
    tube(sw, 'matte', [[x(0.11), 0.45, 0.12], [x(0.11), 0.3, 0.68]], 0.034, 0.027);
    tube(sw, 'matte', [[x(0.11), 0.38, 0.3], [x(0.11), 0.3, 0.68]], 0.02);
  }
  tube(sw, 'darkMetal', [[-0.12, 0.3, 0.68], [0.12, 0.3, 0.68]], 0.018);            // 後アクスル
  tube(sw, 'darkMetal', [[-0.11, 0.45, 0.12], [0.11, 0.45, 0.12]], 0.03);           // ピボット
  // チェーン上下（左側。エンジン側スプロケットから後輪へ）
  tube(sw, 'darkMetal', [[-0.115, 0.42, 0.18], [-0.102, 0.392, 0.68]], 0.011);
  tube(sw, 'darkMetal', [[-0.115, 0.34, 0.18], [-0.102, 0.208, 0.68]], 0.011);
  boxX(sw, 'darkMetal', [0.085, 0.4, 0.6], 0.04, 0.09, 0.06, -0.3);                 // 後キャリパー

  // ---- ライダー（黒いレーシングスーツ＋フルフェイス。ロゴなし） ----
  const rl = {}; // 下半身（シートに固定）
  hull(rl, 'suit', [[0.16, 0.74, 0.94, 0.15], [0.34, 0.76, 1.0, 0.17], [0.48, 0.8, 0.98, 0.13]], 2.4); // 腰
  for (const k of [-1, 1]) {
    const x = (v) => v * k;
    tube(rl, 'suit', [[x(0.13), 0.88, 0.34], [x(0.24), 0.66, -0.02]], 0.088, 0.07);   // 太もも
    ball(rl, 'suit', [x(0.25), 0.64, -0.04], 0.075);                                 // 膝
    tube(rl, 'suit', [[x(0.25), 0.64, -0.04], [x(0.21), 0.42, 0.15]], 0.062, 0.05);   // 脛
    boxX(rl, 'boot', [x(0.21), 0.385, 0.16], 0.09, 0.07, 0.27, 0.08);                 // ブーツ
    tube(rl, 'suitAccent', [[x(0.255), 0.7, 0.06], [x(0.23), 0.5, 0.12]], 0.02);      // 脛のライン
  }
  const ru = {}; // 上半身（腰支点でハングオフ・伏せ）
  hull(ru, 'suit', [[0.42, 0.8, 1.04, 0.165], [0.24, 0.84, 1.16, 0.19],
    [0.04, 0.9, 1.26, 0.195], [-0.08, 0.96, 1.3, 0.165]], 2.4);                      // 胴
  hull(ru, 'suit', [[0.3, 1.08, 1.24, 0.1], [0.16, 1.14, 1.3, 0.11], [0.04, 1.18, 1.31, 0.08]], 2.2); // 背中のエアロハンプ
  tube(ru, 'suitAccent', [[0, 1.02, 0.4], [0, 1.16, 0.2], [0, 1.24, 0.02]], 0.028);   // 背中のライン
  for (const k of [-1, 1]) {
    const x = (v) => v * k;
    ball(ru, 'suit', [x(0.19), 1.21, -0.02], 0.085);                                 // 肩
    tube(ru, 'suit', [[x(0.19), 1.21, -0.02], [x(0.3), 1.0, -0.1]], 0.062, 0.052);    // 上腕
    ball(ru, 'suit', [x(0.3), 0.99, -0.11], 0.055);                                  // 肘
    tube(ru, 'suit', [[x(0.3), 0.99, -0.11], [x(0.335), 0.935, -0.34]], 0.05, 0.042); // 前腕
    ball(ru, 'boot', [x(0.34), 0.93, -0.35], 0.052, [1, 0.85, 1.25]);                // グローブ（グリップ上）
  }
  const hd = {}; // 頭（首支点で曲げる）
  ball(hd, 'helmet', [0, 1.45, -0.09], 0.145, [0.92, 1.04, 1.14]);                   // フルフェイス
  tube(hd, 'helmet', [[0, 1.36, -0.16], [0, 1.34, -0.24]], 0.075, 0.06);             // チンバー
  boxX(hd, 'visor', [0, 1.475, -0.225], 0.2, 0.085, 0.05, -0.32);                    // シールド
  tube(hd, 'suitAccent', [[0, 1.59, -0.16], [0, 1.6, 0.02]], 0.02);                  // ヘルメットのライン
  tube(hd, 'suit', [[0, 1.28, -0.05], [0, 1.36, -0.07]], 0.06);                      // 首まわり

  return { body: s, steerUpper: su, steerLower: sl, swing: sw, wheels, parts,
    riderLower: rl, riderUpper: ru, riderHead: hd };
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

// leanParent: リーン・坂ピッチを受けるエンティティ / root: 位置・向きのみ（接地影用）
export function createBike(pc, app, leanParent, root) {
  const std = (r, g, b, metalness, gloss, glow) => {
    const m = Object.assign(new pc.StandardMaterial(), { useMetalness: true, diffuse: new pc.Color(r, g, b), metalness, gloss });
    if (glow) m.emissive = new pc.Color(...glow);
    m.update(); return m;
  };
  const mats = {
    // 塗装は金属ではなくクリア塗装の艶。黒の中でも素材ごとに明暗と艶を分ける
    paint: std(0.02, 0.022, 0.028, 0.15, 0.94), matte: std(0.04, 0.041, 0.045, 0.1, 0.42),
    carbon: std(0.03, 0.03, 0.033, 0.35, 0.8), tire: std(0.018, 0.018, 0.018, 0, 0.22),
    rubber2: std(0.055, 0.055, 0.055, 0, 0.3), darkMetal: std(0.1, 0.105, 0.11, 0.85, 0.55),
    metal: std(0.38, 0.39, 0.41, 0.92, 0.78), glass: std(0.1, 0.14, 0.18, 0.4, 0.97),
    mirror: std(0.55, 0.6, 0.65, 1, 0.95), plate: std(0.82, 0.83, 0.8, 0, 0.5),
    amber: std(0.55, 0.28, 0.03, 0, 0.7, [0.45, 0.2, 0.01]),
    lamp: std(0.9, 0.95, 1, 0, 0.9, [1.3, 1.4, 1.5]), tail: std(0.5, 0.02, 0.02, 0, 0.8, [1, 0.04, 0.03]),
    dash: std(0.02, 0.05, 0.06, 0, 0.6, [0.05, 0.22, 0.26]),
    suit: std(0.035, 0.037, 0.042, 0.05, 0.5), suitAccent: std(0.32, 0.34, 0.36, 0.1, 0.55),
    boot: std(0.025, 0.025, 0.027, 0.1, 0.65), helmet: std(0.02, 0.022, 0.028, 0.2, 0.96),
    visor: std(0.05, 0.08, 0.11, 0.6, 0.98),
  };
  const attach = (group, to, offset = [0, 0, 0]) => {
    const list = Object.entries(group).map(([k, d]) => {
      const mesh = new pc.Mesh(app.graphicsDevice);
      mesh.setPositions(offset.some((v) => v)
        ? d.positions.map((v, i) => v - offset[i % 3]) : d.positions);
      mesh.setNormals(normals(d)); mesh.setIndices(d.indices); mesh.update();
      return new pc.MeshInstance(mesh, mats[k]);
    });
    const e = new pc.Entity();
    e.addComponent('render', { meshInstances: list, castShadows: true, receiveShadows: true });
    to.addChild(e); return e;
  };
  const geo = bikeGeometry();
  // 沈む側（車体＋操舵上部）と沈まない側（操舵下部＋スイングアーム＋車輪）
  const sprung = new pc.Entity('sprung');
  leanParent.addChild(sprung);
  attach(geo.body, sprung);
  // ライダー: 下半身は車体固定、上半身は腰支点、頭は首支点で曲がる
  attach(geo.riderLower, sprung);
  const riderUpper = new pc.Entity('riderUpper');
  riderUpper.setLocalPosition(...RIDER_HIP);
  sprung.addChild(riderUpper);
  attach(geo.riderUpper, riderUpper, RIDER_HIP);
  const riderHead = new pc.Entity('riderHead');
  riderHead.setLocalPosition(RIDER_NECK[0] - RIDER_HIP[0], RIDER_NECK[1] - RIDER_HIP[1],
    RIDER_NECK[2] - RIDER_HIP[2]);
  riderUpper.addChild(riderHead);
  attach(geo.riderHead, riderHead, RIDER_NECK);
  let pose = riderPose(0, 0, 0);
  const steerUpper = new pc.Entity('steerUpper');
  steerUpper.setLocalPosition(...STEER_PIVOT);
  sprung.addChild(steerUpper);
  attach(geo.steerUpper, steerUpper, STEER_PIVOT);
  const steerLower = new pc.Entity('steerLower');
  steerLower.setLocalPosition(...STEER_PIVOT);
  leanParent.addChild(steerLower);
  attach(geo.steerLower, steerLower, STEER_PIVOT);
  attach(geo.swing, leanParent);
  // 前輪は操舵下部の子（操舵軸まわりに回る）、後輪はリーン直下。どちらもスピン用を内側に持つ
  const wheels = geo.wheels.map(({ z, g }, i) => {
    const pivot = new pc.Entity();
    if (i === 0) pivot.setLocalPosition(0, WHEEL_R - STEER_PIVOT[1], z - STEER_PIVOT[2]);
    else pivot.setLocalPosition(0, WHEEL_R, z);
    (i === 0 ? steerLower : leanParent).addChild(pivot);
    return { pivot, spinE: attach(g, pivot) };
  });
  // 接地影: 軽量モード（実影なし）専用。標準・高画質では実影と二重になるため消す
  let contactShadow = null;
  if (root) {
    const pos = [0, 0, 0], idx = [];
    for (let i = 0; i <= 24; i++) {
      const a = i / 24 * Math.PI * 2;
      pos.push(Math.cos(a) * 0.34, 0, Math.sin(a) * 1.02);
      if (i < 24) idx.push(0, i + 2, i + 1);
    }
    const mesh = new pc.Mesh(app.graphicsDevice);
    mesh.setPositions(pos); mesh.setNormals(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)));
    mesh.setIndices(idx); mesh.update();
    const m = Object.assign(new pc.StandardMaterial(), {
      useLighting: false, diffuse: new pc.Color(0, 0, 0), opacity: 0.34,
      blendType: pc.BLEND_NORMAL, depthWrite: false, cull: pc.CULLFACE_NONE,
    });
    m.update();
    const inst = new pc.MeshInstance(mesh, m);
    inst.renderOrder = 10;
    const shadow = new pc.Entity('contactShadow');
    shadow.addComponent('render', { meshInstances: [inst], castShadows: false, receiveShadows: false });
    shadow.setLocalPosition(0, 0.025, 0);
    root.addChild(shadow);
    contactShadow = shadow;
  }
  const axis = new pc.Vec3(...STEER_AXIS);
  const q = new pc.Quat();
  return {
    sprung,
    setContactShadowVisible(v) { if (contactShadow) contactShadow.enabled = !!v; },
    spin(dist, rearSlip = 0) {
      wheels[0].spinE.rotateLocal(-dist / WHEEL_R * pc.math.RAD_TO_DEG, 0, 0);
      wheels[1].spinE.rotateLocal(-dist * (1 + rearSlip) / WHEEL_R * pc.math.RAD_TO_DEG, 0, 0);
    },
    // 前輪・フォーク・ハンドル・ミラーを操舵軸まわりに連動（物理・衝突には影響しない）
    setSteer(deg) {
      q.setFromAxisAngle(axis, deg);
      steerUpper.setLocalRotation(q);
      steerLower.setLocalRotation(q);
    },
    // サスペンション: 前後の沈み込み量(m)で車体だけを落として前後傾きを付ける。
    // 車輪・フェンダー・スイングアームは接地したままなので、フォークの重なりが変わって見える
    // 頭を曲げるライダー: 目標姿勢へ滑らかに寄せる
    setRider(leanDeg, steerDeg, kmh, dt = 1 / 60) {
      const target = riderPose(leanDeg, steerDeg, kmh);
      const k = 1 - Math.pow(0.001, Math.min(dt, 0.05));
      for (const key of Object.keys(pose)) pose[key] += (target[key] - pose[key]) * k;
      riderUpper.setLocalPosition(RIDER_HIP[0] + pose.upperShiftX, RIDER_HIP[1], RIDER_HIP[2]);
      riderUpper.setLocalEulerAngles(pose.upperPitch, 0, pose.upperRoll);
      riderHead.setLocalEulerAngles(pose.headPitch, pose.headYaw, pose.headRoll);
    },
    setSuspension(front, rear) {
      const base = 0.025;
      sprung.setLocalPosition(0, -((front + rear) / 2 - base), 0);
      sprung.setLocalEulerAngles(Math.atan2(rear - front, 1.36) * pc.math.RAD_TO_DEG, 0, 0);
    },
  };
}
