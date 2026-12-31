// whitefix2: 頂点色メッシュが真っ白にならないための共通防御
import assert from 'node:assert';
import fs from 'node:fs';
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const main = read('../src/main.js');
const snow = read('../src/snow.js');
const treesReal = read('../src/trees-real.js');
const index = read('../index.html');

// addMesh: 頂点色が頂点数と一致すれば素材フラグ漏れでも diffuseVertexColor
assert.ok(main.includes('data.colors.length === data.positions.length / 3 * 4'),
  'vertex color count guard');
assert.ok(!main.includes('if (material.vertexColors) {'),
  'no flag-only gate left in addMesh');
assert.ok(main.includes('material.diffuseVertexColor = true'), 'diffuse vertex color enabled');
// whitefix1の地形明るさは変えない
assert.ok(main.includes('* (terrain ? 1.6 : 1)'), 'terrain brightness kept');
assert.ok(main.includes('c = c * 0.75 + lum * 0.25'), 'terrain grey shift kept');
// 街灯glowの頂点アルファ（雪跡/雪煙はbikefix2で仕様ごと削除）
assert.ok(main.includes("opacityVertexColorChannel: 'a'"), 'glow vertex alpha');
assert.ok(!snow.includes('createTireTracks') && !snow.includes('createSnowSpray'),
  'snow tracks/spray deleted in bikefix2');
// 葉カード素材は明示的に頂点色
assert.ok(treesReal.includes('m.diffuseVertexColor = true'), 'leaf card vertex color');
// 頂点色を使う主要素材が diffuse 白 + vertexColors の組になっていること
for (const kind of ['canopy', 'sign', 'marking', 'signalLamp', 'bank', 'detail'])
  assert.ok(new RegExp(`${kind}:.*vertexColors: true`).test(main), `${kind} vertexColors`);
assert.ok(index.includes('main.js?v=openworldlife1'), 'cache bust');
console.log('whitefix2 ok');
