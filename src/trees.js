// KYOTO TREE FINAL v8（ChatGPT生成・透摩提供ZIP、2026-12-30）近距離モデル統合。
// 検査結果: 原寸30,208〜51,208三角形（桜春103,558）、far LOD 9,488〜14,948三角形、
// 高さ6.3〜7.5m、原点は幹元（Z-upで格納→X-90度でY-up化）、マテリアル1・
// 幹テクスチャ1枚＋葉は頂点色。全実在木の置換は重すぎるため、窓中心240m以内の
// 実在木（OSM code=3）から画質連動で少数だけ差し替える併用方式。残りは既存の
// 結合メッシュ樹冠、推定森林・川辺植生も従来どおり。樹種はOSMに無いため
// 決定的ハッシュによる推定割当（春の桜色1/4と整合）。常緑推定は対象外。
// 冬は落葉モデルが無いため差し替えなし（既存の枝表現）。出典はREADME/credit参照。
// treeall1（2026-12-30 透摩指示「全部にして」）: 近距離hero以外も全てv8由来の
// 減面LOD（tools/tree_lod_pack.py生成、tree-lod-data.js）を結合メッシュへ刻む。
// 冬の落葉樹は幹・枝のみ（白い三角錐樹冠は出さない。雪は枝上面へ薄く色付け）。
// treeleaf1: 葉は不規則二十面体クラスタ（六角両錐の菱形回避、重なりで密度）。
// treerealall1（透摩指示「全部realのやつにしてや」）: 既定は全ての木がreal方式
// （幹枝はv8形状、葉は葉カード）。近・中はGLB+葉カード（trees-real.js）、
// それ以外・推定森林・川辺も stampTree の leafCards で葉カードLODを刻む。
// クラスタ葉は ?tree=cluster 比較用に残す。
import { TREE_LOD_DATA } from './tree-lod-data.js?v=treeleaf1';
// 葉カード枚数（LOD別、標準画質）。遠いほど枚数を減らしカードを大きくする。
export const LEAF_CARD_COUNTS = [180, 90, 42, 20];
// 葉カードアトラスの列（trees-real.js の makeLeafCardMaterial と共通）
export const LEAF_CARD_CELLS = { zelkova: 0, cherry: 1, ginkgo: 2, maple: 3, evergreen: 4 };
export const TREE_MODELS = {
  zelkova: { summer: 'assets/tree-zelkova-summer.glb.gz.b64', autumn: 'assets/tree-zelkova-autumn.glb.gz.b64', height: 6.94, tris: { summer: 14948, autumn: 51208 } },
  cherry: { summer: 'assets/tree-cherry-summer.glb.gz.b64', autumn: 'assets/tree-cherry-autumn.glb.gz.b64', spring: ['assets/tree-cherry-spring.glb.gz.b64.part00', 'assets/tree-cherry-spring.glb.gz.b64.part01'], height: 6.32, tris: { summer: 12868, autumn: 43208, spring: 103558 } },
  ginkgo: { summer: 'assets/tree-ginkgo-summer.glb.gz.b64', autumn: 'assets/tree-ginkgo-autumn.glb.gz.b64', height: 7.44, tris: { summer: 9488, autumn: 30208 } },
  maple: { summer: 'assets/tree-maple-summer.glb.gz.b64', autumn: 'assets/tree-maple-autumn.glb.gz.b64', height: 6.48, tris: { summer: 12868, autumn: 43208 } },
};
export const heroCapFor = (quality, season) =>
  season === 'winter' ? 0
    : season === 'autumn' ? (quality === 'high' ? 8 : quality === 'standard' ? 5 : 3)
      : (quality === 'high' ? 12 : quality === 'standard' ? 8 : 5);
