// 樹木の別版（?tree=alt のときだけ main.js から使う）。
// kyoto_tree_final_v8_complete.zip のGLBを無改変（gzipのみ）でGPUインスタンシング描画する。
// 近距離は現行版 selectHeroTrees と同じ木、その外側は同梱 far LOD を追加で使う。
// 対象外の木（常緑推定・冬・遠方）は現行の結合メッシュがそのまま描く。
import { selectHeroTrees, speciesForHash, TREE_MODELS } from './trees.js?v=treeleaf1';

// 夏・春だけ追加する far LOD の本数上限（窓中心240m以内）
export const ALT_MID_CAP = { lite: 8, standard: 16, high: 28 };
const DIR = new URL('../assets/tree-alt/', import.meta.url).href;
const hashStr = (s) => { let n = 0; for (const c of String(s)) n = (n * 31 + c.charCodeAt(0)) % 100000; return n; };

export function selectAltTrees(points, center, season, quality, world) {
  if (season === 'winter') return []; // ZIPに冬モデルが無い
  const near = selectHeroTrees(points, center, season, quality).map((t) => ({
    ...t,
    tier: 'near',
    file: `kyoto_${t.species}_${t.springBlossom ? 'spring' : season === 'autumn' ? 'autumn' : 'summer'}.glb.gz`,
  }));
  if (season === 'autumn') return near; // far LOD は夏版のみ
  const used = new Set(near.map((t) => t.key));
  const cx = center.cx * 500, cz = center.cz * 500;
  const mid = [];
  for (const p of points || []) {
    const key = `${p.x},${p.z}`;
    if (p.code !== 3 || used.has(key)) continue;
    const dist = Math.hypot(p.x - cx, p.z - cz);
    if (dist > 240) continue;
    const gh = hashStr(key);
    const species = speciesForHash((gh % 1000) / 1000);
    if (!species || (season === 'spring' && species === 'cherry')) continue;
    // 結合メッシュ側と同じく、建物に重なる点は置かない
    if (world && world.collisionAt(p.x, p.z, world.tri(p.x, p.z), 0.3)?.kind === 'building') continue;
    used.add(key);
    mid.push({ key, x: p.x, z: p.z, h: Math.min(18, Math.max(3, p.h || 6.5)), species, dist,
      yaw: (gh % 628) / 100, tier: 'mid', file: `kyoto_${species}_summer_lod_far.glb.gz` });
  }
  mid.sort((a, b) => a.dist - b.dist);
  return near.concat(mid.slice(0, ALT_MID_CAP[quality] ?? ALT_MID_CAP.standard));
}

