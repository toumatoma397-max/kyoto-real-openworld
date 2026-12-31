// 車両レジストリ (Phase 1)。既存15台 (車13・バイク2) の車種一覧。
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
];

const byModelId = new Map(VEHICLE_REGISTRY.map((v) => [v.modelId, v]));

export const registryEntry = (modelId) => byModelId.get(modelId) || null;
export const isKnownModel = (modelId) => byModelId.has(modelId);
// 既存UIの kind ('car'|'bike') への変換。
export const kindOfModel = (modelId) =>
  byModelId.get(modelId)?.category === 'MOTORCYCLE' ? 'bike' : 'car';
