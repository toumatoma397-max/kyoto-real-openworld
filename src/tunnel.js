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

// 内壁・坑口・照明帯。アンダーパス(B/C)と山岳(A)で坑口の作りを分ける:
// B/Cは上の線路・道路の盛土に干渉しない面壁+翼壁（高さは内側の地表面で
// 頭打ち）、Aはアーチ縁取り。面同士は最低数cm離し、同一面の二重描画を
// しない（z-fighting対策。素材側のdepthBiasはmain.js）。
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
  const shade = (color, f) => color.map((v) => v * f);
  // 向き付き箱（面壁パネル用。yaw=局所x軸の向き）
  const box = (cx, cy, cz, sx, sy, sz, yaw, color) => {
    const ux = Math.cos(yaw), uz = Math.sin(yaw), vx = -Math.sin(yaw), vz = Math.cos(yaw);
    const P = (a, b, c) => [cx + a * ux + c * vx, cy + b, cz + a * uz + c * vz];
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    quad(kinds.tunnelShell, P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz), color);
    quad(kinds.tunnelShell, P(hx, -hy, -hz), P(-hx, -hy, -hz), P(-hx, hy, -hz), P(hx, hy, -hz), shade(color, 0.8));
    quad(kinds.tunnelShell, P(hx, -hy, hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(hx, hy, hz), shade(color, 0.9));
    quad(kinds.tunnelShell, P(-hx, -hy, -hz), P(-hx, -hy, hz), P(-hx, hy, hz), P(-hx, hy, -hz), shade(color, 0.9));
    quad(kinds.tunnelShell, P(-hx, hy, hz), P(hx, hy, hz), P(hx, hy, -hz), P(-hx, hy, -hz), shade(color, 1.05));
  };

  for (const l of world.lines) {
    if (!l.tunnel) continue;
    stats.tunnels++;
    const roadHw = l.w / 2, hw = roadHw + 0.9; // 内壁は路肩の外（推定）
    const clear = (l.clearance || 4.5) + 0.4;
    // 内壁は暗めのコンクリート。白く明るすぎた反省（実機指摘）
    const wallC = l.tunnelCls === 'A' ? [0.36, 0.35, 0.32] : [0.33, 0.33, 0.31];
    const lowC = shade(wallC, 0.62); // 下部は汚れ・タイヤ跡で暗い帯
    const ceilC = [0.20, 0.20, 0.19];
    const shoulderC = [0.17, 0.17, 0.17];
    let profile;
    if (l.tunnelCls === 'A') { // アーチ断面
      profile = [[-hw, -0.4, lowC], [-hw, 1.0, lowC], [-hw, 2.0, wallC]];
      for (let i = 1; i < 6; i++) {
        const a = Math.PI - Math.PI * i / 6;
        profile.push([Math.cos(a) * hw, 2.0 + Math.sin(a) * (clear - 2.0), ceilC]);
      }
      profile.push([hw, 2.0, wallC], [hw, 1.0, lowC], [hw, -0.4, lowC]);
    } else { // 箱型断面（浅い覆蓋・アンダーパス）
      profile = [[-hw, -0.4, lowC], [-hw, 1.0, lowC], [-hw, clear, wallC],
        [hw, clear, ceilC], [hw, 1.0, wallC], [hw, -0.4, lowC]];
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
    const total = acc || 1;
    const frameAt = (i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
      return { px: -dz / len, pz: dx / len, tx: dx / len, tz: dz / len, yaw: Math.atan2(dz, dx) };
    };
    const vertAt = (i, [off, h]) => {
      const f = frameAt(i), p = pts[i];
      return [p.x + f.px * off, p.y + h, p.z + f.pz * off];
    };
    // 坑口から奥ほど暗く（実ライトなしで奥行きを出す）
    const depthShade = (d) => {
      const dp = Math.min(d, total - d);
      return 0.5 + 0.5 * Math.exp(-dp / 16);
    };
    for (let i = 1; i < pts.length; i++) {
      if (!inWin((pts[i].x + pts[i - 1].x) / 2, (pts[i].z + pts[i - 1].z) / 2)) continue;
      const f = depthShade((pts[i].d + pts[i - 1].d) / 2);
      for (let j = 1; j < profile.length; j++) {
        quad(kinds.tunnelShell,
          vertAt(i - 1, profile[j - 1]), vertAt(i, profile[j - 1]),
          vertAt(i, profile[j]), vertAt(i - 1, profile[j]),
          shade(profile[j][2], f));
      }
      // 路肩（車道端〜内壁）。地形が覗かないよう路面より2cm上、暗い舗装
      for (const s of [-1, 1]) {
        quad(kinds.tunnelShell,
          vertAt(i - 1, [s * roadHw, 0.10]), vertAt(i, [s * roadHw, 0.10]),
          vertAt(i, [s * hw, 0.02]), vertAt(i - 1, [s * hw, 0.02]),
          shade(shoulderC, f));
      }
    }
    // 監査路・外側線・長大トンネルの非常口表示と換気ファン（すべて推定配置）
    const long = total >= 800, mark = [0.62, 0.62, 0.58];
    for (let i = 1; i < pts.length; i++) {
      if (!inWin(pts[i].x, pts[i].z)) continue;
      const f = depthShade((pts[i].d + pts[i - 1].d) / 2);
      for (const s of [-1, 1]) {
        const strip = (o0, h0, o1, h1, color) => quad(kinds.tunnelShell,
          vertAt(i - 1, [s * o0, h0]), vertAt(i, [s * o0, h0]), vertAt(i, [s * o1, h1]), vertAt(i - 1, [s * o1, h1]), color);
        strip(hw - 0.45, 0.02, hw - 0.45, 0.24, shade([0.4, 0.4, 0.38], f)); // 監査路の段
        strip(hw - 0.45, 0.24, hw - 0.02, 0.24, shade([0.3, 0.3, 0.29], f));
        strip(roadHw - 0.25, 0.115, roadHw - 0.1, 0.115, shade(mark, f)); // 外側線
      }
    }
    if (long) {
      const every = (step, offset, draw) => {
        for (let i = 1; i < pts.length; i++) {
          const n = Math.floor((pts[i].d - offset) / step);
          if (n > Math.floor((pts[i - 1].d - offset) / step) && n >= 0 && pts[i].d < total - 40 && inWin(pts[i].x, pts[i].z)) draw(i);
        }
      };
      every(200, 100, (i) => { // 左側通行: 進行方向左の壁の緑色表示（両方向）
        for (const s of [-1, 1]) quad(kinds.tunnelLight,
          vertAt(i - 1, [s * (hw - 0.04), 1.55]), vertAt(i, [s * (hw - 0.04), 1.55]),
          vertAt(i, [s * (hw - 0.04), 2.05]), vertAt(i - 1, [s * (hw - 0.04), 2.05]), [0.08, 0.6, 0.25]);
        stats.exits = (stats.exits || 0) + 1;
      });
      every(150, 75, (i) => {
        const f = frameAt(i), p = pts[i];
        for (const s of [-1, 1]) box(p.x + f.px * s * 1.3, p.y + clear - 0.45, p.z + f.pz * s * 1.3, 2.2, 0.5, 0.5, f.yaw, [0.22, 0.23, 0.24]);
        stats.fans = (stats.fans || 0) + 1;
      });
    }
    // 照明帯（天井の器具箱+発光面。面は天井から20cm離してチカチカ回避）
    for (let i = 1; i < pts.length; i++) {
      const midD = (pts[i].d + pts[i - 1].d) / 2;
      // 坑口から60mは密に(入口の明るさの緩和・推定)、奥は15m間隔
      const nearPortal = Math.min(midD, total - midD) < 60;
      if (!nearPortal && midD % 15 > 5) continue;
      if (!inWin(pts[i].x, pts[i].z)) continue;
      const f = frameAt(i);
      const c = (p, off, h) => [p.x + f.px * off, p.y + h, p.z + f.pz * off];
      const a = pts[i - 1], b = pts[i];
      // 器具の側面・下面（暗い金属）
      for (const s of [-1, 1]) quad(kinds.tunnelShell,
        c(a, s * 0.34, clear - 0.02), c(b, s * 0.34, clear - 0.02),
        c(b, s * 0.34, clear - 0.20), c(a, s * 0.34, clear - 0.20), [0.16, 0.16, 0.16]);
      quad(kinds.tunnelLight,
        c(a, -0.30, clear - 0.20), c(a, 0.30, clear - 0.20),
        c(b, 0.30, clear - 0.20), c(b, -0.30, clear - 0.20),
        [0.82, 0.75, 0.58]);
      stats.lightBands++;
    }
    // 坑口（鎖の端のみ）
    for (const end of [0, 1]) {
      if (!l.portals?.[end]) continue;
      const pi = end ? pts.length - 1 : 0;
      const p = pts[pi];
      if (!inWin(p.x, p.z)) continue;
      const f = frameAt(pi);
      const out = end ? 1 : -1; // 外向き（取付道路側）
      const ox = f.tx * out, oz = f.tz * out;
      const yaw = f.yaw + Math.PI / 2; // 間口方向
      const conc = [0.44, 0.43, 0.40];
      const trim = [0.30, 0.30, 0.28];
      // 面壁の高さ: 内側10mの地表面（盛土・山の上面）で頭打ちし、
      // 上の線路・道路へ突き出さない。最低でも開口+0.55mは確保
      const inX = p.x - ox * 10, inZ = p.z - oz * 10;
      const cover = world.tri ? world.tri(inX, inZ) - p.y : clear + 1.2;
      const topH = Math.max(clear + 0.55, Math.min(clear + 1.5, cover + 0.2));
      const faceOff = 0.30; // 内壁端面から外へ離す（同一面回避）
      const fx = p.x + ox * faceOff, fz = p.z + oz * faceOff;
      const sideW = 1.7; // 面壁の横幅（開口の外側）
      for (const s of [-1, 1]) {
        const cxp = fx + f.px * s * (hw + sideW / 2), czp = fz + f.pz * s * (hw + sideW / 2);
        box(cxp, p.y + topH / 2 - 0.2, czp, sideW, topH + 0.4, 0.55, yaw, conc);
        // 開口縁の面取り帯（内壁との継ぎ目を隠す）
        const ex = fx + f.px * s * (hw + 0.12), ez = fz + f.pz * s * (hw + 0.12);
        box(ex, p.y + clear / 2, ez, 0.24, clear, 0.62, yaw, trim);
      }
      // 上部面壁（まぐさ）。開口上端clearからtopHまで
      box(fx, p.y + (clear + topH) / 2, fz, (hw + sideW) * 2, topH - clear, 0.55, yaw, conc);
      // 天端の笠木（少し張り出して雨垂れ・輪郭を出す）
      box(fx + ox * 0.06, p.y + topH + 0.07, fz + oz * 0.06,
        (hw + sideW) * 2 + 0.24, 0.14, 0.72, yaw, trim);
      if (l.tunnelCls === 'A') { // アーチ縁取り帯
        const arch = [];
        arch.push([-hw, 0], [-hw, 2.0]);
        for (let i = 1; i < 6; i++) {
          const a = Math.PI - Math.PI * i / 6;
          arch.push([Math.cos(a) * hw, 2.0 + Math.sin(a) * (clear - 2.0)]);
        }
        arch.push([hw, 2.0], [hw, 0]);
        for (let i = 1; i < arch.length; i++) {
          const [o0, h0] = arch[i - 1], [o1, h1] = arch[i];
          const grow = (o, h, g) => {
            const so = Math.sign(o || 1) * (Math.abs(o) + g);
            return [fx + f.px * so, p.y + h + (h > 2 ? g * 0.7 : 0), fz + f.pz * so];
          };
          quad(kinds.tunnelShell, grow(o0, h0, 0), grow(o1, h1, 0),
            grow(o1, h1, 0.5), grow(o0, h0, 0.5), trim);
        }
      }
      // 翼壁（擁壁）: 面壁端から取付道路側へ斜めに開き、高さは地形へ
      // なじませて下げる。厚みを持たせ同一面の二重描画をしない
      for (const s of [-1, 1]) {
        const bx0 = fx + f.px * s * (hw + sideW), bz0 = fz + f.pz * s * (hw + sideW);
        const len = 6.5, flare = 0.38; // 外へ開く角度（推定意匠）
        const dx = ox * Math.cos(flare) + f.px * s * Math.sin(flare);
        const dz = oz * Math.cos(flare) + f.pz * s * Math.sin(flare);
        const bx1 = bx0 + dx * len, bz1 = bz0 + dz * len;
        const g1 = world.tri ? world.tri(bx1, bz1) : p.y;
        const top0 = p.y + topH - 0.15;
        const top1 = Math.max(p.y + 1.1, Math.min(top0 - 0.6, g1 + 0.55));
        const nx = -dz, nz = dx; // 壁面法線（水平）
        for (const t of [-0.22, 0.22]) {
          quad(kinds.tunnelShell,
            [bx0 + nx * t, p.y - 0.5, bz0 + nz * t],
            [bx1 + nx * t, Math.min(p.y, g1) - 0.5, bz1 + nz * t],
            [bx1 + nx * t, top1, bz1 + nz * t],
            [bx0 + nx * t, top0, bz0 + nz * t], shade(conc, t > 0 ? 1 : 0.82));
        }
        quad(kinds.tunnelShell,
          [bx0 - nx * 0.22, top0, bz0 - nz * 0.22], [bx1 - nx * 0.22, top1, bz1 - nz * 0.22],
          [bx1 + nx * 0.22, top1, bz1 + nz * 0.22], [bx0 + nx * 0.22, top0, bz0 + nz * 0.22], trim);
      }
      // 名板（実名があるトンネルのみ。文字は未実装で板のみ）
      if (l.name) {
        box(fx + ox * 0.34, p.y + clear + (topH - clear) / 2, fz + oz * 0.34,
          Math.min(3.2, hw * 1.2), Math.min(0.55, (topH - clear) * 0.8), 0.08, yaw,
          [0.13, 0.15, 0.17]);
      }
      stats.portals++;
    }
  }
  for (const m of Object.values(kinds)) stats.tris += m.indices.length / 3;
  if (!stats.tunnels) return null;
  return { kinds, stats };
}
