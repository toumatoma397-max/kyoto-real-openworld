// 建物の押し出し。衝突判定と同じ外周・内周リング(world.buildings)をそのまま使う
import earcut from '../vendor/earcut.mjs';
export const TILE_M = 3.2; // 外壁テクスチャ1枚 = 1スパン×1階

// 高さは推定（測量値ではない）。根拠は docs/BUILDING_HEIGHTS.md
export function estimateHeight(b, area) {
  const t = b.tags || {};
  const h = parseFloat(t.height);
  if (h > 0) return { h, src: 'osm_height' };
  const ph = parseFloat(t.plateau_height); // PLATEAU京都市LOD1 measuredHeight
  if (ph > 0) return { h: ph, src: 'plateau' };
  const lv = parseFloat(t['building:levels']);
  if (lv > 0) return { h: lv * 3.2 + 0.5, src: 'osm_levels' };
  const byType = { apartments: 12.5, hotel: 18, office: 10, commercial: 7, retail: 7, train_station: 9, temple: 7, detached: 6.5, stadium: 10 }[t.building];
  if (byType) return { h: byType, src: 'type' };
  const base = area < 30 ? 3 : area < 200 ? 6.2 : area < 600 ? 7 : 9;
  let n = 0;
  for (const c of String(b.id)) n = (n * 31 + c.charCodeAt(0)) % 997;
  return { h: base + (n / 996 - 0.5) * 0.8, src: 'area' };
}
// 用途分類（bldg1）。OSM building種別が実データ、'yes'/無しは面積・高さからの
// 推定として分離する（stats.uses / stats.estimatedUse で数える）。
export function classifyUse(tags, area, h) {
  const bt = tags?.building;
  const real = {
    house: 'house', detached: 'house', residential: 'house', terrace: 'house',
    apartments: 'apartments', dormitory: 'apartments',
    office: 'office', commercial: 'commercial', retail: 'commercial',
    hotel: 'hotel', school: 'school', university: 'school', college: 'school',
    kindergarten: 'school', hospital: 'hospital', industrial: 'industrial',
    warehouse: 'industrial', manufacture: 'industrial', temple: 'temple',
    shrine: 'temple', public: 'public', civic: 'public', government: 'public',
    greenhouse: 'greenhouse', carport: 'shed', shed: 'shed', garage: 'shed',
    garages: 'shed', outbuilding: 'shed', farm_auxiliary: 'shed', roof: 'shed',
    train_station: 'public', stadium: 'public',
  }[bt];
  if (real) return { use: real, real: true };
  // 推定: 小さい=住宅、大きい+高い=集合/商業、その他=住宅寄り
  const use = area >= 600 && h >= 12 ? 'apartments'
    : area >= 400 && h >= 8 ? 'commercial'
    : area >= 900 ? 'industrial' : 'house';
  return { use, real: false };
}
const signed = (r) => r.reduce((s, [x, z], i) => { const [u, v] = r[(i + 1) % r.length]; return s + x * v - u * z; }, 0) / 2;
const open = (r) => (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r);
const inRing = (x, z, r) => r.reduce((c, [ax, az], i) => { const [bx, bz] = r[(i + 1) % r.length]; return (az > z) !== (bz > z) && x < ax + (bx - ax) * (z - az) / (bz - az) ? !c : c; }, false);
const mesh = () => ({ positions: [], normals: [], uvs: [], indices: [] });

