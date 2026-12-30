// 景観: OSM土地利用ラスタ（実ポリゴン）と遠景地形（GSI標高）。
// データ生成は tools/fetch_landscape.py。土地利用コード:
//  1森林 2農地 3草地 4公園 5スポーツ 6水面 7住宅地 8商業・工業
//  9墓地 10低木 11砂・岩 12鉄道用地 0なし
import { clamp } from './util.js?v=util1';
import { seasonalGroundColor } from './season.js?v=seasonriver1';

const hash2 = (x, z) => {
  let n = Math.imul(Math.round(x * 10) | 0, 374761393) + Math.imul(Math.round(z * 10) | 0, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
};

// 地面の色。土地利用（実データ）を土台に、斜面・標高・細かいムラで
// 自然に寄せる。slope = 勾配（高さ/水平距離）、y = H0基準の標高
const PALETTE = {
  1: [0.16, 0.30, 0.15], // 森林
  2: [0.52, 0.55, 0.30], // 農地
  3: [0.38, 0.52, 0.26], // 草地
  4: [0.30, 0.50, 0.24], // 公園
  5: [0.35, 0.55, 0.27], // スポーツ（芝）
  6: [0.16, 0.34, 0.48], // 水面
  7: [0.52, 0.50, 0.45], // 住宅地の地面
  8: [0.48, 0.47, 0.45], // 商業・工業の地面
  9: [0.36, 0.44, 0.30], // 墓地
  10: [0.40, 0.47, 0.24], // 低木・荒地
  11: [0.62, 0.57, 0.47], // 砂・岩
  12: [0.42, 0.40, 0.36], // 鉄道用地
};
const FARM_ALT = [[0.58, 0.52, 0.28], [0.42, 0.56, 0.26], [0.62, 0.58, 0.36], [0.48, 0.50, 0.24]];

export function terrainColor(code, x, z, y, slope, season = 'summer') {
  let c;
  if (PALETTE[code]) c = PALETTE[code].slice();
  else if (slope > 0.35) c = [0.20, 0.34, 0.18];       // データ無しの斜面は山林
  else if (slope > 0.15) c = [0.34, 0.46, 0.26];
  else c = [0.46, 0.50, 0.38];                          // 平地はくすんだ緑灰
  if (code === 2) { // 田畑のパッチワーク（区画ごとの色差）
    const p = FARM_ALT[Math.floor(hash2(Math.floor(x / 45), Math.floor(z / 45)) * 4) % 4];
    c = [c[0] * 0.45 + p[0] * 0.55, c[1] * 0.45 + p[1] * 0.55, c[2] * 0.45 + p[2] * 0.55];
  }
  if (code !== 6) {
    // 急斜面は岩肌へ、標高が高いほど寒色に
    const rock = clamp((slope - 0.55) / 0.7, 0, 0.85);
    if (rock > 0) c = c.map((v, i) => v + ([0.45, 0.42, 0.38][i] - v) * rock);
    const high = clamp((y - 220) / 500, 0, 0.35);
    c = [c[0] * (1 - high * 0.4), c[1] * (1 - high * 0.25), c[2] * (1 + high * 0.2)];
    if ((code === 7 || code === 8) && slope > 0.3) c = [0.30, 0.42, 0.22]; // 住宅地内の斜面は緑
  }
  c = seasonalGroundColor(code, c, season, hash2(Math.floor(x / 30), Math.floor(z / 30)));
  const mottle = 0.92 + hash2(x, z) * 0.16;             // 5m格子のムラ
  const patch = 0.95 + hash2(Math.floor(x / 30), Math.floor(z / 30)) * 0.1;
  // パレットは見た目(sRGB)で決めた値。頂点色はリニアとして扱われるため
  // そのまま渡すと地面全体が白っぽく洗われる（2026-12-29実機で白一面）。
  return c.map((v) => Math.pow(clamp(v * mottle * patch, 0, 1), 2.2));
}

// ---- 土地利用ラスタの遅延読み込み（roadside.jsと同じ方式） ----
export function decodeLanduseSuper(sup) {
  const grid = new Uint8Array(sup.n * sup.n);
  sup.rows.forEach((runs, j) => {
    let i = 0;
    for (let k = 0; k < runs.length; k += 2) {
      grid.fill(runs[k], j * sup.n + i, j * sup.n + i + runs[k + 1]);
      i += runs[k + 1];
    }
  });
  return { x0: sup.x0, z0: sup.z0, cell: sup.cell, n: sup.n, grid };
}

export function createLanduseLoader(fetchJson) {
  const doFetch = fetchJson || (async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    return res.json();
  });
  let manifest = null;
  const superFile = new Map(), superCache = new Map();
  async function init() {
    if (!manifest) {
      manifest = await doFetch('./data/landuse/manifest.json?v=landscape1');
      for (const s of manifest.supers) superFile.set(`${s.sx},${s.sz}`, s.file);
    }
    return manifest;
  }
  function loadSuper(sx, sz) {
    const key = `${sx},${sz}`;
    if (!superCache.has(key)) {
      const file = superFile.get(key);
      if (!file) return Promise.resolve(null);
      superCache.set(key, doFetch(`./data/landuse/${file}?v=landscape1`)
        .then(decodeLanduseSuper)
        .catch((err) => { superCache.delete(key); throw err; }));
    }
    return superCache.get(key);
  }
  // 中心区画の3x3窓にかかる分を集め、sample(x,z)->code を返す
  async function getWindow(cx, cz) {
    await init();
    const minX = cx * 500 - 750, minZ = cz * 500 - 750;
    const sx0 = Math.floor((minX + 250) / 2500), sx1 = Math.floor((minX + 1500 + 250) / 2500);
    const sz0 = Math.floor((minZ + 250) / 2500), sz1 = Math.floor((minZ + 1500 + 250) / 2500);
    const supers = [];
    for (let sz = sz0; sz <= sz1; sz++) for (let sx = sx0; sx <= sx1; sx++) {
      const sup = await loadSuper(sx, sz);
      if (sup) supers.push(sup);
    }
    return (x, z) => {
      for (const s of supers) {
        const i = Math.floor((x - s.x0) / s.cell), j = Math.floor((z - s.z0) / s.cell);
        if (i >= 0 && i < s.n && j >= 0 && j < s.n) return s.grid[j * s.n + i];
      }
      return 0;
    };
  }
  return { init, getWindow };
}

