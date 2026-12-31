// 車両カスタマイズ (Phase 4) の純粋ロジック: 選択肢・費用・正規化・
// 性能チューンのパラメータ上乗せ・マフラー音パラメータ。
// 物理の素性 (carphys2 / 車種別実データ) は変えず、ここで決めた
// 倍率だけを上乗せする。価格はゲーム内推定価格 (UIでも推定と明示)。
// 内装色は素材分離が車種ごとに保証できないため対象外 (明記)。

// ボディ色プリセット。rgb は既存塗装 (vehicles.js MATERIAL_PAINT) と
// 同じ diffuse 値の空間で定義する。
export const BODY_COLORS = [
  { id: 'crimson', label: 'クリムゾンレッド', rgb: [0.62, 0.03, 0.05] },
  { id: 'sunset', label: 'サンセットオレンジ', rgb: [0.92, 0.34, 0.02] },
  { id: 'solar', label: 'ソーラーイエロー', rgb: [0.95, 0.72, 0.04] },
  { id: 'british', label: 'ブリティッシュグリーン', rgb: [0.02, 0.28, 0.16] },
  { id: 'estoril', label: 'エストリルブルー', rgb: [0.08, 0.22, 0.58] },
  { id: 'midnight', label: 'ミッドナイトブルー', rgb: [0.03, 0.06, 0.24] },
  { id: 'violet', label: 'バイオレット', rgb: [0.32, 0.10, 0.55] },
  { id: 'pink', label: 'サクラピンク', rgb: [0.92, 0.55, 0.68] },
  { id: 'pearl', label: 'パールホワイト', rgb: [0.93, 0.93, 0.94] },
  { id: 'silver', label: 'シルバー', rgb: [0.62, 0.65, 0.68] },
  { id: 'gunmetal', label: 'ガンメタリック', rgb: [0.22, 0.24, 0.27] },
  { id: 'jetblack', label: 'ジェットブラック', rgb: [0.02, 0.02, 0.025] },
];
export const WHEEL_COLORS = [
  { id: 'silver', label: 'シルバー', rgb: [0.62, 0.65, 0.68] },
  { id: 'gunmetal', label: 'ガンメタ', rgb: [0.24, 0.26, 0.29] },
  { id: 'black', label: 'ブラック', rgb: [0.04, 0.04, 0.05] },
  { id: 'bronze', label: 'ブロンズ', rgb: [0.55, 0.36, 0.16] },
  { id: 'gold', label: 'ゴールド', rgb: [0.78, 0.58, 0.18] },
  { id: 'white', label: 'ホワイト', rgb: [0.92, 0.92, 0.93] },
  { id: 'red', label: 'レッド', rgb: [0.65, 0.04, 0.05] },
  { id: 'blue', label: 'ブルー', rgb: [0.08, 0.24, 0.62] },
];
export const LIGHT_COLORS = [
  { id: 'white', label: 'ホワイト', rgb: [0.95, 0.97, 1.0] },
  { id: 'iceblue', label: 'アイスブルー', rgb: [0.45, 0.75, 1.0] },
  { id: 'yellow', label: 'イエロー', rgb: [1.0, 0.82, 0.30] },
  { id: 'violet', label: 'バイオレット', rgb: [0.68, 0.40, 1.0] },
  { id: 'green', label: 'グリーン', rgb: [0.35, 1.0, 0.55] },
];
export const GLOW_COLORS = [
  { id: 'cyan', label: 'シアン', rgb: [0.10, 0.85, 1.0] },
  { id: 'magenta', label: 'マゼンタ', rgb: [1.0, 0.15, 0.75] },
  { id: 'lime', label: 'ライム', rgb: [0.45, 1.0, 0.15] },
  { id: 'amber', label: 'アンバー', rgb: [1.0, 0.55, 0.10] },
  { id: 'violet', label: 'バイオレット', rgb: [0.55, 0.25, 1.0] },
];
export const FINISHES = [
  { id: 'gloss', label: 'グロス（純正相当）', gloss: 0.68, metalness: 0.25 },
  { id: 'metallic', label: 'メタリック', gloss: 0.85, metalness: 0.65 },
  { id: 'matte', label: 'マット', gloss: 0.16, metalness: 0.05 },
];

