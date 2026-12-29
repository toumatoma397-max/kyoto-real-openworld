// 亀岡駅南口（外観は指定仕様をもとにした推定造形）。見た目と衝突は同じ矩形から作る
import earcut from '../vendor/earcut.mjs';
// 置き換えるOSM建物: 1階の帯状footprintと、橋上階(layer=1)
export const STATION_SKIP = new Set(['way/881270866', 'way/249203885']);
const UPPER = [[27,-73],[33,-71],[33,-70],[31,-63],[29,-57],[26,-47],[34,-44],[32,-38],[31,-34],[-11,-47],[-10,-51],[-8,-58],[-6,-67],[-4,-74],[24,-65],[26,-72]];
// 駅正面の座標系: u=正面に向かって右(東)、v=手前(南)
const O = [0, -36.4], D = [0.958, 0.287];
const P = (u, v) => [O[0] + D[0] * u - D[1] * v, O[1] + D[1] * u + D[0] * v];
const rect = (u0, u1, v0, v1) => [P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)];
const xrect = (x, z, w, d) => [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]];
export const HORSE = [-17, -23], BELL = [10, -21];
export const STATION_COLORS = { // r, g, b, metalness, gloss
  brown: [0.52, 0.34, 0.21, 0, 0.3], glass: [0.22, 0.52, 0.52, 0.65, 0.92], white: [0.85, 0.86, 0.86, 0, 0.45],
  stone: [0.55, 0.56, 0.57, 0, 0.3], dark: [0.09, 0.1, 0.11, 0.3, 0.5], bronze: [0.36, 0.24, 0.12, 0.75, 0.6],
  rust: [0.4, 0.17, 0.1, 0.35, 0.3], brass: [0.82, 0.62, 0.22, 0.85, 0.7], green: [0.62, 0.82, 0.68, 0.2, 0.75],
  brick: [0.48, 0.24, 0.17, 0, 0.15], pale: [0.76, 0.73, 0.68, 0, 0.2], leaf: [0.2, 0.34, 0.16, 0, 0.1],
};
// 鐘の周り（鎖の内側）。見た目の鎖と衝突で同じ頂点を使う
const RING = Array.from({ length: 12 }, (_, i) => {
  const a = i * Math.PI / 6, u = 2.3 * Math.cos(a), v = 1.8 * Math.sin(a);
  return [BELL[0] + D[0] * u - D[1] * v, BELL[1] + D[1] * u + D[0] * v];
});
const POSTS = [-5.6, -2.8, 2.8, 5.6].map((u) => rect(u - 0.08, u + 0.08, 1.62, 1.78));
// 屋根: 川に浮かぶ船を連想する一続きの曲線（2階床からの高さ。寸法は推定）
const ROOF = [[-14, 3.8], [-9, 3.1], [-3, 3.0], [3, 3.5], [9, 4.2], [15, 5.1], [20, 6.0], [25, 7.2]]; // 船の舷側のような一続きの反り（推定）
const roofH = (u) => { // Catmull-Romで滑らかに補間
  let i = 0;
  while (i < ROOF.length - 2 && u > ROOF[i + 1][0]) i++;
  const p1 = ROOF[i], p2 = ROOF[i + 1], p0 = ROOF[i - 1] || p1, p3 = ROOF[i + 2] || p2;
  const t = Math.min(1, Math.max(0, (u - p1[0]) / (p2[0] - p1[0])));
  return 0.5 * (2 * p1[1] + (p2[1] - p0[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t * t + (3 * p1[1] - p0[1] - 3 * p2[1] + p3[1]) * t ** 3);
};
const NORTH = -35; // 北側の壁の位置（推定）
const crown = (v) => 0.9 * Math.sin(Math.PI * Math.min(1, Math.max(0, (v - NORTH) / -NORTH))); // 奥行き方向の丸み
// 橋上部分の支柱（位置は推定。道路を避けた点だけ）
const COLUMNS = [-11, -3, 6, 14].flatMap((u) => [-12, -32].map((v) => [u, v]));
const ngon = ([x, z], r, n = 8) => Array.from({ length: n }, (_, i) => [x + r * Math.cos(i * 2 * Math.PI / n), z + r * Math.sin(i * 2 * Math.PI / n)]);
const ISLAND = ngon([28, -16], 2.4, 16); // OSMの一方通行ループ(way/881270910)内の中央島
// 駅名の文字板（位置・大きさ・色・書体は実物未確認の仮置き）: 左下, 右下, 右上, 左上, 下端y, 上端y（地面からの高さ）
export const SIGN = { a: P(-2, 1.97), b: P(2, 1.97), y0: 3.46, y1: 4.36, base: rect(-12, 23, -7, 0) };
const bulge = (u) => (u > -4 && u < 6 ? 1.3 * Math.sin(Math.PI * (u + 4) / 10) : 0); // 曲面ガラスの張り出し
const STAIRS = { // [下端u, 上端u, v0, v1]。OSMの階段2本の位置に合わせる
  west: [-34.2, -12, -3.2, -0.8], escalator: [-34.2, -12, -4.8, -3.4], east: [38.6, 23, -3.3, -0.9],
};
export function stationSolids() {
  const s = (id, ring) => ({ id: `station/${id}`, ring });
  return [
    s('hall', rect(-12, 23, -7, 0)),
    ...Object.entries(STAIRS).map(([k, [a, b, v0, v1]]) => s(k, rect(Math.min(a, b), Math.max(a, b), v0, v1))),
    s('horse', xrect(...HORSE, 2.6, 1.4)), s('bell', RING),
    ...POSTS.map((r, i) => s(`post${i}`, r)),
    ...COLUMNS.map((c, i) => s(`column${i}`, ngon(P(...c), 0.35))), s('island', ISLAND),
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
  // 1階: 薄茶色の壁と横長の暗い窓、中央の入口（中には入れない）
  loft(M.brown, hall, low(hall) - 0.3, deck);
  for (let u = -11; u < 21.5; u += 2.6) if (Math.abs(u + 0.6) > 3.4) loft(M.dark, rect(u, u + 1.2, 0, 0.05), g + 1.5, g + 2.35);
  loft(M.dark, rect(-2.4, 2.4, 0, 0.06), g - 0.3, g + 2.7);
  // 薄緑の曲面の庇（全幅＋入口の張り出し）と細い白柱、暗いアーチ庇
  const canopy = (u0, u1, v1) => {
    for (let v = 0; v < v1 - 0.01; v += 0.65) {
      const y = (w) => g + 3.62 - 0.05 * w * w, w1 = Math.min(v1, v + 0.65), top = [y(v), y(v), y(w1), y(w1)];
      loft(M.green, rect(u0, u1, v, w1), top.map((h) => h - 0.1), top);
    }
  };
  canopy(-12.2, -6, 0.65); canopy(-6, 6, 1.95); canopy(6, 23.2, 0.65);
  for (const r of POSTS) loft(M.white, r, low(r) - 0.2, g + 3.36);
  for (let u = -3; u < 2.99; u += 0.5) {
    const arc = (a) => g + 3.55 + 0.9 * Math.sqrt(Math.max(0, 1 - (a / 3) ** 2)), y = [arc(u), arc(u + 0.5), arc(u + 0.5), arc(u)];
    loft(M.dark, rect(u, u + 0.5, 0.02, 1.2), y.map((v) => v - 0.18), y);
  }
  // 2階ガラス帯＋方立（正面中央は曲面に張り出す）
  const strip = (u0, u1, a0, a1, b0, b1) => [P(u0, a0), P(u1, a1), P(u1, b1), P(u0, b0)];
  for (let u = -13; u < 23.99; u += 1) {
    const f0 = bulge(u), f1 = bulge(u + 1), h0 = deck + roofH(u), h1 = deck + roofH(u + 1);
    loft(M.glass, strip(u, u + 1, -7, -7, f0, f1), deck, [h0, h1, h1, h0]);
    loft(M.white, rect(u - 0.04, u + 0.04, f0, f0 + 0.09), deck, h0);
    for (let y = 1.4; y < Math.min(roofH(u), roofH(u + 1)); y += 1.4) loft(M.white, strip(u, u + 1, f0, f1, f0 + 0.07, f1 + 0.07), deck + y, deck + y + 0.07);
    loft(M.white, strip(u, u + 1, f0, f1, f0 + 0.1, f1 + 0.1), deck - 0.2, deck + 0.15);
  }
  // 船型の屋根: 幅・奥行きの両方向が曲面。正面の軒は丸く張り出し、両端は薄い
  const frontV = (u) => Math.max(bulge(u) + 0.8, 0.8 + 1.8 * Math.sin(Math.PI * (u + 14) / 39));
  const rows = [NORTH - 1.2, NORTH, -28, -21, -14, -7, -3, 0, null];
  for (let u = -14; u < 24.99; u += 0.75) {
    const u1 = Math.min(25, u + 0.75);
    const at = (w, r) => {
      const v = r ?? frontV(w), taper = Math.max(0, Math.min(1, (w + 14) / 5, (25 - w) / 5));
      const y = deck + roofH(w) + crown(v);
      return { p: P(w, v), y, t: y + (r === null || r < NORTH ? 0.12 + 0.55 * taper : 0.25) };
    };
    for (let k = 1; k < rows.length; k++) {
      const q = [at(u, rows[k - 1]), at(u1, rows[k - 1]), at(u1, rows[k]), at(u, rows[k])];
      loft(M.stone, q.map((a) => a.p), q.map((a) => a.y), q.map((a) => a.t));
    }
  }
  // 北側: 自由通路の床（OSM輪郭）、北面のガラス、側壁
  loft(M.stone, UPPER, deck - 0.6, deck);
  for (let u = -13; u < 23.99; u += 1) {
    loft(M.white, rect(u, u + 1, NORTH - 0.08, NORTH), deck + 1.4, deck + 1.47);
    const h = [deck + roofH(u), deck + roofH(u + 1)];
    loft(M.glass, rect(u, u + 1, NORTH, NORTH + 0.2), deck, [h[0], h[1], h[1], h[0]]);
    if ((u + 13) % 2 === 0) loft(M.white, rect(u - 0.04, u + 0.04, NORTH - 0.08, NORTH), deck, h[0]);
  }
  // 側面: ガラス帯と方立（屋根の丸みに合わせる）
  for (const u of [-13, 23.8]) for (let v = NORTH; v < -0.01; v += 2.5) {
    const v1 = Math.min(0, v + 2.5), h = (w) => deck + roofH(u) + crown(w), top = [h(v), h(v), h(v1), h(v1)];
    loft(M.glass, rect(u, u + 0.2, v, v1), deck, top);
    loft(M.white, rect(u - 0.04, u + 0.24, v - 0.05, v + 0.05), deck, h(v));
    loft(M.white, rect(u - 0.04, u + 0.24, v, v1), deck + 1.4, deck + 1.47);
    loft(M.white, rect(u - 0.06, u + 0.26, v, v1), deck - 0.2, deck + 0.15);
  }
  // 1階の側面と背面の小窓
  for (let v = -5.8; v < -1; v += 2.4) for (const u of [-12.05, 23]) loft(M.dark, rect(u, u + 0.05, v, v + 1.2), g + 1.5, g + 2.35);
  for (let u = -11; u < 21.5; u += 2.6) loft(M.dark, rect(u, u + 1.2, -7.05, -7), g + 1.5, g + 2.35);
  // 橋上部分の支柱と梁
  for (const c of COLUMNS) { const r = ngon(P(...c), 0.35); loft(M.pale, r, low(r) - 0.3, deck - 0.6); }
  for (const v of [-12, -32]) loft(M.pale, rect(-11.5, 14.5, v - 0.3, v + 0.3), deck - 1, deck - 0.6);
  // ロータリー中央島（車両は置かない）
  const iy = Math.max(...ISLAND.map(([x, z]) => world.tri(x, z)));
  loft(M.pale, ISLAND, low(ISLAND) - 0.3, iy + 0.25);
  loft(M.leaf, ngon([28, -16], 2.0, 16), iy + 0.25, iy + 0.4);
  // 展望デッキの手すり（床の輪郭のうち北壁より北側）
  const north = (p) => -D[1] * (p[0] - O[0]) + D[0] * (p[1] - O[1]) < NORTH;
  UPPER.forEach((a, i) => {
    const b = UPPER[(i + 1) % UPPER.length];
    if (!north(a) || !north(b)) return;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(len / 1.5);
    const ox = -(b[1] - a[1]) / len * 0.04, oz = (b[0] - a[0]) / len * 0.04;
    loft(M.white, [[a[0] - ox, a[1] - oz], [b[0] - ox, b[1] - oz], [b[0] + ox, b[1] + oz], [a[0] + ox, a[1] + oz]], deck + 1, deck + 1.1);
    loft(M.white, [[a[0] - ox, a[1] - oz], [b[0] - ox, b[1] - oz], [b[0] + ox, b[1] + oz], [a[0] + ox, a[1] + oz]], deck + 0.5, deck + 0.55);
    for (let k = 0; k <= n; k++) loft(M.white, xrect(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, 0.08, 0.08), deck, deck + 1);
  });
  // 駅前広場の赤茶色舗装（地形に沿わせる。道路面より下）
  const ground = (r, lift) => {
    const p = r.map(([x, z]) => [x, world.tri(x, z) + lift, z]);
    return p;
  };
  for (let u = -12; u < 23; u += 1) for (let v = 0; v < 19; v += 1) {
    const p = ground(rect(u, u + 1, v, v + 1), 0.03);
    face(M.brick, p, [0, 2, 1, 0, 3, 2]);
  }
  // 階段と下りエスカレーター（下は塞がった形＝衝突と一致）
  for (const [name, [a, b, v0, v1]] of Object.entries(STAIRS)) {
    const esc = name === 'escalator', n = 26, base = low(rect(Math.min(a, b), Math.max(a, b), v0, v1)) - 0.3;
    for (let i = 0; i < n; i++) {
      const u0 = a + (b - a) * i / n, u1 = a + (b - a) * (i + 1) / n, y = g + (deck - g) * (i + 1) / n;
      const r = rect(Math.min(u0, u1), Math.max(u0, u1), v0, v1);
      loft(esc ? M.dark : M.stone, r, base, y);
    }
    // 側壁（衝突矩形の内側）
    const lo = Math.min(a, b), hi = Math.max(a, b), rise = (u) => g + (deck - g) * (u - a) / (b - a) + 0.9;
    for (const v of [v0, v1 - 0.12]) loft(esc ? M.dark : M.stone, rect(lo, hi, v, v + 0.12), base, [rise(lo), rise(hi), rise(hi), rise(lo)]);
  }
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
  return M;
}
