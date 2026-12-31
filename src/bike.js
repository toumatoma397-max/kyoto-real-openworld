import { fixParts, BIKE_LAYOUT } from './meshfix.js?v=gapfix2';
import { extractLampFaces, imagePixels, makeLampFace, BIKE_LAMP_CRITERIA } from './lamps.js?v=lampface1';
// 黒の200ccクラス・フルカウル（独自デザイン。ロゴ・文字なし）。前方は -Z
// 人・服・動きは一旦削除済み（2026-12-29透摩指示。Claudeで作り直す）。バイク単体。
// 形状は素材ごとに1メッシュへ結合し、描画回数を抑える。
// 構造: sprung（車体・タンク・シート・排気・フォーク上部。サスペンションで沈む）
//       steerUpper / steerLower（操舵軸まわりに前輪・フォーク・ハンドル・ミラーが連動）
//       swing（スイングアーム・チェーン）/ wheels（回転）/ 接地影（車体ルート直下）
import { createGeometryKit, geometryNormals, unit } from './geometry.js?v=noperson1';
// 操舵軸: トップブリッジ付近を通り、キャスター角約22度で前輪接地点の少し前へ抜ける
export const STEER_PIVOT = [0, 0.92, -0.43];
export const STEER_AXIS = unit([0, 0.62, 0.25]); // 上向き（正の回転で左へ切れる）
export const WHEEL_R = 0.3;

export function bikeGeometry() {
  const parts = [];
  const { hull, tube, hoop, box, boxX, ang } = createGeometryKit(parts);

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
    boxX(su, 'mirror', [x(0.315), 1.062, -0.538], 0.13, 0.055, 0.008, -0.15);      // ミラー面（後方確認用）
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

  return { body: s, steerUpper: su, steerLower: sl, swing: sw, wheels, parts };
}

