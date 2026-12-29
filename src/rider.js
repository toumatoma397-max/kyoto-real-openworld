// ライダー（黒いレーシングスーツ＋フルフェイス。独自デザイン、ロゴ・文字なし）。前方は -Z
// bike.js から分離（カスタマイズ実装順序①）。見た目・姿勢・接続点は分離前と同一で、
// 基準値は docs/RIDER_BASELINE_CHECKLIST_2026-12-29.md に固定してある。
// 構造: 下半身は sprung（車体固定）、上半身は腰支点、頭は首支点で曲がる。
// 接続点（体格変更でも固定する）: グローブ [±0.34, 0.93, -0.35]（グリップ上）、
// ブーツ [±0.21, 0.385, 0.16]（ステップ上）、腰はシート上。
import { createGeometryKit } from './geometry.js?v=rider4';

export const RIDER_HIP = [0, 0.88, 0.34];   // 上体の支点（シート上）
export const RIDER_NECK = [0, 1.31, -0.07]; // 頭の支点

// ---- カスタマイズ設定（実装順序② 体格・色・保存） ----
// 保存形式はバージョン付き。将来項目が増えても、欠けた項目は既定値で補って読める。
export const RIDER_CONFIG_VERSION = 1;
export const RIDER_STORE_KEY = 'kr-rider-v1';
export const RIDER_PRESET_SLOTS = 6;
export const RIDER_BODY_RANGES = {
  height: [0.88, 1.12],   // 身長（首・肩・膝の位置が動く。手足の接続点は固定）
  build: [0.78, 1.32],    // 体格（胴・手足の太さ）
  shoulder: [0.82, 1.22], // 肩幅
  hips: [0.82, 1.22],     // 腰幅
};
// 顔・髪・ヘルメット（実装順序③）。性別・体型とは結びつけず独立に選ぶ。
// フルフェイスでは顔・短髪は隠れるため作らない（不要パーツを描画しない）。
// ロング／ポニーテール／お団子はフルフェイスでも後ろへ出る。
export const RIDER_HEAD_OPTIONS = {
  helmet: ['full', 'open', 'half', 'beanie', 'none'], // フルフェイス／ジェット／半キャップ／ビーニー／なし
  hair: ['none', 'short', 'long', 'ponytail', 'bun', 'mohawk'],
  face: ['standard', 'round', 'slim'],            // 顔の形
};
// 服装・装備（実装順序④）。普通服（Tシャツ・パーカー・ジーンズ・短パン・スニーカー）も
// 性別・体型と結びつけず独立に選ぶ。既定は従来のレーシングスーツで形状は分離前と同一。
export const RIDER_OUTFIT_OPTIONS = {
  top: ['racing', 'jacket', 'hoodie', 'tee', 'vest', 'longcoat', 'sweat'], // スーツ／ジャケット／パーカー／Tシャツ／ベスト／ロングコート／スウェット
  bottom: ['racing', 'denim', 'cargo', 'shorts', 'wide'],      // スーツ／ジーンズ／カーゴ／短パン／ワイドパンツ
  gloves: ['racing', 'short', 'mesh'],                         // ロング／ショート／メッシュ
  boots: ['racing', 'touring', 'sneakers', 'loafers'],         // レーシング／ツーリング／スニーカー／ローファー
  gear: ['none', 'backpack', 'waist', 'protector'],            // なし／リュック／ウエストバッグ／プロテクター
};
export const DEFAULT_RIDER_CONFIG = {
  version: RIDER_CONFIG_VERSION,
  name: 'ライダー',
  body: { height: 1, build: 1, shoulder: 1, hips: 1 },
  head: { helmet: 'full', hair: 'none', face: 'standard' },
  outfit: { top: 'racing', bottom: 'racing', gloves: 'racing', boots: 'racing', gear: 'none' },
  colors: {
    suit: '#36383d', accent: '#969aa0', helmet: '#2b2e36', visor: '#415162', boot: '#303030',
    pants: '#2e3d55',
    skin: '#e8b48f', hair: '#2a211c',
  },
};
const clampNum = (v, [lo, hi], fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback;
};
const normColor = (v, fallback) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)
  ? v.toLowerCase() : fallback);
