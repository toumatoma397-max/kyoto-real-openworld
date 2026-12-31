// 四条河原町 精密制作 段階2（交差点四隅＋四条通・河原町通の街並み）
// 実データ: 建物footprint・高さ・道路中心線・施設点（OSM / PLATEAU）。
// 髙島屋・河原町ガーデン・コトクロスは利用者提供の写真を目視の参考にした専用外壁（写真は素材化しない）。
// その他の建物の色・階帯・庇・看板帯は推定。文字・ロゴは描かない。
// 衝突は既存footprintのまま（突出は庇と歩道屋根で、下端は地上2.8m以上）。
import { estimateHeight } from './buildings.js?v=kawara1';

// 交差点中心: 四条通・河原町通のOSM道路中心線の接続点（信号位置とも一致）
export const CROSSING = [17059, 1438];
export const CORE_R = 600;
const baseId = (id) => String(id).split('#')[0];

// 四隅の建物。style の色はすべて推定
export const CORNERS = {
  'way/344481002': { corner: 'SW', name: '髙島屋京都店', style: 'stone', skin: 'takashimaya' },
  'way/273065518': { corner: 'SE', name: '京都河原町ガーデン', style: 'brown', skin: 'garden' },
  'way/273065517': { corner: 'NE', name: 'コトクロス阪急河原町', style: 'glass', skin: 'kotocross' },
  'way/205748655': { corner: 'NW', name: '北西角', style: 'white' },
  'way/205748707': { corner: 'NW', name: '北西角', style: 'white' },
  'way/205748967': { corner: 'NW', name: '北西角', style: 'white' },
  'way/205749234': { corner: 'NW', name: '北西角', style: 'white' },
};
const STYLE = {
  stone: { band: [0.80, 0.76, 0.66], fin: [0.72, 0.68, 0.58], every: 6, sign: [0.55, 0.45, 0.30] },
  brown: { band: [0.56, 0.47, 0.40], fin: [0.46, 0.38, 0.32], every: 4, sign: [0.30, 0.24, 0.20] },
  glass: { band: [0.78, 0.82, 0.85], fin: [0.62, 0.70, 0.76], every: 2, sign: [0.20, 0.28, 0.36] },
  white: { band: [0.90, 0.89, 0.86], fin: [0.70, 0.70, 0.68], every: 3.2, sign: [0.42, 0.44, 0.46] },
};
const GLASS = [0.13, 0.19, 0.25], PILLAR = [0.66, 0.64, 0.60];
const AWNING = [[0.45, 0.20, 0.18], [0.22, 0.28, 0.36], [0.55, 0.52, 0.46], [0.20, 0.33, 0.27]];
const SIGN = [[0.62, 0.30, 0.24], [0.24, 0.36, 0.55], [0.82, 0.79, 0.72], [0.30, 0.42, 0.34], [0.60, 0.50, 0.28]];

const signed = (r) => r.reduce((s, [x, z], i) => { const [u, v] = r[(i + 1) % r.length]; return s + x * v - u * z; }, 0) / 2;
const open = (r) => (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r);
const centroidDist = (b) => Math.hypot((b.minX + b.maxX) / 2 - CROSSING[0], (b.minZ + b.maxZ) / 2 - CROSSING[1]);

// 四条通（東西）と河原町通（南北、三条〜五条）の道路区間だけを拾う
export function streetSegments(world) {
  const segs = [];
  for (const l of world.lines) {
    if (l.kind !== 'road' || l.highway !== 'primary' || l.tunnel) continue;
    for (let k = 1; k < l.p.length; k++) {
      const [ax, az] = l.p[k - 1], [bx, bz] = l.p[k];
      const mx = (ax + bx) / 2, mz = (az + bz) / 2, len = Math.hypot(bx - ax, bz - az);
      if (len < 0.1) continue;
      const tx = (bx - ax) / len, tz = (bz - az) / len;
      const shijo = Math.abs(tx) > 0.9 && Math.abs(mz - CROSSING[1]) < 20 && Math.abs(mx - CROSSING[0]) < CORE_R;
      const kawara = Math.abs(tz) > 0.85 && mx > 16960 && mx < 17140 && Math.abs(mz - CROSSING[1]) < CORE_R;
      if (shijo || kawara) segs.push({ ax, az, tx, tz, len, w: l.w, street: shijo ? 'shijo' : 'kawaramachi' });
    }
  }
  return segs;
}

