// 地形・道路の形状生成（描画エンジン非依存）。9区画を一括処理し、継ぎ目と重複を構造的に無くす
export const CHUNK = 500, CELL = 5;
const MIN = -750, N = 301, LIFT = 0.08, SP = 2.5;
const ROAD_W = { motorway: 14, trunk: 12, primary: 10, secondary: 8, tertiary: 7, unclassified: 5.5, residential: 5, service: 3.5, living_street: 4, pedestrian: 4, footway: 2, path: 1.8, cycleway: 2, steps: 2, track: 3 };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const yes = (v) => v !== undefined && v !== 'no';

export function buildWorld(tiles) {
  // 1) DEMを1枚に結合
  const raw = new Float32Array(N * N);
  for (const t of tiles) {
    const [x0, z0] = t.bounds_xz;
    const oi = Math.round((x0 - MIN) / CELL), oj = Math.round((z0 - MIN) / CELL);
    t.dem.rows_z_asc.forEach((row, j) => row.forEach((h, i) => { raw[(oj + j) * N + oi + i] = h; }));
  }
  // 描画三角形(a,c,b / b,c,d)と同じ補間
  const tri = (g, x, z) => {
    const fx = clamp((x - MIN) / CELL, 0, N - 1.001), fz = clamp((z - MIN) / CELL, 0, N - 1.001);
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, a = j * N + i;
    return u + v <= 1 ? g[a] + (g[a + 1] - g[a]) * u + (g[a + N] - g[a]) * v
      : g[a + N + 1] + (g[a + N] - g[a + N + 1]) * (1 - u) + (g[a + 1] - g[a + N + 1]) * (1 - v);
  };
  // 2) 線要素をidで重複排除し、2.5m以下に分割して縦断を作る
  const lines = [], seen = new Set();
  for (const t of tiles) for (const f of t.features) {
    const tg = f.tags || {};
    if (!f.pts || f.pts.length < 2 || seen.has(f.id)) continue;
    let kind, w;
    if (f.kind === 'highway') { kind = 'road'; w = ROAD_W[tg.highway] || 5; }
    else if (f.kind === 'railway' && tg.railway === 'rail') { kind = 'rail'; w = 3.6; }
    else if (f.kind === 'waterway') { kind = 'water'; w = 4; }
    else continue;
    seen.add(f.id);
    if (yes(tg.area) || (yes(tg.tunnel) && tg.tunnel !== 'building_passage')) continue;
    const p = [f.pts[0]];
    for (let k = 1; k < f.pts.length; k++) {
      const [ax, az] = f.pts[k - 1], [bx, bz] = f.pts[k];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / SP));
      for (let s = 1; s <= n; s++) p.push([ax + (bx - ax) * s / n, az + (bz - az) * s / n]);
    }
    const bridge = yes(tg.bridge), h = p.map(([x, z]) => tri(raw, x, z));
    let y;
    if (bridge) { // 橋は両端を直線で結ぶ
      const d = [0];
      for (let k = 1; k < p.length; k++) d.push(d[k - 1] + Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]));
      y = p.map((_, k) => h[0] + (h[h.length - 1] - h[0]) * d[k] / (d[d.length - 1] || 1));
    } else { // 縦断の平滑化（端点は固定）
      y = h.map((v, k) => {
        const r = Math.min(3, k, h.length - 1 - k);
        let s = 0;
        for (let m = -r; m <= r; m++) s += h[k + m];
        return s / (2 * r + 1);
      });
    }
    lines.push({ kind, w, p, y, bridge });
  }
  // 3) 道路の下の地形を路面高さへ整地（橋は除く）
  const carved = new Float32Array(N * N).fill(Infinity);
  for (const l of lines) {
    if (l.bridge || l.kind === 'water') continue; // 川は整地しない（岸が削れて道が浮くため）
    const R = l.w / 2 + CELL * Math.SQRT2 + SP / 2;
    l.p.forEach(([x, z], k) => {
      for (let j = Math.max(0, Math.ceil((z - R - MIN) / CELL)); j <= Math.min(N - 1, Math.floor((z + R - MIN) / CELL)); j++)
        for (let i = Math.max(0, Math.ceil((x - R - MIN) / CELL)); i <= Math.min(N - 1, Math.floor((x + R - MIN) / CELL)); i++)
          if (Math.hypot(MIN + i * CELL - x, MIN + j * CELL - z) <= R) carved[j * N + i] = Math.min(carved[j * N + i], l.y[k]);
    });
  }
  const grid = raw.map((v, k) => (carved[k] === Infinity ? v : carved[k]));
  // 4) 区画ごと・素材ごとに1メッシュへ結合
  const chunks = new Map();
  const get = (cx, cz) => {
    const key = `${cx},${cz}`;
    if (!chunks.has(key)) chunks.set(key, { road: mesh(), rail: mesh(), water: mesh(), terrain: mesh(), skirt: mesh() });
    return chunks.get(key);
  };
  function mesh() { return { positions: [], normals: [], uvs: [], indices: [] }; }
  const vert = (m, x, y, z, nx = 0, ny = 1, nz = 0) => {
    m.positions.push(x, y, z); m.normals.push(nx, ny, nz); m.uvs.push(x / 4, z / 4);
    return m.positions.length / 3 - 1;
  };
  for (let cz = -1; cz <= 1; cz++) for (let cx = -1; cx <= 1; cx++) {
    const m = get(cx, cz).terrain, i0 = (cx + 1) * 100, j0 = (cz + 1) * 100;
    for (let j = j0; j <= j0 + 100; j++) for (let i = i0; i <= i0 + 100; i++) {
      const a = grid[j * N + Math.max(0, i - 1)], b = grid[j * N + Math.min(N - 1, i + 1)];
      const c = grid[Math.max(0, j - 1) * N + i], d = grid[Math.min(N - 1, j + 1) * N + i];
      const nx = a - b, ny = 2 * CELL, nz = c - d, len = Math.hypot(nx, ny, nz);
      vert(m, MIN + i * CELL, grid[j * N + i], MIN + j * CELL, nx / len, ny / len, nz / len);
    }
    for (let j = 0; j < 100; j++) for (let i = 0; i < 100; i++) {
      const a = j * 101 + i, b = a + 1, c = a + 101, d = c + 1;
      m.indices.push(a, c, b, b, c, d);
    }
  }
  const hash = new Map(); // 接地判定用（10mマス）
  for (const l of lines) {
    const off = l.kind === 'water' ? 0.05 : l.kind === 'rail' ? LIFT + 0.03 : LIFT;
    const side = l.p.map(([x, z], k) => {
      const a = l.p[Math.max(0, k - 1)], b = l.p[Math.min(l.p.length - 1, k + 1)];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [-(b[1] - a[1]) / len * l.w / 2, (b[0] - a[0]) / len * l.w / 2];
    });
    for (let k = 1; k < l.p.length; k++) {
      const [ax, az] = l.p[k - 1], [bx, bz] = l.p[k], [sx, sz] = side[k - 1], [tx, tz] = side[k];
      const cx = Math.round((ax + bx) / 2 / CHUNK), cz = Math.round((az + bz) / 2 / CHUNK);
      if (Math.abs(cx) > 1 || Math.abs(cz) > 1) continue; // 3x3の外は描かない
      const m = get(cx, cz)[l.kind], y0 = l.y[k - 1] + off, y1 = l.y[k] + off;
      const v = vert(m, ax + sx, y0, az + sz);
      vert(m, ax - sx, y0, az - sz); vert(m, bx + tx, y1, bz + tz); vert(m, bx - tx, y1, bz - tz);
      m.indices.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
      if (l.kind !== 'road') continue;
      if (!l.bridge) for (const sg of [1, -1]) { // 浮いた路肩は側面の壁で塞ぐ
        const e0x = ax + sg * sx, e0z = az + sg * sz, e1x = bx + sg * tx, e1z = bz + sg * tz;
        const g0 = tri(grid, e0x, e0z), g1 = tri(grid, e1x, e1z);
        if (y0 - g0 < 0.2 && y1 - g1 < 0.2) continue;
        const s2 = get(cx, cz).skirt, len = Math.hypot(sx, sz) || 1, nx = sg * sx / len, nz = sg * sz / len;
        const q = vert(s2, e0x, y0, e0z, nx, 0, nz);
        vert(s2, e1x, y1, e1z, nx, 0, nz); vert(s2, e0x, g0 - 0.1, e0z, nx, 0, nz); vert(s2, e1x, g1 - 0.1, e1z, nx, 0, nz);
        if (sg > 0) s2.indices.push(q, q + 2, q + 1, q + 1, q + 2, q + 3);
        else s2.indices.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
      }
      const key = `${Math.floor((ax + bx) / 20)},${Math.floor((az + bz) / 20)}`;
      if (!hash.has(key)) hash.set(key, []);
      hash.get(key).push([ax, az, bx, bz, y0, y1, l.w / 2]);
    }
  }
  // 路面があれば路面、なければ地形。prevYに近い面を選ぶので橋の下も通れる
  function heightAt(x, z, prevY) {
    let best = tri(grid, x, z);
    const ref = prevY ?? best;
    let road = null;
    const gx = Math.floor(x / 10), gz = Math.floor(z / 10);
    for (let i = gx - 1; i <= gx + 1; i++) for (let j = gz - 1; j <= gz + 1; j++)
      for (const [ax, az, bx, bz, y0, y1, hw] of hash.get(`${i},${j}`) || []) {
        const dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        if (Math.hypot(x - ax - dx * t, z - az - dz * t) > hw) continue;
        const y = y0 + (y1 - y0) * t;
        if (y - ref < 1 && (road === null || Math.abs(y - ref) < Math.abs(road - ref))) road = y;
      }
    return road !== null && road >= best - 0.01 ? road : best;
  }
  return { chunks, heightAt, lines, grid, tri: (x, z) => tri(grid, x, z) };
}
