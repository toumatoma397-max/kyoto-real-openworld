// 施設詳細化（ChatGPT Module 1-11 仕様を既存コードへ適合）
// - 分類・詳細度3段階・ブランド外観・実在/推定分離（推定は生成しない）
// - データは data/facilities/（OSM明示タグのみ、tools/fetch_facilities.py）
// - 施設代表点を含む実建物ポリゴンへ、看板帯・入口・ガラス面・窓帯を付ける。
//   建物自体は既存 buildings.js が描くため重複生成しない。
// - 駐車場・校庭・園庭・大学・病院の敷地ポリゴンは地面色＋区画線で描く。
//   区画線の配置は推定（実区画データは無い）。位置・外形は実データ。
// - ブランド・名称は推測しない。公式ロゴは再現せず色帯のみ。
import earcut from '../vendor/earcut.mjs';
import { estimateHeight } from './buildings.js?v=stage10';

export const FACILITY_CATS = [
  'convenience_store', 'restaurant_chain', 'retail_store', 'supermarket',
  'shopping_center', 'drugstore', 'electronics_store', 'parking',
  'station', 'elementary_school', 'junior_high_school', 'high_school',
  'university', 'nursery', 'kindergarten', 'certified_childcare',
  'hospital', 'clinic', 'bank', 'post_office', 'public_facility',
  'hotel', 'office', 'factory', 'warehouse', 'school_unknown',
];
// 詳細度: 1=個別詳細 2=標準 3=簡略（Module 1）
export const tierFor = (cat) => {
  if (['office', 'factory', 'warehouse'].includes(cat)) return 3;
  if (['hospital', 'clinic', 'bank', 'post_office', 'public_facility', 'hotel'].includes(cat)) return 2;
  return 1;
};
// ブランド外観（色帯のみ。順序は tools/fetch_facilities.py BRANDS と一致、1始まり）
export const BRAND_APPEARANCE = [
  null,
  { id: '7-eleven', sign: [0.97, 0.96, 0.93], stripes: [[0, 0.55, 0.27], [0.96, 0.51, 0.13], [0.89, 0.09, 0.22]] },
  { id: 'lawson', sign: [0, 0.47, 0.72], stripes: [[1, 1, 1], [0.91, 0.85, 0.71]] },
  { id: 'familymart', sign: [0, 0.55, 0.31], stripes: [[0, 0.45, 0.73], [1, 1, 1]] },
  { id: 'ministop', sign: [0.98, 0.78, 0.1], stripes: [[0.1, 0.3, 0.65]] },
  { id: 'daily', sign: [0.85, 0.15, 0.2], stripes: [[1, 1, 1]] },
  { id: 'aeon', sign: [0.71, 0, 0.41], stripes: [[1, 1, 1]] },
  { id: 'gyomu-super', sign: [0, 0.36, 0.67], stripes: [[0.96, 0.82, 0]] },
  { id: 'matsumoto', sign: [0.9, 0, 0.07], stripes: [[1, 1, 1]] },
  { id: 'life', sign: [0.85, 0.4, 0.05], stripes: [[1, 1, 1]] },
  { id: 'izumiya', sign: [0.1, 0.45, 0.3], stripes: [[1, 1, 1]] },
  { id: 'hankyu-oasis', sign: [0.45, 0.2, 0.35], stripes: [[1, 1, 1]] },
  { id: 'fresh-bazaar', sign: [0.2, 0.6, 0.25], stripes: [[1, 0.85, 0.2]] },
  { id: 'matsumotokiyoshi', sign: [0.98, 0.85, 0.1], stripes: [[0.85, 0.1, 0.15]] },
  { id: 'sugi', sign: [0.9, 0.1, 0.15], stripes: [[1, 1, 1]] },
  { id: 'welcia', sign: [0.1, 0.35, 0.7], stripes: [[0.95, 0.75, 0.1]] },
  { id: 'kokumin', sign: [0.9, 0.45, 0.1], stripes: [[1, 1, 1]] },
  { id: 'daikoku', sign: [0.9, 0.75, 0.1], stripes: [[0.1, 0.1, 0.1]] },
  { id: 'kirindo', sign: [0.15, 0.55, 0.3], stripes: [[1, 1, 1]] },
  { id: 'joshin', sign: [0.9, 0.1, 0.15], stripes: [[1, 1, 1]] },
  { id: 'edion', sign: [0.1, 0.3, 0.65], stripes: [[0.9, 0.6, 0.1]] },
  { id: 'yamada', sign: [0.85, 0.1, 0.2], stripes: [[1, 1, 1]] },
  { id: 'biccamera', sign: [0.85, 0.1, 0.15], stripes: [[1, 1, 1]] },
  { id: 'yodobashi', sign: [0.85, 0.1, 0.15], stripes: [[1, 0.85, 0.1]] },
  { id: 'cainz', sign: [0.1, 0.55, 0.35], stripes: [[1, 1, 1]] },
  { id: 'komeri', sign: [0.9, 0.5, 0.1], stripes: [[1, 1, 1]] },
  { id: 'konan', sign: [0.1, 0.45, 0.7], stripes: [[1, 1, 1]] },
  { id: 'mcdonalds', sign: [0.85, 0.1, 0.15], stripes: [[1, 0.78, 0.1]] },
  { id: 'kfc', sign: [0.85, 0.1, 0.15], stripes: [[1, 1, 1]] },
  { id: 'mos', sign: [0.1, 0.45, 0.3], stripes: [[0.85, 0.2, 0.2]] },
  { id: 'lotteria', sign: [0.85, 0.15, 0.2], stripes: [[1, 0.8, 0.1]] },
  { id: 'yoshinoya', sign: [0.95, 0.55, 0.1], stripes: [[0.1, 0.1, 0.1]] },
  { id: 'sukiya', sign: [0.85, 0.15, 0.2], stripes: [[1, 1, 1]] },
  { id: 'matsuya', sign: [0.98, 0.8, 0.1], stripes: [[0.15, 0.3, 0.6]] },
  { id: 'nakau', sign: [0.9, 0.6, 0.1], stripes: [[0.85, 0.15, 0.2]] },
  { id: 'starbucks', sign: [0.05, 0.35, 0.25], stripes: [[1, 1, 1]] },
  { id: 'doutor', sign: [0.98, 0.8, 0.1], stripes: [[0.35, 0.2, 0.1]] },
  { id: 'misterdonut', sign: [0.85, 0.15, 0.25], stripes: [[1, 1, 1]] },
  { id: 'saizeriya', sign: [0.1, 0.45, 0.3], stripes: [[0.85, 0.15, 0.2]] },
  { id: 'gusto', sign: [0.85, 0.4, 0.1], stripes: [[1, 1, 1]] },
  { id: 'bamiyan', sign: [0.9, 0.6, 0.1], stripes: [[0.85, 0.15, 0.2]] },
  { id: 'joyfull', sign: [0.9, 0.5, 0.1], stripes: [[1, 1, 1]] },
  { id: 'kurasushi', sign: [0.15, 0.3, 0.6], stripes: [[1, 1, 1]] },
  { id: 'sushiro', sign: [0.85, 0.15, 0.2], stripes: [[1, 1, 1]] },
  { id: 'hama-sushi', sign: [0.1, 0.35, 0.65], stripes: [[1, 1, 1]] },
  { id: 'tenkaippin', sign: [0.85, 0.15, 0.2], stripes: [[1, 1, 1]] },
  { id: 'ohsho', sign: [0.9, 0.75, 0.1], stripes: [[0.85, 0.15, 0.2]] },
  { id: 'uniqlo', sign: [0.9, 0.05, 0.15], stripes: [[1, 1, 1]] },
  { id: 'gu', sign: [0.1, 0.2, 0.6], stripes: [[1, 1, 1]] },
  { id: 'shimamura', sign: [0.85, 0.15, 0.2], stripes: [[1, 1, 1]] },
  { id: 'nitori', sign: [0.1, 0.55, 0.35], stripes: [[1, 1, 1]] },
  { id: 'daiso', sign: [0.9, 0.1, 0.25], stripes: [[1, 1, 1]] },
  { id: 'seria', sign: [0.15, 0.5, 0.75], stripes: [[1, 1, 1]] },
  { id: 'tsutaya', sign: [0.1, 0.25, 0.55], stripes: [[1, 0.85, 0.1]] },
  { id: 'geo', sign: [0.1, 0.45, 0.3], stripes: [[0.98, 0.8, 0.1]] },
  { id: 'bookoff', sign: [0.98, 0.8, 0.1], stripes: [[0.15, 0.3, 0.6]] },
  { id: 'hardoff', sign: [0.15, 0.3, 0.6], stripes: [[0.98, 0.8, 0.1]] },
  { id: 'autobacs', sign: [0.9, 0.5, 0.1], stripes: [[0.1, 0.2, 0.5]] },
  { id: 'yellowhat', sign: [0.98, 0.85, 0.1], stripes: [[0.1, 0.1, 0.1]] },
  { id: 'eneos', sign: [0.9, 0.15, 0.2], stripes: [[0.95, 0.6, 0.1]] },
  { id: 'idemitsu', sign: [0.9, 0.15, 0.2], stripes: [[1, 1, 1]] },
  { id: 'cosmo', sign: [0.15, 0.5, 0.3], stripes: [[0.9, 0.15, 0.2]] },
];
const CAT_SIGN = {
  convenience_store: [0.95, 0.95, 0.93], restaurant_chain: [0.75, 0.3, 0.18],
  retail_store: [0.3, 0.45, 0.65], supermarket: [0.2, 0.55, 0.35],
  shopping_center: [0.45, 0.3, 0.55], drugstore: [0.9, 0.75, 0.15],
  electronics_store: [0.15, 0.35, 0.7], station: [0.12, 0.2, 0.4],
  elementary_school: [0.85, 0.8, 0.7], junior_high_school: [0.8, 0.78, 0.72],
  high_school: [0.75, 0.72, 0.68], university: [0.55, 0.45, 0.35],
  nursery: [0.95, 0.75, 0.45], kindergarten: [0.95, 0.7, 0.4],
  certified_childcare: [0.95, 0.72, 0.42], hospital: [0.96, 0.96, 0.96],
  clinic: [0.92, 0.95, 0.95], bank: [0.1, 0.25, 0.5],
  post_office: [0.85, 0.12, 0.15], public_facility: [0.6, 0.62, 0.6],
  hotel: [0.35, 0.3, 0.45], office: [0.45, 0.5, 0.55],
  factory: [0.55, 0.55, 0.52], warehouse: [0.6, 0.58, 0.55],
  school_unknown: [0.82, 0.8, 0.74], parking: [0.1, 0.3, 0.7],
};
const AREA_COLOR = {
  parking: [0.23, 0.23, 0.24], elementary_school: [0.72, 0.62, 0.45],
  junior_high_school: [0.7, 0.6, 0.44], high_school: [0.68, 0.58, 0.43],
  school_unknown: [0.71, 0.61, 0.45], kindergarten: [0.55, 0.68, 0.42],
  nursery: [0.57, 0.69, 0.44], certified_childcare: [0.56, 0.68, 0.43],
  university: [0.5, 0.6, 0.45], hospital: [0.78, 0.79, 0.78],
};
const GLASS = [0.13, 0.2, 0.28], WHITE = [0.96, 0.96, 0.94], DARK = [0.16, 0.16, 0.17];

