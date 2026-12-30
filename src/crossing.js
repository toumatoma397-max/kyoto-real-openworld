// 踏切設備（遮断機・警報機）の推定配置描画（調査 TUNNEL_CROSSING_RESEARCH §2.3）。
// 中心ノード・道路/線路方向は実データ（data/crossings/）、設備位置・形式は推定。
// 専用トグル既定OFF（main.js、localStorage kr-crossing）。線路衝突の免除は
// world.js 側で常時有効で、この表示とは無関係。列車なし: 遮断桿は上げ固定、
// 警報灯は消灯（暗い赤）。light_rail分はデータ側でスキップ済み（数える）。

export function createCrossingLoader(fetchJson) {
  const doFetch = fetchJson || (async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    return res.json();
  });
  let manifest = null;
  const superFile = new Map(), superCache = new Map();
  async function init() {
    if (!manifest) {
      manifest = await doFetch('./data/crossings/manifest.json?v=crossing1');
      for (const s of manifest.supers) superFile.set(`${s.sx},${s.sz}`, s.file);
    }
    return manifest;
  }
  function loadSuper(sx, sz) {
    const key = `${sx},${sz}`;
    if (!superCache.has(key)) {
      const file = superFile.get(key);
      if (!file) return Promise.resolve(null);
      superCache.set(key, doFetch(`./data/crossings/${file}?v=crossing1`)
        .catch((err) => { superCache.delete(key); throw err; }));
    }
    return superCache.get(key);
  }
  async function getWindow(cx, cz) {
    await init();
    const minX = cx * 500 - 750, minZ = cz * 500 - 750;
    const sx0 = Math.floor((minX + 250) / 2500), sx1 = Math.floor((minX + 1500 + 250) / 2500);
    const sz0 = Math.floor((minZ + 250) / 2500), sz1 = Math.floor((minZ + 1500 + 250) / 2500);
    const out = [], seen = new Set(), jobs = [];
    for (let sz = sz0; sz <= sz1; sz++) for (let sx = sx0; sx <= sx1; sx++)
      jobs.push(loadSuper(sx, sz));
    for (const sup of await Promise.all(jobs))
      for (const s of sup?.crossings || []) {
        if (seen.has(s.id)) continue;
        seen.add(s.id);
        out.push(s);
      }
    return out;
  }
  return { init, getWindow };
}

const mesh = () => ({ positions: [], normals: [], uvs: [], colors: [], indices: [] });
const COL = {
  yellow: [0.92, 0.72, 0.10], black: [0.10, 0.10, 0.11], grey: [0.55, 0.55, 0.53],
  redDark: [0.35, 0.08, 0.07], white: [0.93, 0.92, 0.90], red: [0.80, 0.16, 0.12],
  deck: [0.42, 0.38, 0.33],
};