// 道路区間を30mの格子に入れる（全辺×全区間の総当たりを避ける）
const CELL = 30;
function segIndex(segs) {
  const grid = new Map();
  for (const s of segs) {
    const i = Math.floor((s.ax + s.tx * s.len / 2) / CELL), j = Math.floor((s.az + s.tz * s.len / 2) / CELL);
    const k = `${i},${j}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(s);
  }
  return (x, z) => {
    const i = Math.floor(x / CELL), j = Math.floor(z / CELL), out = [];
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) out.push(...(grid.get(`${i + di},${j + dj}`) || []));
    return out;
  };
}

// 通りに向いた辺か（外向き法線の先14m+道路半幅以内に、ほぼ平行な道路区間がある）
function facing(e, near) {
  for (const s of near(e.mx, e.mz)) {
    if (Math.abs(e.tx * s.tx + e.tz * s.tz) < 0.85) continue;
    const u = Math.max(0, Math.min(s.len, (e.mx - s.ax) * s.tx + (e.mz - s.az) * s.tz));
    const dx = s.ax + s.tx * u - e.mx, dz = s.az + s.tz * u - e.mz, d = Math.hypot(dx, dz);
    if (d < s.w / 2 + 14 && (dx * e.nx + dz * e.nz) > d * 0.7) return s.street;
  }
  return null;
}

export function edgesOf(ring) {
  const r = signed(ring) > 0 ? ring : [...ring].reverse();
  const out = [];
  r.forEach(([ax, az], i) => {
    const [bx, bz] = r[(i + 1) % r.length], len = Math.hypot(bx - ax, bz - az);
    if (len < 0.5) return;
    const tx = (bx - ax) / len, tz = (bz - az) / len;
    out.push({ ax, az, len, tx, tz, nx: tz, nz: -tx, mx: (ax + bx) / 2, mz: (az + bz) / 2 });
  });
  return out;
}

// 差し替え対象の宣言。plain=汎用の細部(bldg1)を止める / facility=汎用の施設看板(facility1)を止める
export function planKawaramachi(world) {
  const near = segIndex(streetSegments(world));
  const corners = [], fronts = [], plain = new Set(), facility = new Set();
  for (const b of world.buildings) {
    if (b.custom || centroidDist(b) > CORE_R) continue;
    const c = CORNERS[baseId(b.id)];
    const edges = b.outer.flatMap((r) => edgesOf(open(r)))
      .map((e) => ({ ...e, street: facing(e, near) }));
    if (c) { corners.push({ b, ...c, edges }); plain.add(baseId(b.id)); facility.add(baseId(b.id)); continue; }
    const front = edges.filter((e) => e.street && e.len >= 3);
    if (front.length) { fronts.push({ b, edges: front }); plain.add(baseId(b.id)); }
  }
  return { corners, fronts, plainIds: plain, facilitySkipIds: facility };
}

export const mesh = () => ({ positions: [], normals: [], uvs: [], colors: [], indices: [] });
// 色は見た目(sRGB)で指定する。エンジンは頂点色を一段暗く扱うため補正して入れる
const lift = (v) => Math.pow(v, 1 / 2.2);
export function quad(m, a, b, c, d, n, col) {
  const q = m.positions.length / 3;
  const rgb = col.map(lift);
  for (const p of [a, b, c, d]) {
    m.positions.push(...p); m.normals.push(...n); m.uvs.push(p[0] / 3.2, p[1] / 3.2); m.colors.push(...rgb, 1);
  }
  m.indices.push(q, q + 1, q + 2, q, q + 2, q + 3);
}
// 辺に沿った面: 沿い位置s0..s1、高さy0..y1、壁からの出o
export function face(m, e, s0, s1, y0, y1, o, col) {
  const P = (s, y) => [e.ax + e.tx * s + e.nx * o, y, e.az + e.tz * s + e.nz * o];
  quad(m, P(s0, y0), P(s1, y0), P(s1, y1), P(s0, y1), [e.nx, 0, e.nz], col);
}
// 水平の張り出し（上面・下面・先端）
export function ledge(m, e, s0, s1, y, depth, thick, col) {
  const P = (s, yy, o) => [e.ax + e.tx * s + e.nx * o, yy, e.az + e.tz * s + e.nz * o];
  quad(m, P(s0, y + thick, 0), P(s0, y + thick, depth), P(s1, y + thick, depth), P(s1, y + thick, 0), [0, 1, 0], col);
  quad(m, P(s0, y, depth), P(s0, y, 0), P(s1, y, 0), P(s1, y, depth), [0, -1, 0], col);
  face(m, e, s0, s1, y, y + thick, depth, col);
}

// ---- 写真を参考にした3棟の専用外壁（形・色は利用者提供の写真から目視で近似。寸法は推定。文字・ロゴは描かない） ----
const isFace = (e) => !!e.street || (Math.abs(e.nx) > 0.4 && Math.abs(e.nz) > 0.4);
const isChamfer = (e) => Math.abs(e.nx) > 0.4 && Math.abs(e.nz) > 0.4;
// 面の上に縦横の桟を引く
function grid(m, e, s0, s1, y0, y1, o, cols, floorH, col, w = 0.08) {
  for (let i = 0; i <= cols; i++) {
    const s = s0 + (s1 - s0) * i / cols;
    face(m, e, Math.max(s0, s - w), Math.min(s1, s + w), y0, y1, o, col);
  }
  for (let y = y0; y <= y1 + 0.01; y += floorH) face(m, e, s0, s1, y - w, y + w, o + 0.005, col);
}
// 歩道の屋根（全写真に写る。柱は描かない。下端3.8mで走行判定に影響しない）
function canopy(m, e, base, col, fascia) {
  ledge(m, e, -0.3, e.len + 0.3, base + 3.8, 3.4, 0.28, col);
  face(m, e, -0.3, e.len + 0.3, base + 3.8, base + 4.3, 3.42, fascia);
}
function groundFloor(m, e, base) {
  face(m, e, 0, e.len, base, base + 3.8, 0.1, [0.20, 0.19, 0.18]);
  face(m, e, 0.2, e.len - 0.2, base + 0.1, base + 3.1, 0.12, GLASS);
  for (let x = 0; x <= e.len; x += 4.5) face(m, e, Math.max(0, x - 0.3), Math.min(e.len, x + 0.3), base, base + 3.8, 0.14, [0.52, 0.49, 0.44]);
}
const SKIN = {
  // 南西: 灰ベージュの石張り、柱間の縦長ガラス、角の大ガラス面
  takashimaya(m, e, base, top) {
    const stone = [0.55, 0.52, 0.49], line = [0.68, 0.66, 0.62], glass = [0.22, 0.34, 0.42];
    face(m, e, 0, e.len, base, top, 0.08, stone);
    const shop = e.street === 'kawaramachi' && e.len > 14 && e.len < 24; // 角脇の低層の古い店舗
    if (isChamfer(e)) {
      if (e.len > 8) {
        face(m, e, 0.5, e.len - 0.5, base + 5, top - 1.2, 0.12, [0.46, 0.60, 0.64]);
        grid(m, e, 0.5, e.len - 0.5, base + 5, top - 1.2, 0.14, 5, 3.6, line, 0.07);
      }
    } else {
      const bays = Math.max(1, Math.round(e.len / 6.2)), bw = e.len / bays;
      for (let i = 0; i < bays; i++) {
        const a = i * bw + bw * 0.22, b = (i + 1) * bw - bw * 0.12;
        face(m, e, a, b, base + 5.2, top - 2.2, 0.12, glass);
        grid(m, e, a, b, base + 5.2, top - 2.2, 0.14, 3, 3.6, line, 0.05);
      }
    }
    face(m, e, 0, e.len, top - 0.9, top + 0.4, 0.16, line);
    if (shop) { // 白い無地の看板と2〜3階の窓
      face(m, e, 1, e.len - 1, base + 4.3, base + 10.8, 0.5, [0.74, 0.70, 0.62]);
      for (const y of [5.0, 7.9]) for (let x = 1.8; x + 1.2 < e.len - 1.4; x += 2.1)
        face(m, e, x, x + 1.2, base + y, base + y + 1.9, 0.52, [0.16, 0.17, 0.18]);
      face(m, e, 1, e.len - 1, base + 10.8, base + 14, 0.55, [0.90, 0.90, 0.88]);
    }
    groundFloor(m, e, base);
    if (e.street === 'kawaramachi' && e.len > 40) // 南端寄りの赤い日よけ
      for (let x = e.az > 1490 ? 2 : e.len - 24, n = 0; n < 5; n++, x += 4.5) ledge(m, e, x, x + 3.8, base + 3.0, 1.1, 0.6, [0.55, 0.06, 0.08]);
    canopy(m, e, base, [0.55, 0.56, 0.57], [0.36, 0.37, 0.38]);
  },
  // 南東: こげ茶の編み込みルーバー、角の淡緑ガラス2面と中央の黒いガラス塔、最上階のガラス帯
  garden(m, e, base, top) {
    const dark = [0.14, 0.11, 0.10], slat = [0.36, 0.28, 0.21], frame = [0.08, 0.08, 0.09], glass = [0.16, 0.22, 0.26];
    const upper = top - 5.6;
    face(m, e, 0, e.len, base, top, 0.08, dark);
    if (isChamfer(e)) {
      const w = e.len, pale = [0.56, 0.72, 0.65], lat = [0.80, 0.88, 0.84];
      for (const [a, b] of [[0.06 * w, 0.38 * w], [0.62 * w, 0.94 * w]]) {
        face(m, e, a, b, base + 5, upper - 0.6, 0.2, pale);
        grid(m, e, a, b, base + 5, upper - 0.6, 0.22, 3, (upper - 5.6 - base) / 4, lat, 0.05);
        const P = (x, y) => [e.ax + e.tx * x + e.nx * 0.23, y, e.az + e.tz * x + e.nz * 0.23];
        for (let y = base + 5.3; y + 2 < upper - 0.6; y += 2.2) for (let x = a; x + 1 <= b; x += 1.05) {
          quad(m, P(x, y), P(x + 0.07, y), P(x + 1.05, y + 2), P(x + 0.98, y + 2), [e.nx, 0, e.nz], lat);
          quad(m, P(x + 0.98, y), P(x + 1.05, y), P(x + 0.07, y + 2), P(x, y + 2), [e.nx, 0, e.nz], lat);
        }
      }
      face(m, e, 0.39 * w, 0.61 * w, base + 5, top, 0.16, glass);
      grid(m, e, 0.39 * w, 0.61 * w, base + 5, top, 0.18, 3, 1.9, frame, 0.05);
      // 屋上の塔屋
      const mid = w / 2, back = { ...e, ax: e.ax - e.nx * 1.2, az: e.az - e.nz * 1.2 };
      for (const [x0, x1] of [[mid - 5.5, mid - 2.4], [mid + 2.4, mid + 5.5]]) face(m, back, x0, x1, top, top + 11, 0, [0.34, 0.34, 0.35]);
      face(m, back, mid - 2.4, mid + 2.4, top, top + 11, 0.05, glass);
      grid(m, back, mid - 2.4, mid + 2.4, top, top + 11, 0.07, 3, 1.9, frame, 0.05);
      for (const x of [mid - 5.5, mid + 5.5]) { // 塔の側面
        const q = (d, y) => [back.ax + back.tx * x - back.nx * d, y, back.az + back.tz * x - back.nz * d];
        quad(m, q(0, top), q(7, top), q(7, top + 11), q(0, top + 11), [back.tx, 0, back.tz], [0.30, 0.30, 0.31]);
      }
    } else {
      for (let y = base + 5, r = 0; y < upper - 1; y += 0.62, r++)
        for (let x = 0.3 + (r % 2) * 0.55; x + 0.8 < e.len - 0.2; x += 1.1)
          face(m, e, x, x + 0.8, y, y + 0.3, 0.14 + (r % 2) * 0.08, slat);
    }
    const spans = isChamfer(e) ? [[0, 0.38 * e.len], [0.62 * e.len, e.len]] : [[0, e.len]];
    for (const [a, b] of spans) {
      face(m, e, a, b, upper + 0.6, top - 0.9, 0.18, [0.30, 0.40, 0.44]);
      grid(m, e, a, b, upper + 0.6, top - 0.9, 0.2, Math.max(1, Math.round((b - a) / 1.8)), 4, frame, 0.07);
      ledge(m, e, a, b, upper, 0.9, 0.5, frame);
      ledge(m, e, a, b, top - 0.7, 1.1, 0.35, frame);
    }
    groundFloor(m, e, base);
    canopy(m, e, base, [0.76, 0.70, 0.58], [0.82, 0.77, 0.66]);
  },
  // 北東: 白い外壁、角の淡色ガラス大面と黒い縦帯・縦フィン、両側の格子ガラス
  kotocross(m, e, base, top) {
    const white = [0.82, 0.84, 0.86], black = [0.07, 0.06, 0.06], sash = [0.70, 0.73, 0.76], win = [0.30, 0.40, 0.48];
    face(m, e, 0, e.len, base, top, 0.08, white);
    if (isChamfer(e)) {
      const w = e.len, a = 0.22 * w, b = 0.78 * w, mid = base + (top - base) * 0.7;
      face(m, e, a, b, base + 4.4, mid, 0.18, [0.62, 0.78, 0.77]);
      grid(m, e, a, b, base + 4.4, mid, 0.2, 5, 2.4, [0.74, 0.86, 0.85], 0.04);
      face(m, e, a, b, mid, top, 0.16, win);
      grid(m, e, a, b, mid, top, 0.18, 6, 3.4, sash, 0.05);
      for (const [x0, x1] of [[0.09 * w, a], [b, 0.91 * w]]) {
        face(m, e, x0, x1, base + 4.4, top + 1.8, 0.45, black);
        for (let y = base + 5; y < top + 1; y += 0.55) face(m, e, x0, x1, y, y + 0.1, 0.47, [0.17, 0.14, 0.12]);
      }
      for (let i = 1; i < 7; i++) { // 上部の縦フィン
        const x = a + (b - a) * i / 7;
        for (const d of [-0.14, 0.14]) {
          const q = (o, y) => [e.ax + e.tx * (x + d) + e.nx * o, y, e.az + e.tz * (x + d) + e.nz * o];
          quad(m, q(0.18, mid + 0.3), q(0.75, mid + 0.3), q(0.75, top + 1.6), q(0.18, top + 1.6), [e.tx * Math.sign(d), 0, e.tz * Math.sign(d)], black);
        }
        face(m, e, x - 0.14, x + 0.14, mid + 0.3, top + 1.6, 0.75, black);
      }
    } else {
      const a = e.len * 0.08, b = e.len * (e.len > 8 ? 0.55 : 0.92);
      for (let y = base + 5; y + 2.6 < top; y += 3.3) {
        face(m, e, a, b, y, y + 2.5, 0.14, win);
        grid(m, e, a, b, y, y + 2.5, 0.16, Math.max(2, Math.round((b - a) / 1.4)), 2.5, sash, 0.05);
      }
    }
    groundFloor(m, e, base);
    canopy(m, e, base, [0.86, 0.87, 0.88], [0.93, 0.94, 0.95]);
  },
};

export function buildKawaramachi(world, plan = planKawaramachi(world), facilityPoints = []) {
  const m = mesh();
  const stats = { corners: 0, fronts: 0, frontEdges: 0, signBands: 0, estimated: ['外壁色', '階帯', '方立', 'ガラス面', '庇', '看板帯'] };
  const heights = (b) => {
    const ring = open(b.outer[0]);
    const h = estimateHeight(b, Math.abs(signed(ring))).h;
    const gs = ring.map(([x, z]) => world.tri(x, z));
    return { base: Math.min(...gs), top: Math.max(...gs) + h };
  };
  for (const { b, style, skin, edges } of plan.corners) {
    const st = STYLE[style], { base, top } = heights(b);
    if (skin) {
      for (const e of edges) if (isFace(e)) SKIN[skin](m, e, base, top);
      stats.corners++;
      continue;
    }
    for (const e of edges) {
      for (let y = base + 4.2; y < top - 0.6; y += 3.8) face(m, e, 0, e.len, y, y + 0.5, 0.06, st.band);
      face(m, e, 0, e.len, top - 0.2, top + 0.7, 0.08, st.band); // 頂部パラペット
      if (!e.street) continue;
      face(m, e, 0.2, e.len - 0.2, base + 0.1, base + 3.4, 0.07, GLASS);
      for (let s = 0; s <= e.len + 0.01; s += 4) face(m, e, Math.max(0, s - 0.22), Math.min(e.len, s + 0.22), base, base + 3.5, 0.1, st.fin);
      ledge(m, e, 0, e.len, base + 3.5, 0.6, 0.18, st.band);
      face(m, e, 0, e.len, base + 3.9, base + 5.0, 0.09, st.sign); // 看板帯（文字なし）
      for (let s = st.every; s < e.len - 0.5; s += st.every) face(m, e, s - 0.1, s + 0.1, base + 5.2, top - 0.3, 0.1, st.fin);
    }
    stats.corners++;
  }
  for (const { b, edges } of plan.fronts) {
    const { base, top } = heights(b);
    let n = 0;
    for (const ch of String(baseId(b.id))) n = (n * 31 + ch.charCodeAt(0)) % 9973;
    // 実データの施設がある建物は facility1 のブランド色帯を優先し、推定の看板帯は出さない
    const hasFacility = facilityPoints.some((p) => p.x >= b.minX && p.x <= b.maxX && p.z >= b.minZ && p.z <= b.maxZ);
    for (const e of edges) {
      const g = Math.min(3.0, top - base - 0.3);
      if (g < 2) continue;
      face(m, e, 0.15, e.len - 0.15, base + 0.1, base + g - 0.2, 0.05, GLASS);
      const bays = Math.max(1, Math.round(e.len / 3.6));
      for (let i = 0; i <= bays; i++) {
        const s = e.len * i / bays;
        face(m, e, Math.max(0, s - 0.14), Math.min(e.len, s + 0.14), base, base + g, 0.09, PILLAR);
      }
      ledge(m, e, 0.1, e.len - 0.1, base + g - 0.15, 0.7, 0.12, AWNING[n % AWNING.length]);
      if (!hasFacility && top - base > g + 1.2) {
        face(m, e, 0.3, e.len - 0.3, base + g + 0.15, base + g + 0.95, 0.07, SIGN[n % SIGN.length]);
        stats.signBands++;
      }
      for (let y = base + 6.4; y < top - 0.5; y += 3.2) face(m, e, 0, e.len, y, y + 0.16, 0.06, PILLAR);
      stats.frontEdges++;
    }
    stats.fronts++;
  }
  return { kinds: { kawaramachi: m }, stats };
}