// カスタム項目の定義。kind: 'car'|'bike'|'both' (対象),
// values: 選択肢 [{value,label,price}]。price はその値へ変更する費用
// (推定)。純正値へ戻すのも工賃がかかる (price は戻し工賃)。
// bikePrice があればバイク価格として使う。
const stepPrices = (labels, prices, bikePrices) => labels.map((label, i) => ({
  value: i, label, price: prices[i],
  ...(bikePrices ? { bikePrice: bikePrices[i] } : {}),
}));
export const CUSTOM_FIELDS = [
  {
    id: 'bodyColor', label: 'ボディ色', kind: 'both', stock: null,
    values: [{ value: null, label: '純正色', price: 30000, bikePrice: 15000 },
      ...BODY_COLORS.map((c) => ({ value: c.id, label: c.label, price: 180000, bikePrice: 60000, rgb: c.rgb }))],
  },
  {
    id: 'finish', label: '塗装仕上げ', kind: 'both', stock: 'gloss',
    values: [
      { value: 'gloss', label: 'グロス（純正相当）', price: 20000, bikePrice: 10000 },
      { value: 'metallic', label: 'メタリック', price: 80000, bikePrice: 30000 },
      { value: 'matte', label: 'マット', price: 120000, bikePrice: 45000 },
    ],
  },
  {
    id: 'wheelColor', label: 'ホイール色', kind: 'both', stock: null,
    values: [{ value: null, label: '純正', price: 20000, bikePrice: 10000 },
      ...WHEEL_COLORS.map((c) => ({ value: c.id, label: c.label, price: 90000, bikePrice: 40000, rgb: c.rgb }))],
  },
  {
    id: 'wheelSize', label: 'ホイールサイズ', kind: 'car', stock: 0,
    values: stepPrices(['純正', '+1インチ相当', '+2インチ相当'],
      [20000, 120000, 220000]),
  },
  {
    id: 'rideHeight', label: '車高', kind: 'car', stock: 0,
    // value: -2..+1 (段)。offsetM は表示上の車体上下量 [m] (推定)
    values: [
      { value: -2, label: 'ローダウン -60mm相当', price: 180000, offsetM: -0.06 },
      { value: -1, label: 'ローダウン -30mm相当', price: 150000, offsetM: -0.03 },
      { value: 0, label: '純正車高', price: 30000, offsetM: 0 },
      { value: 1, label: 'リフト +40mm相当', price: 150000, offsetM: 0.04 },
    ],
  },
  {
    id: 'suspension', label: 'サスペンション', kind: 'both', stock: 0,
    values: stepPrices(['純正', 'スポーツ', 'サーキット'],
      [30000, 200000, 380000], [15000, 80000, 150000]),
  },
  {
    id: 'engineTune', label: 'エンジンチューン', kind: 'both', stock: 0,
    values: stepPrices(['純正', 'ステージ1', 'ステージ2', 'ステージ3'],
      [50000, 400000, 800000, 1600000], [25000, 150000, 300000, 600000]),
  },
  {
    id: 'tire', label: 'タイヤ', kind: 'both', stock: 0,
    values: stepPrices(['純正', 'スポーツタイヤ', 'セミスリック'],
      [30000, 250000, 500000], [15000, 80000, 160000]),
  },
  {
    id: 'brake', label: 'ブレーキ', kind: 'both', stock: 0,
    values: stepPrices(['純正', 'スポーツパッド', '大径ローター'],
      [30000, 200000, 400000], [15000, 70000, 140000]),
  },
  {
    id: 'exhaust', label: 'マフラー', kind: 'both', stock: 0,
    values: stepPrices(['純正', 'スポーツマフラー', 'レーシングマフラー'],
      [30000, 150000, 350000], [15000, 80000, 180000]),
  },
  {
    id: 'lightColor', label: 'ライト色', kind: 'both', stock: null,
    values: [{ value: null, label: '純正', price: 15000, bikePrice: 8000 },
      ...LIGHT_COLORS.map((c) => ({ value: c.id, label: c.label, price: 60000, bikePrice: 30000, rgb: c.rgb }))],
  },
  {
    id: 'aero', label: 'エアロ（手続き生成）', kind: 'car', stock: 0,
    values: stepPrices(['なし', 'リップスポイラー', 'GTウイング'],
      [30000, 180000, 450000]),
  },
  {
    id: 'underglow', label: 'アンダーグロー', kind: 'car', stock: null,
    values: [{ value: null, label: 'なし', price: 15000 },
      ...GLOW_COLORS.map((c) => ({ value: c.id, label: c.label, price: 100000, rgb: c.rgb }))],
  },
];
export const CUSTOM_FIELD_BY_ID = Object.fromEntries(
  CUSTOM_FIELDS.map((f) => [f.id, f]));
