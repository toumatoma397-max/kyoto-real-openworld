// 施設情報 (Phase 5)。既存 facility データ (OSM明示タグの実在施設)
// から近くの施設名・種別・距離・方角を求める純粋ロジック。
// 施設名が無いものは種別名で表示し、名前は推測しない。

export const FACILITY_LABELS = {
  convenience_store: 'コンビニ',
  restaurant_chain: '飲食店',
  retail_store: '小売店',
  supermarket: 'スーパー',
  shopping_center: 'ショッピングセンター',
  drugstore: 'ドラッグストア',
  electronics_store: '家電量販店',
  parking: '駐車場',
  station: '駅',
  elementary_school: '小学校',
  junior_high_school: '中学校',
  high_school: '高等学校',
  university: '大学',
  nursery: '保育園',
  kindergarten: '幼稚園',
  certified_childcare: '認定こども園',
  hospital: '病院',
  clinic: 'クリニック',
  bank: '銀行',
  post_office: '郵便局',
  public_facility: '公共施設',
  hotel: 'ホテル',
  office: 'オフィス',
  factory: '工場',
  warehouse: '倉庫',
  school_unknown: '学校',
};
export const facilityLabel = (cat) => FACILITY_LABELS[cat] || '施設';

// 方角ラベル (heading: 度、0=北。目的地への相対方位)
export function bearingLabel(dx, dz, headingDeg = 0) {
  const worldDeg = Math.atan2(-dx, -dz) * 180 / Math.PI; // 0=北、左回り正
  let rel = ((worldDeg - headingDeg) % 360 + 540) % 360 - 180;
  const abs = Math.abs(rel);
  if (abs < 22.5) return '前方';
  if (abs > 157.5) return '後方';
  const side = rel > 0 ? '左' : '右';
  if (abs < 67.5) return `${side}前方`;
  if (abs < 112.5) return `${side}側`;
  return `${side}後方`;
}

// data: facilityLoader.getWindow の戻り {points, areas}
// 戻り値: 近い順 [{name, label, cat, x, z, dist, bearing}]
export function nearestFacilities(data, x, z, opts = {}) {
  const { maxDist = 400, limit = 12, headingDeg = 0 } = opts;
  if (!data) return [];
  const items = [];
  const push = (cat, fx, fz, name) => {
    const dist = Math.hypot(fx - x, fz - z);
    if (dist > maxDist) return;
    items.push({
      cat, x: fx, z: fz, dist,
      label: facilityLabel(cat),
      name: (name && String(name).trim()) || facilityLabel(cat),
      bearing: bearingLabel(fx - x, fz - z, headingDeg),
    });
  };
  for (const p of data.points || []) push(p.cat, p.x, p.z, p.name);
  for (const a of data.areas || []) push(a.cat, a.cx, a.cz, a.name);
  items.sort((a, b) => a.dist - b.dist);
  // 同名・近接の重複 (点と面の二重登録) は近い方だけ残す
  const out = [];
  for (const item of items) {
    if (out.some((o) => o.name === item.name
      && Math.hypot(o.x - item.x, o.z - item.z) < 30)) continue;
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

// HUD表示用の一行 (最寄り施設)。無ければ空文字。
export function nearestFacilityText(data, x, z, headingDeg = 0, maxDist = 150) {
  const [first] = nearestFacilities(data, x, z,
    { maxDist, limit: 1, headingDeg });
  if (!first) return '';
  return `近くの施設: ${first.name}（${first.label}）`
    + ` ${Math.round(first.dist)}m ${first.bearing}`;
}
