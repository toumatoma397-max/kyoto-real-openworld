// 車両レジストリ (Phase 1)。全43台 (車38・バイク5) の車種一覧。
// 物理 (vehicle-specs.js / car-physics.js) と所有データ (vehicle-ownership.js)
// を分離するための「車種」の正本。表示名は vehicles.js の
// CAR_OPTIONS / BIKE_OPTIONS と一致させる (テストで照合)。
// category: 'CAR' | 'MOTORCYCLE' (ChatGPT Phase 1指示書の分類)。
export const VEHICLE_REGISTRY = [
  { modelId: 'gtr-ciasny', label: 'GT-R R35', category: 'CAR' },
  { modelId: 'gtr-meshy', label: 'GT-R R35 (Meshy)', category: 'CAR' },
  { modelId: 'nsx', label: 'NSX (1990)', category: 'CAR' },
  { modelId: 'rx7', label: 'RX-7 FD', category: 'CAR' },
  { modelId: 'r34', label: 'Skyline GT-R R34', category: 'CAR' },
  { modelId: 'gallardo', label: 'Gallardo', category: 'CAR' },
  { modelId: 'countach', label: 'Countach (1989)', category: 'CAR' },
  { modelId: 'huracan', label: 'Huracán', category: 'CAR' },
  { modelId: 'porsche911', label: '911 (930)', category: 'CAR' },
  { modelId: 'ferrari348', label: 'Ferrari 348 TB', category: 'CAR' },
  { modelId: 'mclarenp1', label: 'McLaren P1', category: 'CAR' },
  { modelId: 'mustang', label: 'Mustang Boss 1969', category: 'CAR' },
  { modelId: 'audir8', label: 'Audi R8', category: 'CAR' },
  { modelId: 'meshy', label: 'Meshyバイク', category: 'MOTORCYCLE' },
  { modelId: 'zx6r', label: 'Ninja ZX-6R', category: 'MOTORCYCLE' },
  // 追加28台 (2026-12-31 vehadd1、車25・バイク3)
  { modelId: 'bmwm3e30', label: 'BMW M3 E30', category: 'CAR' },
  { modelId: 'chiron', label: 'Bugatti Chiron', category: 'CAR' },
  { modelId: 'supramk4', label: 'Toyota Supra MK4', category: 'CAR' },
  { modelId: 'corvettec7', label: 'Corvette C7 Stingray', category: 'CAR' },
  { modelId: 'challenger', label: 'Dodge Challenger SRT', category: 'CAR' },
  { modelId: 'charger1969', label: 'Dodge Charger 1969', category: 'CAR' },
  { modelId: 'superbird', label: 'Plymouth Superbird 1970', category: 'CAR' },
  { modelId: 'ae86', label: 'Toyota AE86 Trueno', category: 'CAR' },
  { modelId: 'senna', label: 'McLaren Senna', category: 'CAR' },
  { modelId: 'impreza2006', label: 'Impreza WRX STI 2006', category: 'CAR' },
  { modelId: 'evo9', label: 'Lancer Evolution IX', category: 'CAR' },
  { modelId: 'silvias15', label: 'Nissan Silvia S15', category: 'CAR' },
  { modelId: 'nissan350z', label: 'Nissan 350Z', category: 'CAR' },
  { modelId: 'integradb8', label: 'Honda Integra DB8 Type-R', category: 'CAR' },
  { modelId: 'gr86', label: 'Toyota GR86', category: 'CAR' },
  { modelId: 'bmwm3e36', label: 'BMW M3 E36', category: 'CAR' },
  { modelId: 'bmwm3g80', label: 'BMW M3 G80', category: 'CAR' },
  { modelId: 'bmwm5e39', label: 'BMW M5 E39', category: 'CAR' },
  { modelId: 'huayra', label: 'Pagani Huayra', category: 'CAR' },
  { modelId: 'zondarev', label: 'Pagani Zonda Revolucion', category: 'CAR' },
  { modelId: 'ferrari288', label: 'Ferrari 288 GTO', category: 'CAR' },
  { modelId: 'aventador', label: 'Lamborghini Aventador', category: 'CAR' },
  { modelId: 'aventadorsvj', label: 'Lamborghini Aventador SVJ', category: 'CAR' },
  { modelId: 'mclaren720s', label: 'McLaren 720S', category: 'CAR' },
  { modelId: 'urus', label: 'Lamborghini Urus', category: 'CAR' },
  { modelId: 'yzfr1', label: 'Yamaha YZF-R1', category: 'MOTORCYCLE' },
  { modelId: 'panigalev4', label: 'Ducati Panigale V4', category: 'MOTORCYCLE' },
  { modelId: 'yzfr1m', label: 'Yamaha YZF-R1M', category: 'MOTORCYCLE' },
];

const byModelId = new Map(VEHICLE_REGISTRY.map((v) => [v.modelId, v]));

export const registryEntry = (modelId) => byModelId.get(modelId) || null;
export const isKnownModel = (modelId) => byModelId.has(modelId);
// 既存UIの kind ('car'|'bike') への変換。
export const kindOfModel = (modelId) =>
  byModelId.get(modelId)?.category === 'MOTORCYCLE' ? 'bike' : 'car';
