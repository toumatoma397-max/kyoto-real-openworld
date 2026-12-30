// 亀岡駅のロータリーと駐輪場。根拠と推定は docs/PLAZA_REFERENCES.md
// 駅舎と同じ座標系(u=東, v=南)。見た目と衝突は同じ矩形・多角形から作る
export const PLAZA_SKIP = ['way/249203882', 'way/881035684']; // 汎用建物を置き換える
const O = [0, -36.4], D = [0.958, 0.287];
const P = (u, v) => [O[0] + D[0] * u - D[1] * v, O[1] + D[1] * u + D[0] * v];
const rect = (u0, u1, v0, v1) => [P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)];
const oval = (u, v, a, b, n = 16) => Array.from({ length: n }, (_, i) => P(u + a * Math.cos(i * 2 * Math.PI / n), v + b * Math.sin(i * 2 * Math.PI / n)));

const GARAGE = rect(69.4, 98, -4.5, 21) /* 西側の歩道(way/881270895)を避ける */; // OSM way/249203882「亀岡駅前自転車駐車場」の外形(矩形化)
const NORTH = { // 北口の屋外平置き（位置はOSM way/881035684と写真からの推定）
  rack: rect(61, 93, -47.35, -46.1), fence: rect(60, 94, -43.7, -43.5), machine: rect(59.2, 60, -46.8, -46),
};
const ISLES = [[15, -85, 5, 4], [28, -82, 4, 3], [8, -93, 2.5, 2.5]]; // 北口ロータリーの植栽島 [u, v, 半径u, 半径v]
export const plazaSolids = () => [
  ['garage', GARAGE], ['nrack', NORTH.rack], ['nfence', NORTH.fence], ['nmachine', NORTH.machine],
  ...ISLES.map(([u, v, a, b], i) => [`isle${i}`, oval(u, v, a, b)]),
].map(([id, ring]) => ({ id: `station/${id}`, ring }));

// OSMの一方通行ループから取った矢印の位置と向き [x, z, dx, dz]
const ARROWS = [[37.7,-134.7,0.32,0.95],[49.9,-125.3,0.88,0.47],[62.8,-116.3,0.63,0.77],[61.8,-101,-0.29,0.96],[51.1,-92.9,-0.94,-0.33],[36,-98.2,-0.94,-0.33],
  [45.4,3.8,0.24,-0.97],[40.1,-7.5,-0.96,-0.27],[24.7,-12,-0.92,-0.4],[31.1,-20.1,0.95,0.32],[46.3,-15,0.95,0.32],[52.1,-2.9,-0.18,0.98]];