// 純正復元 (全項目) の一括費用。個別に戻すより安くする。
export const RESET_CUSTOM_PRICE = { car: 50000, bike: 25000 };

export function stockCustom() {
  const c = { v: 1 };
  for (const f of CUSTOM_FIELDS) c[f.id] = f.stock;
  return c;
}
// 保存データ・入力を安全な形へ。不正値は純正へ落とす (移行用)。
export function normalizeCustom(raw) {
  const c = stockCustom();
  if (!raw || typeof raw !== 'object') return c;
  for (const f of CUSTOM_FIELDS) {
    const v = raw[f.id];
    if (f.values.some((o) => o.value === v)) c[f.id] = v;
  }
  return c;
}
export const isStockCustom = (custom) => {
  const c = normalizeCustom(custom);
  return CUSTOM_FIELDS.every((f) => c[f.id] === f.stock);
};
export function fieldsForKind(kind) {
  return CUSTOM_FIELDS.filter((f) => f.kind === 'both' || f.kind === kind);
}
export function optionOf(fieldId, value) {
  return CUSTOM_FIELD_BY_ID[fieldId]?.values.find((o) => o.value === value) || null;
}
export function priceForChange(fieldId, value, kind = 'car') {
  const o = optionOf(fieldId, value);
  if (!o) return null;
  return kind === 'bike' && o.bikePrice !== undefined ? o.bikePrice : o.price;
}
// 現在のカスタムから patch (部分指定) への変更費用と結果。
// 変更が無い項目は課金しない。不正な値は拒否する。
export function planCustomChange(current, patch, kind = 'car') {
  const cur = normalizeCustom(current);
  const next = { ...cur };
  let cost = 0;
  const changes = [];
  for (const [fieldId, value] of Object.entries(patch || {})) {
    const field = CUSTOM_FIELD_BY_ID[fieldId];
    if (!field) return { ok: false, reason: 'unknown-field', fieldId };
    if (field.kind !== 'both' && field.kind !== kind)
      return { ok: false, reason: 'not-for-kind', fieldId };
    const price = priceForChange(fieldId, value, kind);
    if (price === null) return { ok: false, reason: 'invalid-value', fieldId };
    if (cur[fieldId] === value) continue;
    next[fieldId] = value;
    cost += price;
    changes.push({ fieldId, from: cur[fieldId], to: value, price });
  }
  return { ok: true, custom: next, cost, changes };
}
// 純正復元の費用 (既に純正なら0で変更なし)
export function planCustomReset(current, kind = 'car') {
  if (isStockCustom(current))
    return { ok: true, custom: stockCustom(), cost: 0, changes: [] };
  return {
    ok: true, custom: stockCustom(),
    cost: RESET_CUSTOM_PRICE[kind] ?? RESET_CUSTOM_PRICE.car,
    changes: [{ fieldId: '__reset__', price: RESET_CUSTOM_PRICE[kind] ?? RESET_CUSTOM_PRICE.car }],
  };
}
// カスタム要約 (ガレージ詳細・UI表示用)。純正は「純正」。
export function customSummary(custom) {
  const c = normalizeCustom(custom);
  const parts = [];
  for (const f of CUSTOM_FIELDS) {
    if (c[f.id] === f.stock) continue;
    const o = optionOf(f.id, c[f.id]);
    parts.push(`${f.label}: ${o?.label || c[f.id]}`);
  }
  return parts.length ? parts.join(' / ') : '純正';
}
export const colorRgb = (list, id) =>
  list.find((c) => c.id === id)?.rgb || null;
export const rideHeightOffsetM = (custom) =>
  optionOf('rideHeight', normalizeCustom(custom).rideHeight)?.offsetM || 0;
// ホイール見た目倍率 (+1インチ相当で約6%大きく。推定の見た目値)
export const wheelScaleFor = (custom) =>
  1 + 0.06 * (normalizeCustom(custom).wheelSize || 0);

