// トンネル内壁・坑口・照明帯（調査 TUNNEL_CROSSING_RESEARCH §1.5 T1中心）。
// 中心線・坑口は実データ（data/tunnels/）、内空寸法・分類・照明配置は推定。
// 路面・判定は world.js が同一中心線から作る（描画=判定）。ここは見た目のみ。
// 実ライトは増やさない: 照明帯は発光素材、暗さは暗い頂点色で表現する。

export function createTunnelLoader(fetchJson) {
  const doFetch = fetchJson || (async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    return res.json();
  });
  let manifest = null;
  const superFile = new Map(), superCache = new Map();
  async function init() {
    if (!manifest) {
      manifest = await doFetch('./data/tunnels/manifest.json?v=tunnel1');
      for (const s of manifest.supers) superFile.set(`${s.sx},${s.sz}`, s.file);
    }
    return manifest;
  }
  function loadSuper(sx, sz) {
    const key = `${sx},${sz}`;
    if (!superCache.has(key)) {
      const file = superFile.get(key);
      if (!file) return Promise.resolve(null);
      superCache.set(key, doFetch(`./data/tunnels/${file}?v=tunnel1`)
        .catch((err) => { superCache.delete(key); throw err; }));
    }
    return superCache.get(key);
  }
  // 中心区画の3x3窓にかかるsupertile分のトンネルを集める（id重複排除）
  async function getWindow(cx, cz) {
    await init();
    const minX = cx * 500 - 750, minZ = cz * 500 - 750;
    const sx0 = Math.floor((minX + 250) / 2500), sx1 = Math.floor((minX + 1500 + 250) / 2500);
    const sz0 = Math.floor((minZ + 250) / 2500), sz1 = Math.floor((minZ + 1500 + 250) / 2500);
    const out = [], seen = new Set();
    const jobs = [];
    for (let sz = sz0; sz <= sz1; sz++) for (let sx = sx0; sx <= sx1; sx++)
      jobs.push(loadSuper(sx, sz));
    for (const sup of await Promise.all(jobs)) {
      for (const t of sup?.tunnels || []) {
        if (seen.has(t.id)) continue;
        seen.add(t.id);
        out.push(t);
      }
    }
    return out;
  }
  return { init, getWindow };
}

const mesh = () => ({ positions: [], normals: [], uvs: [], colors: [], indices: [] });

