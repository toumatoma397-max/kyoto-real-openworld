// 亀岡市＋京都市マップの遅延読み込み。
// data/city_manifest.json + data/city/super_*.json（500m区画を5x5で梱包）を
// 必要な区画だけ fetch し、既存の区画形式（buildWorld入力）へ変換する。
// DEMは10m格子で保存し、ここで5m格子(101x101)へ線形補間する。
const KIND = { h: 'highway', r: 'railway', w: 'waterway', b: 'building' };

function decodeB64Int16(b64) {
  const bin = atob(b64);
  const buf = new ArrayBuffer(bin.length);
  const u8 = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Int16Array(buf); // little-endian前提（生成側もLE）
}

export function createCityLoader(fetchJson) {
  const doFetch = fetchJson || (async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    return res.json();
  });
  let manifest = null;
  let tileSet = new Set();
  const superFile = new Map(); // "sx,sz" -> file
  const superCache = new Map(); // "sx,sz" -> Promise<{dem,tiles}>
  const tileCache = new Map(); // "cx,cz" -> legacy tile

  async function init() {
    manifest = await doFetch('./data/city_manifest.json?v=kyoto1');
    tileSet = new Set(manifest.tiles);
    for (const s of manifest.supers) superFile.set(`${s.sx},${s.sz}`, s.file);
    return manifest;
  }
  const has = (cx, cz) => tileSet.has(`${cx},${cz}`);
  const ready = () => !!manifest;

  function loadSuper(sx, sz) {
    const key = `${sx},${sz}`;
    if (!superCache.has(key)) {
      const file = superFile.get(key);
      if (!file) return Promise.resolve(null);
      superCache.set(key, doFetch(`./data/city/${file}?v=kyoto1`).then((sup) => ({
        dem: decodeB64Int16(sup.dem.b64), n: sup.dem.n, tiles: sup.tiles,
      })).catch((err) => { superCache.delete(key); throw err; }));
    }
    return superCache.get(key);
  }

  function convertTile(cx, cz, sup) {
    const ox = cx * 500 - 250, oz = cz * 500 - 250;
    const sx = Math.floor(cx / 5), sz = Math.floor(cz / 5);
    const gx = (cx - sx * 5) * 50, gz = (cz - sz * 5) * 50; // 10m格子での開始位置
    const rows = [];
    for (let j = 0; j <= 100; j++) {
      const fj = j / 2, j0 = Math.min(49, Math.floor(fj)), v = fj - j0;
      const row = new Array(101);
      for (let i = 0; i <= 100; i++) {
        const fi = i / 2, i0 = Math.min(49, Math.floor(fi)), u = fi - i0;
        const a = sup.dem[(gz + j0) * sup.n + gx + i0] / 10;
        const b = sup.dem[(gz + j0) * sup.n + gx + i0 + 1] / 10;
        const c = sup.dem[(gz + j0 + 1) * sup.n + gx + i0] / 10;
        const d = sup.dem[(gz + j0 + 1) * sup.n + gx + i0 + 1] / 10;
        row[i] = a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
      }
      rows.push(row);
    }
    const pts = (p) => {
      const out = [];
      for (let i = 0; i < p.length; i += 2) out.push([ox + p[i] / 10, oz + p[i + 1] / 10]);
      return out;
    };
    const features = [];
    for (const f of sup.tiles[`${cx},${cz}`]?.f || []) {
      if (f.t?.ph !== undefined) { f.t.plateau_height = f.t.ph; delete f.t.ph; } // 大容量supertileの短縮キー
      if (f.t?.b !== undefined) { f.t.building = f.t.b; delete f.t.b; }
      if (f.r) {
        features.push({ id: f.i, kind: 'building', tags: f.t || {},
          rings: f.r.map(([role, p]) => ({ role, pts: pts(p) })) });
      } else {
        features.push({ id: f.i, kind: KIND[f.k], tags: f.t || {}, pts: pts(f.p) });
      }
    }
    return { tile: [cx, cz], bounds_xz: [ox, oz, ox + 500, oz + 500],
             dem: { step_m: 5, rows_z_asc: rows }, features };
  }

  async function getTile(cx, cz) {
    const key = `${cx},${cz}`;
    if (tileCache.has(key)) return tileCache.get(key);
    if (!has(cx, cz)) return null;
    const sup = await loadSuper(Math.floor(cx / 5), Math.floor(cz / 5));
    if (!sup) return null;
    const tile = convertTile(cx, cz, sup);
    tileCache.set(key, tile);
    return tile;
  }

  // 中心区画の周囲3x3。市域外（データなし）は近傍の平均高さの空区画で埋める
  async function getWindow(cx, cz) {
    const tiles = [];
    const missing = [];
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const t = await getTile(cx + dx, cz + dz);
      if (t) tiles.push(t); else missing.push([cx + dx, cz + dz]);
    }
    let fill = 0;
    if (tiles.length) {
      let s = 0, n = 0;
      for (const t of tiles) for (const row of t.dem.rows_z_asc) { s += row[50]; n++; }
      fill = s / n;
    }
    for (const [mx, mz] of missing) {
      const ox = mx * 500 - 250, oz = mz * 500 - 250;
      tiles.push({ tile: [mx, mz], bounds_xz: [ox, oz, ox + 500, oz + 500],
        dem: { step_m: 5, rows_z_asc: Array.from({ length: 101 }, () => new Array(101).fill(fill)) },
        features: [] });
    }
    return tiles;
  }

  return { init, has, ready, getTile, getWindow,
           stats: () => ({ tiles: tileSet.size, supersCached: superCache.size, tilesCached: tileCache.size }) };
}
