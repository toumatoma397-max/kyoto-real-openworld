// KYOTO TREE FINAL v8（ChatGPT生成・透摩提供ZIP、2026-12-30）近距離モデル統合。
// 検査結果: 原寸30,208〜51,208三角形（桜春103,558）、far LOD 9,488〜14,948三角形、
// 高さ6.3〜7.5m、原点は幹元（Z-upで格納→X-90度でY-up化）、マテリアル1・
// 幹テクスチャ1枚＋葉は頂点色。全実在木の置換は重すぎるため、窓中心240m以内の
// 実在木（OSM code=3）から画質連動で少数だけ差し替える併用方式。残りは既存の
// 結合メッシュ樹冠、推定森林・川辺植生も従来どおり。樹種はOSMに無いため
// 決定的ハッシュによる推定割当（春の桜色1/4と整合）。常緑推定は対象外。
// 冬は落葉モデルが無いため差し替えなし（既存の枝表現）。出典はREADME/credit参照。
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