export function createAltTrees(pc, app, swapFoliage) {
  const cache = new Map();
  let entities = [], buffers = [], sway = [], token = 0, t = 0;

  function loadAsset(file) {
    if (!cache.has(file)) {
      cache.set(file, (async () => {
        // GitHub Pagesへはテキスト資産として置くため .glb.gz.b64 を読む
        const res = await fetch(DIR + file + '.b64?v=alt2');
        if (!res.ok) throw new Error(file + ' ' + res.status);
        const bin = atob((await res.text()).replace(/\s/g, ''));
        let bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
          bytes = new Uint8Array(await new Response(new Blob([bytes]).stream()
            .pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
        }
        const url = URL.createObjectURL(new Blob([bytes], { type: 'model/gltf-binary' }));
        const asset = new pc.Asset(file, 'container', { url, filename: 'tree.glb' });
        await new Promise((ok, ng) => {
          asset.once('load', ok); asset.once('error', ng);
          app.assets.add(asset); app.assets.load(asset);
        });
        return asset;
      })().catch((e) => { cache.delete(file); throw e; }));
    }
    return cache.get(file);
  }

  function clear() {
    for (const e of entities) e.destroy();
    for (const b of buffers) b.destroy();
    entities = []; buffers = []; sway = [];
  }

  // 同じGLB（樹種×距離帯）をまとめ、メッシュ1つにつき描画1回にする
  function addGroup(asset, trees, groundAt) {
    const entity = asset.resource.instantiateRenderEntity();
    swapFoliage?.(entity, asset.name, trees[0].tier); // ?tree=real: 葉カードへ差し替え
    entity.name = 'altTree';
    app.root.addChild(entity);
    entities.push(entity);
    const places = trees.map((s) => {
      const k = Math.min(1.6, Math.max(0.7, s.h / TREE_MODELS[s.species].height));
      const y = groundAt(s.x, s.z) - 0.05;
      const base = new pc.Mat4().setTRS(new pc.Vec3(s.x, y, s.z),
        new pc.Quat().setFromEulerAngles(0, s.yaw * 180 / Math.PI, 0), new pc.Vec3(k, k, k));
      const up = new pc.Mat4().setTRS(pc.Vec3.ZERO,
        new pc.Quat().setFromEulerAngles(-90, 0, 0), pc.Vec3.ONE); // GLBはZ-up格納
      return { base, up, pivotY: 2.8, phase: s.yaw * 3 };
    });
    const format = pc.VertexFormat.getDefaultInstancingFormat(app.graphicsDevice);
    for (const render of entity.findComponents('render')) {
      render.castShadows = trees[0].tier === 'near';
      for (const mi of render.meshInstances) {
        const local = mi.node.getWorldTransform().clone();
        const data = new Float32Array(places.length * 16);
        const locals = places.map((p) => new pc.Mat4().mul2(p.up, local));
        const m = new pc.Mat4();
        places.forEach((p, i) => data.set(m.mul2(p.base, locals[i]).data, i * 16));
        const vb = new pc.VertexBuffer(app.graphicsDevice, format, places.length, { data });
        mi.setInstancing(vb);
        buffers.push(vb);
        const name = mi.node.name;
        if (name === 'species_specific_foliage' || name === 'sakura_flowers') {
          sway.push({ vb, data, places, locals });
        }
      }
    }
  }

  async function set(selection, groundAt) {
    const my = ++token;
    clear();
    if (!selection.length) return true;
    try {
      const groups = new Map();
      for (const s of selection) {
        if (!groups.has(s.file)) groups.set(s.file, []);
        groups.get(s.file).push(s);
      }
      const list = [...groups];
      const assets = await Promise.all(list.map(([file]) => loadAsset(file)));
      if (my !== token) return true;
      list.forEach(([, trees], i) => addGroup(assets[i], trees, groundAt));
      return true;
    } catch (e) {
      console.error('alt tree load failed', e);
      if (my === token) clear();
      return false;
    }
  }

  // 同梱 playcanvas_tree_wind_final.js と同じ式。葉と花だけを樹冠ピボットで回す
  const rot = new pc.Mat4(), lift = new pc.Mat4(), drop = new pc.Mat4(), m = new pc.Mat4(), q = new pc.Quat();
  function update(dt, weather) {
    if (!sway.length) return;
    t += dt * 0.9;
    const a = 0.65 * (weather === 'rain' || weather === 'snow' ? 1.2 : 1);
    for (const s of sway) {
      s.places.forEach((p, i) => {
        const u = t + p.phase;
        q.setFromEulerAngles(
          (Math.sin(u * 0.71) * 0.65 + Math.sin(u * 1.37 + 1.1) * 0.35) * 1.6 * a, 0,
          (Math.sin(u * 0.89 + 0.6) * 0.7 + Math.sin(u * 1.61) * 0.3) * 1.1 * a);
        rot.setTRS(pc.Vec3.ZERO, q, pc.Vec3.ONE);
        lift.setTranslate(0, p.pivotY, 0);
        drop.setTranslate(0, -p.pivotY, 0);
        m.mul2(p.base, lift).mul(rot).mul(drop).mul(s.locals[i]);
        s.data.set(m.data, i * 16);
      });
      s.vb.setData(s.data);
    }
  }

  return { set, update, clear, get count() { return entities.length; } };
}
