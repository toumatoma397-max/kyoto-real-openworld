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
    if (!chunks.has(key)) chunks.set(key, { wall0: mesh(), wall1: mesh(), wall2: mesh(), roof: mesh() });
    const c = chunks.get(key);
    let n = 0;
    for (const ch of String(b.id)) n += ch.charCodeAt(0);
    const wall = c[`wall${n % 3}`];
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
      const tris = earcut(flat, holeIdx), base = c.roof.positions.length / 3;
      for (let i = 0; i < flat.length; i += 2) {
        c.roof.positions.push(flat[i], y1, flat[i + 1]); c.roof.normals.push(0, 1, 0); c.roof.uvs.push(flat[i] / 4, flat[i + 1] / 4);
      }
      for (let i = 0; i < tris.length; i += 3) {
        const [p, q, s] = [tris[i], tris[i + 1], tris[i + 2]];
        const cross = (flat[q * 2 + 1] - flat[p * 2 + 1]) * (flat[s * 2] - flat[p * 2]) - (flat[q * 2] - flat[p * 2]) * (flat[s * 2 + 1] - flat[p * 2 + 1]);
        c.roof.indices.push(base + p, base + (cross >= 0 ? q : s), base + (cross >= 0 ? s : q));
        stats.roofArea += Math.abs(cross) / 2;
      }
    }
  }
  return { chunks, stats };
}
