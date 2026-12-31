// 橋の下部構造（橋脚・橋台）と鉄道橋の桁。橋脚の位置・寸法はすべて推定（実データなし）
// 橋面高さ・路面判定・衝突は変更しない（見た目のみ）
export const RAIL_HALF = 2.3; // 鉄道橋の桁の半幅(m・推定。描画バラストの幅に合わせる)
const key = (p) => `${Math.round(p[0] * 2)},${Math.round(p[1] * 2)}`; // 0.5m以内を同じ端点とみなす
const length = (p) => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);

// 端点を共有する橋を1本の鎖にし、各線に {total, s0, flip} を返す。分岐・環状は線ごと
export function bridgeChains(lines) {
  const ends = new Map();
  const target = lines.filter((l) => l.bridge && (l.kind === 'road' || l.kind === 'rail') && l.p.length > 1);
  const endKeys = (l) => [key(l.p[0]), key(l.p[l.p.length - 1])].map((k) => `${l.kind}|${l.layer || 0}|${k}`);
  for (const l of target) for (const k of endKeys(l)) { if (!ends.has(k)) ends.set(k, []); ends.get(k).push(l); }
  const out = new Map(), seen = new Set();
  for (const seed of target) {
    if (seen.has(seed)) continue;
    const comp = [], stack = [seed];
    seen.add(seed);
    while (stack.length) {
      const l = stack.pop();
      comp.push(l);
      for (const k of endKeys(l)) for (const o of ends.get(k)) if (!seen.has(o)) { seen.add(o); stack.push(o); }
    }
    const keys = [...new Set(comp.flatMap(endKeys))];
    const terminals = keys.filter((k) => ends.get(k).length === 1).sort();
    if (terminals.length !== 2 || keys.some((k) => ends.get(k).length > 2)) {
      for (const l of comp) out.set(l, { total: length(l.p), s0: 0, flip: false });
      continue;
    }
    // 端の順は座標の文字列順（読み込み順に依存しない）
    let at = terminals[0], s = 0;
    const order = [];
    while (order.length < comp.length) {
      const l = ends.get(at).find((o) => !order.some((e) => e.l === o));
      const [a, b] = endKeys(l), flip = a !== at;
      order.push({ l, s0: s, flip });
      s += length(l.p);
      at = flip ? a : b;
    }
    for (const e of order) out.set(e.l, { total: s, s0: e.s0, flip: e.flip });
  }
  return out;
}

export function sample(l, d) {
  let acc = 0, k = 1;
  for (; k < l.p.length - 1; k++) {
    const len = Math.hypot(l.p[k][0] - l.p[k - 1][0], l.p[k][1] - l.p[k - 1][1]);
    if (acc + len >= d) break;
    acc += len;
  }
  const [ax, az] = l.p[k - 1], [bx, bz] = l.p[k], len = Math.hypot(bx - ax, bz - az) || 1e-6;
  const t = Math.min(1, Math.max(0, (d - acc) / len));
  return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, y: l.y[k - 1] + (l.y[k] - l.y[k - 1]) * t, ux: (bx - ax) / len, uz: (bz - az) / len };
}

export function buildBridges({ lines, ground, chunkOf, boxMesh, vert, lift, closestOnSeg, classOf, offsetsOf, depthOf }) {
  const chains = bridgeChains(lines), stats = { piers: 0, railPiers: 0, railGirders: 0 };
  // 鎖単位の規模と桁深さ（区画で切れた橋でも同じ値になる）
  const info = new Map();
  for (const [l, c] of chains) {
    const id = `${c.total.toFixed(1)}|${l.kind}`;
    const m = sample(l, length(l.p) / 2), clear = m.y + lift - ground(m.x, m.z);
    info.set(id, Math.max(info.get(id) ?? 0, clear));
  }
  const quad = (m, a, b, c, d, n) => {
    const v = vert(m, ...a, ...n); vert(m, ...b, ...n); vert(m, ...c, ...n); vert(m, ...d, ...n);
    m.indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
  };
  // 橋脚を立てられない場所: 下を通る道路・線路・水路（同じ高さの並行橋は除く）
  const blocked = (self, x, z, y) => lines.some((o) => {
    if (o === self) return false;
    for (let k = 1; k < o.p.length; k++) {
      const c = closestOnSeg(x, z, o.p[k - 1][0], o.p[k - 1][1], o.p[k][0], o.p[k][1]);
      if (c.dist < o.w / 2 + 1.6 && !(o.bridge && o.y[k] > y - 1.5)) return true;
    }
    return false;
  });
  for (const [l, c] of chains) {
    const clearance = info.get(`${c.total.toFixed(1)}|${l.kind}`), cls = classOf(c.total, clearance), depth = depthOf(cls);
    const len = length(l.p), rail = l.kind === 'rail';
    const half = rail ? RAIL_HALF : l.w / 2;
    if (rail) l._girderDepth = depth;
    const deckDepth = rail ? depth : l._girderDepth ?? depth;
    if (rail) for (let k = 1; k < l.p.length; k++) { // 鉄道橋の桁（側面と下面）
      const [ax, az] = l.p[k - 1], [bx, bz] = l.p[k], L = Math.hypot(bx - ax, bz - az);
      const ch = L > 0.01 && chunkOf((ax + bx) / 2, (az + bz) / 2);
      if (!ch) continue;
      const px = -(bz - az) / L * half, pz = (bx - ax) / L * half, ya = l.y[k - 1] + lift, yb = l.y[k] + lift;
      const A = (s, dy) => [ax + px * s, ya - dy, az + pz * s], B = (s, dy) => [bx + px * s, yb - dy, bz + pz * s];
      quad(ch.bridge, A(-1, 0), B(-1, 0), A(-1, depth), B(-1, depth), [-px / half, 0, -pz / half]);
      quad(ch.bridge, B(1, 0), A(1, 0), B(1, depth), A(1, depth), [px / half, 0, pz / half]);
      quad(ch.bridge, A(-1, depth), B(-1, depth), A(1, depth), B(1, depth), [0, -1, 0]);
      stats.railGirders++;
    }
    const place = (d, halfAlong, halfAcross, minClear, check) => {
      const a = sample(l, d), y = a.y + lift, gy = ground(a.x, a.z), ch = chunkOf(a.x, a.z);
      if (!ch || y - deckDepth - gy < minClear || (check && blocked(l, a.x, a.z, y))) return false;
      boxMesh(ch.bridge, a.x, a.z, gy - 0.6, y - deckDepth + (check ? 0 : 0.1), a.ux, a.uz, halfAlong, halfAcross);
      return true;
    };
    if (c.total < 4) continue;
    // 橋台は鎖の両端だけ（way の継ぎ目には立てない）
    for (const s of [0.6, c.total - 0.6]) {
      const d = c.flip ? c.s0 + len - s : s - c.s0;
      if (d >= 0 && d <= len) place(d, 0.7, half + 0.4, 0.3, false);
    }
    for (const frac of offsetsOf(c.total, clearance)) {
      const s = c.total * frac;
      if (s < c.s0 || s >= c.s0 + len) continue;
      if (place(c.flip ? c.s0 + len - s : s - c.s0, 0.65, Math.min(2.4, half * 0.72), 2.2, true)) stats[rail ? 'railPiers' : 'piers']++;
    }
  }
  return stats;
}
