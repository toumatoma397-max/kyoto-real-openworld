// GT-R接地姿勢の共通計算（物理 car-physics.js と表示 gtr.js で共用）
// 4輪接地点から姿勢面（pitch/roll）を決め、車輪・腹・バンパーの
// どの点も地面下に沈まない高さ y を出す純粋関数。
//
// 符号の約束:
// - pitchDeg: 登りで正（鼻上がり）。表示側は Ry(heading)*Rx(pitch)*Rz(roll)
//   の順で合成すること（モデル前方 -Z、右 +X）。
//   旧 gtr.js は setEulerAngles(-pitch, heading, roll) で、PlayCanvas の
//   Euler XYZ（外因性 X→Y→Z）では pitch の符号が逆になり、登り坂で
//   鼻が斜面に刺さっていた（20%勾配で前輪約0.58m沈み込み）。
//   roll も heading 90°付近では世界Z軸回転になって効かなかった。
// - rollDeg: 右側が高いとき正（右上がり）。
import { damp } from './util.js?v=util1';

const RAD = 180 / Math.PI;

export const CAR_GROUND = Object.freeze({
  frontAxle: 1.483,   // 車体中心から前軸 [m]
  rearAxle: 1.368,    // 車体中心から後軸 [m]
  halfTrack: 0.786,   // トレッド半幅 [m]
  noseAlong: 2.30,    // フロントバンパー下端の前後位置 [m]
  tailAlong: -2.30,   // リアバンパー下端の前後位置 [m]
  noseSide: 0.75,     // バンパー角の左右位置 [m]
  noseClearance: 0.18, // フロントバンパー下端の地上高 [m]（推定）
  tailClearance: 0.22, // リアバンパー下端の地上高 [m]（推定）
  bellyClearance: 0.11, // 腹下（最低地上高）[m]（推定）
  contactMargin: 0.02, // 接平面近似（cos誤差）分の余裕 [m]
  // バンパー・腹の制約で車輪基準より持ち上げてよい上限。
  // 崖・壁のサンプルで車体が浮き上がるのを防ぐ。
  maxExtraLift: 0.35,
  // 車体中心の地面より上へ持ち上げる上限（異常サンプル対策）
  maxLiftAboveCenter: 0.6,
});

// h: {fl,fr,rl,rr,center,noseL,noseR,tailL,tailR} 各点の地面高さ [m]
// opts.pitchDeg/rollDeg を渡すと、その姿勢（平滑化途中の角度）で
// 沈まないために必要な y を計算する（角度はそのまま返す）。
export function carGroundTarget(h, opts = {}) {
  const G = CAR_GROUND;
  const yf = (h.fl + h.fr) * 0.5;
  const yr = (h.rl + h.rr) * 0.5;
  const yR = (h.fr + h.rr) * 0.5;
  const yL = (h.fl + h.rl) * 0.5;
  const grade = (yf - yr) / (G.frontAxle + G.rearAxle);
  const pitchDeg = opts.pitchDeg ?? Math.atan(grade) * RAD;
  const rollDeg = opts.rollDeg ?? Math.atan((yR - yL) / (G.halfTrack * 2)) * RAD;
  // 姿勢面の勾配（接平面近似）。面上の点 (along,side) の高さは
  // y + a*along + b*side。平面地形では全接地点がちょうど面に乗る。
  const a = Math.tan(pitchDeg / RAD);
  const b = Math.tan(rollDeg / RAD);
  const need = (groundY, along, side, clearance) =>
    groundY - a * along - b * side - clearance;
  const yWheel = Math.max(
    need(h.fl, G.frontAxle, -G.halfTrack, -G.contactMargin),
    need(h.fr, G.frontAxle, G.halfTrack, -G.contactMargin),
    need(h.rl, -G.rearAxle, -G.halfTrack, -G.contactMargin),
    need(h.rr, -G.rearAxle, G.halfTrack, -G.contactMargin),
  );
  let y = yWheel;
  const extra = [
    need(h.center, 0, 0, G.bellyClearance),
  ];
  if (h.noseL !== undefined) extra.push(need(h.noseL, G.noseAlong, -G.noseSide, G.noseClearance));
  if (h.noseR !== undefined) extra.push(need(h.noseR, G.noseAlong, G.noseSide, G.noseClearance));
  if (h.tailL !== undefined) extra.push(need(h.tailL, G.tailAlong, -G.noseSide, G.tailClearance));
  if (h.tailR !== undefined) extra.push(need(h.tailR, G.tailAlong, G.noseSide, G.tailClearance));
  y = Math.max(y, Math.min(Math.max(...extra), yWheel + G.maxExtraLift));
  y = Math.min(y, h.center + G.maxLiftAboveCenter);
  return { y, pitchDeg, rollDeg, grade };
}

// 姿勢の平滑化。角度は damp で追従し、y は「平滑化途中の角度でも
// 沈まない高さ」を下回らない（持ち上げで補償するのでカックンしない）。
// prev: {y,pitchDeg,rollDeg} / target: carGroundTarget の戻り /
// heights: 同じサンプル（必須高さの再計算用）/ snap: テレポート時など即時
export function smoothGroundPose(prev, target, heights, dt, snap = false) {
  if (snap || !prev || !Number.isFinite(prev.y)) {
    return { y: target.y, pitchDeg: target.pitchDeg, rollDeg: target.rollDeg };
  }
  // carphys2: 凹凸・段差への追従を少し柔らかく（旧14/18）。
  // 沈み込みは requiredY の持ち上げで補償されるため腹は擦らない。
  const pitchDeg = damp(prev.pitchDeg, target.pitchDeg, 10, dt);
  const rollDeg = damp(prev.rollDeg, target.rollDeg, 10, dt);
  const requiredY = carGroundTarget(heights, { pitchDeg, rollDeg }).y;
  const rate = target.y > prev.y ? 13 : 10;
  const y = Math.max(requiredY, damp(prev.y, target.y, rate, dt));
  return { y, pitchDeg, rollDeg };
}
