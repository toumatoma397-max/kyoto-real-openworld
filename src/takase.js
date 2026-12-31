// 高瀬川・木屋町（四条の南北 約350m）
// 実データ: 水路の線形、道路との交差位置、建物footprintと高さ。
// 推定: 石垣・川べりの石・欄干・樹木・行灯の形と配置、建物の外壁（利用者提供の写真を目視の参考にした。写真は素材化しない）。
// 判定は変えない: 地上の造作は既存の水路の衝突範囲（水路幅の端＋バイク半径）の中か橋の縁に置く。
// takase1（透摩指示「さくらスケスケやからrealバージョンのさくらにして」）:
// 桜の葉は小さな菱形板をやめ、既存real方式の葉カード（trees-real.jsのアトラス、
// 桜セル=列1）で描く。kinds.takaseLeaf を leafCardMaterial() で描くこと。
// 春=桜色/夏=緑/秋=紅葉はアトラス側の季節切替、冬はカードなし（枝のみ）。
import { mesh, quad, face, ledge, edgesOf } from './kawaramachi.js?v=takase1';
import { estimateHeight } from './buildings.js?v=kawara1';

export const TAKASE_ID = 'way/532008130';
export const TAKASE_Z = [1438 - 350, 1438 + 350];
const baseId = (id) => String(id).split('#')[0];
const rnd = (n) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };

function segments(world) {
  const out = [];
  for (const l of world.lines) {
    if (baseId(l.id) !== TAKASE_ID) continue;
    for (let k = 1; k < l.p.length; k++) {
      const [ax, az] = l.p[k - 1], [bx, bz] = l.p[k];
      const len = Math.hypot(bx - ax, bz - az), mz = (az + bz) / 2;
      if (len < 0.05 || mz < TAKASE_Z[0] || mz > TAKASE_Z[1]) continue;
      out.push({ ax, az, bx, bz, len, tx: (bx - ax) / len, tz: (bz - az) / len, hw: l.w / 2 });
    }
  }
  return out;
}
const distTo = (segs, x, z) => segs.reduce((best, s) => {
  const u = Math.max(0, Math.min(s.len, (x - s.ax) * s.tx + (z - s.az) * s.tz));
  return Math.min(best, Math.hypot(s.ax + s.tx * u - x, s.az + s.tz * u - z));
}, Infinity);

function crossings(world, segs) {
  const out = [];
  for (const l of world.lines) {
    if (l.kind !== 'road' || l.tunnel) continue;
    for (let k = 1; k < l.p.length; k++) {
      const [cx, cz] = l.p[k - 1], [dx, dz] = l.p[k];
      for (const s of segs) {
        const rx = s.bx - s.ax, rz = s.bz - s.az, qx = dx - cx, qz = dz - cz, den = rx * qz - rz * qx;
        if (Math.abs(den) < 1e-6) continue;
        const t = ((cx - s.ax) * qz - (cz - s.az) * qx) / den, u = ((cx - s.ax) * rz - (cz - s.az) * rx) / den;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        const x = s.ax + rx * t, z = s.az + rz * t;
        if (out.some((o) => Math.hypot(o.x - x, o.z - z) < 4)) continue;
        const len = Math.hypot(qx, qz);
        out.push({ x, z, tx: qx / len, tz: qz / len, hw: l.w / 2, water: s.hw, id: l.id });
      }
    }
  }
  return out;
}

export function planTakase(world, taken = new Set()) {
  const segs = segments(world), buildings = [], plainIds = new Set();
  if (segs.length) {
    for (const b of world.buildings) {
      if (b.custom || taken.has(baseId(b.id))) continue;
      const edges = b.outer.flatMap((r) => edgesOf(r.length > 1 && String(r[0]) === String(r[r.length - 1]) ? r.slice(0, -1) : r))
        .filter((e) => e.len >= 2 && distTo(segs, e.mx, e.mz) < 14
          && distTo(segs, e.mx + e.nx * 2, e.mz + e.nz * 2) < distTo(segs, e.mx, e.mz));
      if (edges.length) { buildings.push({ b, edges }); plainIds.add(baseId(b.id)); }
    }
  }
  return { segs, crossings: segs.length ? crossings(world, segs) : [], buildings, plainIds };
}