const mesh = () => ({ positions: [], normals: [], uvs: [], indices: [], colors: [] });
function quad(m, a, b, c, d, nrm, col) {
  const q = m.positions.length / 3;
  for (const p of [a, b, c, d]) {
    m.positions.push(...p); m.normals.push(...nrm);
    m.uvs.push(p[0] / 3.2, p[1] / 3.2); m.colors.push(...col, 1);
  }
  m.indices.push(q, q + 1, q + 2, q, q + 2, q + 3);
}
// 辺フレームの箱（buildings.js ebox と同じ考え方）
function ebox(m, cx, cy, cz, tx, tz, nx, nz, sx, sy, sz, col) {
  const P = (a, b, c) => [cx + tx * a + nx * c, cy + b, cz + tz * a + nz * c];
  const hx = sx / 2, hy = sy / 2, hz = sz / 2;
  quad(m, P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz), [nx, 0, nz], col);
  quad(m, P(hx, -hy, -hz), P(-hx, -hy, -hz), P(-hx, hy, -hz), P(hx, hy, -hz), [-nx, 0, -nz], col);
  quad(m, P(hx, -hy, hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(hx, hy, hz), [tx, 0, tz], col);
  quad(m, P(-hx, -hy, -hz), P(-hx, -hy, hz), P(-hx, hy, hz), P(-hx, hy, -hz), [-tx, 0, -tz], col);
  quad(m, P(-hx, hy, hz), P(hx, hy, hz), P(hx, hy, -hz), P(-hx, hy, -hz), [0, 1, 0], col);
}
const signed = (r) => r.reduce((s, [x, z], i) => { const [u, v] = r[(i + 1) % r.length]; return s + x * v - u * z; }, 0) / 2;
const inRing = (x, z, r) => r.reduce((c, [ax, az], i) => {
  const [bx, bz] = r[(i + 1) % r.length];
  return (az > z) !== (bz > z) && x < ax + (bx - ax) * (z - az) / (bz - az) ? !c : c;
}, false);

