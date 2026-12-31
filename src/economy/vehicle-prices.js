// 車両価格表 (Phase 3)。実車の中古相場を参考にした推定価格 [円]。
// ゲーム内価格であり実在の販売価格ではない (UIでも「推定」と明示)。
// 初期所持金100万円で買える入門枠 (バイク2台+旧車1台) を用意し、
// スーパーカーは数千万円級。売却価格は購入価格の60%目安。
// 車両追加時に価格未設定でも既定価格 (分類別) で破綻しない。
import { registryEntry } from '../vehicles/vehicle-registry.js?v=vehadd1';

export const VEHICLE_PRICES = {
  // 入門枠: 初期100万円で購入可能
  meshy: 380_000, // Meshyバイク (250cc級中古の推定)
  zx6r: 920_000, // Ninja ZX-6R (中古の推定)
  mustang: 980_000, // Mustang Boss 1969 (旧車・要整備個体としての推定。
  // 実車の希少個体ははるかに高額だが入門枠として安く設定)
  // スポーツカー (中古相場参考の推定)
  rx7: 4_800_000, // RX-7 FD
  'gtr-meshy': 5_800_000, // GT-R R35 (2011 DBA中古の推定)
  'gtr-ciasny': 6_200_000, // GT-R R35 (2011 DBA Premium中古の推定)
  nsx: 11_000_000, // NSX NA1
  audir8: 11_500_000, // Audi R8 V10
  gallardo: 12_000_000, // Gallardo
  ferrari348: 12_500_000, // Ferrari 348 TB
  porsche911: 16_000_000, // 911 (930 Turbo)
  r34: 18_000_000, // Skyline GT-R R34
  // スーパーカー (数千万円級の推定)
  huracan: 26_000_000, // Huracán LP 610-4
  countach: 65_000_000, // Countach 25th Anniversary
  mclarenp1: 180_000_000, // McLaren P1
  // 追加28台 (vehadd1、2026-12-31)。いずれも中古相場参考の推定
  ae86: 3_500_000, // Toyota AE86 Trueno
  nissan350z: 1_800_000, // Nissan 350Z
  integradb8: 2_800_000, // Honda Integra DB8 Type-R
  gr86: 3_000_000, // Toyota GR86
  silvias15: 3_200_000, // Nissan Silvia S15
  impreza2006: 3_800_000, // Impreza WRX STI 2006
  evo9: 4_200_000, // Lancer Evolution IX
  bmwm3e36: 4_500_000, // BMW M3 E36
  bmwm5e39: 5_500_000, // BMW M5 E39
  challenger: 6_500_000, // Dodge Challenger SRT
  corvettec7: 7_500_000, // Corvette C7 Stingray
  bmwm3e30: 9_000_000, // BMW M3 E30
  charger1969: 9_500_000, // Dodge Charger 1969
  bmwm3g80: 9_800_000, // BMW M3 G80
  supramk4: 12_000_000, // Toyota Supra MK4
  superbird: 25_000_000, // Plymouth Superbird 1970
  urus: 28_000_000, // Lamborghini Urus
  mclaren720s: 32_000_000, // McLaren 720S
  aventador: 35_000_000, // Lamborghini Aventador
  aventadorsvj: 55_000_000, // Lamborghini Aventador SVJ
  senna: 150_000_000, // McLaren Senna
  huayra: 280_000_000, // Pagani Huayra
  ferrari288: 320_000_000, // Ferrari 288 GTO
  zondarev: 350_000_000, // Pagani Zonda Revolucion
  chiron: 380_000_000, // Bugatti Chiron
  yzfr1: 1_600_000, // Yamaha YZF-R1
  yzfr1m: 2_200_000, // Yamaha YZF-R1M
  panigalev4: 2_400_000, // Ducati Panigale V4
};

// 価格未設定の新規車両向け既定価格 (分類別・推定)。
export const DEFAULT_VEHICLE_PRICE = { CAR: 3_000_000, MOTORCYCLE: 800_000 };

export const SELL_RATE = 0.6; // 売却は購入価格の60%目安

// 車種の購入価格 [円]。未設定車種は分類別の既定価格。
export function priceOf(modelId) {
  const p = VEHICLE_PRICES[modelId];
  if (typeof p === 'number' && p > 0) return p;
  const category = registryEntry(modelId)?.category || 'CAR';
  return DEFAULT_VEHICLE_PRICE[category] ?? DEFAULT_VEHICLE_PRICE.CAR;
}

// 売却価格 [円] (購入価格の60%、千円単位で切り捨て)。
export const sellPriceOf = (modelId) =>
  Math.floor(priceOf(modelId) * SELL_RATE / 1000) * 1000;