export function buildCrossings(world, sites) {
  const kinds = { crossing: mesh() };
  const m = kinds.crossing;
  const stats = { sites: 0, units: 0, skippedUnits: 0, tris: 0 };
  const colliders = [];
  const inWin = (x, z) => Math.abs(x - world.center.cx * 500) < 760 &&
    Math.abs(z - world.center.cz * 500) < 760;
  const quad = (a, b, c, d, color) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const q = m.positions.length / 3;
    for (const p of [a, b, c, d]) {
      m.positions.push(...p); m.normals.push(nx, ny, nz);
      m.uvs.push(p[0] / 4, p[1] / 4); m.colors.push(...color, 1);
    }
    m.indices.push(q, q + 1, q + 2, q, q + 2, q + 3);
  };
  // 向き付き箱（yaw=局所x軸）
  const box = (cx, cy, cz, sx, sy, sz, yaw, color) => {
    const ux = Math.cos(yaw), uz = Math.sin(yaw), vx = -Math.sin(yaw), vz = Math.cos(yaw);
    const P = (a, b, c) => [cx + a * ux + c * vx, cy + b, cz + a * uz + c * vz];
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    quad(P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz), color);
    quad(P(hx, -hy, -hz), P(-hx, -hy, -hz), P(-hx, hy, -hz), P(hx, hy, -hz), color);
    quad(P(hx, -hy, hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(hx, hy, hz), color);
    quad(P(-hx, -hy, -hz), P(-hx, -hy, hz), P(-hx, hy, hz), P(-hx, hy, -hz), color);
    quad(P(-hx, hy, hz), P(hx, hy, hz), P(hx, hy, -hz), P(-hx, hy, -hz), color);
  };
  // 2点間の角柱（遮断桿・警標の斜材）
  const beam = (a, b, w, color) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const ux = dx / len, uy = dy / len, uz = dz / len;
    let px = -uz, pz = ux;
    const pl = Math.hypot(px, pz) || 1; px /= pl; pz /= pl;
    const qx = uy * pz, qy = uz * px - ux * pz, qz = -uy * px;
    const corners = (p) => [
      [p[0] + px * w, p[1], p[2] + pz * w], [p[0] - px * w, p[1], p[2] - pz * w],
      [p[0] + qx * w, p[1] + qy * w, p[2] + qz * w], [p[0] - qx * w, p[1] - qy * w, p[2] - qz * w]];
    const A = corners(a), B = corners(b);
    for (const [i, j] of [[0, 2], [2, 1], [1, 3], [3, 0]])
      quad(A[i], B[i], B[j], A[j], color);
  };

  for (const site of sites || []) {
    const [cx, cz] = site.center;
    if (!inWin(cx, cz)) continue;
    const units = site.estimated?.equipment || [];
    if (!units.length) continue;
    stats.sites++;
    // 踏切舗装（推定標示）: 道路方向×線路占有の帯＋停止線
    if (site.road) {
      const [urx, urz] = site.road.dir;
      const px = -urz, pz = urx;
      const angle = (site.estimated.angleDeg || 90) * Math.PI / 180;
      const halfAlong = ((site.trackSpread || 0) / 2 + 2.3) / Math.max(0.42, Math.sin(angle));
      const b = 2.75;
      const gy = world.heightAt(cx, cz, world.tri(cx, cz)) + 0.04;
      const P = (along, across, y = gy) => [cx + urx * along + px * across, y, cz + urz * along + pz * across];
      quad(P(-halfAlong, -b), P(halfAlong, -b), P(halfAlong, b), P(-halfAlong, b), COL.deck);
      for (const s of [-1, 1]) { // 停止線（進入側の左半分）
        const a0 = s * (halfAlong + 1.6);
        quad(P(a0, 0, gy + 0.01), P(a0 + s * 0.45, 0, gy + 0.01),
          P(a0 + s * 0.45, -s * b, gy + 0.01), P(a0, -s * b, gy + 0.01), COL.white);
      }
    }
    for (const u of units) {
      if (!inWin(u.x, u.z)) continue;
      const gy = world.heightAt(u.x, u.z, world.tri(u.x, u.z));
      // 建物内・線路上には置かない（配置前検証）
      const col = world.collisionAt(u.x, u.z, gy + 0.5, 0.3);
      if (col && (col.kind === 'building' || col.kind === 'rail')) { stats.skippedUnits++; continue; }
      const yaw = Math.atan2(u.face[1], u.face[0]); // 局所x=正面方向
      box(u.x, gy + 0.35, u.z, 0.55, 0.7, 0.55, yaw, COL.grey); // 基部
      box(u.x, gy + 1.9, u.z, 0.16, 3.2, 0.16, yaw, COL.yellow); // 警報機柱
      box(u.x, gy + 0.9, u.z, 0.20, 0.5, 0.20, yaw, COL.black); // 黒帯
      // 警報灯（消灯）: 正面へ2灯
      const fx = u.face[0], fz = u.face[1], px = -fz, pz = fx;
      box(u.x + fx * 0.14, gy + 3.05, u.z + fz * 0.14, 0.18, 0.42, 0.85, yaw, COL.black);
      for (const s of [-1, 1])
        box(u.x + fx * 0.26 + px * s * 0.22, gy + 3.05, u.z + fz * 0.26 + pz * s * 0.22,
          0.10, 0.26, 0.26, yaw, COL.redDark);
      // 踏切警標（×標識、簡易）
      const top = [u.x, gy + 3.95, u.z];
      beam([top[0] - px * 0.55, top[1] - 0.4, top[2] - pz * 0.55],
        [top[0] + px * 0.55, top[1] + 0.4, top[2] + pz * 0.55], 0.07, COL.yellow);
      beam([top[0] - px * 0.55, top[1] + 0.4, top[2] - pz * 0.55],
        [top[0] + px * 0.55, top[1] - 0.4, top[2] + pz * 0.55], 0.07, COL.yellow);
      // 遮断桿（上げ固定: ほぼ垂直、道路側へわずかに傾く。赤白縞）
      if (u.armLength > 0) {
        const towardRoad = [-px * Math.sign((cx - u.x) * px + (cz - u.z) * pz || 1),
          -pz * Math.sign((cx - u.x) * px + (cz - u.z) * pz || 1)];
        const base = [u.x, gy + 1.0, u.z];
        const segs = Math.max(2, Math.round(u.armLength / 0.8));
        for (let i = 0; i < segs; i++) {
          const t0 = i / segs, t1 = (i + 1) / segs;
          const P = (t) => [base[0] + towardRoad[0] * Math.sin(0.14) * u.armLength * t,
            base[1] + Math.cos(0.14) * u.armLength * t,
            base[2] + towardRoad[1] * Math.sin(0.14) * u.armLength * t];
          beam(P(t0), P(t1), 0.055, i % 2 ? COL.white : COL.red);
        }
      }
      colliders.push({ x: u.x, z: u.z, id: site.id });
      stats.units++;
    }
  }
  stats.tris = m.indices.length / 3;
  if (!stats.sites) return null;
  return { kinds, stats, colliders };
}