const hashStr = (s) => { let n = 0; for (const c of String(s)) n = (n * 31 + c.charCodeAt(0)) % 100000; return n; };
// 樹種の推定割当（season.jsの常緑判定 th>=0.72 と同じハッシュを使う）
export function speciesForHash(th) {
  return th < 0.25 ? 'cherry' : th < 0.45 ? 'zelkova' : th < 0.58 ? 'ginkgo' : th < 0.72 ? 'maple' : null;
}
export function modelFileFor(species, season, springBlossom = false) {
  if (season === 'winter' || !TREE_MODELS[species]) return null;
  if (season === 'spring' && species === 'cherry' && springBlossom) return TREE_MODELS.cherry.spring;
  if (season === 'autumn') return TREE_MODELS[species].autumn;
  return TREE_MODELS[species].summer; // 夏・春（桜以外/花なし）はfar LOD
}
// 窓中心に近い実在木から上限まで選ぶ。戻り値のkeyはroadside側の抑制キーと共通。
export function selectHeroTrees(points, center, season, quality) {
  const cap = heroCapFor(quality, season);
  if (!cap) return [];
  const cx = center.cx * 500, cz = center.cz * 500;
  const cands = [];
  for (const p of points || []) {
    if (p.code !== 3) continue;
    const d = Math.hypot(p.x - cx, p.z - cz);
    if (d > 240) continue;
    const gh = hashStr(`${p.x},${p.z}`);
    const species = speciesForHash((gh % 1000) / 1000);
    if (!species) continue; // 常緑推定は既存樹冠のまま
    cands.push({ key: `${p.x},${p.z}`, x: p.x, z: p.z, h: Math.min(18, Math.max(3, p.h || 6.5)), species, dist: d, yaw: (gh % 628) / 100 });
  }
  cands.sort((a, b) => a.dist - b.dist);
  const picked = cands.slice(0, cap);
  let blossoms = 0;
  for (const t of picked) {
    // 桜春は103,558三角形と重いため最も近い2本だけ
    t.springBlossom = season === 'spring' && t.species === 'cherry' && blossoms < 2;
    if (t.springBlossom) blossoms++;
    t.file = modelFileFor(t.species, season, t.springBlossom);
  }
  return picked;
}