export function buildTunnelShell(world) {
  const kinds = { tunnelShell: mesh(), tunnelLight: mesh() };
  const stats = { tunnels: 0, portals: 0, lightBands: 0, tris: 0 };
  const inWin = (x, z) => Math.abs(x - world.center.cx * 500) < 770 &&
    Math.abs(z - world.center.cz * 500) < 770;
  const quad = (m, a, b, c, d, color) => {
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
  // 向き付き箱（坑口フレーム用。yaw=局所x軸の向き）
  const box = (cx, cy, cz, sx, sy, sz, yaw, color) => {
    const ux = Math.cos(yaw), uz = Math.sin(yaw), vx = -Math.sin(yaw), vz = Math.cos(yaw);
    const P = (a, b, c) => [cx + a * ux + c * vx, cy + b, cz + a * uz + c * vz];
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    quad(kinds.tunnelShell, P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz), color);
    quad(kinds.tunnelShell, P(hx, -hy, -hz), P(-hx, -hy, -hz), P(-hx, hy, -hz), P(hx, hy, -hz), color);
    quad(kinds.tunnelShell, P(hx, -hy, hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(hx, hy, hz), color);
    quad(kinds.tunnelShell, P(-hx, -hy, -hz), P(-hx, -hy, hz), P(-hx, hy, hz), P(-hx, hy, -hz), color);
    quad(kinds.tunnelShell, P(-hx, hy, hz), P(hx, hy, hz), P(hx, hy, -hz), P(-hx, hy, -hz), color);
  };

  for (const l of world.lines) {
    if (!l.tunnel) continue;
    stats.tunnels++;
    const hw = l.w / 2 + 0.9; // 内壁は路肩の外（推定）
    const clear = (l.clearance || 4.5) + 0.4;
    // 断面プロファイル [横オフセット, 高さ, 色]（左下→右下）
    const wallC = l.tunnelCls === 'A' ? [0.58, 0.56, 0.51] : [0.52, 0.51, 0.48];
    const ceilC = [0.40, 0.39, 0.37];
    let profile;
    if (l.tunnelCls === 'A') { // アーチ断面
      profile = [[-hw, -0.4, wallC], [-hw, 2.0, wallC]];
      for (let i = 1; i < 6; i++) {
        const a = Math.PI - Math.PI * i / 6;
        profile.push([Math.cos(a) * hw, 2.0 + Math.sin(a) * (clear - 2.0), ceilC]);
      }
      profile.push([hw, 2.0, wallC], [hw, -0.4, wallC]);
    } else { // 箱型断面（浅い覆蓋・アンダーパス）
      profile = [[-hw, -0.4, wallC], [-hw, clear, ceilC], [hw, clear, ceilC], [hw, -0.4, wallC]];
    }
    // 中心線を約5m間隔で辿り断面を押し出す
    const pts = [];
    let acc = 0, lastAcc = -5;
    for (let k = 0; k < l.p.length; k++) {
      if (k > 0) acc += Math.hypot(l.p[k][0] - l.p[k - 1][0], l.p[k][1] - l.p[k - 1][1]);
      if (acc - lastAcc >= 5 || k === l.p.length - 1) {
        pts.push({ x: l.p[k][0], z: l.p[k][1], y: l.y[k], d: acc });
        lastAcc = acc;
      }
    }
    const frameAt = (i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
      return { px: -dz / len, pz: dx / len, yaw: Math.atan2(dz, dx) };
    };
    const vertAt = (i, [off, h]) => {
      const f = frameAt(i), p = pts[i];
      return [p.x + f.px * off, p.y + h, p.z + f.pz * off];
    };
    for (let i = 1; i < pts.length; i++) {
      if (!inWin((pts[i].x + pts[i - 1].x) / 2, (pts[i].z + pts[i - 1].z) / 2)) continue;
      for (let j = 1; j < profile.length; j++) {
        quad(kinds.tunnelShell,
          vertAt(i - 1, profile[j - 1]), vertAt(i, profile[j - 1]),
          vertAt(i, profile[j]), vertAt(i - 1, profile[j]),
          profile[j][2]);
      }
    }
    // 照明帯（天井、20m間隔・長さ4m。配置は推定）
    for (let i = 1; i < pts.length; i++) {
      const midD = (pts[i].d + pts[i - 1].d) / 2;
      if (midD % 20 > 5) continue;
      if (!inWin(pts[i].x, pts[i].z)) continue;
      const f = frameAt(i);
      const c = (p, off, h) => [p.x + f.px * off, p.y + h, p.z + f.pz * off];
      quad(kinds.tunnelLight,
        c(pts[i - 1], -0.3, clear - 0.05), c(pts[i - 1], 0.3, clear - 0.05),
        c(pts[i], 0.3, clear - 0.05), c(pts[i], -0.3, clear - 0.05),
        [1.0, 0.92, 0.72]);
      stats.lightBands++;
    }
    // 坑口フレーム（鎖の端のみ。面壁+翼壁で地形との隙間を隠す）
    for (const end of [0, 1]) {
      if (!l.portals?.[end]) continue;
      const p = end ? pts[pts.length - 1] : pts[0];
      if (!inWin(p.x, p.z)) continue;
      const f = frameAt(end ? pts.length - 1 : 0);
      const yaw = f.yaw + Math.PI / 2; // 間口方向
      const conc = [0.60, 0.58, 0.54];
      for (const s of [-1, 1]) {
        const px = p.x + f.px * s * (hw + 0.5), pz = p.z + f.pz * s * (hw + 0.5);
        box(px, p.y + clear / 2, pz, 1.0, clear + 1.2, 1.2, yaw, conc); // 側柱
        // 翼壁（外側へ斜めに開く）
        const wx = px + f.px * s * 1.8, wz = pz + f.pz * s * 1.8;
        box(wx, p.y + clear / 2 - 0.4, wz, 3.6, clear + 0.4, 0.7, yaw + s * 0.6, conc);
      }
      box(p.x, p.y + clear + 0.7, p.z, (hw + 1.0) * 2, 1.4, 1.2, yaw, conc); // 上梁（面壁）
      stats.portals++;
    }
  }
  for (const m of Object.values(kinds)) stats.tris += m.indices.length / 3;
  if (!stats.tunnels) return null;
  return { kinds, stats };
}