// ---- 遠景地形（150m格子DEMのリング。1.5km窓の外側〜半径7.5km） ----
export function decodeHorizon(data) {
  const bin = atob(data.b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { ...data, dm: new Int16Array(bytes.buffer) };
}

export function createHorizonLoader(fetchJson) {
  const doFetch = fetchJson || (async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    return res.json();
  });
  let cache = null;
  return {
    load() {
      if (!cache) {
        cache = doFetch('./data/horizon.json?v=landscape1').then(decodeHorizon)
          .catch((err) => { cache = null; throw err; });
      }
      return cache;
    },
  };
}

export function buildHorizon(data, centerX, centerZ, { holeHalf = 700, radius = 7500, season = 'summer' } = {}) {
  const step = data.step;
  const heightAt = (x, z) => {
    const i = clamp(Math.round((x - data.x0) / step), 0, data.nx - 1);
    const j = clamp(Math.round((z - data.z0) / step), 0, data.nz - 1);
    return data.dm[j * data.nx + i] / 10;
  };
  const gx0 = Math.round((centerX - radius) / step) * step;
  const gz0 = Math.round((centerZ - radius) / step) * step;
  const n = Math.floor(radius * 2 / step) + 1;
  const positions = [], normals = [], colors = [], uvs = [], indices = [];
  const indexOf = new Map();
  const vert = (i, j) => {
    const key = j * n + i;
    let idx = indexOf.get(key);
    if (idx !== undefined) return idx;
    const x = gx0 + i * step, z = gz0 + j * step;
    const y = heightAt(x, z);
    const dx = (heightAt(x + step, z) - heightAt(x - step, z)) / (2 * step);
    const dz = (heightAt(x, z + step) - heightAt(x, z - step)) / (2 * step);
    const len = Math.hypot(dx, 1, dz);
    const slope = Math.hypot(dx, dz);
    // 遠景の色: 低地は市街・田畑のくすみ、斜面は山林、高所は岩
    // 雪山に見えないよう山林色を濃く（stage9実機で遠景が白く見えた）
    let c = slope > 0.22 ? [0.12, 0.25, 0.13] : y > 120 ? [0.20, 0.33, 0.17] : [0.34, 0.38, 0.29];
    const rock = clamp((slope - 0.75) / 0.8, 0, 0.55) + clamp((y - 800) / 600, 0, 0.25);
    if (rock > 0) c = c.map((v, k) => v + ([0.36, 0.34, 0.31][k] - v) * clamp(rock, 0, 0.7));
    c = seasonalGroundColor(slope > 0.22 ? 1 : 3, c, season, hash2(x / 150, z / 150));
    idx = positions.length / 3;
    positions.push(x, y - 1.5, z); // 窓地形との重なり部で下に潜らせる
    normals.push(-dx / len, 1 / len, -dz / len);
    colors.push(Math.pow(c[0], 2.2), Math.pow(c[1], 2.2), Math.pow(c[2], 2.2), 1); // sRGB→リニア（白飛び防止）
    uvs.push(x / 40, z / 40);
    indexOf.set(key, idx);
    return idx;
  };
  let cells = 0;
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const cx = gx0 + (i + 0.5) * step, cz = gz0 + (j + 0.5) * step;
    if (Math.abs(cx - centerX) < holeHalf && Math.abs(cz - centerZ) < holeHalf) continue;
    if (Math.hypot(cx - centerX, cz - centerZ) > radius) continue;
    const a = vert(i, j), b = vert(i + 1, j), c = vert(i, j + 1), d = vert(i + 1, j + 1);
    indices.push(a, c, b, b, c, d);
    cells++;
  }
  return { positions, normals, colors, uvs, indices,
    stats: { cells, tris: indices.length / 3, verts: positions.length / 3 } };
}
