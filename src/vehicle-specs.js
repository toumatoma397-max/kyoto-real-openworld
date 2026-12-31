// 車種ごとの実車スペックと、物理パラメータへの変換（2026-12-31）。
// 透摩指示「追加した車種ごとの実際のデータで走行できるようにしたい」。
// 出典と推定の内訳は docs/VEHICLE_SPECS_REPORT_2026-12-31.md。
// 年式・グレードがモデルから特定できない車は代表グレードを明記し、
// 前後重量配分など公表値が見つからないものは推定値（frontLoadEst）。
//
// ゲーム内最高速キャップ: 実車最高速（最大350km/h）をそのまま出すと
// 500m区画の読み込み（3x3）が追いつかず、京都市街の道路でも
// 操作不能になるため、車は58m/s（約209km/h）で頭打ちにする。
// 加速・制動・滑りやすさの車種差は実データ通り残す。
// GT-R R35も透摩指示で他車と同じ58m/s（約209km/h）キャップに統一。
export const GAME_TOP_SPEED_CAP_MS = 58;
export const GAME_BIKE_TOP_SPEED_CAP_MS = 55;

// drive: AWD / MR / FR / RR / FF（駆動方式。トラクションと滑りやすさに反映）
// brake: 100-0制動の目安から決めた最大減速度 [m/s^2]（年代・タイヤ推定込み）
// lat: 横加速度限界 [m/s^2]（年代・タイヤ推定込み）
// launch: 発進の効き（旧式MT・旧タイヤほど小さい推定。0-100実測で較正）
// gasRise: アクセル立ち上がり [1/s]（DCT/モダンATは速く、旧式MTは遅い推定）
export const VEHICLE_SPECS = {
  'gtr-ciasny': { label: 'GT-R R35', grade: '2011 DBA-R35 Premium Edition', ps: 530, mass: 1740, drive: 'AWD', zero100: 3.5, topKmh: 315, wheelbase: 2.780, frontLoad: 0.53, brake: 9.5, lat: 9.0, gasRise: 1.8, gameTopMs: 58 },
  'gtr-meshy': { label: 'GT-R R35 (Meshy)', grade: '2011 DBA-R35 Premium Edition', ps: 530, mass: 1740, drive: 'AWD', zero100: 3.5, topKmh: 315, wheelbase: 2.780, frontLoad: 0.53, brake: 9.5, lat: 9.0, gasRise: 1.8, gameTopMs: 58 },
  nsx: { launch: 0.85, label: 'NSX (1990)', grade: '1990 NA1 3.0 MT', ps: 274, mass: 1370, drive: 'MR', zero100: 5.9, topKmh: 270, wheelbase: 2.530, frontLoad: 0.42, frontLoadEst: true, brake: 8.8, lat: 8.6, gasRise: 1.5 },
  rx7: { launch: 0.92, label: 'RX-7 FD', grade: '1999-2002 Type RS（代表）', ps: 280, mass: 1280, drive: 'FR', zero100: 5.2, topKmh: 250, wheelbase: 2.425, frontLoad: 0.50, frontLoadEst: true, brake: 9.0, lat: 8.8, gasRise: 1.5 },
  r34: { launch: 1.15, label: 'Skyline GT-R R34', grade: '1999 GT-R（公称280PS）', ps: 280, mass: 1560, drive: 'AWD', zero100: 4.9, topKmh: 250, wheelbase: 2.665, frontLoad: 0.55, brake: 9.2, lat: 8.8, gasRise: 1.6 },
  gallardo: { launch: 0.9, label: 'Gallardo', grade: '2006-2008 Coupé 5.0（代表）', ps: 520, mass: 1597, drive: 'AWD', zero100: 4.0, topKmh: 315, wheelbase: 2.560, frontLoad: 0.43, frontLoadEst: true, brake: 9.8, lat: 9.4, gasRise: 1.7 },
  countach: { launch: 0.72, label: 'Countach (1989)', grade: '1989 25th Anniversary', ps: 455, mass: 1490, drive: 'MR', zero100: 5.0, topKmh: 295, wheelbase: 2.450, frontLoad: 0.42, frontLoadEst: true, brake: 8.0, lat: 7.8, gasRise: 1.2 },
  huracan: { launch: 0.85, label: 'Huracán', grade: 'LP 610-4（代表）', ps: 610, mass: 1422, drive: 'AWD', zero100: 3.2, topKmh: 325, wheelbase: 2.620, frontLoad: 0.42, brake: 10.5, lat: 10.0, gasRise: 2.2 },
  porsche911: { launch: 0.88, label: '911 (930)', grade: '930 Turbo 3.3（代表）', ps: 300, mass: 1300, drive: 'RR', zero100: 5.4, topKmh: 260, wheelbase: 2.272, frontLoad: 0.40, frontLoadEst: true, brake: 8.2, lat: 7.8, gasRise: 1.1 },
  ferrari348: { launch: 0.88, label: 'Ferrari 348 TB', grade: '1989 348 TB', ps: 300, mass: 1393, drive: 'MR', zero100: 5.6, topKmh: 275, wheelbase: 2.450, frontLoad: 0.43, frontLoadEst: true, brake: 8.4, lat: 8.2, gasRise: 1.3 },
  mclarenp1: { launch: 1, label: 'McLaren P1', grade: 'P1（システム916PS）', ps: 916, mass: 1490, drive: 'MR', zero100: 2.8, topKmh: 350, wheelbase: 2.670, frontLoad: 0.42, frontLoadEst: true, brake: 11.0, lat: 10.5, gasRise: 2.4 },
  mustang: { launch: 0.7, label: 'Mustang Boss 1969', grade: '1969 Boss 429（公称375hp）', ps: 380, mass: 1755, drive: 'FR', zero100: 7.4, topKmh: 190, wheelbase: 2.743, frontLoad: 0.56, frontLoadEst: true, brake: 6.8, lat: 6.5, gasRise: 1.1 },
  audir8: { launch: 0.9, label: 'Audi R8', grade: 'R8 V10 5.2 FSI quattro（代表）', ps: 525, mass: 1620, drive: 'AWD', zero100: 3.9, topKmh: 316, wheelbase: 2.650, frontLoad: 0.44, brake: 10.0, lat: 9.6, gasRise: 1.9 },
  // --- 追加28台 (2026-12-31 vehadd1)。出典・推定内訳は
  // requests/vehicle_specs_ab_2026-12-31.md。lengthは全長[m] (接地・衝突用)。
  bmwm3e30: { launch: 0.94, label: 'BMW M3 E30', grade: '1987 M3 2.3（欧州仕様）', ps: 200, mass: 1200, drive: 'FR', zero100: 6.7, topKmh: 235, wheelbase: 2.562, length: 4.345, frontLoad: 0.52, frontLoadEst: true, brake: 8.0, lat: 8.2, gasRise: 1.3 },
  chiron: { launch: 0.90, label: 'Bugatti Chiron', grade: '2016 Chiron', ps: 1500, mass: 1995, drive: 'AWD', zero100: 2.4, topKmh: 420, wheelbase: 2.711, length: 4.544, frontLoad: 0.45, frontLoadEst: true, brake: 11.0, lat: 10.2, gasRise: 2.2 },
  supramk4: { launch: 1.12, label: 'Toyota Supra MK4', grade: '1993 RZ 6MT（国内公称）', ps: 280, mass: 1510, drive: 'FR', zero100: 5.1, topKmh: 250, wheelbase: 2.550, length: 4.515, frontLoad: 0.53, frontLoadEst: true, brake: 9.0, lat: 8.8, gasRise: 1.4 },
  corvettec7: { launch: 0.89, label: 'Corvette C7 Stingray', grade: '2014 Stingray 3LT（LT1）', ps: 466, mass: 1496, drive: 'FR', zero100: 3.9, topKmh: 290, wheelbase: 2.710, length: 4.493, frontLoad: 0.50, frontLoadEst: true, brake: 10.2, lat: 10.0, gasRise: 1.9 },
  challenger: { launch: 0.85, label: 'Dodge Challenger SRT', grade: '2015 SRT Hellcat（代表）', ps: 717, mass: 2018, drive: 'FR', zero100: 3.6, topKmh: 320, wheelbase: 2.946, length: 5.028, frontLoad: 0.57, frontLoadEst: true, brake: 9.8, lat: 9.2, gasRise: 1.8 },
  charger1969: { launch: 0.71, label: 'Dodge Charger 1969', grade: '1969 R/T 440 Magnum（公称）', ps: 380, mass: 1650, drive: 'FR', zero100: 6.5, topKmh: 210, wheelbase: 2.972, length: 5.283, frontLoad: 0.56, frontLoadEst: true, brake: 6.8, lat: 6.5, gasRise: 1.0 },
  superbird: { launch: 0.82, label: 'Plymouth Superbird 1970', grade: '1970 440 Super Commando（公称）', ps: 380, mass: 1770, drive: 'FR', zero100: 6.0, topKmh: 240, wheelbase: 2.946, length: 5.614, frontLoad: 0.56, frontLoadEst: true, brake: 6.8, lat: 6.8, gasRise: 1.0 },
  ae86: { launch: 0.91, label: 'Toyota AE86 Trueno', grade: '1985 Sprinter Trueno GT APEX', ps: 130, mass: 970, drive: 'FR', zero100: 8.5, topKmh: 195, wheelbase: 2.400, length: 4.185, frontLoad: 0.53, frontLoadEst: true, brake: 7.8, lat: 7.6, gasRise: 1.3 },
  senna: { launch: 0.90, label: 'McLaren Senna', grade: '2018 Senna', ps: 800, mass: 1198, drive: 'MR', zero100: 2.8, topKmh: 340, wheelbase: 2.670, length: 4.744, frontLoad: 0.42, frontLoadEst: true, brake: 11.2, lat: 11.5, gasRise: 2.4 },
  impreza2006: { launch: 1.12, label: 'Impreza WRX STI 2006', grade: '2006 WRX STI（国内公称）', ps: 280, mass: 1490, drive: 'AWD', zero100: 5.0, topKmh: 250, wheelbase: 2.525, length: 4.465, frontLoad: 0.57, frontLoadEst: true, brake: 9.2, lat: 9.0, gasRise: 1.5 },
  evo9: { launch: 1.09, label: 'Lancer Evolution IX', grade: '2005 GSR（国内公称）', ps: 280, mass: 1410, drive: 'AWD', zero100: 4.9, topKmh: 250, wheelbase: 2.625, length: 4.490, frontLoad: 0.59, frontLoadEst: true, brake: 9.3, lat: 9.2, gasRise: 1.5 },
  silvias15: { launch: 0.92, label: 'Nissan Silvia S15', grade: '1999 Spec-R', ps: 250, mass: 1240, drive: 'FR', zero100: 5.7, topKmh: 235, wheelbase: 2.525, length: 4.175, frontLoad: 0.54, frontLoadEst: true, brake: 8.8, lat: 8.6, gasRise: 1.4 },
  nissan350z: { launch: 0.92, label: 'Nissan 350Z', grade: '2003 Version S（国内公称）', ps: 280, mass: 1440, drive: 'FR', zero100: 5.9, topKmh: 250, wheelbase: 2.650, length: 4.310, frontLoad: 0.53, frontLoadEst: true, brake: 9.2, lat: 9.0, gasRise: 1.6 },
  integradb8: { launch: 0.88, label: 'Honda Integra DB8 Type-R', grade: '1995 Type-R 4ドア', ps: 200, mass: 1080, drive: 'FF', zero100: 6.5, topKmh: 230, wheelbase: 2.620, length: 4.525, frontLoad: 0.62, frontLoadEst: true, brake: 8.8, lat: 8.6, gasRise: 1.5 },
  gr86: { launch: 0.90, label: 'Toyota GR86', grade: '2022 RZ 6MT', ps: 235, mass: 1270, drive: 'FR', zero100: 6.3, topKmh: 226, wheelbase: 2.575, length: 4.265, frontLoad: 0.53, brake: 9.4, lat: 9.2, gasRise: 1.7 },
  bmwm3e36: { launch: 0.88, label: 'BMW M3 E36', grade: '1997 M3 3.2（欧州仕様）', ps: 321, mass: 1460, drive: 'FR', zero100: 5.5, topKmh: 250, wheelbase: 2.700, length: 4.433, frontLoad: 0.50, frontLoadEst: true, brake: 8.8, lat: 8.8, gasRise: 1.5 },
  bmwm3g80: { launch: 0.94, label: 'BMW M3 G80', grade: '2021 M3 Competition（RWD）', ps: 510, mass: 1730, drive: 'FR', zero100: 3.9, topKmh: 290, wheelbase: 2.857, length: 4.794, frontLoad: 0.52, frontLoadEst: true, brake: 10.2, lat: 9.8, gasRise: 2.1 },
  bmwm5e39: { launch: 0.92, label: 'BMW M5 E39', grade: '1999 M5', ps: 400, mass: 1826, drive: 'FR', zero100: 5.3, topKmh: 250, wheelbase: 2.830, length: 4.784, frontLoad: 0.52, frontLoadEst: true, brake: 9.0, lat: 8.8, gasRise: 1.6 },
  huayra: { launch: 0.85, label: 'Pagani Huayra', grade: '2011 Huayra', ps: 730, mass: 1350, drive: 'MR', zero100: 3.2, topKmh: 383, wheelbase: 2.795, length: 4.605, frontLoad: 0.44, frontLoadEst: true, brake: 10.5, lat: 10.0, gasRise: 1.9 },
  zondarev: { launch: 0.85, label: 'Pagani Zonda Revolucion', grade: '2013 Revolucion（サーキット専用）', ps: 800, mass: 1070, drive: 'MR', zero100: 2.6, topKmh: 350, wheelbase: 2.728, length: 4.886, frontLoad: 0.42, frontLoadEst: true, brake: 11.5, lat: 11.8, gasRise: 2.2 },
  ferrari288: { launch: 0.75, label: 'Ferrari 288 GTO', grade: '1984 288 GTO', ps: 400, mass: 1160, drive: 'MR', zero100: 4.9, topKmh: 305, wheelbase: 2.450, length: 4.290, frontLoad: 0.42, frontLoadEst: true, brake: 8.2, lat: 8.4, gasRise: 1.0 },
  aventador: { launch: 0.90, label: 'Lamborghini Aventador', grade: '2011 LP 700-4', ps: 700, mass: 1575, drive: 'AWD', zero100: 2.9, topKmh: 350, wheelbase: 2.700, length: 4.780, frontLoad: 0.43, frontLoadEst: true, brake: 10.5, lat: 10.0, gasRise: 2.1 },
  aventadorsvj: { launch: 0.90, label: 'Lamborghini Aventador SVJ', grade: '2018 SVJ', ps: 770, mass: 1525, drive: 'AWD', zero100: 2.8, topKmh: 350, wheelbase: 2.700, length: 4.943, frontLoad: 0.43, frontLoadEst: true, brake: 10.8, lat: 10.6, gasRise: 2.2 },
  mclaren720s: { launch: 0.90, label: 'McLaren 720S', grade: '2017 720S', ps: 720, mass: 1283, drive: 'MR', zero100: 2.9, topKmh: 341, wheelbase: 2.670, length: 4.543, frontLoad: 0.42, frontLoadEst: true, brake: 10.8, lat: 10.4, gasRise: 2.3 },
  urus: { launch: 1.01, label: 'Lamborghini Urus', grade: '2018 Urus', ps: 650, mass: 2197, drive: 'AWD', zero100: 3.6, topKmh: 305, wheelbase: 3.003, length: 5.112, frontLoad: 0.54, frontLoadEst: true, brake: 9.6, lat: 9.0, gasRise: 1.9 },
};

