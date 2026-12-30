import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildWorld, BIKE_RADIUS } from '../src/world.js';
import { createCityLoader } from '../src/city.js';
import { buildRoadside, createRoadsideLoader } from '../src/roadside.js';

const fetchJson = async (url) =>
  JSON.parse(fs.readFileSync(path.resolve(url.replace('./', '').split('?')[0]), 'utf8'));
const city = createCityLoader(fetchJson);
await city.init();
const roadside = createRoadsideLoader(fetchJson);
const manifest = await roadside.init();
console.log('roadside supers', manifest.supers.length, 'bytes', manifest.total_bytes, manifest.stats);
assert.ok(manifest.stats.points[3] > 10000, 'OSM trees present');
assert.ok(manifest.stats.points[4] > 2000, 'real traffic signals present');
assert.ok(manifest.plateau_frn?.added?.['電柱'] >= 10, 'PLATEAU frn poles merged');
assert.ok(manifest.stats.points[5] > 0, 'PLATEAU signs present');
assert.equal(manifest.stats.points[6], 330, 'OSM curve mirrors (Kameoka 44 + Kyoto 286)');
assert.equal(manifest.stats.candidates.bus_stop, 3129, 'bus stop survey count');
assert.equal(manifest.stats.candidates.vending_machine, 3064, 'vending survey count');
assert.equal(manifest.stats.candidates.level_crossing, 504, 'level crossing survey count');

// 亀岡駅（coreタイル）: 実位置オブジェクト＋標示が入り、開始地点は塞がない。
// 推定電柱・電線は無い（実位置のみ）
const coreTiles = fs.readdirSync(new URL('../data/tiles/', import.meta.url))
  .map((f) => JSON.parse(fs.readFileSync(new URL(`../data/tiles/${f}`, import.meta.url))));
const w = buildWorld(coreTiles, { cx: 0, cz: 0 });
const objs = await roadside.getWindow(0, 0);
const rs = buildRoadside(w, objs);
console.log('kameoka station roadside', rs.stats);
assert.equal(rs.stats.derivedPoles, undefined, 'no estimated poles');
assert.equal(rs.stats.wires, undefined, 'no estimated wires');
assert.ok(rs.stats.dashes > 500, 'center-line dashes');
assert.ok(rs.stats.edgeLines > 500, 'edge lines on arterials');
assert.ok(rs.stats.signals > 0 && rs.stats.lamps > 0, 'real signals/lamps');
assert.equal(rs.collide(0, 8, BIKE_RADIUS), null, 'spawn not blocked');
assert.ok(rs.stats.tris < 80000, 'triangle budget');
assert.ok(rs.stats.mirrors >= 5, 'curve mirrors near Kameoka station');
// ChatGPT版ミラー: フレーム12梁(96)+鏡面12=108三角形/基（支柱・アーム32はpole側、計140）
let mirrorTris = 0;
for (const c of rs.chunks.values())
  mirrorTris += (c.mirrorFrame.indices.length + c.mirrorFace.indices.length) / 3;
assert.equal(mirrorTris, rs.stats.mirrors * 108, 'ChatGPT mirror frame+face triangles');
// 性能予算（仮置き）: 描画は chunk(最大9)×kind(17、citymod1でdetail追加) 以内、区画あたり三角形と生成時間に上限
// city1で横断歩道・歩道を追加し京都区画は約14.6k三角形（架線柱含む）（実機FPSで再判定）
assert.ok(rs.stats.draws <= 9 * 17, 'draw budget');
assert.ok(rs.stats.maxChunkTris < 16000, 'per-chunk triangle budget');
assert.ok(rs.stats.buildMs < 2000, 'build time budget');

// 衝突円が登録されていることを間接確認する（実位置オブジェクト由来）
let foundHit = false;
for (let x = -400; x <= 400 && !foundHit; x += 2)
  for (let z = -400; z <= 400; z += 2)
    if (rs.collide(x, z, BIKE_RADIUS)) { foundHit = true; break; }
assert.ok(foundHit, 'roadside colliders registered');

// 京都駅: 実位置の樹木・信号が大量に入り、生成が重すぎない
const kw = buildWorld(await city.getWindow(32, 7), { cx: 32, cz: 7 });
const t0 = Date.now();
const krs = buildRoadside(kw, await roadside.getWindow(32, 7));
console.log('kyoto station roadside', krs.stats, `${Date.now() - t0}ms`);
assert.ok(krs.stats.trees > 100, 'real trees in Kyoto');
assert.ok(krs.stats.signals > 30, 'real signals in Kyoto');
// treeall1: 全木v8減面LOD化で京都駅roadsideは約19万三角形（透摩指示「全部にして」）。
// 描画回数は不変（結合メッシュ）。実機FPSで再判定する。
assert.ok(krs.stats.tris < 210000, 'kyoto triangle budget');
assert.ok(krs.stats.draws <= 9 * 18, 'kyoto draw budget'); // treerealall1: leafcard kind追加
assert.ok(krs.stats.maxChunkTris < 95000, 'kyoto per-chunk triangle budget');
assert.ok(Date.now() - t0 < 2000, 'build time sane');

// signalhang1: 道路中央の信号は吊り下げ式、支柱は車道上に立たない
assert.ok(krs.stats.signalsHanging > 30, 'hanging signals in Kyoto');
assert.equal(krs.stats.signalPolesOnRoad, 0, 'no signal pole on carriageway');
console.log('PASS roadside');
