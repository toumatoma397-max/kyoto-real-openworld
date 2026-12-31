// 季節・河川敷・山の木（seasonriver1）
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { seasonForDate, resolveSeason, canopyColor, canopyScale, isEvergreen,
  seasonalGroundColor, particleKindFor, particleCapFor, particleSizeFor, forestCapFor,
  normalizeRiverRecord, riversideCapFor, riversideLodFor, riversideColor } from '../src/season.js';
import { terrainColor } from '../src/landuse.js';
import { buildWorld } from '../src/world.js';
import { buildRoadside } from '../src/roadside.js';

// season-manager
assert.equal(seasonForDate(new Date(2026, 3, 5)).season, 'spring');
assert.equal(seasonForDate(new Date(2026, 7, 1)).season, 'summer');
assert.equal(seasonForDate(new Date(2026, 10, 15)).season, 'autumn');
assert.equal(seasonForDate(new Date(2026, 0, 15)).season, 'winter');
assert.equal(resolveSeason('autumn').season, 'autumn');
assert.equal(resolveSeason('auto', new Date(2026, 3, 5)).season, 'spring');
assert.ok(seasonForDate(new Date(2026, 3, 5)).progress >= 0);

// seasonal-vegetation
const sakura = canopyColor('spring', 0.1);
assert.ok(sakura[0] > 0.85 && sakura[2] > 0.7, 'spring sakura pink');
const autumn = canopyColor('autumn', 0.2);
assert.ok(autumn[0] > autumn[1] && autumn[1] > autumn[2], 'autumn red');
assert.equal(canopyScale('winter', false), 0.42, 'deciduous bare in winter');
assert.equal(canopyScale('winter', true), 1, 'evergreen keeps canopy');
assert.ok(isEvergreen(0.9) && !isEvergreen(0.1));
const snowy = canopyColor('winter', 0.9, { evergreen: true, snow: 1 });
assert.ok(snowy[0] > 0.7, 'snow on canopy whitens');

// seasonal-ground
const summerForest = terrainColor(1, 100, 100, 50, 0.4, 'summer');
const autumnForest = terrainColor(1, 100, 100, 50, 0.4, 'autumn');
assert.ok(autumnForest[0] > summerForest[0], 'autumn mountain redder');
assert.deepEqual(seasonalGroundColor(7, [0.5, 0.5, 0.45], 'autumn'), [0.5, 0.5, 0.45], 'urban unchanged');

// particles / forest caps
assert.equal(particleKindFor('spring'), 'petal');
assert.equal(particleKindFor('autumn'), 'leaf');
assert.equal(particleKindFor('summer'), null);
assert.ok(particleCapFor('lite') < particleCapFor('high'));
assert.ok(forestCapFor('lite') < forestCapFor('high'));
// petalfix1: 実物大（半幅）・密度控えめ
assert.ok(particleSizeFor('petal', () => 1) <= 0.045, 'petal <=9cm wide');
assert.ok(particleSizeFor('leaf', () => 1) <= 0.07, 'leaf <=14cm wide');
assert.ok(particleSizeFor('deadleaf', () => 1) <= 0.061, 'deadleaf <=12cm wide');
assert.ok(particleCapFor('high') <= 140, 'particle density capped');

// riverbank-structures known bug: record.type explicit
assert.equal(normalizeRiverRecord({ type: 'stairs', estimated: true }).type, 'stairs');
assert.equal(normalizeRiverRecord({ stairs: true }), null);
assert.equal(normalizeRiverRecord(null), null);

// 実データ窓で河川敷・季節・推定森林を生成
const load = (n) => JSON.parse(readFileSync(new URL(`../data/tiles/${n}`, import.meta.url)));
const tiles = [];
for (const x of ['m1', 'p0', 'p1']) for (const z of ['m1', 'p0', 'p1']) tiles.push(load(`tile_${x}_${z}.json`));
const world = buildWorld(tiles, { cx: 0, cz: 0 }, () => 1, { season: 'autumn' });
const objects = { points: [{ code: 3, x: 30, z: 30, h: 8, crown: 5 }], lines: [] };
const autumnRs = buildRoadside(world, objects, { season: 'autumn' });
assert.ok(autumnRs.stats.leafLitter >= 1, 'leaf litter under real tree');
assert.ok(autumnRs.stats.banks > 0, 'revetment generated');
assert.equal(autumnRs.stats.forestTrees, 0, 'estimated forest default OFF');
const forestRs = buildRoadside(world, objects,
  { season: 'winter', showForest: true, landSample: () => 1, quality: 'lite', snowAmount: 0.8 });