// 壊れた保存値・古い形式（bodyなしの平坦形）・範囲外を安全な設定へ直す
export function normalizeRiderConfig(input) {
  const src = (input && typeof input === 'object') ? input : {};
  const bodySrc = (src.body && typeof src.body === 'object') ? src.body : src;
  const colorSrc = (src.colors && typeof src.colors === 'object') ? src.colors : {};
  const headSrc = (src.head && typeof src.head === 'object') ? src.head : {};
  const outfitSrc = (src.outfit && typeof src.outfit === 'object') ? src.outfit : {};
  const body = {}, colors = {}, head = {}, outfit = {};
  for (const [k, range] of Object.entries(RIDER_BODY_RANGES))
    body[k] = clampNum(bodySrc[k], range, DEFAULT_RIDER_CONFIG.body[k]);
  for (const k of Object.keys(DEFAULT_RIDER_CONFIG.colors))
    colors[k] = normColor(colorSrc[k], DEFAULT_RIDER_CONFIG.colors[k]);
  for (const [k, options] of Object.entries(RIDER_HEAD_OPTIONS))
    head[k] = options.includes(headSrc[k]) ? headSrc[k] : DEFAULT_RIDER_CONFIG.head[k];
  for (const [k, options] of Object.entries(RIDER_OUTFIT_OPTIONS))
    outfit[k] = options.includes(outfitSrc[k]) ? outfitSrc[k] : DEFAULT_RIDER_CONFIG.outfit[k];
  const name = typeof src.name === 'string' && src.name.trim()
    ? src.name.trim().slice(0, 16) : DEFAULT_RIDER_CONFIG.name;
  return { version: RIDER_CONFIG_VERSION, name, body, head, outfit, colors };
}
export function defaultRiderStore() {
  return {
    version: RIDER_CONFIG_VERSION,
    current: normalizeRiderConfig(DEFAULT_RIDER_CONFIG),
    presets: Array.from({ length: RIDER_PRESET_SLOTS }, () => null),
  };
}
export function normalizeRiderStore(input) {
  const src = (input && typeof input === 'object') ? input : {};
  const presets = Array.from({ length: RIDER_PRESET_SLOTS }, (_, i) =>
    (Array.isArray(src.presets) && src.presets[i]) ? normalizeRiderConfig(src.presets[i]) : null);
  return { version: RIDER_CONFIG_VERSION, current: normalizeRiderConfig(src.current), presets };
}
// storage は localStorage 互換（getItem/setItem）。読めない・壊れている場合は既定値
export function loadRiderStore(storage) {
  try { return normalizeRiderStore(JSON.parse(storage.getItem(RIDER_STORE_KEY))); }
  catch { return defaultRiderStore(); }
}
export function saveRiderStore(storage, store) {
  const normalized = normalizeRiderStore(store);
  try { storage.setItem(RIDER_STORE_KEY, JSON.stringify(normalized)); } catch { /* 保存できなくても切替は効く */ }
  return normalized;
}
const RIDER_PALETTES = [
  ['#36383d', '#969aa0', '#2b2e36', '#415162', '#303030'],
  ['#7a1f24', '#e8e3d8', '#8c232a', '#2c3540', '#1d1d20'],
  ['#1d3a6e', '#d7dde6', '#f0f0ee', '#31445c', '#22242a'],
  ['#e8e6df', '#c33b32', '#e8e6df', '#20242c', '#3a3a3e'],
  ['#274435', '#c9b458', '#1e2b24', '#3d4a42', '#24211c'],
  ['#4a2c6d', '#e5c15c', '#2a1e40', '#4c3a66', '#1d1d20'],
  ['#b85c1e', '#26262a', '#26262a', '#51351f', '#26262a'],
  ['#175e63', '#e8e3d8', '#f0f0ee', '#274b52', '#22242a'],
];
const RIDER_SKIN_TONES = ['#f2c9a4', '#e8b48f', '#d99a6c', '#b87a4e', '#8a5a38'];
const RIDER_PANTS_COLORS = ['#2e3d55', '#22262c', '#4a4238', '#5c6650', '#7a6a52', '#3a3f4a'];
const RIDER_HAIR_COLORS = ['#1c1a18', '#2a211c', '#4a3220', '#7a5a34', '#b8b0a4', '#8c2f2f', '#2f4a8c', '#c96a9a'];
export function randomRiderConfig(rng = Math.random) {
  const pick = (arr) => arr[Math.min(arr.length - 1, Math.floor(rng() * arr.length))];
  const inRange = ([lo, hi]) => lo + rng() * (hi - lo);
  const [suit, accent, helmet, visor, boot] = pick(RIDER_PALETTES);
  return normalizeRiderConfig({
    name: DEFAULT_RIDER_CONFIG.name,
    body: Object.fromEntries(Object.entries(RIDER_BODY_RANGES).map(([k, r]) => [k, inRange(r)])),
    head: {
      helmet: pick(['full', 'full', 'open', 'half', 'beanie', 'none']),
      hair: pick(RIDER_HEAD_OPTIONS.hair),
      face: pick(RIDER_HEAD_OPTIONS.face),
    },
    outfit: {
      top: pick(RIDER_OUTFIT_OPTIONS.top), bottom: pick(RIDER_OUTFIT_OPTIONS.bottom),
      gloves: pick(RIDER_OUTFIT_OPTIONS.gloves), boots: pick(RIDER_OUTFIT_OPTIONS.boots),
      gear: pick(['none', 'none', 'backpack', 'waist', 'protector']),
    },
    colors: { suit, accent, helmet, visor, boot, pants: pick(RIDER_PANTS_COLORS),
      skin: pick(RIDER_SKIN_TONES), hair: pick(RIDER_HAIR_COLORS) },
  });
}
// 体格で動く支点。腰はシート上から大きく離さず、首は身長で上下・前後する
export function riderHipFor(cfg) {
  const { height: h, build: b } = normalizeRiderConfig(cfg).body;
  return [0, 0.88 + (h - 1) * 0.18 + (b - 1) * 0.03, 0.34 + (h - 1) * 0.05];
}
export function riderNeckFor(cfg) {
  const { height: h } = normalizeRiderConfig(cfg).body;
  return [0, 1.31 + (h - 1) * 0.55, -0.07 - (h - 1) * 0.08];
}
const hexToLinear = (hex) => [1, 3, 5].map((i) =>
  Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2));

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
// 体格変更でもグローブ（グリップ上）とブーツ（ステップ上）の中心・大きさは固定し、
// 膝・肘・肩・腰・首だけを動かす。極端な体格でも半径の伸びを抑えてめり込みを避ける。
export function riderGeometry(cfgInput = DEFAULT_RIDER_CONFIG) {
  const cfg = normalizeRiderConfig(cfgInput);
  const { height: h, build: b, shoulder: sh, hips } = cfg.body;
  const hip = riderHipFor(cfg), neck = riderNeckFor(cfg);
  const parts = [];
  const { hull, tube, ball, boxX } = createGeometryKit(parts);
  const thick = 0.72 + 0.28 * b;          // 手足の太さ（体格ほどは太らせない）
  const torsoW = (0.58 + 0.42 * b) * (0.72 + 0.28 * sh);
  const hipW = (0.6 + 0.4 * b) * (0.65 + 0.35 * hips);
  const upY = (y) => hip[1] + (y - 0.88) * (0.35 + 0.65 * h); // 上体の高さ
  const upZ = (z) => z - (h - 1) * 0.05;                      // 身長で少し前へ
  const secs = (list, w) => list.map(([z, lo, hi, half]) => [upZ(z), upY(lo), upY(hi), half * w]);

  const { top: topType, bottom: bottomType, gloves: gloveType, boots: bootType, gear: gearType } = cfg.outfit;
  const rl = {}; // 下半身（シートに固定）
  const bottomMat = bottomType === 'racing' ? 'suit' : 'pants'; // 普通服はパンツ色で独立
  hull(rl, bottomMat, secs([[0.16, 0.74, 0.94, 0.15], [0.34, 0.76, 1.0, 0.17], [0.48, 0.8, 0.98, 0.13]], hipW), 2.4); // 腰
  for (const k of [-1, 1]) {
    const x = (v) => v * k;
    const knee = [x(0.25 + (b - 1) * 0.03 + (hips - 1) * 0.02), 0.64 + (h - 1) * 0.1, -0.04 - (h - 1) * 0.06];
    const legW = bottomType === 'wide' ? 1.38 : 1; // ワイドパンツは太く
    tube(rl, bottomMat, [[x(0.13 * (0.65 + 0.35 * hips)), hip[1], hip[2]], knee], 0.088 * thick * legW, 0.07 * thick * legW); // 太もも
    if (bottomType === 'cargo') // カーゴポケット（外側）
      boxX(rl, 'suitAccent', [x(0.27), 0.74, 0.1], 0.035, 0.13, 0.15, 0.5);
    if (bottomType === 'shorts') { // 短パン: 膝から下は素肌
      ball(rl, 'skin', knee, 0.068 * thick);
      tube(rl, 'skin', [knee, [x(0.21), 0.42, 0.15]], 0.055 * thick, 0.045 * thick);
    } else {
      ball(rl, bottomMat, knee, 0.075 * thick * legW);                                                          // 膝
      tube(rl, bottomMat, [knee, [x(0.21), 0.42, 0.15]], 0.062 * thick * legW, 0.05 * thick * legW);            // 脛
    }
    if (gearType === 'protector') // ニースライダー
      boxX(rl, 'suitAccent', [x(0.29), knee[1], knee[2] - 0.02], 0.05, 0.09, 0.12, 0.4);
    // 靴（ステップ接続点・底面は固定。形だけ変える）
    if (bootType === 'sneakers') {
      boxX(rl, 'boot', [x(0.21), 0.362, 0.16], 0.095, 0.024, 0.28, 0.08);                                       // ソール
      boxX(rl, 'suitAccent', [x(0.21), 0.395, 0.155], 0.088, 0.045, 0.26, 0.08);                                // スニーカー本体
    } else if (bootType === 'loafers') {
      boxX(rl, 'boot', [x(0.21), 0.36, 0.16], 0.09, 0.02, 0.28, 0.08);                                          // ソール
      boxX(rl, 'boot', [x(0.21), 0.388, 0.15], 0.085, 0.04, 0.25, 0.08);                                       // ローファー本体
      boxX(rl, 'suitAccent', [x(0.21), 0.405, 0.08], 0.088, 0.016, 0.05, 0.08);                                 // 甲のストラップ
    } else if (bootType === 'touring') {
      boxX(rl, 'boot', [x(0.21), 0.41, 0.16], 0.095, 0.12, 0.28, 0.08);                                        // 高いツーリングブーツ
      boxX(rl, 'suitAccent', [x(0.21), 0.45, 0.14], 0.1, 0.03, 0.2, 0.08);                                     // ストラップ
    } else {
      boxX(rl, 'boot', [x(0.21), 0.385, 0.16], 0.09, 0.07, 0.27, 0.08);                                        // ブーツ（固定）
    }
    if (bottomType !== 'shorts')
      tube(rl, 'suitAccent', [[knee[0] * 1.02, knee[1] + 0.06, knee[2] + 0.1], [x(0.23), 0.5, 0.12]], 0.02);    // 脛のライン／ステッチ
  }
  const ru = {}; // 上半身（腰支点でハングオフ・伏せ）
  const loose = ['hoodie', 'tee', 'sweat', 'longcoat'].includes(topType) ? 1.07 : 1; // 普通服は少しゆったり
  hull(ru, 'suit', secs([[0.42, 0.8, 1.04, 0.165], [0.24, 0.84, 1.16, 0.19],
    [0.04, 0.9, 1.26, 0.195], [-0.08, 0.96, 1.3, 0.165]], torsoW * loose), 2.4);                                // 胴
  if (topType === 'racing') {
    hull(ru, 'suit', secs([[0.3, 1.08, 1.24, 0.1], [0.16, 1.14, 1.3, 0.11], [0.04, 1.18, 1.31, 0.08]], 0.65 + 0.35 * b), 2.2); // 背中のエアロハンプ
    tube(ru, 'suitAccent', [[0, upY(1.02), upZ(0.4)], [0, upY(1.16), upZ(0.2)], [0, upY(1.24), upZ(0.02)]], 0.028); // 背中のライン
  } else if (topType === 'jacket') {
    tube(ru, 'suitAccent', [[-0.16, upY(1.13), upZ(0.24)], [0, upY(1.2), upZ(0.18)], [0.16, upY(1.13), upZ(0.24)]], 0.022); // 背中の反射ライン
    boxX(ru, 'suitAccent', [0, upY(0.94), upZ(0.4)], 0.3, 0.05, 0.1, 0.5);                                       // 裾
  } else if (topType === 'hoodie') {
    ball(ru, 'suit', [0, upY(1.24), upZ(0.13)], 0.11, [1.15, 0.75, 0.9]);                                        // フード
    boxX(ru, 'suitAccent', [0, upY(1.1), upZ(0.3)], 0.2, 0.04, 0.16, 0.55);                                      // 背中のポケット風切替
  } else if (topType === 'longcoat') {
    hull(ru, 'suit', secs([[0.38, 0.7, 1.04, 0.19], [0.56, 0.56, 0.94, 0.205],
      [0.74, 0.48, 0.82, 0.185]], torsoW), 2.4);                                                                 // 後ろへ流れるロングコートの裾
    boxX(ru, 'suit', [0, upY(1.27), upZ(0.02)], 0.26, 0.07, 0.16, 0.4);                                          // 襟
    tube(ru, 'suitAccent', [[-0.17, upY(1.0), upZ(0.34)], [0, upY(1.06), upZ(0.3)], [0.17, upY(1.0), upZ(0.34)]], 0.02); // ベルト
  } else if (topType === 'sweat') {
    boxX(ru, 'suitAccent', [0, upY(0.95), upZ(0.4)], 0.3, 0.06, 0.1, 0.5);                                       // 裾リブ
    tube(ru, 'suitAccent', [[0, upY(1.28), upZ(0.0)], [0, upY(1.22), upZ(0.14)]], 0.024);                         // 首元リブ
  } else if (topType === 'vest') {
    hull(ru, 'suitAccent', secs([[0.4, 0.84, 1.08, 0.175], [0.22, 0.88, 1.19, 0.2],
      [0.02, 0.94, 1.28, 0.2]], torsoW), 2.4);                                                                   // ベスト（胴の上）
  }
  // 装備（背中側。Tシャツ時は描画回数を増やさないよう既存素材で作る）
  const gearMat = topType === 'tee' ? 'suit' : 'suitAccent';
  if (gearType === 'backpack') {
    boxX(ru, gearMat, [0, upY(1.16), upZ(0.26)], 0.3, 0.16, 0.36, 0.55);                                         // リュック本体
    boxX(ru, 'suit', [0, upY(1.24), upZ(0.2)], 0.24, 0.05, 0.2, 0.55);                                           // フラップ
    for (const k of [-1, 1])
      tube(ru, 'suit', [[k * 0.13, upY(1.26), upZ(0.08)], [k * 0.17, upY(1.18), upZ(0.24)]], 0.022);              // 肩ストラップ
  } else if (gearType === 'waist') {
    boxX(ru, gearMat, [0, upY(0.99), upZ(0.42)], 0.26, 0.11, 0.12, 0.5);                                         // ウエストバッグ
    tube(ru, 'suit', [[-0.18, upY(0.96), upZ(0.36)], [0.18, upY(0.96), upZ(0.36)]], 0.018);                       // ベルト
  } else if (gearType === 'protector') {
    boxX(ru, gearMat, [0, upY(1.18), upZ(0.2)], 0.27, 0.05, 0.34, 0.55);                                         // 背中プロテクター
  }
  for (const k of [-1, 1]) {
    const x = (v) => v * k;
    const shoulderPt = [x(0.19 * (0.55 + 0.45 * sh)), upY(1.21), upZ(-0.02)];
    const elbow = [x(0.3 + (sh - 1) * 0.04 + (b - 1) * 0.02), 0.99 + (h - 1) * 0.18, -0.11 - (h - 1) * 0.03];
    ball(ru, 'suit', shoulderPt, 0.085 * thick);                                                                 // 肩
    if (topType === 'tee') { // Tシャツ: 半袖＋素肌の腕
      const sleeveEnd = shoulderPt.map((v, i) => v + (elbow[i] - v) * 0.45);
      tube(ru, 'suit', [shoulderPt, sleeveEnd], 0.07 * thick, 0.062 * thick);                                    // 半袖
      tube(ru, 'skin', [sleeveEnd, [elbow[0], elbow[1] + 0.01, elbow[2] + 0.01]], 0.05 * thick, 0.046 * thick);  // 上腕
      ball(ru, 'skin', elbow, 0.05 * thick);                                                                     // 肘
      tube(ru, 'skin', [elbow, [x(0.335), 0.935, -0.34]], 0.045 * thick, 0.04 * thick);                          // 前腕
    } else {
      tube(ru, 'suit', [shoulderPt, [elbow[0], elbow[1] + 0.01, elbow[2] + 0.01]], 0.062 * thick, 0.052 * thick); // 上腕
      ball(ru, 'suit', elbow, 0.055 * thick);                                                                    // 肘
      tube(ru, 'suit', [elbow, [x(0.335), 0.935, -0.34]], 0.05 * thick, 0.042 * thick);                          // 前腕
    }
    // グローブ（中心・大きさはグリップ上に固定。形と素材だけ変える）
    if (gloveType === 'mesh') {
      ball(ru, topType === 'tee' ? 'skin' : 'suitAccent', [x(0.34), 0.93, -0.35], 0.052, [1, 0.85, 1.25]);
    } else {
      ball(ru, 'boot', [x(0.34), 0.93, -0.35], gloveType === 'short' ? 0.048 : 0.052, [1, 0.85, 1.25]);
      if (gloveType === 'short' && topType !== 'tee')
        tube(ru, 'suitAccent', [[x(0.335), 0.94, -0.3], [x(0.34), 0.935, -0.33]], 0.045);                        // ショートの袖口
    }
  }
  const hd = {}; // 頭（首支点で曲げる）
  const headC = [0, 1.45 + (h - 1) * 0.58, -0.09 - (h - 1) * 0.08];
  const headR = 0.145 * (0.93 + 0.07 * h) * (0.97 + 0.03 * b);
  const { helmet: helmetType, hair: hairType, face: faceType } = cfg.head;
  if (helmetType === 'full') {
    ball(hd, 'helmet', headC, headR, [0.92, 1.04, 1.14]);                                                          // フルフェイス
    tube(hd, 'helmet', [[0, headC[1] - 0.09, headC[2] - 0.07], [0, headC[1] - 0.11, headC[2] - 0.15]], 0.075, 0.06); // チンバー
    boxX(hd, 'visor', [0, headC[1] + 0.025, headC[2] - 0.135], 0.2, 0.085, 0.05, -0.32);                            // シールド
    tube(hd, 'suitAccent', [[0, headC[1] + 0.14, headC[2] - 0.07], [0, headC[1] + 0.15, headC[2] + 0.11]], 0.02);   // ヘルメットのライン
  } else {
    // 顔（ジェット／半キャップ／なしで見える。形は独立選択）
    const faceScale = { standard: [0.86, 1.02, 0.92], round: [0.98, 0.94, 0.9], slim: [0.74, 1.08, 0.88] }[faceType];
    const faceC = [0, headC[1] - 0.015, headC[2] - 0.055], faceR = headR * 0.82;
    ball(hd, 'skin', faceC, faceR, faceScale);
    const eyeY = faceC[1] + 0.02, eyeZ = faceC[2] - faceR * faceScale[2] * 0.94;
    for (const k of [-1, 1]) {
      ball(hd, 'eye', [k * 0.045 * faceScale[0] / 0.86, eyeY, eyeZ], 0.011, [1, 1.35, 0.5]);                       // 目
      ball(hd, 'skin', [k * faceR * faceScale[0] * 0.98, faceC[1] - 0.01, faceC[2] + 0.01], 0.026, [0.45, 0.8, 0.65]); // 耳
    }
    ball(hd, 'skin', [0, faceC[1] - 0.025, faceC[2] - faceR * faceScale[2] * 0.98], 0.016, [0.7, 1, 0.7]);         // 鼻
    boxX(hd, 'eye', [0, faceC[1] - 0.062, faceC[2] - faceR * faceScale[2] * 0.9], 0.034, 0.009, 0.014, 0.2);       // 口
    if (helmetType === 'open') {
      ball(hd, 'helmet', [0, headC[1] + 0.02, headC[2] + 0.03], headR * 1.02, [0.95, 1.02, 1.1]);                  // ジェットの殻
      boxX(hd, 'visor', [0, headC[1] + 0.065, headC[2] - 0.14], 0.19, 0.07, 0.04, -0.25);                          // 短いシールド
      tube(hd, 'suitAccent', [[0, headC[1] + 0.165, headC[2] - 0.05], [0, headC[1] + 0.17, headC[2] + 0.12]], 0.018); // ライン
    } else if (helmetType === 'beanie') {
      ball(hd, 'suitAccent', [0, headC[1] + 0.055, headC[2] + 0.015], headR * 0.99, [0.98, 0.78, 1.06]);          // ビーニー本体
      ball(hd, 'suitAccent', [0, headC[1] + 0.02, headC[2] + 0.01], headR, [1.0, 0.3, 1.08]);                     // 折り返し
    } else if (helmetType === 'half') {
      ball(hd, 'helmet', [0, headC[1] + 0.075, headC[2] + 0.01], headR, [0.97, 0.72, 1.12]);                       // 半キャップ
      for (const k of [-1, 1])
        tube(hd, 'boot', [[k * 0.115, headC[1] + 0.03, headC[2] + 0.01], [k * 0.055, headC[1] - 0.115, headC[2] - 0.03]], 0.011); // あご紐
    } else {
      boxX(hd, 'visor', [0, eyeY, eyeZ - 0.008], 0.155, 0.036, 0.02, -0.08);                                       // サングラス
    }
  }
  // 髪（フルフェイスでは後ろへ出る形だけ作る。短髪・モヒカンは隠れるので作らない）
  const hairVisible = helmetType !== 'full' || ['long', 'ponytail', 'bun'].includes(hairType);
  if (hairVisible && hairType !== 'none') {
    if (helmetType !== 'full' && hairType !== 'mohawk')
      ball(hd, 'hair', [0, headC[1] + 0.035, headC[2] + 0.028], headR * 0.94, [0.95, 1.0, 1.05]);                  // 髪の土台
    if (hairType === 'long') {
      hull(hd, 'hair', [[headC[2] + 0.05, headC[1] - 0.3, headC[1] + 0.1, 0.1],
        [headC[2] + 0.13, 1.16, headC[1] + 0.02, 0.115], [headC[2] + 0.18, 1.06, 1.22, 0.098]], 2.2);               // 背中へ流れる髪
    } else if (hairType === 'ponytail') {
      tube(hd, 'hair', [[0, headC[1] + 0.09, headC[2] + 0.11], [0, headC[1] - 0.04, headC[2] + 0.2]], 0.046, 0.04);
      tube(hd, 'hair', [[0, headC[1] - 0.04, headC[2] + 0.2], [0, 1.13, headC[2] + 0.23]], 0.04, 0.026);
    } else if (hairType === 'bun') {
      ball(hd, 'hair', [0, headC[1] + 0.115, headC[2] + 0.11], 0.06);                                               // お団子
    } else if (hairType === 'mohawk') {
      boxX(hd, 'hair', [0, headC[1] + 0.155, headC[2] + 0.01], 0.026, 0.11, 0.26, 0.15);                            // モヒカン
    }
  }
  tube(hd, 'suit', [[0, neck[1] - 0.03, neck[2] + 0.02], [0, headC[1] - 0.09, headC[2] + 0.02]], 0.06 * thick);  // 首まわり

  return { riderLower: rl, riderUpper: ru, riderHead: hd, parts, hip, neck, config: cfg };
}