// ---- 性能チューンの上乗せ (物理の素性は維持、倍率のみ) ----
// 最高速上限はタイル読み込み (500m区画3x3) に耐える範囲で
// 車60m/s・バイク57m/s までに制限する。
export const TUNE_TOP_CAP = { car: 60, bike: 57 };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// 車: base は deriveCarParams + CAR既定を埋めたパラメータ。
// 戻り値は上乗せ後の新しいオブジェクト (base は変えない)。
export function tuneCarParams(base, custom) {
  const c = normalizeCustom(custom);
  const p = { ...base };
  const eng = c.engineTune, tire = c.tire, brake = c.brake, susp = c.suspension;
  if (eng > 0) {
    if (p.engineAccel !== undefined) p.engineAccel *= 1 + 0.07 * eng;
    if (p.topSpeed !== undefined)
      p.topSpeed = Math.min(TUNE_TOP_CAP.car, p.topSpeed + 1.5 * eng);
    if (p.dragK !== undefined) p.dragK *= 1 - 0.05 * eng;
    if (p.gasRiseRate !== undefined) p.gasRiseRate *= 1 + 0.06 * eng;
  }
  if (tire > 0) {
    if (p.latAccelMax !== undefined) p.latAccelMax *= 1 + 0.04 * tire;
    if (p.tractionAccel !== undefined) p.tractionAccel *= 1 + 0.03 * tire;
  }
  if (brake > 0 && p.brakeDecel !== undefined) p.brakeDecel *= 1 + 0.05 * brake;
  if (susp > 0) {
    // 硬く・速く収まる方向へ (carphys2のバネ・ダンパー係数へ上乗せ)
    if (p.suspPitchGain !== undefined) p.suspPitchGain *= 1 - 0.12 * susp;
    if (p.suspRollGain !== undefined) p.suspRollGain *= 1 - 0.12 * susp;
    if (p.suspPitchOmega !== undefined) p.suspPitchOmega *= 1 + 0.08 * susp;
    if (p.suspRollOmega !== undefined) p.suspRollOmega *= 1 + 0.08 * susp;
    if (p.suspZeta !== undefined) p.suspZeta = clamp(p.suspZeta + 0.03 * susp, 0, 1.2);
    if (p.suspHeaveGain !== undefined) p.suspHeaveGain *= 1 - 0.10 * susp;
  }
  return p;
}
// バイク: base は deriveBikeParams + PHYS既定を埋めたパラメータ。
export function tuneBikeParams(base, custom) {
  const c = normalizeCustom(custom);
  const p = { ...base };
  const eng = c.engineTune, tire = c.tire, brake = c.brake, susp = c.suspension;
  if (eng > 0) {
    if (p.engineForce !== undefined) p.engineForce = Math.round(p.engineForce * (1 + 0.08 * eng));
    if (p.topSpeedMs !== undefined)
      p.topSpeedMs = Math.min(TUNE_TOP_CAP.bike, p.topSpeedMs + 1.0 * eng);
    if (p.powerFadeTopMs !== undefined) p.powerFadeTopMs += 1.5 * eng;
  }
  if (tire > 0 && p.muRoad !== undefined)
    p.muRoad = clamp(p.muRoad + 0.02 * tire, 0, 1.15);
  if (brake > 0 && p.brakeForce !== undefined)
    p.brakeForce = Math.round(p.brakeForce * (1 + 0.06 * brake));
  if (susp > 0) {
    if (p.suspK !== undefined) p.suspK = Math.round(p.suspK * (1 + 0.15 * susp));
    if (p.suspC !== undefined) p.suspC = Math.round(p.suspC * (1 + 0.10 * susp));
  }
  return p;
}
// マフラー音の上乗せ係数 (speedfx audioParams へ渡す)。
// 純正 (0) は全て1で既存の音と完全一致する。
export function exhaustAudioScale(level) {
  const lv = clamp(Math.round(level) || 0, 0, 2);
  return {
    level: lv,
    hz: 1 + 0.04 * lv,        // 回転音が少し高く抜ける
    filterHz: 1 + 0.30 * lv,  // 高音成分が増える
    engGain: 1 + 0.20 * lv,   // 音量が増える
  };
}