assert.ok(forestRs.stats.forestTrees > 0, 'estimated forest ON generates');
assert.ok(forestRs.stats.forestTrees <= forestCapFor('lite'), 'forest cap respected');
// bank頂点色が頂点数と一致（チカチカ・色ずれ防止）
for (const c of autumnRs.chunks.values()) {
  assert.equal(c.bank.colors.length, c.bank.positions.length / 3 * 4);
  assert.equal(c.canopy.colors.length, c.canopy.positions.length / 3 * 4);
}
const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
assert.ok(index.includes('main.js?v=openworldlife1'), 'treerealall1 cache bust');
console.log('PASS seasonriver', { banks: autumnRs.stats.banks, riverGrass: autumnRs.stats.riverGrass,
  riverStairs: autumnRs.stats.riverStairs, forest: forestRs.stats.forestTrees });
// 設定パネルが横画面で全項目へ届く（スクロール可能）
assert.ok(index.includes('overflow-y:auto') && index.includes('touch-action:pan-y')
  && index.includes('max-height:calc(100dvh'), 'settings panel scrollable');
const mainSrc = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
assert.ok(mainSrc.includes("settingsPanel.addEventListener(ev"), 'panel touch not stolen by game');
assert.ok(mainSrc.includes('> 12) return; // スクロール'), 'tap vs scroll distinction');
for (const label of ['季節：', '推定森林：', '川辺植生：', 'みんなで走る']) assert.ok(mainSrc.includes(label), label);
console.log('PASS settingscroll');

// Module 10 riverside-vegetation: 推定既定OFF、ONで生成、上限・LOD・季節色
assert.equal(autumnRs.stats.riverside, 0, 'riverside estimated default OFF');
const riverRs = buildRoadside(world, objects,
  { season: 'winter', showRiverside: true, landSample: () => 3, quality: 'lite', snowAmount: 0.5 });
assert.ok(riverRs.stats.riverside > 0, 'riverside ON generates');
assert.ok(riverRs.stats.riverside <= riversideCapFor('lite'), 'riverside cap respected');
assert.ok(riversideCapFor('lite') < riversideCapFor('high'));
assert.equal(riversideLodFor(100), 0); assert.equal(riversideLodFor(500), 1); assert.equal(riversideLodFor(1200), 2);
const winterReed = riversideColor('reed', 'winter', 0.5);
const summerReed = riversideColor('reed', 'summer', 0.5);
assert.ok(winterReed[0] > summerReed[0] && winterReed[1] < 0.65, 'winter withered reed');
for (const c of riverRs.chunks.values())
  assert.equal(c.canopy.colors.length, c.canopy.positions.length / 3 * 4, 'canopy colors aligned');
assert.ok(mainSrc.includes("kr-riverside"), 'riverside setting persisted');
console.log('PASS riverside', { riverside: riverRs.stats.riverside, skipped: riverRs.stats.riversideSkipped });

// particlefix1: 舞う粒子はopacityMapで形を抜く（白い正方形板の再発防止）
{
  const seasonSrc = readFileSync(new URL('../src/season.js', import.meta.url), 'utf8');
  assert.ok(seasonSrc.includes("mat.opacityMap = atlas"), 'particle opacityMap');
  assert.ok(seasonSrc.includes("mat.opacityMapChannel = 'a'"), 'particle opacity channel');
  assert.ok(seasonSrc.includes('mat.opacityVertexColor = true'), 'particle vertex alpha fade');
  const precipSrc = readFileSync(new URL('../src/precip.js', import.meta.url), 'utf8');
  assert.ok(precipSrc.includes('m.opacityMap = texture'), 'snow/rain opacityMap');
}
console.log('particlefix1 PASS');
