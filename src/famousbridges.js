// 渡月橋・三条大橋・四条大橋・五条大橋の高欄意匠（見た目のみ。橋面高さ・衝突・橋脚は汎用を流用）
// 実データ: 対象wayの中心線。寸法・間隔・形はすべて推定。根拠は docs/LANDMARK_BRIDGES.md
export const FAMOUS = {
  togetsu: { road: ['way/28640677'], walk: ['way/428916294', 'way/428916297'], rail: 'bridgeRailWood', cap: 'bridgeWood', style: 'lattice', post: 2.0, driftwood: true },
  sanjo: { road: ['way/27794399'], walk: ['way/273471569', 'way/273471585'], rail: 'bridgeRailWood', cap: 'bridgeWood', style: 'giboshi', post: 3.6 },
  shijo: { road: ['way/28322073'], walk: ['way/228073864', 'way/465066439'], rail: 'bridgeRail', cap: 'bridge', style: 'plain', post: 2.5 },
  gojo: { road: ['way/28144474', 'way/28144477'], walk: ['way/228073853', 'way/228073862'], rail: 'bridge', cap: 'bridgeWood', style: 'giboshi', post: 3.0 },
};
const base = (id) => String(id).split('#')[0];
export function famousOf(id) {
  for (const [name, f] of Object.entries(FAMOUS)) {
    if (f.road.includes(base(id))) return { name, ...f, role: 'road' };
    if (f.walk.includes(base(id))) return { name, ...f, role: 'walk' };
  }
  return null;
}

export function buildFamousBridges({ lines, chunkOf, vert, lift, ground = () => 0 }) {
  const stats = {};
  const quad = (m, a, b, c, d) => {
    const u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1;
    const N = n.map((v) => v / l), v0 = vert(m, ...a, ...N);
    vert(m, ...b, ...N); vert(m, ...c, ...N); vert(m, ...d, ...N);
    m.indices.push(v0, v0 + 1, v0 + 2, v0 + 1, v0 + 3, v0 + 2);
  };
  // 断面が正多角形の筒（上下で半径を変えられる）。桟・柱・擬宝珠に使う
  const prism = (m, x, z, y0, y1, r0, r1 = r0, n = 4) => {
    const P = (i, r, y) => [x + r * Math.cos((i + 0.5) * 2 * Math.PI / n), y, z + r * Math.sin((i + 0.5) * 2 * Math.PI / n)];
    for (let i = 0; i < n; i++) quad(m, P(i + 1, r0, y0), P(i, r0, y0), P(i + 1, r1, y1), P(i, r1, y1));
  };
  const beam = (m, a, b, half, lo, hi) => { // a,b=[x,y,z] を結ぶ角材
    const dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz) || 1, px = -dz / l * half, pz = dx / l * half;
    const c = (p, s, dy) => [p[0] + px * s, p[1] + dy, p[2] + pz * s];
    quad(m, c(a, 1, lo), c(b, 1, lo), c(a, 1, hi), c(b, 1, hi)); // 面は外向き
    quad(m, c(b, -1, lo), c(a, -1, lo), c(b, -1, hi), c(a, -1, hi));
    quad(m, c(b, -1, hi), c(a, -1, hi), c(b, 1, hi), c(a, 1, hi));
  };
  // 車道の中心（歩道の外側を決める基準）
  const center = {};
  for (const l of lines) {
    const f = famousOf(l.id);
    if (f?.role !== 'road') continue;
    const c = center[f.name] || (center[f.name] = [0, 0, 0]);
    for (const [x, z] of l.p) { c[0] += x; c[1] += z; c[2]++; }
  }
  for (const l of lines) {
    const f = l.bridge && famousOf(l.id);
    if (!f) continue;
    const walk = f.role === 'walk', c = center[f.name];
    let acc = 0;
    for (let k = 1; k < l.p.length; k++) {
      const [ax, az] = l.p[k - 1], [bx, bz] = l.p[k], len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      const ch = chunkOf((ax + bx) / 2, (az + bz) / 2);
      if (!ch) { acc += len; continue; }
      const m = ch[f.rail], nx = -(bz - az) / len, nz = (bx - ax) / len;
      // 歩道は外側だけに高欄、車道は両脇に低い防護柵
      const out = c ? Math.sign(nx * (ax - c[0] / c[2]) + nz * (az - c[1] / c[2])) || 1 : 1;
      for (const s of walk ? [out] : [1, -1]) {
        const off = s * l.w / 2 * 0.96;
        const at = (d) => {
          const t = d / len;
          return [ax + (bx - ax) * t + nx * off, l.y[k - 1] + (l.y[k] - l.y[k - 1]) * t + lift, az + (bz - az) * t + nz * off];
        };
        const A = at(0), B = at(len);
        const height = walk ? 1.1 : 0.7;
        beam(m, A, B, 0.07, height - 0.1, height);
        beam(m, A, B, 0.04, height * 0.45, height * 0.45 + 0.08);
        if (walk && f.style !== 'plain') beam(m, A, B, 0.05, 0.12, 0.2);
        const step = walk ? f.post : 3;
        for (let d = (step - (acc % step)) % step; d < len; d += step) {
          const [x, y, z] = at(d);
          prism(m, x, z, y, y + height + 0.08, 0.11);
          if (walk && f.style === 'giboshi') { // 擬宝珠: 首・膨らみ・とがり
            const cap = ch[f.cap], top = y + height + 0.08;
            prism(cap, x, z, top, top + 0.08, 0.09, 0.09, 6);
            prism(cap, x, z, top + 0.08, top + 0.18, 0.09, 0.14, 6);
            prism(cap, x, z, top + 0.18, top + 0.34, 0.14, 0.01, 6);
          }
        }
        if (walk && f.style === 'lattice') { // 和風の縦格子
          for (let d = (0.4 - (acc % 0.4)) % 0.4; d < len; d += 0.4) {
            const [x, y, z] = at(d);
            prism(m, x, z, y + 0.15, y + height - 0.08, 0.03);
          }
        }
        if (walk && f.driftwood) { // 流木止め（上流=西側21基・下流=東側14基。位置は推定）
          const upstream = nx * s < 0, total = upstream ? 21 : 14, spacing = 153 / total;
          for (let d = (spacing / 2 - (acc % spacing) + spacing) % spacing; d < len; d += spacing) {
            const [x, y, z] = at(d);
            const px = x + nx * s * 2.6, pz = z + nz * s * 2.6, gy = ground(px, pz);
            // 川床(地形)から立てる。橋面に近い岸では立てない
            if (y - gy > 2) prism(ch.bridge, px, pz, gy - 0.5, Math.min(gy + 1.6, y - 1.5), 0.28, 0.22, 6);
          }
        }
      }
      // 端の親柱
      if (walk) for (const [end, d] of [[k === 1, 0], [k === l.p.length - 1, len]]) if (end) {
        const t = d / len, off = out * l.w / 2 * 0.96;
        const x = ax + (bx - ax) * t + nx * off, z = az + (bz - az) * t + nz * off, y = l.y[d ? k : k - 1] + lift;
        prism(ch.bridge, x, z, y, y + 1.35, 0.3);
        prism(ch[f.cap], x, z, y + 1.35, y + 1.55, 0.34, 0.05);
      }
      stats[f.name] = (stats[f.name] || 0) + 1;
      acc += len;
    }
  }
  return stats;
}