export function buildBuildings(world, chunkM = 500, opts = {}) {
  const detailOn = opts.detail !== false; // ?city=plain で細部を切って比較できる
  const chunks = new Map(), stats = { count: 0, roofArea: 0, src: {}, uses: {}, estimatedUse: 0 };
  const detailR = opts.quality === 'high' ? 650 : opts.quality === 'lite' ? 320 : 480;
  for (const b of world.buildings) {
    if (b.custom) continue; // 駅舎などは station.js が描く
    if (String(b.id) === 'relation/10147979') continue; // サンガスタジアムは sanga-stadium.js
    if (opts.skipIds?.has(String(b.id).split('#')[0])) continue; // 観光名所は landmarks.js（衝突はfootprint維持）
    const key = `${Math.round((b.minX + b.maxX) / 2 / chunkM)},${Math.round((b.minZ + b.maxZ) / 2 / chunkM)}`;
    if (!chunks.has(key)) chunks.set(key, { wall0: mesh(), wall1: mesh(), wall2: mesh(), wall3: mesh(), wall4: mesh(), roof: mesh(), roof2: mesh(), roof3: mesh(), detail: mesh(), detailDark: mesh(), signBand: { ...mesh(), colors: [], curColor: [1, 1, 1, 1] } });
    const c = chunks.get(key);
    let n = 0;
    for (const ch of String(b.id)) n += ch.charCodeAt(0);
    const holesAll = b.inner.map(open);
    for (const outerRaw of b.outer) {
      const outer = open(outerRaw), holes = holesAll.filter((h) => inRing(h[0][0], h[0][1], outer));
      const area = Math.abs(signed(outer));
      const est = estimateHeight(b, area);
      const gs = outer.map(([x, z]) => world.tri(x, z));
      const y0 = Math.min(...gs) - 0.3, y1 = Math.max(...gs) + est.h;
      stats.count++; stats.src[est.src] = (stats.src[est.src] || 0) + 1;
      const { use, real: realUse } = classifyUse(b.tags, area, est.h);
      stats.uses[use] = (stats.uses[use] || 0) + 1;
      if (!realUse) stats.estimatedUse++;
      // 用途別外壁スタイル（fx.js: 0ワイド/1二連/2縦長/3帯窓/4小窓）
      const wallStyle = use === 'greenhouse' ? -1
        : ['office', 'commercial', 'hotel', 'hospital', 'school', 'public'].includes(use) ? 3
        : use === 'apartments' ? 1
        : use === 'temple' ? 4
        : use === 'industrial' ? 0
        : use === 'house' ? (n % 2 ? 4 : 2) : n % 5;
      const wall = wallStyle < 0 ? c.detailDark : c[`wall${wallStyle}`];
      const roofMesh = c[use === 'temple' ? 'roof2'
        : use === 'industrial' ? 'roof3'
        : ['roof', 'roof2', 'roof3'][n % 3]];
      [outer, ...holes].forEach((ring, ri) => {
        // 外周は外向き、内周(中庭)は内向きの面になる向きにそろえる
        const r = (signed(ring) > 0) === (ri === 0) ? ring : [...ring].reverse();
        // 窓明かりアトラス(4x4)のセルを建物ごとにずらす。整数オフセットなので
        // 昼の外壁テクスチャは変わらない
        let u = n % 4;
        r.forEach(([ax, az], i) => {
          const [bx, bz] = r[(i + 1) % r.length], len = Math.hypot(bx - ax, bz - az);
          if (len < 1e-3) return;
          const nx = (bz - az) / len, nz = -(bx - ax) / len, u1 = u + len / TILE_M, v0 = (n >> 2) % 4, v = v0 + (y1 - y0) / TILE_M;
          const q = wall.positions.length / 3;
          wall.positions.push(ax, y0, az, bx, y0, bz, ax, y1, az, bx, y1, bz);
          for (let k = 0; k < 4; k++) wall.normals.push(nx, 0, nz);
          wall.uvs.push(u, v0, u1, v0, u, v, u1, v);
          wall.indices.push(q, q + 2, q + 1, q + 1, q + 2, q + 3);
          u = u1;
        });
      });

      // ---- 街リアル化第1段階: 建物細部（外観は推定。footprint・高さは既存データ） ----
      const dcx = (b.minX + b.maxX) / 2 - world.center.cx * chunkM;
      const dcz = (b.minZ + b.maxZ) / 2 - world.center.cz * chunkM;
      if (detailOn && !opts.plainIds?.has(String(b.id).split('#')[0]) && dcx * dcx + dcz * dcz < detailR * detailR) { // 細部は近距離のみ（遠方は外壁テクスチャ）
        const nearDetail = dcx * dcx + dcz * dcz < 260 * 260; // 室外機等の小物はさらに近距離のみ
        const bt0 = b.tags?.building;
        const gableLikely = !holes.length && area >= 25 && area <= 320 && est.h <= 10.5 &&
          ['house', 'temple', 'shed'].includes(use);
        const yBase = y0 + 0.3;
        let hash = 0;
        for (const ch of String(b.id)) hash = (hash * 31 + ch.charCodeAt(0)) % 100000;
        const quad = (m, a, b2, c2, d, nrm) => {
          const q = m.positions.length / 3;
          for (const p of [a, b2, c2, d]) {
            m.positions.push(...p); m.normals.push(...nrm); m.uvs.push(p[0] / 3.2, p[1] / 3.2);
            if (m.colors) m.colors.push(...(m.curColor || [1, 1, 1, 1]));
          }
          m.indices.push(q, q + 1, q + 2, q, q + 2, q + 3);
        };
        // 辺フレームの箱: 中心(cx,cy,cz) 接線t 法線n サイズ(沿い,高さ,出)
        const ebox = (m, cx, cy, cz, tx, tz, nx, nz, sx, sy, sz) => {
          const P = (a, b2, c2) => [cx + tx * a + nx * c2, cy + b2, cz + tz * a + nz * c2];
          const hx = sx / 2, hy = sy / 2, hz = sz / 2;
          quad(m, P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz), [nx, 0, nz]);
          quad(m, P(hx, -hy, -hz), P(-hx, -hy, -hz), P(-hx, hy, -hz), P(hx, hy, -hz), [-nx, 0, -nz]);
          quad(m, P(hx, -hy, hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(hx, hy, hz), [tx, 0, tz]);
          quad(m, P(-hx, -hy, -hz), P(-hx, -hy, hz), P(-hx, hy, hz), P(-hx, hy, -hz), [-tx, 0, -tz]);
          quad(m, P(-hx, hy, hz), P(hx, hy, hz), P(hx, hy, -hz), P(-hx, hy, -hz), [0, 1, 0]);
          quad(m, P(-hx, -hy, -hz), P(hx, -hy, -hz), P(hx, -hy, hz), P(-hx, -hy, hz), [0, -1, 0]);
        };
        const r = signed(outer) > 0 ? outer : [...outer].reverse();
        const edges = [];
        r.forEach(([ax, az], i) => {
          const [bx, bz] = r[(i + 1) % r.length], len = Math.hypot(bx - ax, bz - az);
          if (len < 0.5) return;
          edges.push({ ax, az, bx, bz, len, tx: (bx - ax) / len, tz: (bz - az) / len,
            nx: (bz - az) / len, nz: -(bx - ax) / len });
        });
        const longest = edges.reduce((m, e) => (e.len > (m?.len || 0) ? e : m), null);
        const shop = ['commercial', 'hotel'].includes(use) ||
          (use === 'office' && area >= 220 && hash % 3 === 0);
        const balconyType = use === 'apartments';
        let balconies = 0;
        for (const e of edges) {
          const off = (d) => [e.ax + e.nx * d, e.az + e.nz * d, e.bx + e.nx * d, e.bz + e.nz * d];
          // 巾木（接地感）: 中規模以上
          if (est.h >= 6 && use !== 'shed') {
            const [ax, az, bx, bz] = off(0.03);
            quad(c.detailDark, [ax, yBase - 0.25, az], [bx, yBase - 0.25, bz],
              [bx, yBase + 0.45, bz], [ax, yBase + 0.45, az], [e.nx, 0, e.nz]);
            stats.plinths = (stats.plinths || 0) + 1;
          }
          // パラペット＋笠木（陸屋根のみ）
          if (!gableLikely && est.h >= 6 && area >= 120 && use !== 'greenhouse') {
            const [ax, az, bx, bz] = off(0.07);
            quad(c.detail, [ax, y1 - 0.15, az], [bx, y1 - 0.15, bz],
              [bx, y1 + 0.45, bz], [ax, y1 + 0.45, az], [e.nx, 0, e.nz]);
            const [ix, iz, jx, jz] = off(-0.28);
            quad(c.detail, [ax, y1 + 0.45, az], [bx, y1 + 0.45, bz],
              [jx, y1 + 0.45, jz], [ix, y1 + 0.45, iz], [0, 1, 0]);
            stats.parapets = (stats.parapets || 0) + 1;
          }
          // 階帯（Module13）: オフィス・学校・病院・公共・集合の各階スラブ線
          if (nearDetail && ['office', 'school', 'hospital', 'public', 'apartments'].includes(use) &&
              est.h >= 9 && e.len >= 6) {
            const [bax, baz, bbx, bbz] = off(0.04);
            for (let f = 1; yBase + f * 3.2 < y1 - 0.4; f++) {
              const yy = yBase + f * 3.2;
              quad(c.detail, [bax, yy - 0.09, baz], [bbx, yy - 0.09, bbz],
                [bbx, yy + 0.09, bbz], [bax, yy + 0.09, baz], [e.nx, 0, e.nz]);
              stats.floorBands = (stats.floorBands || 0) + 1;
            }
          }
          // 1階店構え: ガラス帯＋庇
          if (shop && e.len >= 4) {
            const [ax, az, bx, bz] = off(0.05);
            quad(c.detailDark, [ax, yBase + 0.05, az], [bx, yBase + 0.05, bz],
              [bx, yBase + 2.7, bz], [ax, yBase + 2.7, az], [e.nx, 0, e.nz]);
            if (e === longest && e.len >= 6) {
              const mx = (e.ax + e.bx) / 2 + e.nx * 0.5, mz = (e.az + e.bz) / 2 + e.nz * 0.5;
              ebox(c.detail, mx, yBase + 2.85, mz, e.tx, e.tz, e.nx, e.nz, e.len * 0.96, 0.12, 1.0);
              // 看板帯（色は推定、文字なし。ブランド看板はfacility1側を優先し、
              // 汎用帯は商業用途の半数だけに絞って競合を避ける）
              if (use !== 'commercial' || hash % 2) { /* skip generic band */ } else {
              c.signBand.curColor = [[0.75, 0.2, 0.16, 1], [0.14, 0.34, 0.68, 1],
                [0.92, 0.9, 0.86, 1], [0.16, 0.5, 0.34, 1], [0.9, 0.62, 0.14, 1]][hash % 5];
              const sx2 = (e.ax + e.bx) / 2 + e.nx * 0.12, sz2 = (e.az + e.bz) / 2 + e.nz * 0.12;
              ebox(c.signBand, sx2, yBase + 3.55, sz2, e.tx, e.tz, e.nx, e.nz, e.len * 0.8, 1.1, 0.24);
              stats.signBands = (stats.signBands || 0) + 1;
              }
            }
            stats.storefronts = (stats.storefronts || 0) + 1;
          }
          // バルコニー: 床スラブ＋手すり（2階以上、窓グリッド3.2m間隔）
          if (balconyType && e.len >= 10) {
            for (let f = 1; yBase + f * 3.2 + 2.3 < y1 && balconies < 36; f++) {
              const y = yBase + f * 3.2;
              for (let sPos = 1.7; sPos < e.len - 1.5 && balconies < 36; sPos += 3.2) {
                const cx = e.ax + e.tx * sPos + e.nx * 0.45;
                const cz = e.az + e.tz * sPos + e.nz * 0.45;
                ebox(c.detail, cx, y + 0.06, cz, e.tx, e.tz, e.nx, e.nz, 2.4, 0.12, 0.9);
                const fx = e.ax + e.tx * sPos + e.nx * 0.88;
                const fz = e.az + e.tz * sPos + e.nz * 0.88;
                quad(c.detail, [fx - e.tx * 1.2, y + 0.12, fz - e.tz * 1.2],
                  [fx + e.tx * 1.2, y + 0.12, fz + e.tz * 1.2],
                  [fx + e.tx * 1.2, y + 1.05, fz + e.tz * 1.2],
                  [fx - e.tx * 1.2, y + 1.05, fz - e.tz * 1.2], [e.nx, 0, e.nz]);
                if (nearDetail) { // 隔て板（Module5）
                  const dx2 = cx + e.tx * 1.2, dz2 = cz + e.tz * 1.2;
                  quad(c.detail,
                    [dx2 - e.nx * 0.45, y + 0.12, dz2 - e.nz * 0.45],
                    [dx2 + e.nx * 0.45, y + 0.12, dz2 + e.nz * 0.45],
                    [dx2 + e.nx * 0.45, y + 1.9, dz2 + e.nz * 0.45],
                    [dx2 - e.nx * 0.45, y + 1.9, dz2 - e.nz * 0.45], [e.tx, 0, e.tz]);
                  stats.dividers = (stats.dividers || 0) + 1;
                }
                if (nearDetail && (hash + balconies) % 2 === 0) { // 室外機（推定配置）
                  ebox(c.detail, cx - e.tx * 0.8, y + 0.42, cz - e.tz * 0.8,
                    e.tx, e.tz, e.nx, e.nz, 0.8, 0.6, 0.32);
                  stats.acUnits = (stats.acUnits || 0) + 1;
                }
                balconies++;
              }
            }
          }
        }
        stats.balconies = (stats.balconies || 0) + balconies;
        // 玄関（最長辺の中央、住宅系）
        if (!shop && !['shed', 'greenhouse', 'industrial'].includes(use) && longest && longest.len >= 5 && area >= 40) {
          const mx = (longest.ax + longest.bx) / 2 + longest.nx * 0.04;
          const mz = (longest.az + longest.bz) / 2 + longest.nz * 0.04;
          quad(c.detailDark,
            [mx - longest.tx * 0.8, yBase, mz - longest.tz * 0.8],
            [mx + longest.tx * 0.8, yBase, mz + longest.tz * 0.8],
            [mx + longest.tx * 0.8, yBase + 2.15, mz + longest.tz * 0.8],
            [mx - longest.tx * 0.8, yBase + 2.15, mz - longest.tz * 0.8],
            [longest.nx, 0, longest.nz]);
          stats.entrances = (stats.entrances || 0) + 1;
          // 入口庇（学校・病院・公共・集合住宅は広め）
          const cw = ['school', 'hospital', 'public', 'apartments'].includes(use) ? 3.4 : 2.0;
          const kx = (longest.ax + longest.bx) / 2 + longest.nx * 0.55;
          const kz = (longest.az + longest.bz) / 2 + longest.nz * 0.55;
          ebox(c.detail, kx, yBase + 2.45, kz, longest.tx, longest.tz,
            longest.nx, longest.nz, cw, 0.1, 1.1);
          stats.canopies = (stats.canopies || 0) + 1;
          // 玄関階段2段（Module7、推定）
          for (let i = 0; i < 2; i++) {
            const sx3 = (longest.ax + longest.bx) / 2 + longest.nx * (0.35 + i * 0.32);
            const sz3 = (longest.az + longest.bz) / 2 + longest.nz * (0.35 + i * 0.32);
            ebox(c.detail, sx3, yBase - 0.02 + (1 - i) * 0.09, sz3,
              longest.tx, longest.tz, longest.nx, longest.nz, cw * 0.7, 0.16, 0.34);
          }
          stats.entranceSteps = (stats.entranceSteps || 0) + 1;
        }
        // 塀・フェンス（Module8、推定配置）: 学校・公共・集合住宅の正面辺のみ。
        // 敷地境界の実データは無いため建物前面1.4mの推定線として明記する。
        if (nearDetail && ['school', 'public', 'apartments'].includes(use) &&
            longest && longest.len >= 12) {
          const off2 = 1.4, top = yBase + 1.1;
          const [fax, faz, fbx, fbz] = [longest.ax + longest.nx * off2,
            longest.az + longest.nz * off2, longest.bx + longest.nx * off2,
            longest.bz + longest.nz * off2];
          quad(c.detail, [fax, top - 0.08, faz], [fbx, top - 0.08, fbz],
            [fbx, top, fbz], [fax, top, faz], [longest.nx, 0, longest.nz]);
          quad(c.detail, [fax, yBase + 0.45, faz], [fbx, yBase + 0.45, fbz],
            [fbx, yBase + 0.53, fbz], [fax, yBase + 0.53, faz], [longest.nx, 0, longest.nz]);
          for (let d = 0; d <= longest.len; d += 3.2) {
            ebox(c.detail, fax + longest.tx * d, yBase + 0.55, faz + longest.tz * d,
              longest.tx, longest.tz, longest.nx, longest.nz, 0.09, 1.1, 0.09);
          }
          stats.fences = (stats.fences || 0) + 1;
        }
        // 工場・倉庫: シャッター＋上部帯窓（最長辺）
        if (use === 'industrial' && longest && longest.len >= 8) {
          const mx = (longest.ax + longest.bx) / 2 + longest.nx * 0.05;
          const mz = (longest.az + longest.bz) / 2 + longest.nz * 0.05;
          const sw = Math.min(6, longest.len * 0.5);
          quad(c.detailDark,
            [mx - longest.tx * sw / 2, yBase, mz - longest.tz * sw / 2],
            [mx + longest.tx * sw / 2, yBase, mz + longest.tz * sw / 2],
            [mx + longest.tx * sw / 2, yBase + 3.6, mz + longest.tz * sw / 2],
            [mx - longest.tx * sw / 2, yBase + 3.6, mz - longest.tz * sw / 2],
            [longest.nx, 0, longest.nz]);
          for (let i = 1; i < 5; i++) { // シャッター横桟
            const yy = yBase + i * 0.72;
            quad(c.detail,
              [mx - longest.tx * sw / 2 + longest.nx * 0.02, yy, mz - longest.tz * sw / 2 + longest.nz * 0.02],
              [mx + longest.tx * sw / 2 + longest.nx * 0.02, yy, mz + longest.tz * sw / 2 + longest.nz * 0.02],
              [mx + longest.tx * sw / 2 + longest.nx * 0.02, yy + 0.06, mz + longest.tz * sw / 2 + longest.nz * 0.02],
              [mx - longest.tx * sw / 2 + longest.nx * 0.02, yy + 0.06, mz - longest.tz * sw / 2 + longest.nz * 0.02],
              [longest.nx, 0, longest.nz]);
          }
          stats.shutters = (stats.shutters || 0) + 1;
        }
        // 住宅の室外機（近距離のみ、側面に1台）
        if (use === 'house' && nearDetail && longest && longest.len >= 5 && hash % 2 === 0) {
          const ax2 = longest.ax + longest.tx * longest.len * 0.78 + longest.nx * 0.28;
          const az2 = longest.az + longest.tz * longest.len * 0.78 + longest.nz * 0.28;
          ebox(c.detail, ax2, yBase + 0.42, az2, longest.tx, longest.tz,
            longest.nx, longest.nz, 0.85, 0.62, 0.34);
          stats.acUnits = (stats.acUnits || 0) + 1;
        }
        // 屋上設備（陸屋根・大型のみ、位置はhashで決定的に配置＝推定）
        if (!gableLikely && area >= 160 && est.h >= 6) {
          const xs = outer.map((p) => p[0]), zs = outer.map((p) => p[1]);
          const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
          const nBox = 1 + hash % 3;
          for (let i = 0; i < nBox; i++) {
            const fx = 0.25 + ((hash >> (i * 4)) % 50) / 100;
            const fz = 0.25 + ((hash >> (i * 4 + 2)) % 50) / 100;
            const cx = x0 + (x1 - x0) * fx, cz = z0 + (z1 - z0) * fz;
            if (!inRing(cx, cz, outer)) continue;
            const sx = 1.6 + (hash >> i) % 3, sz = 1.4 + (hash >> (i + 2)) % 3;
            const sy = 0.9 + (hash >> (i + 1)) % 2 * 0.6;
            ebox(c.detail, cx, y1 + sy / 2, cz, 1, 0, 0, 1, sx, sy, sz);
            stats.rooftops = (stats.rooftops || 0) + 1;
          }
          // 階段室（集合・オフィス・ホテルの大型陸屋根）と給水タンク（推定配置）
          if (['apartments', 'office', 'hotel', 'hospital'].includes(use) &&
              area >= 240 && est.h >= 11) {
            const cx = x0 + (x1 - x0) * 0.5, cz = z0 + (z1 - z0) * 0.5;
            if (inRing(cx, cz, outer)) {
              ebox(c.detail, cx, y1 + 1.3, cz, 1, 0, 0, 1, 3.6, 2.6, 3.0);
              stats.stairHouses = (stats.stairHouses || 0) + 1;
              if (hash % 2 === 0) {
                ebox(c.detail, cx + 3.2, y1 + 0.9, cz, 1, 0, 0, 1, 1.8, 1.8, 1.8);
                stats.waterTanks = (stats.waterTanks || 0) + 1;
              }
            }
          }
          // アンテナ・換気筒・太陽光パネル（Module6、推定配置・近距離のみ）
          if (nearDetail && hash % 3 === 0) {
            const ax3 = x0 + (x1 - x0) * 0.3, az3 = z0 + (z1 - z0) * 0.3;
            if (inRing(ax3, az3, outer)) {
              ebox(c.detail, ax3, y1 + 1.6, az3, 1, 0, 0, 1, 0.07, 3.2, 0.07);
              ebox(c.detail, ax3, y1 + 2.9, az3, 1, 0, 0, 1, 1.4, 0.06, 0.06);
              ebox(c.detail, ax3, y1 + 2.5, az3, 1, 0, 0, 1, 1.0, 0.06, 0.06);
              stats.antennas = (stats.antennas || 0) + 1;
            }
          }
          if (nearDetail && hash % 4 === 1) {
            const vx = x0 + (x1 - x0) * 0.7, vz = z0 + (z1 - z0) * 0.65;
            if (inRing(vx, vz, outer)) {
              ebox(c.detail, vx, y1 + 0.55, vz, 1, 0, 0, 1, 0.55, 1.1, 0.55);
              stats.vents = (stats.vents || 0) + 1;
            }
          }
          if (nearDetail && ['commercial', 'school', 'public', 'industrial'].includes(use) &&
              area >= 300 && hash % 2 === 0) {
            const sx4 = x0 + (x1 - x0) * 0.62, sz4 = z0 + (z1 - z0) * 0.35;
            if (inRing(sx4, sz4, outer)) {
              // 傾斜パネル（南向き想定の推定）
              quad(c.detailDark, [sx4 - 2.2, y1 + 0.55, sz4 + 1.1],
                [sx4 + 2.2, y1 + 0.55, sz4 + 1.1], [sx4 + 2.2, y1 + 1.25, sz4 - 1.1],
                [sx4 - 2.2, y1 + 1.25, sz4 - 1.1], [0, 0.85, 0.5]);
              stats.solarPanels = (stats.solarPanels || 0) + 1;
            }
          }
        }
      }
      const flat = [], holeIdx = [];
      outer.forEach((p) => flat.push(...p));
      for (const h of holes) { holeIdx.push(flat.length / 2); h.forEach((p) => flat.push(...p)); }
      const tris = earcut(flat, holeIdx), base = roofMesh.positions.length / 3;
      for (let i = 0; i < flat.length; i += 2) {
        roofMesh.positions.push(flat[i], y1, flat[i + 1]); roofMesh.normals.push(0, 1, 0); roofMesh.uvs.push(flat[i] / 4, flat[i + 1] / 4);
      }
      for (let i = 0; i < tris.length; i += 3) {
        const [p, q, s] = [tris[i], tris[i + 1], tris[i + 2]];
        const cross = (flat[q * 2 + 1] - flat[p * 2 + 1]) * (flat[s * 2] - flat[p * 2]) - (flat[q * 2] - flat[p * 2]) * (flat[s * 2 + 1] - flat[p * 2 + 1]);
        roofMesh.indices.push(base + p, base + (cross >= 0 ? q : s), base + (cross >= 0 ? s : q));
        stats.roofArea += Math.abs(cross) / 2;
      }
      // 勾配屋根（推定）: 小規模な建物は日本の住宅らしく切妻屋根を載せる。
      // 最長辺方向を棟とし、外接矩形が footprint に近い形だけ対象にする
      if (!holes.length && area >= 25 && area <= 320 && est.h <= 10.5 &&
          ['house', 'temple', 'shed'].includes(use)) {
        let bestLen = 0, ux = 1, uz = 0;
        outer.forEach(([ax, az], i) => {
          const [bx, bz] = outer[(i + 1) % outer.length];
          const len = Math.hypot(bx - ax, bz - az);
          if (len > bestLen) { bestLen = len; ux = (bx - ax) / len; uz = (bz - az) / len; }
        });
        const px = -uz, pz = ux;
        let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
        for (const [x, z] of outer) {
          const u = x * ux + z * uz, v = x * px + z * pz;
          u0 = Math.min(u0, u); u1 = Math.max(u1, u);
          v0 = Math.min(v0, v); v1 = Math.max(v1, v);
        }
        const lu = u1 - u0, lv = v1 - v0;
        if (lu >= 4 && lv >= 3.5 && area / (lu * lv) > 0.72) {
          const oh = use === 'temple' ? 0.9 : 0.4; // 軒の出（寺社は深め）
          const rise = Math.min(2.4, Math.max(0.9, lv / 2 * 0.55));
          const P = (u, v, y) => [u * ux + v * px, y, u * uz + v * pz];
          const vm = (v0 + v1) / 2;
          const e = [P(u0 - oh, v0 - oh, y1), P(u1 + oh, v0 - oh, y1),
                     P(u1 + oh, v1 + oh, y1), P(u0 - oh, v1 + oh, y1)];
          // 寄棟（住宅の約1/3・推定）: 棟を短くして妻側も勾配面にする
          const hip = use === 'house' && n % 3 === 0 && lu > lv * 1.15;
          const inset = hip ? Math.min(lv * 0.42, (lu - lv * 0.4) / 2) : 0;
          const r = [P(u0 - oh + inset, vm, y1 + rise), P(u1 + oh - inset, vm, y1 + rise)];
          if (hip) stats.hipRoofs = (stats.hipRoofs || 0) + 1;
          const quad = (m, a, b2, c2, d, nrm) => {
            const q = m.positions.length / 3;
            for (const p of [a, b2, c2, d]) {
              m.positions.push(...p); m.normals.push(...nrm); m.uvs.push(p[0] / 4, p[2] / 4);
            }
            m.indices.push(q, q + 2, q + 1, q, q + 3, q + 2); // 上向きになる巻き順
          };
          const slopeN = (sg) => {
            const nl = Math.hypot(rise, lv / 2 + oh);
            return [px * sg * rise / nl, (lv / 2 + oh) / nl, pz * sg * rise / nl];
          };
          if (use === 'shed') { // 片流れ（Module2）
            const top = [P(u0 - oh, v1 + oh, y1 + rise), P(u1 + oh, v1 + oh, y1 + rise)];
            quad(roofMesh, e[0], e[1], top[1], top[0], slopeN(-1));
            stats.skillionRoofs = (stats.skillionRoofs || 0) + 1;
          } else {
            quad(roofMesh, e[0], e[1], r[1], r[0], slopeN(-1));
            quad(roofMesh, e[2], e[3], r[0], r[1], slopeN(1));
          }
          if (hip) { // 妻側勾配面（三角）
            for (const [a, b2, apex] of [[e[3], e[0], r[0]], [e[1], e[2], r[1]]]) {
              const q = roofMesh.positions.length / 3;
              for (const p of [a, b2, apex]) {
                roofMesh.positions.push(...p); roofMesh.normals.push(0, 1, 0);
                roofMesh.uvs.push(p[0] / 4, p[2] / 4);
              }
              roofMesh.indices.push(q, q + 2, q + 1);
            }
          }
          // 妻壁（三角）は壁材で（寄棟では不要）
          for (const [a, b2, apex, sgn] of (hip || use === 'shed') ? [] : [[e[3], e[0], r[0], -1], [e[1], e[2], r[1], 1]]) {
            const q = wall.positions.length / 3;
            for (const p of [a, b2, apex]) {
              wall.positions.push(...p);
              wall.normals.push(ux * sgn, 0, uz * sgn);
              wall.uvs.push(p[0] / TILE_M, p[1] / TILE_M);
            }
            wall.indices.push(q, q + 2, q + 1);
          }
          stats.gable = (stats.gable || 0) + 1;
        }
      }
    }
  }
  return { chunks, stats };
}