// 角柱（根元と先端の太さを指定）
export function limb(m, a, b, r0, r1, col, sides = 4) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1;
  const up = Math.abs(dy / L) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const n = (u, v) => { const x = u[1] * v[2] - u[2] * v[1], y = u[2] * v[0] - u[0] * v[2], z = u[0] * v[1] - u[1] * v[0], l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
  const p = n([dx, dy, dz], up), q = n([dx, dy, dz], p);
  for (let i = 0; i < sides; i++) {
    const at = (c, r, k) => { const g = k / sides * Math.PI * 2; return [0, 1, 2].map((j) => c[j] + (p[j] * Math.cos(g) + q[j] * Math.sin(g)) * r); };
    const mid = (i + 0.5) / sides * Math.PI * 2;
    quad(m, at(a, r0, i), at(a, r0, i + 1), at(b, r1, i + 1), at(b, r1, i), [0, 1, 2].map((j) => p[j] * Math.cos(mid) + q[j] * Math.sin(mid)), col);
  }
}
function leaf(m, c, size, col, seed) {
  const a = rnd(seed) * Math.PI * 2, t = rnd(seed + 1) - 0.5;
  const u = [Math.cos(a) * size, t * size, Math.sin(a) * size], v = [-Math.sin(a) * size * 0.6, size * 0.5, Math.cos(a) * size * 0.6];
  quad(m, [0, 1, 2].map((j) => c[j] - u[j]), [0, 1, 2].map((j) => c[j] - v[j]), [0, 1, 2].map((j) => c[j] + u[j]), [0, 1, 2].map((j) => c[j] + v[j]), [0, 1, 0], col);
}
// real葉カード1枚: アトラスの桜セル（列1、trees.js LEAF_CARD_CELLS.cherry）にUVを合わせる。
// 向きは決定的にばらし、法線は樹冠中心から外向き＋上寄り（明暗ちらつき抑制）。
export const SAKURA_CARDS_PER_TREE = 220;
function leafCard(m, c, half, seed, crown) {
  const ax0 = rnd(seed) - 0.5, ay0 = rnd(seed + 1) - 0.5, az0 = rnd(seed + 2) - 0.5;
  const al = Math.hypot(ax0, ay0, az0) || 1, a = [ax0 / al, ay0 / al, az0 / al];
  let bx = rnd(seed + 3) - 0.5, by = rnd(seed + 4) - 0.5, bz = rnd(seed + 5) - 0.5;
  const dot = a[0] * bx + a[1] * by + a[2] * bz;
  bx -= a[0] * dot; by -= a[1] * dot; bz -= a[2] * dot;
  const bl = Math.hypot(bx, by, bz) || 1, b = [bx / bl, by / bl, bz / bl];
  let nx = c[0] - crown[0], ny = c[1] - crown[1] + 0.8, nz = c[2] - crown[2];
  const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
  const shade = Math.min(1.12, 0.82 + rnd(seed + 6) * 0.3);
  const u0 = 1 / 5 + 0.012, u1 = 2 / 5 - 0.012, q = m.positions.length / 3;
  for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    m.positions.push(c[0] + (a[0] * s + b[0] * t) * half,
      c[1] + (a[1] * s + b[1] * t) * half, c[2] + (a[2] * s + b[2] * t) * half);
    m.normals.push(nx, ny, nz);
    m.uvs.push(s < 0 ? u0 : u1, t < 0 ? 0.02 : 0.98);
    m.colors.push(shade, shade, shade, 1);
  }
  m.indices.push(q, q + 1, q + 2, q, q + 2, q + 3);
}
const LEAVES = { spring: [[0.99, 0.72, 0.78], [1.0, 0.84, 0.86]], summer: [[0.30, 0.46, 0.20], [0.40, 0.56, 0.24]], autumn: [[0.78, 0.45, 0.14], [0.62, 0.30, 0.12]], winter: [] };
const BARK = [0.24, 0.20, 0.17];
// 桜は川へ枝を張り出す。柳は枝垂れ。dir は川の向き
export function tree(m, leafM, x, y, z, dir, seed, season, willow) {
  const lean = willow ? 0.2 : 0.7, top = [x + dir[0] * lean, y + 2.8, z + dir[1] * lean];
  limb(m, [x, y, z], top, 0.19, 0.12, BARK, 5);
  const cols = willow && season !== 'winter' ? (season === 'autumn' ? [[0.68, 0.62, 0.24]] : [[0.62, 0.72, 0.28]]) : LEAVES[season] || [];
  const tips = [];
  for (let i = 0; i < 5; i++) {
    const a = i / 6 * Math.PI * 2 + rnd(seed + i), reach = 1.2 + rnd(seed + i * 3) * 1.4;
    const end = [top[0] + Math.cos(a) * reach + dir[0] * 0.5, top[1] + 0.6 + rnd(seed + i * 5) * 1.6, top[2] + Math.sin(a) * reach + dir[1] * 0.5];
    limb(m, top, end, 0.08, 0.02, BARK, 3);
    for (let k = 0; k < 2; k++) { // 細枝
      const f = 0.5 + k * 0.22, from = [0, 1, 2].map((j) => top[j] + (end[j] - top[j]) * f);
      const tip = [from[0] + (rnd(seed + i * 11 + k) - 0.5) * 1.3, from[1] + (willow ? 0.2 : 0.3 + rnd(seed + k) * 0.6), from[2] + (rnd(seed + i * 13 + k) - 0.5) * 1.3];
      limb(m, from, tip, 0.025, 0.008, BARK, 3);
      tips.push(tip);
      if (willow && cols.length) { // 冬は枝垂れを描かない
        const low = [tip[0], Math.max(y + 1.8, tip[1] - 1.3), tip[2]];
        limb(m, tip, low, 0.012, 0.004, cols[0] || BARK, 3);
        for (let n = 0; n < 4; n++) leaf(m, [tip[0], tip[1] + (low[1] - tip[1]) * n / 4, tip[2]], 0.2, cols[0], seed + i * 17 + k * 5 + n);
      }
      // 桜の葉はここでは描かない（枝先を集めてreal葉カードで樹冠を埋める）
    }
  }
  if (!willow && cols.length && tips.length) {
    // real桜: 枝先まわりの楕円体樹冠を葉カードで密に埋める（スケスケ解消）。
    // 中心は枝先の平均、半径は枝先の広がりから決める。
    const crown = [0, 1, 2].map((j) => tips.reduce((s, t) => s + t[j], 0) / tips.length);
    const spread = [0, 1, 2].map((j) => Math.max(0.7,
      Math.sqrt(tips.reduce((s, t) => s + (t[j] - crown[j]) ** 2, 0) / tips.length) * 1.9));
    for (let n = 0; n < SAKURA_CARDS_PER_TREE; n++) {
      // 枝先の近く7割＋樹冠全体3割で、枝のシルエットと密度を両立
      let c;
      if (n % 10 < 7) {
        const tip = tips[Math.floor(rnd(seed + n * 7 + 101) * tips.length) % tips.length];
        c = [0, 1, 2].map((j) => tip[j] + (rnd(seed + n * 11 + j + 201) - 0.5) * 1.15);
      } else {
        const th = rnd(seed + n * 13 + 301) * Math.PI * 2, ph = Math.acos(2 * rnd(seed + n * 17 + 401) - 1);
        const r = Math.cbrt(rnd(seed + n * 19 + 501));
        c = [crown[0] + Math.sin(ph) * Math.cos(th) * spread[0] * r,
             crown[1] + Math.cos(ph) * spread[1] * 0.72 * r + 0.25,
             crown[2] + Math.sin(ph) * Math.sin(th) * spread[2] * r];
      }
      leafCard(leafM, c, 0.34 + rnd(seed + n * 23 + 601) * 0.18, seed + n * 29 + 701, crown);
    }
  }
}

