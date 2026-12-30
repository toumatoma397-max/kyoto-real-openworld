// 亀岡駅（依頼者提供の写真10枚を参照した造形。寸法と位置は推定）。見た目と衝突は同じ座標から作る
import earcut from '../vendor/earcut.mjs';
import { PLAZA_SKIP, plazaSolids, buildPlaza } from './plaza.js?v=stage10';
// 置き換えるOSM建物: 1階の帯状footprintと、橋上階(layer=1)
export const STATION_SKIP = new Set([...PLAZA_SKIP, 'way/881270866', 'way/249203885']);
const UPPER = [[27,-73],[33,-71],[33,-70],[31,-63],[29,-57],[26,-47],[34,-44],[32,-38],[31,-34],[-11,-47],[-10,-51],[-8,-58],[-6,-67],[-4,-74],[24,-65],[26,-72]];
// 座標系: u=南から見て右(東)、v=南
const O = [0, -36.4], D = [0.958, 0.287];
const P = (u, v) => [O[0] + D[0] * u - D[1] * v, O[1] + D[1] * u + D[0] * v];
const rect = (u0, u1, v0, v1) => [P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)];
const xrect = (x, z, w, d) => [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]];
const ngon = ([x, z], r, n = 8) => Array.from({ length: n }, (_, i) => [x + r * Math.cos(i * 2 * Math.PI / n), z + r * Math.sin(i * 2 * Math.PI / n)]);
export const HORSE = [-17, -23], BELL = [10, -21];
export const STATION_COLORS = { // r, g, b, metalness, gloss
  brown: [0.45, 0.27, 0.19, 0, 0.25], glass: [0.2, 0.3, 0.36, 0.7, 0.94], white: [0.86, 0.87, 0.88, 0.1, 0.5],
  stone: [0.56, 0.58, 0.61, 0.35, 0.5], dark: [0.09, 0.1, 0.11, 0.3, 0.5], bronze: [0.36, 0.24, 0.12, 0.75, 0.6],
  rust: [0.16, 0.11, 0.09, 0.35, 0.3], brass: [0.62, 0.52, 0.3, 0.85, 0.65], green: [0.24, 0.52, 0.45, 0.3, 0.75], tactile: [0.86, 0.68, 0.14, 0, 0.2],
  soil: [0.4, 0.3, 0.17, 0, 0.1], sign: [0.08, 0.24, 0.58, 0, 0.4], brick: [0.48, 0.25, 0.19, 0, 0.15], pale: [0.76, 0.73, 0.68, 0, 0.2], leaf: [0.2, 0.34, 0.16, 0, 0.1],
  wood: [0.4, 0.22, 0.12, 0, 0.25], membrane: [0.9, 0.86, 0.74, 0, 0.3],
};
const RING = Array.from({ length: 12 }, (_, i) => {
  const a = i * Math.PI / 6, u = 2.3 * Math.cos(a), v = 1.8 * Math.sin(a);
  return [BELL[0] + D[0] * u - D[1] * v, BELL[1] + D[1] * u + D[0] * v];
});
// 曲線はCatmull-Romで補間（2階床からの高さ）
const curve = (pts) => (u) => {
  let i = 0;
  while (i < pts.length - 2 && u > pts[i + 1][0]) i++;
  const p1 = pts[i], p2 = pts[i + 1], p0 = pts[i - 1] || p1, p3 = pts[i + 2] || p2;
  const t = Math.min(1, Math.max(0, (u - p1[0]) / (p2[0] - p1[0])));
  return 0.5 * (2 * p1[1] + (p2[1] - p0[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t * t + (3 * p1[1] - p0[1] - 3 * p2[1] + p3[1]) * t ** 3);
};
const glassTop = curve([[-13, 3.0], [-6, 2.9], [2, 3.0], [10, 3.8], [16, 5.1], [20, 6.9], [24, 9.4]]);
const roofTop = curve([[-13, 4.7], [-6, 4.3], [2, 4.4], [10, 5.2], [16, 6.5], [20, 8.3], [24, 10.8]]); // 南面: 東端(南東の舳先)が反り上がる
// 北面は南と別形: 展望デッキ(u14〜21)付近が峰で、東西両翼へ下がる(写真10枚の北口・北面外観。寸法は推定)
const glassTopN = curve([[-13, 2.2], [-4, 2.5], [6, 2.9], [14, 3.6], [20, 3.4], [24, 2.4]]);
const roofTopN = curve([[-13, 3.4], [-4, 3.7], [6, 4.2], [14, 5.0], [20, 4.8], [24, 3.6]]);
// 南の形から北の形へ奥行き方向に滑らかにねじる(側面で舳先が北へ下がる曲面になる)
const prof = (south, north, u, v) => {
  const t = Math.min(1, Math.max(0, -v / 16)), k = t * t * (3 - 2 * t);
  return south(u) * (1 - k) + north(u) * k;
};
const U0 = -13, U1 = 24, NORTH = -36;
// 屋根付き階段: [下端, 上端, 幅, 下端の高さ比, 上端の高さ比]
const STAIRS = {
  southWest: [[-34.2, -2.8], [-12, -2.8], 4, 0, 1],
  southEast: [[38.6, -2.1], [23, -2.1], 2.6, 0, 1],
  northWest: [[-6.1, -46], [14, -46], 2.6, 0, 1],
  northEastA: [[29, -58], [29, -46.4], 2.6, 0, 0.55],
  northEastB: [[30.3, -45], [21, -45], 2.6, 0.55, 1],
};
const stairRect = ([a, b, w]) => {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [-(b[1] - a[1]) / len * w / 2, (b[0] - a[0]) / len * w / 2];
  return [P(a[0] - n[0], a[1] - n[1]), P(b[0] - n[0], b[1] - n[1]), P(b[0] + n[0], b[1] + n[1]), P(a[0] + n[0], a[1] + n[1])];
};
const PIERS = [14.6, 20.4].map((u) => rect(u - 0.5, u + 0.5, -49, -48));
const POSTS = [-11, -6, -2.8, 2.8, 6, 11, 16, 21, 26, 31, 35.5].map((u) => rect(u - 0.1, u + 0.1, u > 23 ? 0.3 : 1.6, u > 23 ? 0.5 : 1.8)); // 東側は歩道を避けて壁寄り
const COLUMNS = [...[-11, -3, 6, 14].flatMap((u) => [[u, -12], [u, -32]]), [27.5, -12]].map(([u, v]) => ngon(P(u, v), 0.35));
// 北口ロータリーの膜屋根（木柱）: [始点, 終点]。出入口の前(u14〜23)は空ける
const SHELTERS = [[[0, -66], [12, -66]], [[25, -66], [37, -66]], [[-9, -74], [-9, -102]], [[47, -72], [47, -92]], [[23, -53], [23, -59]]];
const WOOD = SHELTERS.flatMap(([a, b]) => {
  const n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4);
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return Array.from({ length: n + 1 }, (_, i) => [-0.28, 0.28].map((o) => ngon(P(a[0] + (b[0] - a[0]) * (i / n + o / len), a[1] + (b[1] - a[1]) * (i / n + o / len)), 0.17, 4))).flat();
});
const ISLAND = ngon([28, -16], 2.4, 16);
// 北口地上階の両翼(中央の通り抜け u14〜21 は空ける)。前面は横縞壁+ガラス帯
const NORTH_WINGS = [rect(-6, 13, -44, -36), rect(22, 28, -43, -36)];
const NORTH_POSTS = [-5, 0, 5, 10, 12.5, 23, 26.5].map((u) => rect(u - 0.14, u + 0.14, -51.75, -51.45));
const ENTRY = [14.6, 20.4].map((u) => rect(u - 0.22, u + 0.22, -51.7, -51.26));
const CLOCK = rect(-8.15, -7.85, 13.85, 14.15); // 南口広場の時計塔(写真)
const GARDEN = rect(2, 12, -58, -53); // 北口の竹の植栽帯(写真)
// 駅名（文字のみ）。南面と北面の西寄り。a→bが読む向き
export const SIGNS = [
  { a: P(-11.8, 0.3), b: P(-7.3, 0.3), y0: 3.05, y1: 4.05 },
  { a: P(-5.5, NORTH - 0.3), b: P(-11.5, NORTH - 0.3), y0: 2.3, y1: 3.3 }, // 北面の帯は南より低い
].map((s) => ({ ...s, base: rect(-12, 23, -7, 0) }));
export function stationSolids() {
  const s = (id, ring) => ({ id: `station/${id}`, ring });
  return [
    s('hall', rect(-12, 23, -7, 0)),
    ...Object.entries(STAIRS).map(([k, v]) => s(k, stairRect(v))),
    ...[...PIERS, ...POSTS, ...COLUMNS, ...WOOD].map((r, i) => s(`post${i}`, r)),
    ...NORTH_WINGS.map((r, i) => s(`northWing${i}`, r)),
    ...NORTH_POSTS.map((r, i) => s(`northPost${i}`, r)),
    ...ENTRY.map((r, i) => s(`entry${i}`, r)),
    s('northSteps', rect(-7.35, -6.1, -47.3, -44.7)), // 開いた階段下端の段
    s('clock', CLOCK), s('garden', GARDEN),
    s('horse', xrect(...HORSE, 2.6, 1.4)), s('bell', RING), s('island', ISLAND),
    ...plazaSolids(),
  ];
}
const area = (r) => r.reduce((a, [x, z], i) => { const [u, v] = r[(i + 1) % r.length]; return a + x * v - u * z; }, 0) / 2;

export function buildStation(world) {
  const M = {};
  for (const k of Object.keys(STATION_COLORS)) M[k] = { positions: [], normals: [], uvs: [], indices: [] };
  const face = (m, pts, tris) => {
    const [a, b, c] = [0, 1, 2].map((i) => pts[tris[i]]);
    const e = b.map((v, i) => v - a[i]), f = c.map((v, i) => v - a[i]);
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    const l = Math.hypot(...n) || 1, q = m.positions.length / 3;
    for (const p of pts) { m.positions.push(...p); m.normals.push(...n.map((v) => v / l)); m.uvs.push((p[0] + p[2]) / 4, p[1] / 4); }
    m.indices.push(...tris.map((i) => q + i));
  };
  // 下面ring(y0)と上面ring(y1)を結ぶ立体
  const loft = (m, bottom, y0, y1, top = bottom) => {
    let b = bottom, t = top;
    let h = Array.isArray(y1) ? y1 : b.map(() => y1);
    let l = Array.isArray(y0) ? y0 : b.map(() => y0);
    if (area(b) < 0) { b = [...b].reverse(); t = [...t].reverse(); h = [...h].reverse(); l = [...l].reverse(); }
    b.forEach((p, i) => {
      const j = (i + 1) % b.length;
      face(m, [[p[0], l[i], p[1]], [b[j][0], l[j], b[j][1]], [t[i][0], h[i], t[i][1]], [t[j][0], h[j], t[j][1]]], [0, 2, 1, 1, 2, 3]);
    });
    for (const [r, y, up] of [[t, h, true], [b, l, false]]) {
      const tri = earcut(r.flat()), out = [];
      for (let i = 0; i < tri.length; i += 3) {
        const [p, q, s] = [tri[i], tri[i + 1], tri[i + 2]];
        const ccw = (r[q][1] - r[p][1]) * (r[s][0] - r[p][0]) - (r[q][0] - r[p][0]) * (r[s][1] - r[p][1]) >= 0;
        out.push(p, ccw === up ? q : s, ccw === up ? s : q);
      }
      face(m, r.map(([x, z], i) => [x, Array.isArray(y) ? y[i] : y, z]), out);
    }
  };
  const low = (r) => Math.min(...r.map(([x, z]) => world.tri(x, z)));
  const hall = rect(-12, 23, -7, 0), g = Math.max(...hall.map(([x, z]) => world.tri(x, z))), deck = g + 4.8;
  const slab = (m, r, a, b) => loft(M[m], r, a, b);
  const post = (m, u, v, w, a, b) => loft(M[m], rect(u - w / 2, u + w / 2, v - w / 2, v + w / 2), a, b);
  // 南の1階: 茶色タイル壁、格子窓、ガラス扉
  slab('brown', hall, low(hall) - 0.3, deck);
  for (const u of [-10, -7, 8, 12, 17]) {
    slab('stone', rect(u, u + 2.4, 0, 0.05), g + 1.7, g + 2.6);
    for (let k = 0.2; k < 2.4; k += 0.3) slab('white', rect(u + k, u + k + 0.06, 0, 0.09), g + 1.7, g + 2.6);
  }
  slab('glass', rect(-2.2, 2.2, 0, 0.06), g - 0.2, g + 2.7);
  for (const u of [-2.2, -0.75, 0, 0.75, 2.2]) slab('white', rect(u - 0.05, u + 0.05, 0, 0.1), g - 0.2, g + 2.8);
  // 南の庇: 白い丸柱と波形のアーチ屋根
  for (const r of POSTS) slab('white', r, low(r) - 0.2, g + 3.25);
  for (let u = -12; u < 35.9; u += 1) {
    const h = 0.3, peak = Math.max(0, 1 - Math.abs(u + 0.5) / 4) * 0.95;
    for (let v = 0; v < 2.3; v += 0.575) {
      const y = (w) => g + 3.2 + peak + h * Math.sin(Math.PI * (w + 0.3) / 2.9), t = [y(v), y(v), y(v + 0.575), y(v + 0.575)];
      slab('green', rect(u, u + 0.96, v, v + 0.575), t.map((n) => n - 0.08), t);
    }
  }
  // 自由通路（のどかめロード）と上階: 床、四面の壁、一続きの屋根
  slab('stone', UPPER, deck - 0.6, deck);
  const du = 1;
  for (let u = U0; u < U1 - 0.01; u += du) {
    const u1 = Math.min(U1, u + du);
    const q = (h, add = 0) => [deck + h[0] + add, deck + h[1] + add, deck + h[1] + add, deck + h[0] + add];
    for (const [v, out, gt, rt] of [[0, 1, [glassTop(u), glassTop(u1)], [roofTop(u), roofTop(u1)]],
      [NORTH, -1, [glassTopN(u), glassTopN(u1)], [roofTopN(u), roofTopN(u1)]]]) {
      const r = (d0, d1) => rect(u, u1, Math.min(v + out * d0, v + out * d1), Math.max(v + out * d0, v + out * d1));
      slab('glass', r(-0.2, 0), deck, q(gt));
      slab(out > 0 ? 'white' : 'stone', r(-0.2, 0.08), q(gt), q(rt));
      if (out > 0) for (const y of [2.1, 3.3, 4.5, 5.7, 6.9]) if (y < Math.min(...gt)) slab('white', r(0, 0.09), deck + y, deck + y + 0.08);
      slab('white', rect(u - 0.04, u + 0.04, v - 0.08, v + 0.08), deck, deck + gt[0]);
      slab('white', r(0, 0.09), deck + 0.9, deck + 1);
      if (out < 0) slab('white', r(0, 0.09), deck + 1.55, deck + 1.65); // 北面ガラスの横桟
      slab('white', r(0, 0.09), deck - 0.6, deck - 0.35);
      slab('white', out > 0 ? rect(u, u1, 0, 0.25) : rect(u, u1, NORTH - 0.7, NORTH), q(rt, -0.12), q(rt, 0.12));
    }
    // 屋根面は奥行き6分割で南→北へねじる(平らな一枚板にしない)
    for (let v = NORTH; v < -0.1; v += 4) {
      const h = [prof(roofTop, roofTopN, u, v), prof(roofTop, roofTopN, u1, v),
        prof(roofTop, roofTopN, u1, v + 4), prof(roofTop, roofTopN, u, v + 4)].map((n) => deck + n);
      slab('stone', rect(u, u1, v, v + 4), h.map((n) => n - 0.3), h);
    }
  }
  for (const u of [U0, U1]) for (let v = NORTH; v < -0.1; v += 3) {
    const r = rect(u - 0.1, u + 0.1, v, v + 3);
    const gh = [v, v, v + 3, v + 3].map((w) => deck + prof(glassTop, glassTopN, u, w));
    const rh = [v, v, v + 3, v + 3].map((w) => deck + prof(roofTop, roofTopN, u, w));
    slab('glass', r, deck, gh);
    slab('stone', r, gh, rh);
    post('white', u, v, 0.28, deck - 0.6, rh[0]);
    slab('white', rect(u - 0.14, u + 0.14, v, v + 3), deck + 1.6, deck + 1.68);
  }
  // 東端の反り上がった軒先（刃状の先端）と、その下の平らな屋根のガラス塔
  slab('white', rect(U1, U1 + 1.4, 0, 0.3), [deck + 10.4, deck + 11.9, deck + 11.9, deck + 10.4], [deck + 10.95, deck + 12.15, deck + 12.15, deck + 10.95]);
  slab('glass', rect(20.6, 24.4, -4, 0.55), deck - 0.6, deck + 7.6);
  slab('white', rect(20.4, 24.6, -4.2, 0.75), deck + 7.6, deck + 7.9);
  for (let u = 20.6; u <= 24.41; u += 0.95) slab('white', rect(u - 0.05, u + 0.05, 0.55, 0.65), deck - 0.6, deck + 7.6);
  for (let y = 0; y < 7.5; y += 2.5) slab('white', rect(20.6, 24.4, 0.55, 0.63), deck + y, deck + y + 0.1);
  // 東側の後方にある灰色の上層部（小窓と手すり）
  slab('stone', rect(24, 29, -15, -6), deck - 0.6, deck + 5.2);
  slab('white', rect(23.8, 29.2, -15.2, -5.8), deck + 5.2, deck + 5.45);
  for (const u of [24.7, 26.9]) slab('dark', rect(u, u + 1.5, -6, -5.94), deck + 3.3, deck + 4.4);
  slab('white', rect(24, 29, -5.5, -5.4), deck + 2.1, deck + 2.18);
  for (let u = 24; u <= 29.01; u += 1) post('white', u, -5.45, 0.07, deck + 1.1, deck + 2.1);
  slab('stone', rect(24, 29, -6, -5.4), deck + 0.9, deck + 1.1);
  for (const r of COLUMNS) slab('pale', r, low(r) - 0.3, deck - 0.6);
  // 階段棟: 囲まれた斜め屋根の棟(段は外に出さない)
  for (const [name, [a, b, w, h0, h1]] of Object.entries(STAIRS)) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const Q = (t, s) => P(a[0] + d[0] * len * t - d[1] * s, a[1] + d[1] * len * t + d[0] * s);
    const seg = (t0, t1, s0, s1) => [Q(t0, s0), Q(t1, s0), Q(t1, s1), Q(t0, s1)];
    const base = low(stairRect([a, b, w])) - 0.3, floor = (t) => g + (deck - g) * (h0 + (h1 - h0) * t);
    const n = Math.max(8, Math.round((h1 - h0) * 28)), hw = w / 2;
    // 階段は外に出ていない: 斜め屋根の下に収まった囲まれた棟(側壁は屋根まで、上がガラス帯)
    const roofY = (t) => floor(t) + 2.7 + (name === 'southEast' ? 1.4 * Math.sin(Math.PI * t)
      : name.startsWith('north') ? 0.55 * Math.sin(2 * Math.PI * t) : 0.5 * Math.sin(Math.PI * t));
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n;
      const top = [roofY(t0), roofY(t1), roofY(t1), roofY(t0)];
      const lo = [floor(t0) + 0.95, floor(t1) + 0.95, floor(t1) + 0.95, floor(t0) + 0.95];
      for (const [s0, s1] of [[-hw, -hw + 0.14], [hw - 0.14, hw]]) {
        slab(name === 'southEast' ? 'brown' : 'stone', seg(t0, t1, s0, s1), base, top);
        const f0 = s0 < 0 ? -hw - 0.11 : hw + 0.02;
        for (const y of [g + 0.9, g + 1.9]) if (y < lo[0] - 0.3) slab('white', seg(t0, t1, f0, f0 + 0.09), y, y + 0.1);
        if (i % 3 === 0) slab('white', seg(t0, t0 + 0.14 / len, f0, f0 + 0.09), base, top[0]);
        const g0 = s0 < 0 ? -hw - 0.09 : hw + 0.01, g1 = s0 < 0 ? -hw - 0.01 : hw + 0.09;
        slab('glass', seg(t0, t1, g0, g1), lo, top.map((v) => v - 0.15));
        slab('white', seg(t0, t1, g0, g1), lo.map((v) => v - 0.08), lo);
      }
    }
    // 下端の出入口は開ける（ガラス壁で塞がない）。中は段と手すりが見える
    for (let i = 0; i < n; i++)
      slab('pale', seg(i / n, (i + 1) / n, -hw + 0.14, hw - 0.14), base, floor((i + 1) / n));
    for (const s of [-hw + 0.14, hw - 0.22])
      slab('pale', seg(0, 1, s, s + 0.08),
        [floor(0) + 0.9, floor(1) + 0.9, floor(1) + 0.9, floor(0) + 0.9],
        [floor(0) + 1.0, floor(1) + 1.0, floor(1) + 1.0, floor(0) + 1.0]);
    if (name === 'northWest') { // 北西は写真どおり外にも段と手すりが出ている
      for (let i = 0; i < 7; i++) slab('pale', seg(-0.06 + i * 0.012, -0.048 + i * 0.012, -hw + 0.14, hw - 0.14), base, g + 0.17 * (i + 1));
      for (const s of [-hw + 0.14, hw - 0.22]) slab('pale', seg(-0.06, 0.04, s, s + 0.08), [g + 0.9, g + 2.0, g + 2.0, g + 0.9], [g + 1.0, g + 2.1, g + 2.1, g + 1.0]);
    }
    slab('white', seg(0, 0.03, -hw, hw), floor(0) + 2.45, floor(0) + 2.6);
    // 屋根は南北の階段で下が緩くなる流線形
    const roof = roofY;
    for (let i = 0; i < 16; i++) {
      const t0 = i / 16, t1 = (i + 1) / 16, y = [roof(t0), roof(t1), roof(t1), roof(t0)];
      slab('stone', seg(t0, t1, -hw - 0.3, hw + 0.3), y, y.map((v) => v + 0.18));
      for (let s = -hw; s <= hw; s += 0.65) slab('white', seg(t0, t1, s, s + 0.05), y.map((v) => v + 0.18), y.map((v) => v + 0.23));
      for (const s of [-hw - 0.3, hw + 0.18]) slab('white', seg(t0, t1, s, s + 0.12), y.map((v) => v - 0.04), y.map((v) => v + 0.26));
    }
  }
  // 北口地上階の両翼: 横縞の灰色壁+ガラス帯+低い屋根。中央(u14〜21)は通り抜けのまま
  for (const [u0, u1, vf] of [[-6, 13, -44], [22, 28, -43]]) {
    const wing = rect(u0, u1, vf, -36);
    slab('stone', wing, low(wing) - 0.3, deck - 0.9);
    slab('stone', rect(u0 - 0.3, u1 + 0.3, vf - 0.3, -35.7), deck - 0.9, deck - 0.55);
    slab('glass', rect(u0 + 0.6, u1 - 0.6, vf - 0.08, vf), g + 1.35, g + 2.65);
    for (let y = 0.55; y < deck - g - 0.9; y += 0.55) // 横縞(ルーバー)
      slab('white', rect(u0, u1, vf - 0.1, vf), g + y, g + y + 0.09);
    for (let u = u0 + 0.8; u < u1; u += 1.2) post('dark', u, vf - 0.05, 0.1, g, deck - 0.9);
  }
  // 北口正面の膜屋根キャノピー(塔の両脇。東は階段を避けて短く)
  for (const r of NORTH_POSTS) slab('wood', r, low(r) - 0.2, g + 3.0);
  for (const [u0, u1] of [[-6, 13], [22, 27.5]]) {
    const h = [g + 3.0, g + 3.0, g + 3.55, g + 3.55];
    slab('membrane', rect(u0, u1, -52, -49.2), h.map((n) => n - 0.08), h);
    slab('wood', rect(u0, u1, -52.1, -51.9), g + 2.78, g + 3.02);
  }
  for (const r of ENTRY) slab('white', r, low(r) - 0.2, deck - 0.9);
  slab('stone', rect(13.7, 21.3, -52, -49.2), deck - 0.9, deck - 0.45);
  slab('white', rect(13.6, 21.4, -52.15, -52), deck - 0.95, deck - 0.4);
  // 北口の塔: レンガ柱の間は通り抜け。上が展望デッキ
  for (const r of PIERS) slab('brown', r, low(r) - 0.3, deck - 0.9);
  slab('stone', rect(14, 21, -49.2, -43), deck - 0.9, deck);
  for (let v = -49; v < -43.1; v += 0.3) slab('wood', rect(14.1, 20.9, v, v + 0.27), deck, deck + 0.04);
  // 手すり（ガラスは透過させず、下部の腰板と上部の笠木・支柱で表現）
  const fence = [[[14.1, -49.1], [20.9, -49.1]], [[14.1, -49.1], [14.1, -47.4]], [[20.9, -49.1], [20.9, -46.4]]];
  for (const [p, q] of fence) {
    const r = rect(Math.min(p[0], q[0]) - 0.04, Math.max(p[0], q[0]) + 0.04, Math.min(p[1], q[1]) - 0.04, Math.max(p[1], q[1]) + 0.04);
    slab('white', r, deck + 1.05, deck + 1.13);
    slab('white', r, deck + 0.15, deck + 0.22);
    const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 1.1);
    for (let i = 0; i <= n; i++) post('white', p[0] + (q[0] - p[0]) * i / n, p[1] + (q[1] - p[1]) * i / n, 0.08, deck, deck + 1.1);
  }
  for (const u of [14.5, 20.5]) { // 花かご付き照明
    post('dark', u, -48.7, 0.12, deck, deck + 3.4);
    slab('leaf', ngon(P(u, -48.7), 0.4), deck + 2.2, deck + 2.6);
    slab('white', ngon(P(u, -48.7), 0.45), deck + 3.4, deck + 3.55);
  }
  // デッキ奥のガラス室と扉の庇（上階へ接続）
  const room = rect(14, 21, -43, -36);
  slab('glass', room, deck, deck + 3.8);
  slab('stone', rect(13.8, 21.2, -43.2, -36), deck + 3.8, deck + 4.2);
  for (let u = 14; u <= 21.01; u += 1) slab('white', rect(u - 0.04, u + 0.04, -43.08, -43), deck, deck + 3.8);
  slab('white', rect(16.4, 18.6, -43.8, -43), deck + 2.5, deck + 2.62);
  // 北口の広場（赤茶ブロックと白い目地）と南口の舗装。道路面より下
  const paving = (u0, u1, v0, v1) => {
    for (let u = u0; u < u1; u += 1) for (let v = v0; v < v1; v += 1) {
      const [ccx, ccz] = P(u + 0.5, v + 0.5);
      const onRoad = world.roadAt(ccx, ccz, world.tri(ccx, ccz) + 1);
      if (onRoad && onRoad.surface === 'road' && onRoad.hw >= 1.75) continue; // 車道の上に舗装を被せない
      const p = rect(u, u + 1, v, v + 1).map(([x, z]) => [x, world.tri(x, z) + 0.03, z]);
      face((u - u0) % 4 === 0 || (v - v0) % 4 === 0 ? M.pale : M.brick, p, [0, 2, 1, 0, 3, 2]);
    }
  };
  paving(-12, 23, 0, 19);
  paving(-8, 40, -65, -49);
  for (let v = -65; v < -50; v += 1) { // 黄色の誘導ブロック
    const p = rect(24.3, 24.7, v, v + 1).map(([x, z]) => [x, world.tri(x, z) + 0.05, z]);
    face(M.tactile, p, [0, 2, 1, 0, 3, 2]);
  }
  // 北口ロータリーの膜屋根と木柱
  for (const r of WOOD) slab('wood', r, low(r) - 0.2, low(r) + 3.3);
  for (const [a, b] of SHELTERS) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], n = Math.round(len / 4);
    const Q = (s, w) => P(a[0] + d[0] * s - d[1] * w, a[1] + d[1] * s + d[0] * w);
    for (let i = 0; i < n; i++) {
      const s0 = len * i / n, s1 = len * (i + 1) / n, y0 = world.tri(...Q(s0, 0)) + 3.3, y1 = world.tri(...Q(s1, 0)) + 3.3;
      slab('wood', [Q(s0, -0.12), Q(s1, -0.12), Q(s1, 0.12), Q(s0, 0.12)], [y0 - 0.25, y1 - 0.25, y1 - 0.25, y0 - 0.25], [y0, y1, y1, y0]);
      slab('membrane', [Q(s0, -1.4), Q(s1, -1.4), Q(s1, 1.4), Q(s0, 1.4)], [y0, y1, y1 + 0.6, y0 + 0.6], [y0 + 0.08, y1 + 0.08, y1 + 0.68, y0 + 0.68]);
      const sm = (s0 + s1) / 2, ym = (y0 + y1) / 2;
      slab('wood', [Q(sm, -1.4), Q(sm + 0.12, -1.4), Q(sm + 0.12, 1.4), Q(sm, 1.4)], [ym - 0.12, ym - 0.12, ym + 0.48, ym + 0.48], [ym, ym, ym + 0.6, ym + 0.6]);
      slab('wood', [Q(s0, -1.4), Q(s0 + 0.14, -1.4), Q(s0 + 0.14, 1.4), Q(s0, 1.4)], [y0 - 0.12, y0 - 0.12, y0 + 0.48, y0 + 0.48], [y0, y0, y0 + 0.6, y0 + 0.6]);
    }
  }
  // ロータリー中央島
  const iy = Math.max(...ISLAND.map(([x, z]) => world.tri(x, z)));
  slab('pale', ISLAND, low(ISLAND) - 0.3, iy + 0.25);
  slab('leaf', ngon([28, -16], 2.0, 16), iy + 0.25, iy + 0.5);
  // 南口の時計塔
  slab('dark', CLOCK, low(CLOCK) - 0.2, g + 4.7);
  slab('dark', rect(-8.6, -7.4, 13.88, 14.12), g + 4.65, g + 5.85);
  slab('white', rect(-8.5, -7.5, 13.82, 14.18), g + 4.75, g + 5.75);
  // 北口の竹の植栽帯
  slab('stone', GARDEN, low(GARDEN) - 0.2, g + 0.22);
  slab('leaf', rect(2.3, 11.7, -57.7, -53.3), g + 0.22, g + 0.34);
  for (let u = 3; u <= 11; u += 0.8) for (const v of [-56.6, -54.6])
    post('leaf', u + (v > -55 ? 0.35 : 0), v, 0.09, g + 0.3, g + 2.9 + ((u * 7) % 1));
  // 馬像（独自造形）
  const [hx, hz] = HORSE, hb = world.tri(hx, hz), top = hb + 1.1;
  const hr = (x, w, d = 0.5, z = 0) => xrect(hx + x, hz + z, w, d);
  loft(M.stone, xrect(hx, hz, 2.6, 1.4), hb - 0.3, top);
  for (const x of [-0.6, 0.55]) for (const z of [-0.2, 0.2]) loft(M.bronze, hr(x, 0.16, 0.16, z), top, top + 0.9, hr(x + 0.08, 0.26, 0.2, z));
  loft(M.bronze, hr(0, 1.5, 0.4), top + 0.8, top + 1.05, hr(0, 1.65, 0.65));
  loft(M.bronze, hr(0, 1.65, 0.65), top + 1.05, top + 1.45, hr(0, 1.5, 0.45));
  loft(M.bronze, hr(0.55, 0.55, 0.4), top + 1.3, top + 2.1, hr(1.0, 0.3, 0.24));
  loft(M.bronze, hr(1.2, 0.65, 0.24), top + 1.9, top + 2.2, hr(1.0, 0.35, 0.26));
  loft(M.bronze, hr(-0.85, 0.18, 0.18), top + 0.5, top + 1.35, hr(-0.75, 0.22, 0.22));
  // 鐘のモニュメント: 3支柱・13個の鐘（寸法は推定。文字・ロゴなし）
  const [bx, bz] = BELL, bb = world.tri(bx, bz);
  const B = (u, v) => [bx + D[0] * u - D[1] * v, bz + D[1] * u + D[0] * v];
  const box = (u, v, w, d) => [B(u - w / 2, v - d / 2), B(u + w / 2, v - d / 2), B(u + w / 2, v + d / 2), B(u - w / 2, v + d / 2)];
  const circle = (u, v, r) => Array.from({ length: 10 }, (_, i) => B(u + r * Math.cos(i * Math.PI / 5), v + r * Math.sin(i * Math.PI / 5)));
  const oval = RING.map(([x, z]) => [bx + (x - bx) * 0.88, bz + (z - bz) * 0.88]);
  const mt = Math.max(...oval.map(([x, z]) => world.tri(x, z))) + 0.08;
  loft(M.pale, oval, bb - 0.3, mt);
  loft(M.rust, box(0, 0, 2.5, 0.8), mt, mt + 1);
  for (const u of [-0.75, 0, 0.75]) loft(M.brass, box(u, 0.42, 0.55, 0.04), mt + 0.3, mt + 0.75);
  for (const [u, h, n] of [[-0.8, 5, 4], [0, 6, 5], [0.8, 5, 4]]) {
    loft(M.rust, box(u, 0, 0.13, 0.13), mt + 1, mt + h);
    for (let i = 0; i < n; i++) {
      const y = mt + h - 0.75 - i * 0.68, r = 0.15 + 0.17 * i / (n - 1);
      loft(M.rust, box(u, 0.12, 0.06, 0.3), y + 0.42, y + 0.48);
      loft(M.brass, circle(u, 0.25, r), y, y + 0.22, circle(u, 0.25, r * 0.75));
      loft(M.brass, circle(u, 0.25, r * 0.75), y + 0.22, y + 0.45, circle(u, 0.25, r * 0.3));
    }
    loft(M.dark, box(u, 0, 0.04, 0.04), mt + h, mt + h + 0.4);
    loft(M.dark, box(u + 0.1, 0, 0.36, 0.03), mt + h + 0.25, mt + h + 0.29);
    loft(M.dark, box(u + 0.25, 0, 0.1, 0.03), mt + h + 0.18, [mt + h + 0.29, mt + h + 0.29, mt + h + 0.29, mt + h + 0.29]);
  }
  // 短い杭と鎖
  RING.forEach(([x, z], i) => {
    const y = world.tri(x, z), [nx, nz] = RING[(i + 1) % 12], ny = world.tri(nx, nz);
    loft(M.dark, xrect(x, z, 0.12, 0.12), y - 0.1, y + 0.6);
    const len = Math.hypot(nx - x, nz - z), ox = -(nz - z) / len * 0.02, oz = (nx - x) / len * 0.02;
    const mid = [(x + nx) / 2, (z + nz) / 2], my = (y + ny) / 2 + 0.38;
    for (const [a, ya, b, yb] of [[[x, z], y + 0.5, mid, my], [mid, my, [nx, nz], ny + 0.5]]) {
      const r = [[a[0] - ox, a[1] - oz], [b[0] - ox, b[1] - oz], [b[0] + ox, b[1] + oz], [a[0] + ox, a[1] + oz]];
      loft(M.dark, r, [ya, yb, yb, ya].map((v) => v - 0.04), [ya, yb, yb, ya]);
    }
  });
  buildPlaza(world, (m, ...a) => loft(M[m], ...a), low);
  return M;
}
