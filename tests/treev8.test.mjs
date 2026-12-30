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
assert.equal(treeLodFor(500, 'standard'), 2);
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
  if (season === 'winter') assert.ok(tris < 200, 'winter wood only, no snow pyramid');
}
const roadsideAll = fs.readFileSync(path.join(root, 'src/roadside.js'), 'utf8');
assert.ok(!roadsideAll.includes('octa(c.canopy, p.x'), 'no octa real trees');
assert.ok(roadsideAll.includes('stampV8'), 'all trees stamped v8');
console.log('treeall1 PASS');
