// 左京区の4か所: 鴨川デルタ / 哲学の道 / 岡崎の疏水 / 鞍馬・大原の山道
// 実データ: 水路と道路の線形、建物footprint（大鳥居は landmarks.js の既存実装）。
// 推定: 飛び石の位置と形、護岸、並木、杉の配置。現地写真との照合は未実施。
// 桜は高瀬川と同じreal葉カード（kinds.sakyoLeaf、leafCardMaterialで描く）。
// 春=桜色/夏=緑/秋=紅葉はアトラス季節切替、冬は枝のみ。杉はcollidersで当たり判定あり。
import { mesh, face, ledge } from './kawaramachi.js?v=takase1';
import { limb, tree, SAKURA_CARDS_PER_TREE } from './takase.js?v=catalog1';

const baseId = (id) => String(id).split('#')[0];
const rnd = (n) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };

export const CANALS = [
  { name: 'tetsugaku', ids: ['way/399473475'], z: [-900, 250], gap: 10, willow: 0 },
  { name: 'okazaki', ids: ['way/433050330', 'way/83327644', 'way/83328817'], z: [0, 700], gap: 13, willow: 0.4 },
];
// 飛び石: 賀茂大橋のすぐ北。z は推定
export const DELTA = { ids: ['way/83331233', 'way/83328138'], z: -1400 };
export const MOUNTAINS = [{ name: 'kurama', x: 17198, z: -10813 }, { name: 'ohara', x: 22941, z: -11467 }];