// 施設代表点を含む建物（無ければ近傍15m）を探すための格子索引
export function indexBuildings(buildings) {
  const grid = new Map(), CELL = 60;
  for (const b of buildings) {
    if (b.custom) continue;
    for (let gx = Math.floor(b.minX / CELL); gx <= Math.floor(b.maxX / CELL); gx++)
      for (let gz = Math.floor(b.minZ / CELL); gz <= Math.floor(b.maxZ / CELL); gz++) {
        const k = `${gx},${gz}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(b);
      }
  }
  return (x, z) => {
    const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
    let near = null, nearD = 15;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++)
      for (const b of grid.get(`${gx + dx},${gz + dz}`) || []) {
        if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ &&
            b.outer.some((r) => inRing(x, z, r))) return b;
        const d = Math.hypot(Math.max(b.minX - x, 0, x - b.maxX),
                             Math.max(b.minZ - z, 0, z - b.maxZ));
        if (d < nearD) { nearD = d; near = b; }
      }
    return near;
  };
}

function longestEdge(b) {
  let best = null;
  for (const ringRaw of b.outer) {
    const r = signed(ringRaw) > 0 ? ringRaw : [...ringRaw].reverse();
    r.forEach(([ax, az], i) => {
      const [bx, bz] = r[(i + 1) % r.length], len = Math.hypot(bx - ax, bz - az);
      if (len < 2 || (best && len <= best.len)) return;
      best = { ax, az, bx, bz, len, tx: (bx - ax) / len, tz: (bz - az) / len,
               nx: (bz - az) / len, nz: -(bx - ax) / len };
    });
  }
  return best;
}

// 建物へ施設の顔を付ける。detail=false（遠方LOD）は看板帯だけ
function dressBuilding(m, world, b, cat, brand, detail, stats) {
  const e = longestEdge(b);
  if (!e) return false;
  const area = Math.abs(signed(b.outer[0]));
  const est = estimateHeight(b, area);
  const gs = b.outer[0].map(([x, z]) => world.tri(x, z));
  const yBase = Math.min(...gs), yTop = Math.max(...gs) + est.h;
  const ap = brand ? BRAND_APPEARANCE[brand] : null;
  const signCol = ap?.sign || CAT_SIGN[cat] || WHITE;
  const mx = (e.ax + e.bx) / 2, mz = (e.az + e.bz) / 2;
  const retail = ['convenience_store', 'restaurant_chain', 'retail_store',
    'supermarket', 'shopping_center', 'drugstore', 'electronics_store',
    'bank', 'post_office', 'clinic', 'hotel'].includes(cat);
  const school = cat.includes('school') || cat === 'university' ||
    ['nursery', 'kindergarten', 'certified_childcare'].includes(cat);
  // 看板帯（店舗は1階上部、学校・病院等は入口上部）
  const signY = retail ? Math.min(yBase + 3.6, yTop - 0.7) : Math.min(yBase + 3.1, yTop - 0.6);
  const signW = Math.min(e.len * 0.92, retail ? 60 : 22);
  ebox(m, mx + e.nx * 0.16, signY, mz + e.nz * 0.16, e.tx, e.tz, e.nx, e.nz,
       signW, retail ? 1.15 : 0.85, 0.32, signCol);
  // ブランド色ストライプ（ロゴ再現なし）
  const stripes = ap?.stripes || (cat === 'post_office' ? [WHITE] :
    cat === 'hospital' || cat === 'clinic' ? [[0.85, 0.12, 0.15]] : []);
  stripes.forEach((col, i) => {
    ebox(m, mx + e.nx * 0.2, signY - (retail ? 0.72 : 0.55) - i * 0.24,
         mz + e.nz * 0.2, e.tx, e.tz, e.nx, e.nz, signW, 0.2, 0.34, col);
  });
  stats.signs++;
  if (!detail) return true;
  if (retail) {
    // ガラス店構え＋入口＋庇
    const off = 0.06;
    quad(m, [e.ax + e.nx * off, yBase + 0.05, e.az + e.nz * off],
         [e.bx + e.nx * off, yBase + 0.05, e.bz + e.nz * off],
         [e.bx + e.nx * off, yBase + 2.75, e.bz + e.nz * off],
         [e.ax + e.nx * off, yBase + 2.75, e.az + e.nz * off],
         [e.nx, 0, e.nz], GLASS);
    for (let s = 3.2; s < e.len - 1; s += 3.2) { // 方立
      const px = e.ax + e.tx * s + e.nx * 0.09, pz = e.az + e.tz * s + e.nz * 0.09;
      ebox(m, px, yBase + 1.4, pz, e.tx, e.tz, e.nx, e.nz, 0.12, 2.7, 0.08, DARK);
    }
    ebox(m, mx + e.nx * 0.55, yBase + 2.92, mz + e.nz * 0.55, e.tx, e.tz, e.nx, e.nz,
         Math.min(e.len * 0.96, 60), 0.14, 1.1, signCol);
    stats.storefronts++;
  } else if (school || cat === 'hospital' || cat === 'public_facility' ||
             cat === 'office' || cat === 'station') {
    // 窓帯（階ごと）＋入口
    const floors = Math.max(1, Math.min(6, Math.floor((yTop - yBase) / 3.2)));
    for (let f = 0; f < floors; f++) {
      const y = yBase + 1.1 + f * 3.2;
      if (y + 1.5 > yTop) break;
      const off = 0.05;
      quad(m, [e.ax + e.tx * 1 + e.nx * off, y, e.az + e.tz * 1 + e.nz * off],
           [e.bx - e.tx * 1 + e.nx * off, y, e.bz - e.tz * 1 + e.nz * off],
           [e.bx - e.tx * 1 + e.nx * off, y + 1.5, e.bz - e.tz * 1 + e.nz * off],
           [e.ax + e.tx * 1 + e.nx * off, y + 1.5, e.az + e.tz * 1 + e.nz * off],
           [e.nx, 0, e.nz], GLASS);
    }
    const iw = school ? 3.6 : 2.6;
    quad(m, [mx - e.tx * iw / 2 + e.nx * 0.08, yBase, mz - e.tz * iw / 2 + e.nz * 0.08],
         [mx + e.tx * iw / 2 + e.nx * 0.08, yBase, mz + e.tz * iw / 2 + e.nz * 0.08],
         [mx + e.tx * iw / 2 + e.nx * 0.08, yBase + 2.5, mz + e.tz * iw / 2 + e.nz * 0.08],
         [mx - e.tx * iw / 2 + e.nx * 0.08, yBase + 2.5, mz - e.tz * iw / 2 + e.nz * 0.08],
         [e.nx, 0, e.nz], DARK);
    ebox(m, mx + e.nx * 0.7, yBase + 2.65, mz + e.nz * 0.7, e.tx, e.tz, e.nx, e.nz,
         iw + 1.2, 0.16, 1.4, [0.62, 0.62, 0.6]);
    stats.entrances++;
  } else if (cat === 'factory' || cat === 'warehouse') {
    // シャッター扉
    const iw = Math.min(6, e.len * 0.4);
    quad(m, [mx - e.tx * iw / 2 + e.nx * 0.06, yBase, mz - e.tz * iw / 2 + e.nz * 0.06],
         [mx + e.tx * iw / 2 + e.nx * 0.06, yBase, mz + e.tz * iw / 2 + e.nz * 0.06],
         [mx + e.tx * iw / 2 + e.nx * 0.06, yBase + 3.4, mz + e.tz * iw / 2 + e.nz * 0.06],
         [mx - e.tx * iw / 2 + e.nx * 0.06, yBase + 3.4, mz - e.tz * iw / 2 + e.nz * 0.06],
         [e.nx, 0, e.nz], [0.55, 0.57, 0.58]);
    stats.entrances++;
  }
  if (cat === 'hotel') { // 縦看板
    ebox(m, e.ax + e.nx * 0.5, Math.min(yBase + 7, yTop - 1), e.az + e.nz * 0.5,
         e.tx, e.tz, e.nx, e.nz, 0.9, 4.5, 0.35, signCol);
  }
  return true;
}

// 建物に当たらない施設の実位置サイン（駐車場P・駅・学校・保育）
function pointSign(m, world, x, z, cat, brand, stats) {
  const y = world.tri(x, z);
  const col = (brand && BRAND_APPEARANCE[brand]?.sign) || CAT_SIGN[cat] || WHITE;
  ebox(m, x, y + 1.5, z, 1, 0, 0, 1, 0.12, 3, 0.12, DARK);
  const w = cat === 'station' ? 3.2 : cat === 'parking' ? 1.1 : 2.2;
  ebox(m, x, y + 3.3, z, 1, 0, 0, 1, w, cat === 'parking' ? 1.1 : 0.9, 0.18, col);
  if (cat === 'parking') ebox(m, x, y + 3.3, z + 0.11, 1, 0, 0, 1, 0.55, 0.8, 0.04, WHITE);
  stats.pointSigns++;
}

// 敷地ポリゴン（駐車場・校庭・園庭等）の地面＋駐車区画線（配置は推定）
function groundArea(m, world, ring, cat, detail, stats) {
  const col = AREA_COLOR[cat];
  if (!col || ring.length < 3) return;
  const flat = [];
  ring.forEach((p) => flat.push(p[0], p[1]));
  const tris = earcut(flat);
  const base = m.positions.length / 3;
  for (const [x, z] of ring) {
    m.positions.push(x, world.tri(x, z) + 0.07, z);
    m.normals.push(0, 1, 0); m.uvs.push(x / 4, z / 4); m.colors.push(...col, 1);
  }
  for (let i = 0; i < tris.length; i += 3) {
    const [p, q, s] = [tris[i], tris[i + 1], tris[i + 2]];
    const cross = (flat[q * 2 + 1] - flat[p * 2 + 1]) * (flat[s * 2] - flat[p * 2]) -
                  (flat[q * 2] - flat[p * 2]) * (flat[s * 2 + 1] - flat[p * 2 + 1]);
    m.indices.push(base + p, base + (cross >= 0 ? q : s), base + (cross >= 0 ? s : q));
  }
  stats.areas++;
  if (cat !== 'parking' || !detail) return;
  // 区画線: 外接矩形の長辺方向に5m間隔の列、2.5m間隔の仕切り（推定配置）
  const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  if ((x1 - x0) * (z1 - z0) > 30000) return; // 巨大敷地は線を引かない（性能）
  const alongX = (x1 - x0) >= (z1 - z0);
  const line = (ax, az, bx, bz) => {
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    if (!inRing(mx, mz, ring) || !inRing(ax, az, ring) || !inRing(bx, bz, ring)) return;
    const len = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / len, tz = (bz - az) / len;
    const nx = tz, nz = -tx, w = 0.07;
    quad(m, [ax - nx * w, world.tri(ax, az) + 0.11, az - nz * w],
         [bx - nx * w, world.tri(bx, bz) + 0.11, bz - nz * w],
         [bx + nx * w, world.tri(bx, bz) + 0.11, bz + nz * w],
         [ax + nx * w, world.tri(ax, az) + 0.11, az + nz * w],
         [0, 1, 0], WHITE);
    stats.parkingLines++;
  };
  if (alongX) {
    for (let z = z0 + 2.5; z < z1 - 1 && stats.parkingLines < 4000; z += 5)
      for (let x = x0 + 1; x < x1 - 1; x += 2.5) line(x, z - 2.2, x, z + 2.2);
  } else {
    for (let x = x0 + 2.5; x < x1 - 1 && stats.parkingLines < 4000; x += 5)
      for (let z = z0 + 1; z < z1 - 1; z += 2.5) line(x - 2.2, z, x + 2.2, z);
  }
}

export function buildFacilities(world, data, opts = {}) {
  const m = mesh();
  const stats = { signs: 0, storefronts: 0, entrances: 0, pointSigns: 0,
                  areas: 0, parkingLines: 0, byCat: {}, matched: 0, skipped: 0 };
  if (!world || !data) return { kinds: { facility: m }, stats };
  const cx = world.center.cx * 500, cz = world.center.cz * 500;
  const cap = { lite: 140, mid: 280, high: 460 }[opts.quality] || 280;
  const find = indexBuildings(world.buildings);
  const dressed = new Set();
  const skip = opts.skipIds; // 精密制作(kawaramachi.js)が描く建物は飾らない
  const pts = (data.points || [])
    .map((p) => ({ ...p, d: Math.hypot(p.x - cx, p.z - cz) }))
    .filter((p) => p.d < 800)
    .sort((a, b) => (tierFor(a.cat) - tierFor(b.cat)) || (a.d - b.d));
  let used = 0, parkingSigns = 0;
  const perCat = {}, catCap = Math.ceil(cap * 0.35); // 飲食・店舗で上限を占めない
  for (const p of pts) {
    if (used >= cap) { stats.skipped++; continue; }
    if ((perCat[p.cat] || 0) >= catCap) { stats.skipped++; continue; }
    const detail = p.d < 520;
    if (p.cat === 'parking') {
      if (detail && parkingSigns < 40) {
        pointSign(m, world, p.x, p.z, p.cat, p.brand, stats);
        parkingSigns++; perCat[p.cat] = (perCat[p.cat] || 0) + 1;
      }
      continue;
    }
    const b = find(p.x, p.z);
    if (b && skip?.has(String(b.id).split('#')[0])) { stats.skipped++; continue; }
    if (b && !dressed.has(b.id)) {
      dressed.add(b.id);
      if (dressBuilding(m, world, b, p.cat, p.brand, detail, stats)) {
        stats.matched++; used++; perCat[p.cat] = (perCat[p.cat] || 0) + 1;
        stats.byCat[p.cat] = (stats.byCat[p.cat] || 0) + 1;
        continue;
      }
    }
    if (!b && detail && ['station', 'elementary_school', 'junior_high_school',
        'high_school', 'university', 'nursery', 'kindergarten',
        'certified_childcare', 'hospital'].includes(p.cat)) {
      pointSign(m, world, p.x, p.z, p.cat, p.brand, stats);
      used++; perCat[p.cat] = (perCat[p.cat] || 0) + 1;
      stats.byCat[p.cat] = (stats.byCat[p.cat] || 0) + 1;
    } else stats.skipped++;
  }
  const areas = (data.areas || [])
    .map((a) => ({ ...a, d: Math.hypot(a.cx - cx, a.cz - cz) }))
    .filter((a) => a.d < 800)
    .sort((a, b) => a.d - b.d)
    .slice(0, 220);
  for (const a of areas) groundArea(m, world, a.ring, a.cat, a.d < 520, stats);
  return { kinds: { facility: m }, stats };
}

export function createFacilityLoader(fetchJson) {
  const doFetch = fetchJson || (async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    return res.json();
  });
  let manifest = null;
  const fileOf = new Map(), cache = new Map();
  async function init() {
    if (!manifest) {
      manifest = await doFetch('./data/facilities/manifest.json?v=facility1');
      for (const s of manifest.supers) fileOf.set(`${s.sx},${s.sz}`, s.file);
    }
    return manifest;
  }
  function load(sx, sz) {
    const key = `${sx},${sz}`;
    if (!cache.has(key)) {
      const file = fileOf.get(key);
      if (!file) return Promise.resolve(null);
      cache.set(key, doFetch(`./data/facilities/${file}?v=facility1`)
        .catch((err) => { cache.delete(key); throw err; }));
    }
    return cache.get(key);
  }
  async function getWindow(cx, cz) {
    await init();
    const minX = cx * 500 - 750, minZ = cz * 500 - 750;
    const sx0 = Math.floor((minX + 250) / 2500), sx1 = Math.floor((minX + 1750) / 2500);
    const sz0 = Math.floor((minZ + 250) / 2500), sz1 = Math.floor((minZ + 1750) / 2500);
    const points = [], areas = [];
    for (let sz = sz0; sz <= sz1; sz++) for (let sx = sx0; sx <= sx1; sx++) {
      const sup = await load(sx, sz).catch(() => null);
      if (!sup) continue;
      for (const [cat, dx, dz, name, brand] of sup.p)
        points.push({ cat: FACILITY_CATS[cat], x: sup.x0 + dx / 10,
                      z: sup.z0 + dz / 10, name, brand });
      for (const [cat, name, brand, enc] of sup.a) {
        const ring = [];
        for (let i = 0; i < enc.length; i += 2)
          ring.push([sup.x0 + enc[i] / 10, sup.z0 + enc[i + 1] / 10]);
        areas.push({ cat: FACILITY_CATS[cat], name, brand, ring,
          cx: ring.reduce((s, p) => s + p[0], 0) / ring.length,
          cz: ring.reduce((s, p) => s + p[1], 0) / ring.length });
      }
    }
    return { points, areas };
  }
  return { init, getWindow, stats: () => manifest?.stats || null };
}
