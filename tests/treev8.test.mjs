// treev8: KYOTO TREE FINAL v8 近距離モデル統合の回帰防止。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { selectHeroTrees, speciesForHash, modelFileFor, heroCapFor, TREE_MODELS } from '../src/trees.js';
const root = path.resolve(import.meta.dirname, '..');

// 上限: 冬0、秋は原寸のため少なめ、画質連動
assert.equal(heroCapFor('high', 'winter'), 0);
assert.ok(heroCapFor('lite', 'autumn') < heroCapFor('lite', 'summer'));
assert.ok(heroCapFor('lite', 'summer') < heroCapFor('high', 'summer'));
// 樹種割当: 常緑推定(th>=0.72)は対象外、桜は1/4
assert.equal(speciesForHash(0.1), 'cherry');
assert.equal(speciesForHash(0.8), null);
// 季節ファイル: 冬なし、春桜は花付き、他はfar LOD、秋は原寸
assert.equal(modelFileFor('cherry', 'winter'), null);
assert.ok(Array.isArray(modelFileFor('cherry', 'spring', true)));
assert.ok(modelFileFor('maple', 'spring').includes('summer'));
assert.ok(modelFileFor('maple', 'autumn').includes('autumn'));
// 配信ファイル実在
for (const m of Object.values(TREE_MODELS))
  for (const f of [m.summer, m.autumn, ...(m.spring || [])].flat())
    assert.ok(fs.existsSync(path.join(root, f)), `${f} exists`);