// ライダー素材。std は bike.js 側の素材ファクトリ（色・金属感・艶・発光）。
export function riderMaterials(std, cfgInput = DEFAULT_RIDER_CONFIG) {
  const c = normalizeRiderConfig(cfgInput).colors;
  return {
    suit: std(...hexToLinear(c.suit), 0.05, 0.5), suitAccent: std(...hexToLinear(c.accent), 0.1, 0.55),
    boot: std(...hexToLinear(c.boot), 0.1, 0.65), helmet: std(...hexToLinear(c.helmet), 0.2, 0.96),
    visor: std(...hexToLinear(c.visor), 0.6, 0.98),
    skin: std(...hexToLinear(c.skin), 0, 0.35), hair: std(...hexToLinear(c.hair), 0.05, 0.45),
    pants: std(...hexToLinear(c.pants), 0.02, 0.4),
    eye: std(0.015, 0.013, 0.012, 0.2, 0.8),
  };
}
// 既存素材の色だけを差し替える（色変更で形状を作り直さない）
export function applyRiderColors(mats, cfgInput) {
  const cfg = normalizeRiderConfig(cfgInput);
  const c = cfg.colors;
  if (mats.suit) mats.suit.gloss = { racing: 0.5, jacket: 0.42, hoodie: 0.28, tee: 0.24, vest: 0.38, longcoat: 0.34, sweat: 0.26 }[cfg.outfit.top];
  if (mats.pants) mats.pants.gloss = cfg.outfit.bottom === 'denim' ? 0.3 : 0.42;
  const map = { suit: c.suit, suitAccent: c.accent, boot: c.boot, helmet: c.helmet, visor: c.visor, skin: c.skin, hair: c.hair, pants: c.pants };
  for (const [k, hex] of Object.entries(map)) {
    if (!mats[k]) continue;
    mats[k].diffuse.set(...hexToLinear(hex));
    mats[k].update();
  }
}