export const BIKE_SPECS = {
  // Meshyバイクは黒250ccクラス想定の既存物理をそのまま維持
  meshy: { label: 'Meshyバイク', grade: '250ccクラス（既存）', ps: 27, mass: 170, zero100: null, topKmh: 158, wheelbase: 1.44 },
  zx6r: { label: 'Ninja ZX-6R', grade: '636cc（代表・現行型）', ps: 124, mass: 198, zero100: 3.2, topKmh: 250, wheelbase: 1.400 },
  yzfr1: { label: 'Yamaha YZF-R1', grade: '2020 YZF-R1', ps: 200, mass: 199, zero100: 3.2, topKmh: 299, wheelbase: 1.405, length: 2.055 },
  panigalev4: { label: 'Ducati Panigale V4', grade: '2022 Panigale V4', ps: 215, mass: 199, zero100: 3.0, topKmh: 303, wheelbase: 1.469, length: 2.105 },
  yzfr1m: { label: 'Yamaha YZF-R1M', grade: '2020 YZF-R1M', ps: 200, mass: 202, zero100: 3.2, topKmh: 299, wheelbase: 1.405, length: 2.055 },
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// 駆動方式ごとの性質。traction=発進加速の上限 [m/s^2]（乾燥・直進）、
// slip/stability=滑り出しと立て直しの効き（FRは滑りやすく、AWDは安定、
// MR/RRは回頭が鋭い代わりに限界を超えると回りやすい）。
const DRIVE_TRAITS = {
  AWD: { traction: 11.5, slipAngleLimit: 13, stabilityGain: 2.8, slipBuildRate: 2.2 },
  MR: { traction: 10.5, slipAngleLimit: 11, stabilityGain: 2.2, slipBuildRate: 2.6 },
  RR: { traction: 10.0, slipAngleLimit: 12, stabilityGain: 2.0, slipBuildRate: 2.6 },
  FR: { traction: 8.2, slipAngleLimit: 16, stabilityGain: 1.9, slipBuildRate: 2.8 },
  // FF (Integra DB8): 発進トラクション低め、アンダーステア寄りで安定方向
  FF: { traction: 7.5, slipAngleLimit: 10, stabilityGain: 2.6, slipBuildRate: 2.0 },
};
// AWDの前輪トルク配分（通常時→滑った時）。GT-R系は後輪寄り、
// ミドシップAWD（Gallardo/Huracán/R8）は前輪にも常時配分する推定。
const AWD_FRONT = {
  'gtr-ciasny': [0.03, 0.50], 'gtr-meshy': [0.03, 0.50], r34: [0.0, 0.50],
  gallardo: [0.30, 0.50], huracan: [0.30, 0.50], audir8: [0.30, 0.50],
  // 追加AWD (vehadd1、推定): Chironは前輪にも常時配分、WRX STIは機械式
  // センターデフ41:59級、Evo IXは50:50、Aventador系はHuracánと同値、
  // Urusはフロントエンジンで前寄り・滑った時は前へ最大70%
  chiron: [0.20, 0.50], impreza2006: [0.41, 0.50], evo9: [0.50, 0.50],
  aventador: [0.30, 0.50], aventadorsvj: [0.30, 0.50], urus: [0.40, 0.70],
};

// サスペンションの硬さ（carphys2）。横G限界 lat を硬さの代理指標にし、
// 柔らかい旧車（Mustang lat6.5）は大きく・ゆっくり揺れ、硬い現代車
// （P1 lat10.5）は小さく・速く収まる。gain=加速度1m/s^2あたりの
// 姿勢角[deg]、omega=固有角周波数[rad/s]、zeta=減衰比（1未満で
// わずかに行き過ぎて戻る）。推定値であり実車計測ではない。
export function suspensionParams(spec) {
  const t = clamp((spec.lat - 6.5) / 4, 0, 1);
  return {
    suspPitchGain: 0.30 - 0.14 * t,
    suspRollGain: 0.42 - 0.18 * t,
    suspPitchOmega: 7.2 + 3.6 * t,
    suspRollOmega: 6.4 + 3.4 * t,
    suspZeta: 0.78 + 0.14 * t,
    suspHeaveGain: 0.0045 - 0.002 * t, // 合成加速度あたりの沈み込み[m]
    // 重くホイールベースが長い車ほどステア応答を少し重くする
    steerOmegaScale: clamp(Math.sqrt(2.780 / spec.wheelbase) *
      Math.pow(1500 / spec.mass, 0.15), 0.8, 1.15),
  };
}

// 実車スペック→car-physicsパラメータ。GT-R R35の現行値を基準に、
// パワーウェイトレシオで加速性能を換算する（0-100実測で較正済み）。
export function deriveCarParams(id) {
  const spec = VEHICLE_SPECS[id] || VEHICLE_SPECS['gtr-ciasny'];
  // GT-R R35は既存物理（CAR定数）のまま。実車値との差（ホイールベース
  // 2.851対2.780等）は既存の接地・衝突と一体のため触らない
  if (id === 'gtr-ciasny' || id === 'gtr-meshy' || !VEHICLE_SPECS[id]) {
    return { specId: id, spec, drive: 'AWD', tractionAccel: 11.5, ...suspensionParams(spec) };
  }
  const traits = DRIVE_TRAITS[spec.drive] || DRIVE_TRAITS.AWD;
  const pwRatio = (spec.ps / spec.mass) / (530 / 1740); // GT-R比
  const topMs = spec.gameTopMs ?? Math.min(spec.topKmh / 3.6, GAME_TOP_SPEED_CAP_MS);
  const [frontMin, frontMax] = spec.drive === 'AWD'
    ? (AWD_FRONT[id] || [0.10, 0.50]) : [0, 0];
  return {
    specId: id, spec,
    wheelbase: spec.wheelbase,
    frontAxle: spec.wheelbase * (1 - spec.frontLoad),
    rearAxle: spec.wheelbase * spec.frontLoad,
    mass: spec.mass,
    engineAccel: 9.0 * Math.pow(pwRatio, 0.95) * (spec.launch ?? 1),
    tractionAccel: traits.traction,
    topSpeed: topMs,
    brakeDecel: spec.brake * Math.pow(1500 / spec.mass, 0.08),
    latAccelMax: spec.lat,
    staticFrontLoad: spec.frontLoad,
    // 荷重移動は重心高/ホイールベース比例（GT-Rの0.055を基準に換算）
    loadTransferAccel: 0.055 * (2.780 / spec.wheelbase),
    frontDriveMin: frontMin,
    frontDriveMax: frontMax,
    slipAngleLimit: traits.slipAngleLimit,
    stabilityGain: traits.stabilityGain,
    slipBuildRate: traits.slipBuildRate,
    gasRiseRate: spec.gasRise,
    // 短いホイールベースほど小回り（低速舵角を少し増やす）
    maxSteerDegLow: clamp(32 * Math.pow(2.780 / spec.wheelbase, 0.5), 30, 36),
    // 高速域で空気抵抗が効きすぎないよう最高速に合わせて弱める
    dragK: 0.00045 * Math.pow(47 / topMs, 2),
    drive: spec.drive,
    ...suspensionParams(spec),
  };
}

// バイク: physics.js の PHYS 上書き分。meshyは既存値のまま（空）。
// ZX-6R (124PS/198kg) の従来値を基準に、出力・車重から換算する
// (vehadd1で一般化。zx6rでは従来値と一致する式にしてある)。
// 駆動力は後輪摩擦上限 (mu×荷重) で頭打ちになるため発進は
// トラクション律速で、リッターバイクとの差は中高速と mu/launch に出る。
export function deriveBikeParams(id) {
  const spec = BIKE_SPECS[id];
  if (!spec || id === 'meshy') return {};
  const psRatio = spec.ps / 124; // ZX-6R比
  return {
    specId: id, spec,
    mass: spec.mass + 65, // ライダー込み
    wheelbase: spec.wheelbase,
    engineForce: Math.round(9500 * psRatio * Math.sqrt(198 / spec.mass)),
    muRoad: clamp(0.98 + 0.07 * psRatio, 0.9, 1.10), // スポーツタイヤ（推定）
    launchBase: clamp(0.82 + 0.08 * psRatio, 0.8, 0.95),
    brakeForce: Math.round(5200 * Math.sqrt((spec.mass + 65) / 263)
      * (1 + 0.1 * clamp((spec.ps - 124) / 100, 0, 1))),
    topSpeedMs: Math.min(spec.topKmh / 3.6, GAME_BIKE_TOP_SPEED_CAP_MS),
    powerFadeTopMs: spec.topKmh / 3.6,
  };
}
