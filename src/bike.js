// 黒の200ccクラス・フルカウル（独自デザイン。ロゴ・文字なし）。前方は -Z
// ライダーは rider.js、形状プリミティブは geometry.js に分離済み。
// 形状は素材ごとに1メッシュへ結合し、描画回数を抑える。
// 構造: sprung（車体・タンク・シート・排気・フォーク上部。サスペンションで沈む）
//       steerUpper / steerLower（操舵軸まわりに前輪・フォーク・ハンドル・ミラーが連動）
//       swing（スイングアーム・チェーン）/ wheels（回転）/ 接地影（車体ルート直下）
import { createGeometryKit, geometryNormals, unit } from './geometry.js?v=walk1';
import { createRider, riderGeometry, riderMaterials, applyRiderColors, normalizeRiderConfig, DEFAULT_RIDER_CONFIG } from './rider.js?v=walk1';
export { RIDER_HIP, RIDER_NECK, riderPose } from './rider.js?v=walk1';
// 操舵軸: トップブリッジ付近を通り、キャスター角約22度で前輪接地点の少し前へ抜ける
export const STEER_PIVOT = [0, 0.92, -0.43];
export const STEER_AXIS = unit([0, 0.62, 0.25]); // 上向き（正の回転で左へ切れる）
export const WHEEL_R = 0.3;

export function bikeGeometry(riderConfig = DEFAULT_RIDER_CONFIG) {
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

  // ---- ライダー（rider.js。形状・姿勢・接続点は分離前と同一） ----
  const rider = riderGeometry(riderConfig);

  return { body: s, steerUpper: su, steerLower: sl, swing: sw, wheels,
    parts: [...parts, ...rider.parts],
    riderLower: rider.riderLower, riderUpper: rider.riderUpper, riderHead: rider.riderHead };
}

// メット掛け: 降車中、ヘルメットを左ミラーに掛けた形。原点は掛け位置（ミラー付近）。
// 形はカスタマイズの種類（フルフェイス／ジェット／半キャップ）に合わせ、色は素材共有で追従する。
export function hungHelmetGeometry(cfgInput = DEFAULT_RIDER_CONFIG) {
  const cfg = normalizeRiderConfig(cfgInput);
  const type = cfg.head.helmet;
  const g = {};
  if (!['full', 'open', 'half'].includes(type)) return g; // なし・ビーニーは掛けない（被ったまま降りる）
  const parts = [];
  const { tube, ball, boxX } = createGeometryKit(parts);
  const r = 0.145 * (0.93 + 0.07 * cfg.body.height);
  if (type === 'full') {
    ball(g, 'helmet', [0, -0.1, 0], r, [0.92, 1.04, 1.14]);
    tube(g, 'helmet', [[0, -0.19, -0.07], [0, -0.21, -0.15]], 0.075, 0.06); // チンバー
    boxX(g, 'visor', [0, -0.075, -0.135], 0.2, 0.085, 0.05, -0.32);          // シールド
    tube(g, 'suitAccent', [[0, 0.04, -0.07], [0, 0.05, 0.11]], 0.02);        // ライン
  } else if (type === 'open') {
    ball(g, 'helmet', [0, -0.08, 0.03], r * 1.02, [0.95, 1.02, 1.1]);
    boxX(g, 'visor', [0, -0.035, -0.14], 0.19, 0.07, 0.04, -0.25);
  } else { // half
    ball(g, 'helmet', [0, -0.03, 0.01], r, [0.97, 0.72, 1.12]);
  }
  // あご紐をミラー支柱へ掛けた見た目にする
  tube(g, 'boot', [[-0.06, -0.02, 0.02], [0, 0.06, 0], [0.06, -0.02, 0.02]], 0.011);
  return g;
}

// leanParent: リーン・坂ピッチを受けるエンティティ / root: 位置・向きのみ（接地影用）
export function createBike(pc, app, leanParent, root, riderConfig = DEFAULT_RIDER_CONFIG) {
  let currentRiderConfig = normalizeRiderConfig(riderConfig);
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
    ...riderMaterials(std, currentRiderConfig),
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
  const geo = bikeGeometry(currentRiderConfig);
  // 沈む側（車体＋操舵上部）と沈まない側（操舵下部＋スイングアーム＋車輪）
  const sprung = new pc.Entity('sprung');
  leanParent.addChild(sprung);
  attach(geo.body, sprung);
  // ライダー: 下半身は車体固定、上半身は腰支点、頭は首支点（rider.js）
  let rider = createRider(pc, sprung, attach, geo);
  // メット掛け（降車中だけ表示。左ミラーに掛ける。操舵には追従させず車体固定）
  let hungHelmet = null, helmetHung = false;
  const buildHungHelmet = () => {
    hungHelmet?.destroy();
    hungHelmet = new pc.Entity('hungHelmet');
    hungHelmet.setLocalPosition(-0.34, 1.02, -0.56);
    hungHelmet.setLocalEulerAngles(12, 18, -14); // ミラーに引っ掛かって少し傾く
    sprung.addChild(hungHelmet);
    const hg = hungHelmetGeometry(currentRiderConfig);
    if (Object.keys(hg).length) attach(hg, hungHelmet);
    hungHelmet.enabled = helmetHung;
  };
  buildHungHelmet();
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
    // 降車・乗車の切替: 乗車姿ライダーの表示とメット掛け
    setRiderVisible(v) { rider.setVisible(v); },
    setHelmetHung(v) {
      helmetHung = !!v && ['full', 'open', 'half'].includes(currentRiderConfig.head.helmet);
      if (hungHelmet) hungHelmet.enabled = helmetHung;
    },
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
    // 頭を曲げるライダー（rider.js へ委譲）
    setRider(leanDeg, steerDeg, kmh, dt = 1 / 60) {
      rider.setRider(leanDeg, steerDeg, kmh, dt);
    },
    // カスタマイズ反映: 色は素材差し替えのみ、体格・頭・服装が変わった時だけ形状を作り直す
    setRiderConfig(cfgInput) {
      const cfg = normalizeRiderConfig(cfgInput);
      applyRiderColors(mats, cfg);
      const bodyChanged = Object.keys(cfg.body).some((k) => cfg.body[k] !== currentRiderConfig.body[k])
        || Object.keys(cfg.head).some((k) => cfg.head[k] !== currentRiderConfig.head[k])
        || Object.keys(cfg.outfit).some((k) => cfg.outfit[k] !== currentRiderConfig.outfit[k]);
      currentRiderConfig = cfg;
      if (!bodyChanged) return cfg;
      buildHungHelmet();
      rider.destroy();
      rider = createRider(pc, sprung, attach, riderGeometry(cfg));
      return cfg;
    },
    getRiderConfig() { return structuredClone(currentRiderConfig); },
    setSuspension(front, rear) {
      const base = 0.025;
      sprung.setLocalPosition(0, -((front + rear) / 2 - base), 0);
      sprung.setLocalEulerAngles(Math.atan2(rear - front, 1.36) * pc.math.RAD_TO_DEG, 0, 0);
    },
  };
}