// sprung（サスペンションで沈む車体側）へライダーを付ける。
// attach(group, parent, offset) は bike.js 側のメッシュ生成（素材結合・影設定込み）。
// geo は riderGeometry() の戻り値（bikeGeometry 経由でも同じ形）。
export function createRider(pc, sprung, attach, geo = riderGeometry()) {
  const hip = geo.hip || RIDER_HIP, neck = geo.neck || RIDER_NECK;
  const lower = attach(geo.riderLower, sprung);
  const riderUpper = new pc.Entity('riderUpper');
  riderUpper.setLocalPosition(...hip);
  sprung.addChild(riderUpper);
  attach(geo.riderUpper, riderUpper, hip);
  const riderHead = new pc.Entity('riderHead');
  riderHead.setLocalPosition(neck[0] - hip[0], neck[1] - hip[1], neck[2] - hip[2]);
  riderUpper.addChild(riderHead);
  attach(geo.riderHead, riderHead, neck);
  let pose = riderPose(0, 0, 0);
  return {
    upper: riderUpper,
    head: riderHead,
    lower,
    // 降車中は乗車姿のライダーを消す（徒歩の人物は walk.js）
    setVisible(v) { lower.enabled = !!v; riderUpper.enabled = !!v; },
    // 体格変更時の作り直し用（下半身と上半身以下を外す）
    destroy() { lower.destroy(); riderUpper.destroy(); },
    // 頭を曲げるライダー: 目標姿勢へ滑らかに寄せる
    setRider(leanDeg, steerDeg, kmh, dt = 1 / 60) {
      const target = riderPose(leanDeg, steerDeg, kmh);
      const k = 1 - Math.pow(0.001, Math.min(dt, 0.05));
      for (const key of Object.keys(pose)) pose[key] += (target[key] - pose[key]) * k;
      riderUpper.setLocalPosition(hip[0] + pose.upperShiftX, hip[1], hip[2]);
      riderUpper.setLocalEulerAngles(pose.upperPitch, 0, pose.upperRoll);
      riderHead.setLocalEulerAngles(pose.headPitch, pose.headYaw, pose.headRoll);
    },
  };
}
