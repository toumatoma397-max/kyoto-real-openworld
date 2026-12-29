// ライダー（黒いレーシングスーツ＋フルフェイス。独自デザイン、ロゴ・文字なし）。前方は -Z
// bike.js から分離（カスタマイズ実装順序①）。見た目・姿勢・接続点は分離前と同一で、
// 基準値は docs/RIDER_BASELINE_CHECKLIST_2026-12-29.md に固定してある。
// 構造: 下半身は sprung（車体固定）、上半身は腰支点、頭は首支点で曲がる。
// 接続点（体格変更でも固定する）: グローブ [±0.34, 0.93, -0.35]（グリップ上）、
// ブーツ [±0.21, 0.385, 0.16]（ステップ上）、腰はシート上。
import { createGeometryKit } from './geometry.js?v=rider1';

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

// 形状は素材ごとに1メッシュへ結合し、描画回数を抑える（合計4,936三角形・10描画）。
export function riderGeometry() {
  const parts = [];
  const { hull, tube, ball, boxX } = createGeometryKit(parts);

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

  return { riderLower: rl, riderUpper: ru, riderHead: hd, parts };
}

// ライダー素材。std は bike.js 側の素材ファクトリ（色・金属感・艶・発光）。
export function riderMaterials(std) {
  return {
    suit: std(0.035, 0.037, 0.042, 0.05, 0.5), suitAccent: std(0.32, 0.34, 0.36, 0.1, 0.55),
    boot: std(0.025, 0.025, 0.027, 0.1, 0.65), helmet: std(0.02, 0.022, 0.028, 0.2, 0.96),
    visor: std(0.05, 0.08, 0.11, 0.6, 0.98),
  };
}

// sprung（サスペンションで沈む車体側）へライダーを付ける。
// attach(group, parent, offset) は bike.js 側のメッシュ生成（素材結合・影設定込み）。
// geo は riderGeometry() の戻り値（bikeGeometry 経由でも同じ形）。
export function createRider(pc, sprung, attach, geo = riderGeometry()) {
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
  return {
    upper: riderUpper,
    head: riderHead,
    // 頭を曲げるライダー: 目標姿勢へ滑らかに寄せる
    setRider(leanDeg, steerDeg, kmh, dt = 1 / 60) {
      const target = riderPose(leanDeg, steerDeg, kmh);
      const k = 1 - Math.pow(0.001, Math.min(dt, 0.05));
      for (const key of Object.keys(pose)) pose[key] += (target[key] - pose[key]) * k;
      riderUpper.setLocalPosition(RIDER_HIP[0] + pose.upperShiftX, RIDER_HIP[1], RIDER_HIP[2]);
      riderUpper.setLocalEulerAngles(pose.upperPitch, 0, pose.upperRoll);
      riderHead.setLocalEulerAngles(pose.headPitch, pose.headYaw, pose.headRoll);
    },
  };
}
