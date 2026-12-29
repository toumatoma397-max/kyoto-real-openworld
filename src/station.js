// 亀岡駅南口（外観は指定仕様をもとにした推定造形）。見た目と衝突は同じ矩形から作る
import earcut from '../vendor/earcut.mjs';
// 置き換えるOSM建物: 1階の帯状footprintと、橋上階(layer=1)
export const STATION_SKIP = new Set(['way/881270866', 'way/249203885']);
const UPPER = [[27,-73],[33,-71],[33,-70],[31,-63],[29,-57],[26,-47],[34,-44],[32,-38],[31,-34],[-11,-47],[-10,-51],[-8,-58],[-6,-67],[-4,-74],[24,-65],[26,-72]];
const CANOPY = [[-32,-46],[38,-25],[37,-23],[28,-26],[23,-26],[16,-28],[-33,-42]];
// 駅正面の座標系: u=正面に向かって右(東)、v=手前(南)
const O = [0, -36.4], D = [0.958, 0.287];
const P = (u, v) => [O[0] + D[0] * u - D[1] * v, O[1] + D[1] * u + D[0] * v];
const rect = (u0, u1, v0, v1) => [P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)];
const xrect = (x, z, w, d) => [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]];
export const HORSE = [10, -19], BELL = [-17, -23];
const STAIRS = { // [下端u, 上端u, v0, v1]。OSMの階段2本の位置に合わせる
  west: [-34.2, -12, -3.2, -0.8], escalator: [-34.2, -12, -4.8, -3.4], east: [38.6, 23, -3.3, -0.9],
};
export function stationSolids() {
  const s = (id, ring) => ({ id: `station/${id}`, ring });
  return [
    s('hall', rect(-12, 23, -7, 0)),
    ...Object.entries(STAIRS).map(([k, [a, b, v0, v1]]) => s(k, rect(Math.min(a, b), Math.max(a, b), v0, v1))),
    s('horse', xrect(...HORSE, 2.6, 1.4)), s('bell', xrect(...BELL, 2.2, 0.9)),
  ];
}
const area = (r) => r.reduce((a, [x, z], i) => { const [u, v] = r[(i + 1) % r.length]; return a + x * v - u * z; }, 0) / 2;

export function buildStation(world) {
  const M = {};
  for (const k of ['brown', 'glass', 'stone', 'dark', 'bronze']) M[k] = { positions: [], normals: [], uvs: [], indices: [] };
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
    if (area(b) < 0) { b = [...b].reverse(); t = [...t].reverse(); }
    b.forEach((p, i) => {
      const j = (i + 1) % b.length;
      face(m, [[p[0], y0, p[1]], [b[j][0], y0, b[j][1]], [t[i][0], y1, t[i][1]], [t[j][0], y1, t[j][1]]], [0, 2, 1, 1, 2, 3]);
    });
    for (const [r, y, up] of [[t, y1, true], [b, y0, false]]) {
      const tri = earcut(r.flat()), out = [];
      for (let i = 0; i < tri.length; i += 3) {
        const [p, q, s] = [tri[i], tri[i + 1], tri[i + 2]];
        const ccw = (r[q][1] - r[p][1]) * (r[s][0] - r[p][0]) - (r[q][0] - r[p][0]) * (r[s][1] - r[p][1]) >= 0;
        out.push(p, ccw === up ? q : s, ccw === up ? s : q);
      }
      face(m, r.map(([x, z]) => [x, y, z]), out);
    }
  };
  const low = (r) => Math.min(...r.map(([x, z]) => world.tri(x, z)));
  const hall = rect(-12, 23, -7, 0), g = Math.max(...hall.map(([x, z]) => world.tri(x, z))), deck = g + 4.8;
  // 1階: 茶色。入口は閉じた扉（中には入れない）
  loft(M.brown, hall, low(hall) - 0.3, deck);
  loft(M.dark, rect(-2.5, 2.5, 0, 0.06), g - 0.3, g + 2.7);
  // 2階: ガラス張り（不透明の反射ガラス＝軽量化）と方立
  loft(M.glass, UPPER, deck, deck + 4.2);
  loft(M.glass, hall, deck, deck + 4.2);
  for (let u = -12; u <= 23; u += 2.5) loft(M.stone, rect(u - 0.06, u + 0.06, -0.02, 0.1), deck, deck + 4.2);
  for (const [y, h] of [[deck - 0.25, 0.4], [deck + 4.2, 0.45]]) loft(M.stone, rect(-12.2, 23.2, -7.2, 0.25), y, y + h);
  loft(M.stone, CANOPY, deck - 0.55, deck - 0.35);
  // 階段と下りエスカレーター（下は塞がった形＝衝突と一致）
  for (const [name, [a, b, v0, v1]] of Object.entries(STAIRS)) {
    const esc = name === 'escalator', n = 26, base = low(rect(Math.min(a, b), Math.max(a, b), v0, v1)) - 0.3;
    for (let i = 0; i < n; i++) {
      const u0 = a + (b - a) * i / n, u1 = a + (b - a) * (i + 1) / n, y = g + (deck - g) * (i + 1) / n;
      const r = rect(Math.min(u0, u1), Math.max(u0, u1), v0, v1);
      loft(esc ? M.dark : M.stone, r, base, y);
      for (const v of [v0, v1 - 0.1]) loft(M.dark, rect(Math.min(u0, u1), Math.max(u0, u1), v, v + 0.1), y, y + 0.9);
    }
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
  // 鐘
  const [bx, bz] = BELL, bb = world.tri(bx, bz);
  loft(M.stone, xrect(bx, bz, 2.2, 0.9), bb - 0.3, bb + 0.3);
  for (const x of [-0.85, 0.85]) loft(M.dark, xrect(bx + x, bz, 0.16, 0.16), bb + 0.3, bb + 2.6);
  loft(M.dark, xrect(bx, bz, 2.0, 0.22), bb + 2.6, bb + 2.8);
  const circle = (r) => Array.from({ length: 12 }, (_, i) => [bx + r * Math.cos(i * Math.PI / 6), bz + r * Math.sin(i * Math.PI / 6)]);
  loft(M.bronze, circle(0.4), bb + 1.65, bb + 1.9, circle(0.3));
  loft(M.bronze, circle(0.3), bb + 1.9, bb + 2.4, circle(0.18));
  loft(M.dark, xrect(bx, bz, 0.08, 0.08), bb + 2.4, bb + 2.6);
  return M;
}
