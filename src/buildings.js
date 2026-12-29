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
const signed = (r) => r.reduce((s, [x, z], i) => { const [u, v] = r[(i + 1) % r.length]; return s + x * v - u * z; }, 0) / 2;
const open = (r) => (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r);
const inRing = (x, z, r) => r.reduce((c, [ax, az], i) => { const [bx, bz] = r[(i + 1) % r.length]; return (az > z) !== (bz > z) && x < ax + (bx - ax) * (z - az) / (bz - az) ? !c : c; }, false);
const mesh = () => ({ positions: [], normals: [], uvs: [], indices: [] });

export function buildBuildings(world, chunkM = 500) {
  const chunks = new Map(), stats = { count: 0, roofArea: 0, src: {} };
  for (const b of world.buildings) {
    if (b.custom) continue; // 駅舎などは station.js が描く
    const key = `${Math.round((b.minX + b.maxX) / 2 / chunkM)},${Math.round((b.minZ + b.maxZ) / 2 / chunkM)}`;
    if (!chunks.has(key)) chunks.set(key, { wall0: mesh(), wall1: mesh(), wall2: mesh(), wall3: mesh(), wall4: mesh(), roof: mesh(), roof2: mesh(), roof3: mesh() });
    const c = chunks.get(key);
    let n = 0;
    for (const ch of String(b.id)) n += ch.charCodeAt(0);
    const wall = c[`wall${n % 5}`];
    const roofMesh = c[['roof', 'roof2', 'roof3'][n % 3]];
    const holesAll = b.inner.map(open);
    for (const outerRaw of b.outer) {
      const outer = open(outerRaw), holes = holesAll.filter((h) => inRing(h[0][0], h[0][1], outer));
      const area = Math.abs(signed(outer));
      const est = estimateHeight(b, area);
      const gs = outer.map(([x, z]) => world.tri(x, z));
      const y0 = Math.min(...gs) - 0.3, y1 = Math.max(...gs) + est.h;
      stats.count++; stats.src[est.src] = (stats.src[est.src] || 0) + 1;
      [outer, ...holes].forEach((ring, ri) => {
        // 外周は外向き、内周(中庭)は内向きの面になる向きにそろえる
        const r = (signed(ring) > 0) === (ri === 0) ? ring : [...ring].reverse();
        let u = 0;
        r.forEach(([ax, az], i) => {
          const [bx, bz] = r[(i + 1) % r.length], len = Math.hypot(bx - ax, bz - az);
          if (len < 1e-3) return;
          const nx = (bz - az) / len, nz = -(bx - ax) / len, u1 = u + len / TILE_M, v = (y1 - y0) / TILE_M;
          const q = wall.positions.length / 3;
          wall.positions.push(ax, y0, az, bx, y0, bz, ax, y1, az, bx, y1, bz);
          for (let k = 0; k < 4; k++) wall.normals.push(nx, 0, nz);
          wall.uvs.push(u, 0, u1, 0, u, v, u1, v);
          wall.indices.push(q, q + 2, q + 1, q + 1, q + 2, q + 3);
          u = u1;
        });
      });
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
      const bt = b.tags?.building;
      const flatRoofTypes = ['apartments', 'hotel', 'office', 'commercial', 'retail',
        'industrial', 'train_station', 'stadium', 'school', 'hospital', 'warehouse', 'roof'];
      if (!holes.length && area >= 25 && area <= 320 && est.h <= 10.5 && !flatRoofTypes.includes(bt)) {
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
          const oh = 0.4; // 軒の出
          const rise = Math.min(2.4, Math.max(0.9, lv / 2 * 0.55));
          const P = (u, v, y) => [u * ux + v * px, y, u * uz + v * pz];
          const vm = (v0 + v1) / 2;
          const e = [P(u0 - oh, v0 - oh, y1), P(u1 + oh, v0 - oh, y1),
                     P(u1 + oh, v1 + oh, y1), P(u0 - oh, v1 + oh, y1)];
          const r = [P(u0 - oh, vm, y1 + rise), P(u1 + oh, vm, y1 + rise)];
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
          quad(roofMesh, e[0], e[1], r[1], r[0], slopeN(-1));
          quad(roofMesh, e[2], e[3], r[0], r[1], slopeN(1));
          // 妻壁（三角）は壁材で
          for (const [a, b2, apex, sgn] of [[e[3], e[0], r[0], -1], [e[1], e[2], r[1], 1]]) {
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