export function createHeroTrees(pc, app) {
  const cache = new Map(); // fileKey -> Promise<asset>
  let entities = [], sway = [], token = 0, t = 0;
  function loadAsset(file) {
    const files = Array.isArray(file) ? file : [file];
    const key = files[0];
    if (!cache.has(key)) {
      cache.set(key, (async () => {
        const parts = await Promise.all(files.map((f) =>
          fetch(f + '?v=treev8').then((r) => { if (!r.ok) throw new Error(f + ' ' + r.status); return r.text(); })));
        const bin = atob(parts.join('').replace(/\s/g, ''));
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const buf = await new Response(new Blob([bytes]).stream()
          .pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
        const url = URL.createObjectURL(new Blob([buf], { type: 'model/gltf-binary' }));
        const asset = new pc.Asset(key, 'container', { url, filename: 'tree.glb' });
        await new Promise((res, rej) => {
          asset.once('load', res); asset.once('error', rej);
          app.assets.add(asset); app.assets.load(asset);
        });
        return asset;
      })().catch((e) => { cache.delete(key); throw e; }));
    }
    return cache.get(key);
  }
  function clear() {
    for (const e of entities) e.destroy();
    entities = []; sway = [];
  }
  // selection: selectHeroTreesの戻り値。groundAt(x,z)で地形高さ。失敗時は既存樹冠が
  // 抑制されたままになるため、1本でも失敗したら呼び出し側へ知らせる。
  async function set(selection, groundAt) {
    const my = ++token;
    clear();
    if (!selection.length) return true;
    try {
      const assets = await Promise.all(selection.map((s) => loadAsset(s.file)));
      if (my !== token) return true;
      selection.forEach((s, i) => {
        const outer = new pc.Entity('heroTree');
        outer.setPosition(s.x, groundAt(s.x, s.z) - 0.05, s.z);
        outer.setLocalEulerAngles(0, s.yaw * 180 / Math.PI, 0);
        const inner = assets[i].resource.instantiateRenderEntity();
        const scale = Math.min(1.6, Math.max(0.7, s.h / TREE_MODELS[s.species].height));
        inner.setLocalScale(scale, scale, scale);
        inner.setLocalEulerAngles(-90, 0, 0); // GLBはZ-up格納
        outer.addChild(inner);
        app.root.addChild(outer);
        entities.push(outer);
        for (const name of ['species_specific_foliage', 'sakura_flowers']) {
          const node = inner.findByName(name);
          if (node) sway.push({ node, phase: s.yaw * 3 });
        }
      });
      return true;
    } catch (e) {
      console.error('hero tree load failed', e);
      if (my === token) clear();
      return false;
    }
  }
  // 風の揺れ（同梱playcanvas_tree_wind_final.jsの樹冠ピボット方式を既存ループへ適合。
  // 幹・枝は揺らさず葉ノードだけ小さく回す）
  function update(dt, weather) {
    if (!sway.length) return;
    t += dt * 0.9;
    const f = weather === 'rain' || weather === 'snow' ? 1.3 : 1;
    for (const s of sway) {
      const x = (Math.sin(t * 0.71 + s.phase) * 0.65 + Math.sin(t * 1.37 + s.phase) * 0.35) * 1.1 * f;
      const z = (Math.sin(t * 0.89 + s.phase) * 0.7 + Math.sin(t * 1.61 + s.phase) * 0.3) * 0.8 * f;
      s.node.setLocalEulerAngles(x, 0, z);
    }
  }
  return { set, update, clear, get count() { return entities.length; } };
}

// ---- 全置換LOD（treeall1） ----
// 距離帯（窓中心から）: L0近/L1中/L2遠/L3超遠。画質で帯を伸縮。
export const TREE_LOD_BANDS = {
  lite: [70, 160, 340],
  standard: [95, 210, 430],
  high: [150, 360, 650],
};
export function treeLodFor(dist, quality = 'standard') {
  const b = TREE_LOD_BANDS[quality] || TREE_LOD_BANDS.standard;
  return dist < b[0] ? 0 : dist < b[1] ? 1 : dist < b[2] ? 2 : 3;
}
const lodCache = new Map();
export function decodeTreeLod(b64) {
  if (lodCache.has(b64)) return lodCache.get(b64);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const dv = new DataView(bytes.buffer);
  const nv = dv.getUint32(0, true), ni = dv.getUint32(4, true);
  const pos = new Float32Array(nv * 3), col = new Float32Array(nv * 3),
    nor = new Float32Array(nv * 3);
  let o = 8;
  for (let i = 0; i < nv; i++, o += 12) {
    pos[i * 3] = dv.getInt16(o, true) / 1000;
    pos[i * 3 + 1] = dv.getInt16(o + 2, true) / 1000;
    pos[i * 3 + 2] = dv.getInt16(o + 4, true) / 1000;
    col[i * 3] = bytes[o + 6] / 255; col[i * 3 + 1] = bytes[o + 7] / 255;
    col[i * 3 + 2] = bytes[o + 8] / 255;
    nor[i * 3] = dv.getInt8(o + 9) / 127; nor[i * 3 + 1] = dv.getInt8(o + 10) / 127;
    nor[i * 3 + 2] = dv.getInt8(o + 11) / 127;
  }
  const idx = new Uint16Array(bytes.buffer, o, ni);
  const out = { pos, col, nor, idx, tris: ni / 3 };
  lodCache.set(b64, out);
  return out;
}
export function treeLodGeometry(species, season, lod, evergreen = false, data = TREE_LOD_DATA) {
  const sp = data[species] || data.zelkova;
  const variant = season === 'autumn' ? 'autumn'
    : season === 'spring' && species === 'cherry' ? 'spring' : 'summer';
  return {
    height: sp.height,
    wood: decodeTreeLod(sp.wood[lod]),
    // 冬の落葉樹は葉なし（幹・枝のみ）。常緑は冬も葉あり。
    leaf: season === 'winter' && !evergreen ? null : decodeTreeLod(sp[variant][lod]),
  };
}
const clampN = (v, a, b) => Math.min(b, Math.max(a, v));
// 結合メッシュ（頂点色あり）へv8減面木を1本刻む。戻り値は三角形数。
export function stampTree(m, o) {
  const species = o.species || 'zelkova'; // 常緑推定はケヤキ形状を濃緑に
  const lod = o.lod ?? treeLodFor(o.dist ?? 0, o.quality);
  const g = treeLodGeometry(species, o.season, lod, o.evergreen, o.lodData);
  const sy = clampN((o.h || 6.5) / g.height, 0.4, 2.6);
  const crownScale = o.crownR ? clampN(o.crownR / 1.9, 0.4, 2.4) : sy;
  const sxz = Math.sqrt(sy * crownScale) * (o.shrub ? 1.15 : 1);
  const cos = Math.cos(o.yaw || 0), sin = Math.sin(o.yaw || 0);
  const vary = 0.92 + (o.th ?? 0.5) * 0.16;
  const snow = clampN(o.snow || 0, 0, 1);
  let tris = 0;
  const stampPart = (part, isLeaf) => {
    if (!part) return;
    const base = m.positions.length / 3;
    const nv = part.pos.length / 3;
    for (let i = 0; i < nv; i++) {
      const lx = part.pos[i * 3] * sxz, ly = part.pos[i * 3 + 1] * sy,
        lz = part.pos[i * 3 + 2] * sxz;
      const x = o.x + lx * cos + lz * sin, z = o.z - lx * sin + lz * cos;
      const y = o.gy - 0.08 + ly;
      m.positions.push(x, y, z);
      const nx = part.nor[i * 3], ny = part.nor[i * 3 + 1], nz = part.nor[i * 3 + 2];
      m.normals.push(nx * cos + nz * sin, ny, -nx * sin + nz * cos);
      m.uvs.push(x / 4, z / 4);
      let r = part.col[i * 3], gg = part.col[i * 3 + 1], b = part.col[i * 3 + 2];
      if (isLeaf && o.evergreen) { // 常緑: 濃緑へ寄せ、明暗は元の葉色から
        const lum = 0.45 + (r + gg + b) / 3;
        r = 0.10 * lum * 1.9; gg = 0.34 * lum * 1.9; b = 0.15 * lum * 1.9;
      } else if (isLeaf && o.season === 'spring' && species !== 'cherry') {
        r = r * 0.72 + 0.14; gg = gg * 0.92 + 0.16; b = b * 0.62 + 0.04; // 新緑（黄緑で鮮やか）
      }
      // 雪は上向き面にだけ薄く（treefix1: 全面が白い破片に見えたため弱める）
      const topness = clampN((part.pos[i * 3 + 1] / g.height - 0.55) / 0.45, 0, 1);
      const upFace = clampN((ny - 0.25) / 0.75, 0, 1);
      const sw = snow * topness * upFace * (isLeaf ? 0.30 : 0.16);
      r = (r * (1 - sw) + 0.94 * sw) * vary;
      gg = (gg * (1 - sw) + 0.96 * sw) * vary;
      b = (b * (1 - sw) + 1.0 * sw) * vary;
      m.colors.push(clampN(r, 0, 1), clampN(gg, 0, 1), clampN(b, 0, 1), 1);
    }
    for (let i = 0; i < part.idx.length; i++) m.indices.push(base + part.idx[i]);
    tris += part.tris;
  };
  if (!o.shrub) stampPart(g.wood, false);
  if (o.leafCards && o.cardMesh) tris += stampLeafCards(o, g, { sy, sxz, cos, sin, vary });
  else stampPart(g.leaf, true);
  return tris;
}

// real方式の葉カードを結合メッシュ（cardMesh、頂点色+UV）へ刻む。
// 中心はv8葉形状の頂点から決定的に抜き出すので樹冠シルエットは実モデル由来。
// 冬の落葉樹（g.leaf=null）はカードなし。常緑は evergreen セルを使う。
function stampLeafCards(o, g, t) {
  if (!g.leaf) return 0;
  const m = o.cardMesh;
  const count = Math.max(4, Math.round(o.leafCards));
  const species = o.species || 'zelkova';
  const cell = o.evergreen ? LEAF_CARD_CELLS.evergreen : (LEAF_CARD_CELLS[species] ?? 0);
  const u0 = cell / 5 + 0.012, u1 = (cell + 1) / 5 - 0.012;
  let seed = (Math.abs(Math.round(o.x * 10)) * 374761393 + Math.abs(Math.round(o.z * 10)) * 668265263
    + Math.round((o.th ?? 0.5) * 1000) * 2246822519) >>> 0;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const pos = g.leaf.pos, nv = pos.length / 3;
  // 樹冠中心（法線の外向き判定用）
  let mx = 0, my = 0, mz = 0;
  for (let i = 0; i < nv; i++) { mx += pos[i * 3] / nv; my += pos[i * 3 + 1] / nv; mz += pos[i * 3 + 2] / nv; }
  const crownCap = Math.max(0.35, (o.crownR || 1.9) * 0.62);
  for (let n = 0; n < count; n++) {
    const v = Math.floor(rand() * nv) * 3;
    const lx = (pos[v] + (rand() - 0.5) * 0.35) * t.sxz;
    const ly = (pos[v + 1] + (rand() - 0.5) * 0.35) * t.sy;
    const lz = (pos[v + 2] + (rand() - 0.5) * 0.35) * t.sxz;
    const cx = o.x + lx * t.cos + lz * t.sin;
    const cz = o.z - lx * t.sin + lz * t.cos;
    const cy = o.gy - 0.08 + ly;
    // ランダムな直交2軸（板の向きをばらす）
    let ax = rand() - 0.5, ay = rand() - 0.5, az = rand() - 0.5;
    let al = Math.hypot(ax, ay, az) || 1; ax /= al; ay /= al; az /= al;
    let bx = rand() - 0.5, by = rand() - 0.5, bz = rand() - 0.5;
    const dot = ax * bx + ay * by + az * bz;
    bx -= ax * dot; by -= ay * dot; bz -= az * dot;
    const bl = Math.hypot(bx, by, bz) || 1; bx /= bl; by /= bl; bz /= bl;
    const half = Math.min(crownCap,
      (0.26 + rand() * 0.13) * Math.sqrt(650 / count) * t.sxz);
    // 法線は樹冠の外向き＋上寄り（板ごとの明暗ちらつき抑制、雪の上面感）
    let nx = lx / t.sxz - mx, ny = ly / t.sy - my + 0.8, nz = lz / t.sxz - mz;
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    const wnx = nx * t.cos + nz * t.sin, wnz = -nx * t.sin + nz * t.cos;
    const shade = Math.min(1.12, (0.82 + rand() * 0.3) * t.vary);
    const base = m.positions.length / 3;
    for (const [s, tt] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      m.positions.push(cx + (ax * s + bx * tt) * half,
        cy + (ay * s + by * tt) * half, cz + (az * s + bz * tt) * half);
      m.normals.push(wnx, ny, wnz);
      m.uvs.push(s < 0 ? u0 : u1, tt < 0 ? 0.02 : 0.98);
      m.colors.push(shade, shade, shade, 1);
    }
    m.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return count * 2;
}