// 選定: 中心240m以内・code=3のみ・上限・近い順・桜春は2本まで
const pts = [];
for (let i = 0; i < 60; i++) pts.push({ code: 3, x: i * 7 - 100, z: (i % 9) * 11 - 40, h: 7 });
pts.push({ code: 2, x: 0, z: 0, h: 7 }, { code: 3, x: 900, z: 0, h: 7 });
const sel = selectHeroTrees(pts, { cx: 0, cz: 0 }, 'spring', 'high');
assert.ok(sel.length <= heroCapFor('high', 'spring'));
assert.ok(sel.every((t) => t.dist <= 240 && t.species));
assert.ok(sel.filter((t) => t.springBlossom).length <= 2);
assert.equal(selectHeroTrees(pts, { cx: 0, cz: 0 }, 'winter', 'high').length, 0);
// roadside側の抑制とmain側の失敗時フォールバック
const roadside = fs.readFileSync(path.join(root, 'src/roadside.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
assert.ok(roadside.includes('options.heroKeys'), 'hero suppression');
assert.ok(main.includes('addRoadside(objects, false)'), 'load failure fallback');
console.log('treev8.test PASS');

// treeall1: 全置換LOD。冬落葉は葉なし（白三角なし）、常緑は葉あり、LOD帯と刻印
import { stampTree, treeLodFor, treeLodGeometry } from '../src/trees.js';
assert.equal(treeLodFor(50, 'standard'), 0);
assert.equal(treeLodFor(200, 'standard'), 1);
assert.equal(treeLodFor(400, 'standard'), 2); // treeleaf1: 帯を詰めた
assert.equal(treeLodFor(500, 'standard'), 3);
assert.equal(treeLodFor(900, 'standard'), 3);
assert.ok(treeLodFor(200, 'high') <= treeLodFor(200, 'lite'));
assert.equal(treeLodGeometry('zelkova', 'winter', 0, false).leaf, null, 'winter deciduous no leaf');
assert.ok(treeLodGeometry('zelkova', 'winter', 0, true).leaf, 'winter evergreen leaf');
assert.ok(treeLodGeometry('cherry', 'spring', 0).leaf.tris > 0);
for (const season of ['spring', 'summer', 'autumn', 'winter']) {
  const m = { positions: [], normals: [], uvs: [], indices: [], colors: [] };
  const tris = stampTree(m, { x: 0, z: 0, gy: 0, h: 7, crownR: 2, th: 0.1,
    species: 'cherry', season, snow: season === 'winter' ? 0.8 : 0, lod: 1, yaw: 0.5 });
  assert.ok(tris > 0 && m.indices.length === tris * 3);
  assert.ok(m.positions.every(Number.isFinite));
  assert.equal(m.colors.length, m.positions.length / 3 * 4);
  if (season === 'winter') assert.ok(tris < 400, 'winter wood only, no snow pyramid'); // treefix1: 幹枝角柱L1は294三角形
}
const roadsideAll = fs.readFileSync(path.join(root, 'src/roadside.js'), 'utf8');
assert.ok(!roadsideAll.includes('octa(c.canopy, p.x'), 'no octa real trees');
assert.ok(roadsideAll.includes('stampV8'), 'all trees stamped v8');
console.log('treeall1 PASS');

// treefix1: 頂点クラスタリング破片化の回帰防止。葉ブロブ/幹枝角柱は
// 大きな三角形を持たず、範囲は元モデル寸法に収まり、雪でも白くならない。
for (const species of ['zelkova', 'cherry', 'ginkgo', 'maple']) {
  for (let lod = 0; lod <= 3; lod++) {
    const g = treeLodGeometry(species, 'summer', lod, true);
    for (const part of [g.wood, g.leaf]) {
      // 破片三角形は面積が大きい。幹の長い角柱（細長い）は面積小で許容。
      let maxArea = 0;
      for (let t = 0; t < part.idx.length; t += 3) {
        const [ia, ib, ic] = [0, 1, 2].map((k) => part.idx[t + k] * 3);
        const u = [0, 1, 2].map((k) => part.pos[ib + k] - part.pos[ia + k]);
        const v = [0, 1, 2].map((k) => part.pos[ic + k] - part.pos[ia + k]);
        maxArea = Math.max(maxArea, 0.5 * Math.hypot(
          u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]));
      }
      assert.ok(maxArea < [0.6, 1.3, 2.6, 2.6][lod], `${species} L${lod} maxArea ${maxArea.toFixed(2)} (shard)`); // treeleaf1: 大クラスタ分をLOD別に
    }
    const ys = g.leaf.pos.filter((_, i) => i % 3 === 1);
    assert.ok(Math.max(...ys) < g.height + 0.9, `${species} L${lod} crown height`);
    assert.ok(Math.min(...ys) > 1.4, `${species} L${lod} crown bottom`);
  }
}
for (const season of ['spring', 'summer', 'autumn', 'winter']) {
  for (const snow of [0, 0.8]) {
    const m = { positions: [], normals: [], uvs: [], indices: [], colors: [] };
    const tris = stampTree(m, { x: 0, z: 0, gy: 0, h: 7, crownR: 2, th: 0.8,
      species: 'zelkova', evergreen: true, season, snow, lod: 1, yaw: 0.3 });
    assert.ok(tris > 0);
    // 雪でも頂点色がほぼ白にならない（白い破片の再発防止）
    let white = 0;
    for (let i = 0; i < m.colors.length; i += 4)
      if (m.colors[i] > 0.9 && m.colors[i + 1] > 0.9 && m.colors[i + 2] > 0.9) white++;
    assert.equal(white, 0, `${season} snow=${snow} white verts`);
  }
}
console.log('treefix1 PASS');

// treeleaf1: 六角両錐ブロブ（8頂点/12三角形、上下に尖る菱形）の再発防止。
// 葉は不規則二十面体クラスタ（12頂点/20三角形）で、遠LODでも密度を保つ。
for (const species of ['zelkova', 'cherry', 'ginkgo', 'maple']) {
  for (let lod = 0; lod <= 3; lod++) {
    const leaf = treeLodGeometry(species, 'summer', lod, true).leaf;
    const verts = leaf.pos.length / 3;
    assert.equal(verts % 12, 0, `${species} L${lod} leaf verts ${verts} (icosa cluster)`);
    assert.equal(leaf.tris, verts / 12 * 20, `${species} L${lod} leaf tris`);
  }
}
assert.ok(treeLodGeometry('zelkova', 'summer', 1, true).leaf.tris >= 600, 'L1 leaf density');
assert.ok(treeLodGeometry('zelkova', 'summer', 3, true).leaf.tris >= 160, 'L3 leaf density');
console.log('treeleaf1 PASS');

// tree-real: ?tree=real 葉カード版と ?tree=alt の統合（現行・altを巻き戻さない）
{
  const main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
  assert.ok(main.includes("TREE_MODE === 'real'"), 'tree=real mode');
  assert.ok(main.includes("TREE_MODE === 'alt'"), 'tree=alt retained');
  const real = fs.readFileSync(path.join(root, 'src/trees-real.js'), 'utf8');
  assert.ok(real.includes('REAL_CARDS') && real.includes('alphaTest'), 'real leaf cards');
  for (const f of fs.readdirSync(path.join(root, 'assets/tree-alt')).filter((x) => x.endsWith('.glb.gz')))
    assert.ok(fs.existsSync(path.join(root, 'assets/tree-alt', f + '.b64')), `${f}.b64 for Pages`);
}
console.log('tree-real PASS');

// treerealall1: 全部real（既定real、遠距離も葉カード、冬落葉はカードなし）
{
  const { LEAF_CARD_COUNTS, LEAF_CARD_CELLS } = await import('../src/trees.js');
  assert.deepEqual(LEAF_CARD_COUNTS, [180, 90, 42, 20]);
  for (const season of ['spring', 'summer', 'autumn', 'winter']) {
    for (let lod = 0; lod <= 3; lod++) {
      const m = { positions: [], normals: [], uvs: [], indices: [], colors: [] };
      const cm = { positions: [], normals: [], uvs: [], colors: [], indices: [] };
      const tris = stampTree(m, { x: 10, z: 20, gy: 0, h: 7, crownR: 2, th: 0.1,
        species: 'cherry', season, snow: season === 'winter' ? 0.8 : 0, lod, yaw: 0.4,
        leafCards: LEAF_CARD_COUNTS[lod], cardMesh: cm });
      const cards = cm.indices.length / 6;
      if (season === 'winter') assert.equal(cards, 0, 'winter deciduous no leaf cards');
      else assert.equal(cards, LEAF_CARD_COUNTS[lod], `${season} L${lod} leaf cards`);
      assert.ok(cm.positions.every(Number.isFinite));
      assert.equal(cm.colors.length, cm.positions.length / 3 * 4);
      // UVは桜セル内
      for (let i = 0; i < cm.uvs.length; i += 2)
        assert.ok(cm.uvs[i] >= LEAF_CARD_CELLS.cherry / 5 && cm.uvs[i] <= (LEAF_CARD_CELLS.cherry + 1) / 5);
      assert.ok(tris > 0);
    }
  }
  // 常緑は冬も葉カード（evergreenセル）
  const m = { positions: [], normals: [], uvs: [], indices: [], colors: [] };
  const cm = { positions: [], normals: [], uvs: [], colors: [], indices: [] };
  stampTree(m, { x: 0, z: 0, gy: 0, h: 7, crownR: 2, th: 0.8, species: null,
    evergreen: true, season: 'winter', snow: 0.8, lod: 3, leafCards: 20, cardMesh: cm });
  assert.equal(cm.indices.length / 6, 20, 'winter evergreen leaf cards');
  assert.ok(cm.uvs[0] >= LEAF_CARD_CELLS.evergreen / 5);
  const main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
  assert.ok(main.includes("['alt', 'cluster'].includes(TREE_PARAM) ? TREE_PARAM : 'real'"),
    'default tree mode is real');
  assert.ok(main.includes('makeLeafCardMaterial'), 'leaf card atlas material');
  const roadside = fs.readFileSync(path.join(root, 'src/roadside.js'), 'utf8');
  assert.ok(roadside.includes("'leafcard'") && roadside.includes('LEAF_CARD_COUNTS'),
    'roadside stamps leaf cards for all trees');
  const preview = fs.readFileSync(path.join(root, 'tree-preview/index.html'), 'utf8');
  assert.ok(preview.includes("lod:'real'"), 'preview defaults to real');
}
console.log('treerealall1 PASS');