// leanParent: リーン・坂ピッチを受けるエンティティ / root: 位置・向きのみ（接地影用）
function createLegacyBike(pc, app, leanParent, root) {
  const std = (r, g, b, metalness, gloss, glow) => {
    const m = Object.assign(new pc.StandardMaterial(), { useMetalness: true, diffuse: new pc.Color(r, g, b), metalness, gloss, cull: pc.CULLFACE_NONE, twoSidedLighting: true }); // 単面の裏側が透けないよう両面描画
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
  };
  const attach = (group, to, offset = [0, 0, 0]) => {
    const list = Object.entries(group).map(([k, d]) => {
      const mesh = new pc.Mesh(app.graphicsDevice);
      mesh.setPositions(offset.some((v) => v)
        ? d.positions.map((v, i) => v - offset[i % 3]) : d.positions);
      mesh.setNormals(geometryNormals(d)); mesh.setIndices(d.indices); mesh.update();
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
  const bodyEnt = attach(geo.body, sprung);
  const steerUpper = new pc.Entity('steerUpper');
  steerUpper.setLocalPosition(...STEER_PIVOT);
  sprung.addChild(steerUpper);
  attach(geo.steerUpper, steerUpper, STEER_PIVOT);
  const steerLower = new pc.Entity('steerLower');
  steerLower.setLocalPosition(...STEER_PIVOT);
  leanParent.addChild(steerLower);
  attach(geo.steerLower, steerLower, STEER_PIVOT);
  const swingEnt = attach(geo.swing, leanParent);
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
    setVisible(v) {
      for (const e of [bodyEnt, steerUpper, steerLower, swingEnt, ...wheels.map((w) => w.pivot)]) e.enabled = !!v;
    },
    setContactShadowVisible(v) { if (contactShadow) contactShadow.enabled = !!v; },
    // ライト点灯（lampface1）。従来バイクは素材の発光で写す。昼は消灯
    setLights(level, brake = false) {
      const lv = Math.max(0, Math.min(1, level));
      mats.lamp.emissive.set(lv * 1.3, lv * 1.4, lv * 1.5); mats.lamp.update();
      const t = lv * (brake ? 2.2 : 1.0);
      mats.tail.emissive.set(t, t * 0.04, t * 0.03); mats.tail.update();
    },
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
    setSuspension(front, rear) {
      const base = 0.025;
      sprung.setLocalPosition(0, -((front + rear) / 2 - base), 0);
      sprung.setLocalEulerAngles(Math.atan2(rear - front, 1.36) * pc.math.RAD_TO_DEG, 0, 0);
    },
  };
}

// ---- Meshy生成バイク（透摩制作、Meshy 6 Lite、CC BY 4.0） ----
// 元GLB 407,382面を車体22,000＋前輪3,499＋後輪3,499=28,998面へ軽量化し、
// 独自バイナリKMB2（量子化）に変換して assets/ に置いたもの。
// 生成過程は tools/meshy_bike_parts.py + tools/meshy_bike_process2.mjs 参照。
// 単一メッシュを7部品(body/frontTire/frontRim/rearTire/rearRim/steer/screen)
// に幾何切り分けし、フォーク・ハンドル・ミラー・フェンダーを前輪と一体で
// 操舵させる。スクリーンは半透明素材、タイヤは艶なし黒ゴム素材に分離。
export const MESHY_AXLES = { front: [0, 0.2988, -0.6753], rear: [0, 0.3019, 0.6611] };
export const MESHY_STEER_SCALE = 1.0; // ハンドル・フォーク・前輪が一体なので操舵角は入力と一致

// KMB2バイナリを部品配列へ復号する（テスト可能な純粋関数）
export function parseMeshyBike(buffer) {
  const dv = new DataView(buffer);
  const magic = String.fromCharCode(...new Uint8Array(buffer, 0, 4));
  if (magic !== 'KMB2' && magic !== 'KMB3') throw new Error(`bad magic ${magic}`);
  const idxBytes = magic === 'KMB3' ? 4 : 2; // 原寸・中間版は頂点数が65535を超える
  const nParts = dv.getUint32(4, true);
  let off = 8;
  const parts = [];
  for (let i = 0; i < nParts; i++) {
    const nv = dv.getUint32(off, true), ni = dv.getUint32(off + 4, true); off += 8;
    const lo = [0, 1, 2].map((a) => dv.getFloat32(off + a * 4, true));
    const hi = [0, 1, 2].map((a) => dv.getFloat32(off + 12 + a * 4, true));
    off += 24;
    const qp = new Uint16Array(buffer.slice(off, off + nv * 6)); off += nv * 6;
    const qn = new Int8Array(buffer, off, nv * 3); off += nv * 3;
    const qu = new Uint16Array(buffer.slice(off, off + nv * 4)); off += nv * 4;
    const idx = idxBytes === 4 ? new Uint32Array(buffer.slice(off, off + ni * 4)) : new Uint16Array(buffer.slice(off, off + ni * 2)); off += ni * idxBytes;
    const positions = new Float32Array(nv * 3), normals = new Float32Array(nv * 3), uvs = new Float32Array(nv * 2);
    for (let v = 0; v < nv * 3; v++) {
      const a = v % 3;
      positions[v] = lo[a] + (qp[v] / 65535) * (hi[a] - lo[a]);
      normals[v] = qn[v] / 127;
    }
    for (let v = 0; v < nv * 2; v++) uvs[v] = qu[v] / 65535;
    parts.push({ positions, normals, uvs, indices: new Uint32Array(idx), lo, hi });
  }
  if (off !== buffer.byteLength) throw new Error(`size mismatch ${off} != ${buffer.byteLength}`);
  return parts;
}

export function createBike(pc, app, leanParent, root) {
  const legacy = createLegacyBike(pc, app, leanParent, root);
  const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
  if (params?.get('bike') === 'legacy' || typeof fetch === 'undefined') return legacy;

  // 読み込み完了までは従来バイクを表示し、完了したら差し替える。
  // 失敗したら従来バイクのまま走れる（フォールバック）。
  let meshy = null; // { frontSpin, rearSpin, steerPivot }
  const meshyEnts = []; // 表示切替用 (ZX-6R等との切替)
  let bikeVisible = true;
  // 元モデルのライト面の発光（lampface1）。読み込み前でも状態を保持する
  const lampState = { level: 0, brake: false };
  const lampFaces = { head: null, tail: null };
  const applyLampFaces = () => {
    const { level, brake } = lampState;
    if (lampFaces.head) {
      lampFaces.head.entity.enabled = level > 0.02;
      lampFaces.head.mat.emissive.set(level * 2.4, level * 2.3, level * 2.1);
      lampFaces.head.mat.update();
    }
    if (lampFaces.tail) {
      const t = level * (brake ? 3.4 : 1.6);
      lampFaces.tail.entity.enabled = level > 0.02;
      lampFaces.tail.mat.emissive.set(t, t, t); // 赤はemissiveMap側の色
      lampFaces.tail.mat.update();
    }
  };
  let distTotal = 0, rearDistTotal = 0, steerDeg = 0;
  const axis = new pc.Vec3(...STEER_AXIS);
  const applySteer = () => {
    if (!meshy) return;
    const q = new pc.Quat().setFromAxisAngle(axis, steerDeg * MESHY_STEER_SCALE);
    meshy.steerPivot.setLocalRotation(q);
  };
  // 既定は軽量版(28,998面)。?bike=mid は約10万面、?bike=full は原寸407,382面。
  // アセットはGitHub反映の都合でbase64テキストとして置き、ここで復号する。
  const variant = ['mid', 'full'].includes(params?.get('bike')) ? params.get('bike') : 'light';
  // 原寸版は反映経路のサイズ上限のため3分割して置き、連結して復号する
  const binUrls = variant === 'full'
    ? [0, 1, 2].map((i) => new URL(`../assets/bike-meshy-full.bin.gz.b64.part0${i}?v=bikefix1`, import.meta.url))
    : [new URL(`../assets/bike-meshy-${variant}.bin.gz.b64?v=bikefix1`, import.meta.url)];
  const texUrl = new URL('../assets/bike-meshy.jpg.b64?v=bikefix1', import.meta.url);
  const fetchB64 = (urls) => Promise.all([].concat(urls).map((url) => fetch(url).then((r) => {
    if (!r.ok) throw new Error(`asset ${r.status}`);
    return r.text();
  }))).then((parts) => parts.join('')).then((t) => {
    const bin = atob(t.replace(/\s/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  });
  Promise.all([
    fetchB64(binUrls).then(async (b) => {
      const stream = new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Response(stream).arrayBuffer();
    }),
    fetchB64(texUrl).then((bytes) => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
    })),
  ]).then(([buffer, img]) => {
    if (!legacy.sprung.parent) return; // 破棄済みプレビューへ部品を足さない (garagefix1)
    const { parts } = fixParts(parseMeshyBike(buffer), BIKE_LAYOUT);
    const texture = new pc.Texture(app.graphicsDevice, {
      format: pc.PIXELFORMAT_SRGBA8, mipmaps: true, anisotropy: 4, flipY: false,
    });
    texture.setSource(img);
    // 素材分離: 車体は反射を抑えて白飛び/青化を防ぎ、タイヤは艶なし黒ゴム、
    // スクリーンだけ半透明(向こうが見える)。タイヤは透けない。
    const mkMat = (opts) => {
      const m = Object.assign(new pc.StandardMaterial(), {
        useMetalness: true, diffuseMap: texture, cull: pc.CULLFACE_NONE, twoSidedLighting: true, ...opts, // 裏面も描く（車体に隠れた面の透け防止）
      });
      m.update();
      return m;
    };
    const bodyMat = mkMat({ diffuse: new pc.Color(0.96, 0.96, 0.96), metalness: 0.05, gloss: 0.52 });
    bodyMat.envMapIntensity = 0.32; bodyMat.update();
    // タイヤはテクスチャを使わない（リム側の緑・銀が混ざるため）。丸みは法線の陰影で出す
    const tireMat = mkMat({ diffuseMap: null, diffuse: new pc.Color(0.09, 0.09, 0.095), metalness: 0, gloss: 0.22 });
    tireMat.envMapIntensity = 0.10; tireMat.update();
    const screenMat = mkMat({ diffuse: new pc.Color(0.55, 0.62, 0.70), metalness: 0, gloss: 0.85,
      opacity: 0.38, blendType: pc.BLEND_NORMAL, depthWrite: false });
    screenMat.envMapIntensity = 0.5; screenMat.update();
    const PART_MAT = [bodyMat, tireMat, bodyMat, tireMat, bodyMat, bodyMat, screenMat];
    const makeEnt = (part, material, castShadows = true) => {
      const mesh = new pc.Mesh(app.graphicsDevice);
      mesh.setPositions(part.positions);
      mesh.setNormals(part.normals);
      mesh.setUvs(0, part.uvs);
      mesh.setIndices(part.indices);
      mesh.update();
      const e = new pc.Entity();
      e.addComponent('render', {
        meshInstances: [new pc.MeshInstance(mesh, material)],
        castShadows, receiveShadows: true,
      });
      return e;
    };
    // 車体とスクリーンはサスペンションで沈む sprung の子（排気も同じ sprung に付く）
    const bodyEnt = makeEnt(parts[0], PART_MAT[0]);
    legacy.sprung.addChild(bodyEnt); meshyEnts.push(bodyEnt);
    // 元モデルのヘッドライト・テールランプ面を抽出して発光させる
    try {
      const faces = extractLampFaces(parts[0], imagePixels(img), BIKE_LAMP_CRITERIA);
      lampFaces.head = makeLampFace(pc, app, faces.head, texture);
      lampFaces.tail = makeLampFace(pc, app, faces.tail, texture);
      if (lampFaces.head) legacy.sprung.addChild(lampFaces.head.entity);
      if (lampFaces.tail) legacy.sprung.addChild(lampFaces.tail.entity);
      applyLampFaces();
    } catch (err) { console.warn('bike lamp face extraction failed', err); }
    const screenEnt = makeEnt(parts[6], PART_MAT[6], false); // 半透明は影を落とさない
    legacy.sprung.addChild(screenEnt); meshyEnts.push(screenEnt);
    // 操舵: ピボット(STEER_PIVOT) -> 操舵部(フォーク/ハンドル/ミラー) + 前輪
    const steerPivot = new pc.Entity('meshySteer');
    steerPivot.setLocalPosition(...STEER_PIVOT);
    leanParent.addChild(steerPivot);
    steerPivot.addChild(makeEnt(parts[5], PART_MAT[5]));
    const frontAxle = new pc.Entity();
    frontAxle.setLocalPosition(
      MESHY_AXLES.front[0] - STEER_PIVOT[0],
      MESHY_AXLES.front[1] - STEER_PIVOT[1],
      MESHY_AXLES.front[2] - STEER_PIVOT[2]);
    steerPivot.addChild(frontAxle);
    const frontSpin = new pc.Entity('meshyFrontSpin');
    frontSpin.addChild(makeEnt(parts[1], PART_MAT[1]));
    frontSpin.addChild(makeEnt(parts[2], PART_MAT[2]));
    frontAxle.addChild(frontSpin);
    // 後輪: 車軸 -> スピン
    const rearAxle = new pc.Entity();
    rearAxle.setLocalPosition(...MESHY_AXLES.rear);
    leanParent.addChild(rearAxle);
    const rearSpin = new pc.Entity('meshyRearSpin');
    rearSpin.addChild(makeEnt(parts[3], PART_MAT[3]));
    rearSpin.addChild(makeEnt(parts[4], PART_MAT[4]));
    rearAxle.addChild(rearSpin);
    meshy = { frontSpin, rearSpin, steerPivot };
    meshyEnts.push(steerPivot, rearAxle);
    if (!bikeVisible) for (const e of meshyEnts) e.enabled = false;
    frontSpin.rotateLocal(-distTotal / WHEEL_R * pc.math.RAD_TO_DEG, 0, 0);
    rearSpin.rotateLocal(-rearDistTotal / WHEEL_R * pc.math.RAD_TO_DEG, 0, 0);
    applySteer();
    legacy.setVisible(false);
  }).catch((err) => {
    console.warn('Meshy bike load failed, keeping legacy bike', err);
  });

  return {
    sprung: legacy.sprung,
    // 車両切替用。読み込み前は従来バイク、完了後はMeshy側を表示する
    setVisible(v) {
      bikeVisible = !!v;
      if (meshy) {
        for (const e of meshyEnts) e.enabled = !!v;
        legacy.setVisible(false);
      } else {
        legacy.setVisible(!!v);
      }
    },
    setLights(level, brake = false) {
      lampState.level = Math.max(0, Math.min(1, level));
      lampState.brake = !!brake;
      legacy.setLights(lampState.level, lampState.brake);
      applyLampFaces();
    },
    setContactShadowVisible: legacy.setContactShadowVisible,
    setSuspension: legacy.setSuspension,
    spin(dist, rearSlip = 0) {
      legacy.spin(dist, rearSlip);
      distTotal += dist;
      rearDistTotal += dist * (1 + rearSlip);
      if (meshy) {
        meshy.frontSpin.rotateLocal(-dist / WHEEL_R * pc.math.RAD_TO_DEG, 0, 0);
        meshy.rearSpin.rotateLocal(-dist * (1 + rearSlip) / WHEEL_R * pc.math.RAD_TO_DEG, 0, 0);
      }
    },
    setSteer(deg) {
      legacy.setSteer(deg);
      steerDeg = deg;
      applySteer();
    },
  };
}