function segments(world, ids) {
  const out = [];
  for (const l of world.lines) {
    if (!ids.includes(baseId(l.id)) || l.tunnel) continue;
    for (let k = 1; k < l.p.length; k++) {
      const [ax, az] = l.p[k - 1], [bx, bz] = l.p[k], len = Math.hypot(bx - ax, bz - az);
      if (len > 0.05) out.push({ ax, az, bx, bz, len, tx: (bx - ax) / len, tz: (bz - az) / len, hw: l.w / 2 });
    }
  }
  return out;
}
// 道路面・建物の上には置かない
function blocker(world) {
  const roads = [], cell = new Map(), CELL = 20;
  const put = (k, v) => { if (!cell.has(k)) cell.set(k, []); cell.get(k).push(v); };
  const reg = (x0, z0, x1, z1, v) => {
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) put(`${i},${j}`, v);
  };
  for (const l of world.lines) {
    if (l.kind !== 'road') continue;
    for (let k = 1; k < l.p.length; k++) {
      const [ax, az] = l.p[k - 1], [bx, bz] = l.p[k], r = l.w / 2 + 0.3;
      reg(Math.min(ax, bx) - r, Math.min(az, bz) - r, Math.max(ax, bx) + r, Math.max(az, bz) + r, { ax, az, bx, bz, r });
      roads.push({ ax, az, bx, bz, w: l.w });
    }
  }
  for (const b of world.buildings) reg(b.minX - 1, b.minZ - 1, b.maxX + 1, b.maxZ + 1, { b });
  const hit = (x, z, pad = 0) => (cell.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) || []).some((o) => {
    if (o.b) return x > o.b.minX - pad && x < o.b.maxX + pad && z > o.b.minZ - pad && z < o.b.maxZ + pad;
    const dx = o.bx - o.ax, dz = o.bz - o.az, u = Math.max(0, Math.min(1, ((x - o.ax) * dx + (z - o.az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(o.ax + dx * u - x, o.az + dz * u - z) < o.r + pad;
  });
  return { hit, roads };
}

export function buildSakyo(world, season = 'winter') {
  const m = mesh(), leafM = mesh(), colliders = [];
  const stats = { canalTrees: 0, sakuraTrees: 0, willowTrees: 0, sakuraCards: 0, wallPieces: 0, steppingStones: 0, cedars: 0 };
  let block = null;
  const blocked = (x, z, pad) => (block ||= blocker(world)).hit(x, z, pad);
  let seed = 1;
  for (const c of CANALS) {
    let run = 0, next = 4;
    for (const s of segments(world, c.ids)) {
      for (let d = 0; d < s.len; d += 1.6, seed++) {
        const l = Math.min(1.6, s.len - d), x = s.ax + s.tx * d, z = s.az + s.tz * d;
        run += l;
        if (z < c.z[0] || z > c.z[1]) continue;
        for (const side of [-1, 1]) {
          const nx = -s.tz * side, nz = s.tx * side, wx = x + nx * s.hw, wz = z + nz * s.hw;
          if (blocked(wx, wz, 0)) continue;
          const y = world.tri(wx, wz), g = 0.38 + rnd(seed * 3 + side) * 0.22;
          const e = { ax: wx, az: wz, tx: s.tx, tz: s.tz, nx: -nx, nz: -nz };
          face(m, e, 0.03, l - 0.03, y, y + 0.5, 0, [g, g * 0.96, g * 0.9]);
          ledge(m, e, 0, l, y + 0.5, -0.3, 0.08, [0.56, 0.54, 0.50]);
          stats.wallPieces++;
        }
        if (run >= next) {
          next = run + c.gap * (0.8 + rnd(seed) * 0.4);
          const side = rnd(seed + 9) < 0.5 ? -1 : 1, nx = -s.tz * side, nz = s.tx * side;
          const tx = x + nx * (s.hw + 0.45), tz = z + nz * (s.hw + 0.45);
          if (!blocked(tx, tz, -0.8)) {
            const willow = rnd(seed + 5) < c.willow;
            tree(m, leafM, tx, world.tri(tx, tz), tz, [-nx, -nz], seed, season, willow);
            stats.canalTrees++;
            if (willow) stats.willowTrees++;
            else { stats.sakuraTrees++; if (season !== 'winter') stats.sakuraCards += SAKURA_CARDS_PER_TREE; }
          }
        }
      }
    }
  }
  // 飛び石（亀形と角石を交互に）
  for (const id of DELTA.ids) {
    const s = segments(world, [id]).find((q) => (DELTA.z - q.az) * (DELTA.z - q.bz) <= 0);
    if (!s) continue;
    const cx = s.ax + (s.bx - s.ax) * (DELTA.z - s.az) / (s.bz - s.az), nx = -s.tz, nz = s.tx;
    for (let o = -s.hw + 0.6, i = 0; o <= s.hw - 0.5; o += 1.15, i++) {
      const x = cx + nx * o, z = DELTA.z + nz * o, y = world.tri(x, z), stone = [0.62, 0.60, 0.55];
      if (i % 3 === 1) { // 亀: 甲羅と頭
        limb(m, [x, y, z], [x, y + 0.34, z], 0.55, 0.36, stone, 8);
        limb(m, [x, y + 0.34, z], [x, y + 0.40, z], 0.36, 0.02, stone, 8);
        limb(m, [x + s.tx * 0.45, y + 0.2, z + s.tz * 0.45], [x + s.tx * 0.9, y + 0.24, z + s.tz * 0.9], 0.17, 0.1, stone, 6);
      } else {
        limb(m, [x, y, z], [x, y + 0.34, z], 0.48, 0.46, stone, 4);
        limb(m, [x, y + 0.34, z], [x, y + 0.35, z], 0.46, 0.01, stone, 4);
      }
      stats.steppingStones++;
    }
  }
  // 山道の杉
  for (const area of MOUNTAINS) {
    const half = world.center ? 1 : 0;
    if (!half || Math.hypot(world.center.cx * 500 - area.x, world.center.cz * 500 - area.z) > 2000) continue;
    block ||= blocker(world);
    // 中心に近い道から順に植える（本数の上限があるため）
    const nearest = (r) => Math.hypot((r.ax + r.bx) / 2 - area.x, (r.az + r.bz) / 2 - area.z);
    let areaCedars = 0;
    for (const r of [...block.roads].sort((a, b) => nearest(a) - nearest(b))) {
      const len = Math.hypot(r.bx - r.ax, r.bz - r.az);
      for (let d = 0; d < len && areaCedars < 900; d += 11) {
        for (const side of [-1, 1]) {
          seed++;
          if (rnd(seed) < 0.35) continue;
          const off = (r.w / 2 + 3.5 + rnd(seed + 1) * 4) * side;
          const x = r.ax + (r.bx - r.ax) * d / len - (r.bz - r.az) / len * off;
          const z = r.az + (r.bz - r.az) * d / len + (r.bx - r.ax) / len * off;
          if (Math.hypot(x - area.x, z - area.z) > 700 || blocked(x, z, 2)) continue;
          const y = world.tri(x, z), h = 9 + rnd(seed + 2) * 7, g = [0.12 + rnd(seed + 3) * 0.06, 0.26 + rnd(seed + 4) * 0.1, 0.14];
          limb(m, [x, y, z], [x, y + h * 0.35, z], 0.28, 0.2, [0.30, 0.20, 0.14], 4);
          limb(m, [x, y + h * 0.25, z], [x, y + h * 0.7, z], h * 0.17, 0.05, g, 6);
          limb(m, [x, y + h * 0.55, z], [x, y + h, z], h * 0.12, 0.02, g, 6);
          stats.cedars++; areaCedars++;
          colliders.push({ x, z, r: 0.35, id: `cedar-${area.name}` });
        }
      }
    }
  }
  return { kinds: { sakyo: m, sakyoLeaf: leafM }, stats, colliders };
}