export function buildPlaza(world, slab, low) {
  const high = (r) => Math.max(...r.map(([x, z]) => world.tri(x, z)));
  const box = (m, u0, u1, v0, v1, y0, y1) => slab(m, rect(u0, u1, v0, v1), y0, y1);

  // --- 駅前自転車駐車場（地上2階部分。外観は写真未確認の仮の形。地下は作らない） ---
  const g = high(GARAGE), base = low(GARAGE) - 0.3;
  box('stone', 69.4, 98, -4.5, 21, base, g + 0.05);
  for (const y of [3.1, 6.2]) box('stone', 69.4, 98, -4.5, 21, g + y - 0.25, g + y);
  for (let u = 69.55; u <= 97.9; u += 5.65) for (const v of [-4.5, 20.7]) box('white', u - 0.15, u + 0.15, v, v + 0.3, g, g + 6.2);
  for (let v = 0.6; v < 20; v += 5.1) for (const u of [69.4, 97.7]) box('white', u, u + 0.3, v, v + 0.3, g, g + 6.2);
  for (const y of [0, 3.1, 6.2]) { // 腰壁
    const h = g + y;
    box('pale', 69.4, 98, -4.5, -4.35, h, h + 1.1); box('pale', 69.4, 98, 20.85, 21, h, h + 1.1);
    box('pale', 97.85, 98, -4.35, 20.85, h, h + 1.1);
    if (y) box('pale', 69.4, 69.55, -4.35, 20.85, h, h + 1.1);
    else { box('pale', 69.4, 69.55, -4.35, 6, h, h + 1.1); box('pale', 69.4, 69.55, 11, 20.85, h, h + 1.1); }
  }
  box('dark', 69.42, 69.5, 6, 11, g, g + 2.5); // 入口は閉じた表現（中には入れない）
  box('white', 69.3, 69.6, 5.8, 11.2, g + 2.5, g + 2.75);
  for (const floor of [0, 3.1]) for (const u of [73, 80, 87, 94]) // 2段式ラック
    for (let v = -2.5; v < 19; v += 1.15) for (const y of [0.35, 1.5]) box('dark', u - 0.8, u + 0.8, v, v + 0.12, g + floor + y, g + floor + y + 0.12);

  // --- 北口自転車駐車場（屋外平置き） ---
  const ng = high(NORTH.rack);
  for (let u = 61.2; u < 93; u += 4.5) box('stone', u - 0.08, u + 0.08, -46.8, -46.64, world.tri(...P(u, -46.7)) - 0.1, ng + 2.5);
  slab('white', rect(60, 94, -49, -44.6), [ng + 2.45, ng + 2.45, ng + 2.75, ng + 2.75], [ng + 2.55, ng + 2.55, ng + 2.85, ng + 2.85]);
  for (let u = 61; u < 92.9; u += 0.8) {
    const y = world.tri(...P(u, -46.7));
    box('dark', u, u + 0.07, -47.35, -46.1, y, y + 0.14);
    box('dark', u, u + 0.8, -46.75, -46.68, y + 0.3, y + 0.37);
    box('dark', u, u + 0.07, -46.75, -46.68, y, y + 0.37);
  }
  for (let u = 60; u < 94; u += 2) {
    const y = world.tri(...P(u, -43.6));
    box('dark', u, u + 0.08, -43.65, -43.55, y - 0.1, y + 1.2);
    for (const h of [0.5, 1.1]) box('dark', u, u + 2, -43.62, -43.58, y + h, y + h + 0.06);
  }
  slab('stone', NORTH.machine, low(NORTH.machine) - 0.1, ng + 1.5);
  box('dark', 59.15, 59.2, -46.65, -46.15, ng + 0.8, ng + 1.3);

  // 北口広場から駐輪場までの舗装（道路面より下）
  for (let u = 40; u < 58; u += 1) for (let v = -62; v < -49; v += 1) {
    const [ccx, ccz] = P(u + 0.5, v + 0.5);
    const onRoad = world.roadAt(ccx, ccz, world.tri(ccx, ccz) + 1);
    if (onRoad && onRoad.surface === 'road' && onRoad.hw >= 1.75) continue; // 車道の上に舗装を被せない
    const r = rect(u, u + 1, v, v + 1);
    slab(u % 4 === 0 || v % 4 === 0 ? 'pale' : 'brick', r, r.map(([x, z]) => world.tri(x, z) - 0.02), r.map(([x, z]) => world.tri(x, z) + 0.03));
  }

  // --- 北口ロータリーの植栽島（縁石・土の盛り・葉を落とした木） ---
  ISLES.forEach(([u, v, a, b]) => {
    const r = oval(u, v, a, b), y = high(r);
    slab('pale', r, low(r) - 0.3, y + 0.22);
    slab('soil', oval(u, v, a - 0.3, b - 0.3), y + 0.22, y + 0.34);
    slab('soil', oval(u, v, a * 0.45, b * 0.45, 8), y + 0.34, y + 0.62);
    slab('rust', oval(u, v, 0.14, 0.14, 6), y + 0.6, y + 2.8);
    for (const [du, dv, h] of [[1, 0.2, 2], [-0.8, -0.4, 2.3], [0.2, -0.9, 2.6], [-0.3, 0.8, 1.8]])
      slab('rust', oval(u, v, 0.06, 0.06, 4), y + h, y + h + 1.2, oval(u + du, v + dv, 0.02, 0.02, 4));
  });
  for (const [u, v] of [[31.2, 11], [33.3, 12.3], [34.2, 10.6], [32, 12.9]]) // 南口の島の低木
    slab('leaf', oval(u, v, 0.55, 0.55, 8), world.tri(...P(u, v)) + 0.4, world.tri(...P(u, v)) + 1, oval(u, v, 0.3, 0.3, 8));
  const sy = world.tri(...P(32.7, 11.5)); // 乗り場の標識（文字・ロゴなし）
  box('white', 32.66, 32.74, 11.46, 11.54, sy + 0.4, sy + 2.6);
  box('sign', 32.3, 33.1, 11.47, 11.53, sy + 2.1, sy + 2.7);

  // --- ロータリーの車道の外側線と進行方向の矢印（衝突なし） ---
  const paint = (pts) => {
    const y = pts.map(([x, z]) => world.heightAt(x, z) + 0.012);
    slab('white', pts, y.map((h) => h - 0.008), y);
  };
  for (const l of world.lines) {
    if (l.kind !== 'road' || !ARROWS.some(([x, z]) => l.p.some((p) => Math.hypot(p[0] - x, p[1] - z) < 1.5))) continue;
    for (let k = 1; k < l.p.length; k++) {
      const [ax, az] = l.p[k - 1], [bx, bz] = l.p[k], len = Math.hypot(bx - ax, bz - az);
      if (!len) continue;
      for (const s of [-1, 1]) {
        const o = s * (l.w / 2 - 0.2), nx = -(bz - az) / len, nz = (bx - ax) / len;
        paint([[ax + nx * (o - 0.06), az + nz * (o - 0.06)], [bx + nx * (o - 0.06), bz + nz * (o - 0.06)], [bx + nx * (o + 0.06), bz + nz * (o + 0.06)], [ax + nx * (o + 0.06), az + nz * (o + 0.06)]]);
      }
    }
  }
  for (const [x, z, dx, dz] of ARROWS) {
    const q = (f, s) => [x + dx * f - dz * s, z + dz * f + dx * s];
    paint([q(-1.2, -0.12), q(0.4, -0.12), q(0.4, 0.12), q(-1.2, 0.12)]);
    paint([q(0.4, -0.45), q(1.3, 0), q(0.4, 0.45)]);
  }
}