// 川沿いの建物の外壁: 木の町家風 / 石張り風 / 黒いガラス
const WALLS = [
  { skin: [0.34, 0.24, 0.17], trim: [0.22, 0.16, 0.12], win: [0.62, 0.60, 0.52], eave: [0.24, 0.25, 0.27] },
  { skin: [0.74, 0.66, 0.50], trim: [0.55, 0.48, 0.36], win: [0.22, 0.28, 0.32], eave: [0.30, 0.30, 0.31] },
  { skin: [0.45, 0.43, 0.41], trim: [0.16, 0.15, 0.15], win: [0.20, 0.28, 0.34], eave: [0.18, 0.18, 0.19] },
];

export function buildTakase(world, plan, season = 'winter') {
  const m = mesh(), leafM = mesh(), stats = { stones: 0, bridges: 0, trees: 0, sakuraCards: 0, lanterns: 0, buildings: 0 };
  const { segs, crossings: cross } = plan;
  const onBridge = (x, z, extra) => cross.some((c) => {
    const rx = x - c.x, rz = z - c.z;
    return Math.abs(rx * c.tz - rz * c.tx) < c.hw + extra && Math.abs(rx * c.tx + rz * c.tz) < c.water + 4;
  });
  const inHouse = (x, z) => plan.buildings.some(({ b }) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ);
  let run = 0, nextTree = 3, nextLamp = 6, seed = 0;
  for (const s of segs) {
    for (let d = 0; d < s.len; d += 1.3, seed++) {
      const l = Math.min(1.3, s.len - d);
      for (const side of [-1, 1]) {
        const nx = -s.tz * side, nz = s.tx * side;
        const x = s.ax + s.tx * d, z = s.az + s.tz * d;
        if (onBridge(x + nx * s.hw, z + nz * s.hw, 0.1)) continue;
        const y = world.tri(x + nx * s.hw, z + nz * s.hw);
        // 石垣（2段、色を石ごとに変える）。面は水側を向く
        const e = { ax: x + nx * s.hw, az: z + nz * s.hw, tx: s.tx, tz: s.tz, nx: -nx, nz: -nz };
        for (let row = 0; row < 2; row++) {
          const g = 0.34 + rnd(seed * 4 + side + row * 9) * 0.22;
          face(m, e, 0.03, l - 0.03, y + row * 0.3, y + row * 0.3 + 0.28, 0, [g, g * 0.96, g * 0.90]);
          stats.stones++;
        }
        ledge(m, e, 0, l, y + 0.6, -0.28, 0.08, [0.55, 0.53, 0.49]);
        // 川べりの小石
        const sz = 0.14 + rnd(seed * 7 + side) * 0.14;
        if (seed % 2 === 0) ledge(m, e, 0.1, 0.1 + sz * 2, y + 0.02, sz * 1.6, sz * 0.7, [0.50, 0.48, 0.44]);
      }
      // 並木と行灯（片側ずつ）
      const at = (side, off) => [s.ax + s.tx * d - s.tz * side * (s.hw + off), s.az + s.tz * d + s.tx * side * (s.hw + off)];
      if (run >= nextTree) {
        nextTree += 6.5 + rnd(seed) * 4;
        const side = rnd(seed + 2) < 0.65 ? (s.tz > 0 ? 1 : -1) : (s.tz > 0 ? -1 : 1); // 主に西岸
        const [x, z] = at(side, 0.45);
        if (!onBridge(x, z, 2) && !inHouse(x, z) && !world.roadAt?.(x, z)) {
          const willow = rnd(seed + 5) < 0.2;
          tree(m, leafM, x, world.tri(x, z), z, [s.tz * side, -s.tx * side], seed, season, willow);
          stats.trees++;
          if (!willow && season !== 'winter') stats.sakuraCards += SAKURA_CARDS_PER_TREE;
        }
      }
      if (run >= nextLamp) {
        nextLamp += 17;
        const [x, z] = at(s.tz > 0 ? 1 : -1, 0.5);
        if (Math.abs(z - 1438) < 130 && !onBridge(x, z, 1) && !inHouse(x, z)) {
          const y = world.tri(x, z), red = [0.86, 0.16, 0.08];
          limb(m, [x, y, z], [x, y + 2.2, z], 0.06, 0.05, red, 5);
          limb(m, [x, y + 2.2, z], [x, y + 2.75, z], 0.18, 0.27, [0.98, 0.93, 0.78], 6);
          limb(m, [x, y + 2.75, z], [x, y + 2.9, z], 0.36, 0.05, red, 6);
          stats.lanterns++;
        }
      }
      run += l;
    }
  }
  // 橋: 御影石の親柱と格子の欄干
  for (const c of cross) {
    for (const side of [-1, 1]) {
      const off = (c.hw + 0.12) * side, ax = c.x - c.tz * off - c.tx * (c.water + 0.6), az = c.z + c.tx * off - c.tz * (c.water + 0.6);
      const L = (c.water + 0.6) * 2, y = world.tri(ax, az) + 0.05, iron = [0.24, 0.18, 0.15];
      const e = { ax, az, tx: c.tx, tz: c.tz, nx: -c.tz * side, nz: c.tx * side };
      for (const t of [0, L]) limb(m, [ax + c.tx * t, y, az + c.tz * t], [ax + c.tx * t, y + 1.15, az + c.tz * t], 0.2, 0.19, [0.66, 0.65, 0.63]);
      for (const h of [0.18, 0.92]) face(m, e, 0, L, y + h, y + h + 0.09, 0, iron);
      const P = (t, h) => [ax + c.tx * t, y + h, az + c.tz * t];
      for (let t = 0.1; t + 0.4 < L; t += 0.38) {
        limb(m, P(t, 0.22), P(t + 0.4, 0.92), 0.022, 0.022, iron, 3);
        limb(m, P(t + 0.4, 0.22), P(t, 0.92), 0.022, 0.022, iron, 3);
      }
      ledge(m, e, 0, L, y - 0.05, 0.25, 0.18, [0.58, 0.57, 0.54]);
    }
    stats.bridges++;
  }
  // 川沿いの建物
  for (const { b, edges } of plan.buildings) {
    const ring = b.outer[0];
    let area = 0, n = 0;
    ring.forEach(([x, z], i) => { const [u, v] = ring[(i + 1) % ring.length]; area += x * v - u * z; });
    for (const ch of String(baseId(b.id))) n = (n * 31 + ch.charCodeAt(0)) % 9973;
    const h = estimateHeight(b, Math.abs(area / 2)).h, gs = ring.map(([x, z]) => world.tri(x, z));
    const base = Math.min(...gs), top = Math.max(...gs) + h, st = WALLS[h <= 11 ? (n % 3 === 1 ? 1 : 0) : 1 + n % 2];
    for (const e of edges) {
      face(m, e, 0, e.len, base, top, 0.07, st.skin);
      for (let y = base; y + 2.4 < top; y += 3.0) {
        const bays = Math.max(1, Math.floor(e.len / 2.4)), bw = e.len / bays;
        for (let i = 0; i < bays; i++) {
          if (rnd(n + i * 3 + y) < 0.2) continue;
          const a = i * bw + 0.25, z = (i + 1) * bw - 0.25;
          face(m, e, a, z, y + 0.7, y + 2.2, 0.09, st.win);
          for (let s = a; s <= z + 0.01; s += (z - a) / 4) face(m, e, s - 0.03, s + 0.03, y + 0.7, y + 2.2, 0.11, st.trim);
        }
        if (y > base) ledge(m, e, 0, e.len, y - 0.05, h <= 11 ? 0.45 : 0.2, 0.1, st.eave);
      }
      face(m, e, 0, e.len, top - 0.25, top + 0.15, 0.12, st.eave);
    }
    stats.buildings++;
  }
  return { kinds: { takase: m, takaseLeaf: leafM }, stats };
}
