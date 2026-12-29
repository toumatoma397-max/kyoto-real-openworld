import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildWorld } from '../src/world.js';

// 2026-12-30 実機「サンガに向かう橋落ちてまんで」の回帰テスト。
// 亀岡園部線の橋は way/280780010 + way/46148499 に分割され、接続点(425,-68)の
// DEM(-2.43、橋下の高さ)で橋面が沈んでいた。鎖として是正され連続すること。
const tiles = fs.readdirSync('data/tiles')
  .filter((f) => f.endsWith('.json')).sort()
  .map((f) => JSON.parse(fs.readFileSync(path.join('data/tiles', f), 'utf8')));
const world = buildWorld(tiles);
const byId = (id) => world.lines.find((l) => l.id === id);

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log(`PASS: ${name}`); };

test('Sanga bridge deck does not sag at the way split point', () => {
  const a = byId('way/280780010'), b = byId('way/46148499');
  assert.ok(a && b && a.bridge && b.bridge);
  const junctionA = a.y[a.y.length - 1], junctionB = b.y[0];
  assert.ok(Math.abs(junctionA - junctionB) < 1e-9, 'junction heights must match');
  assert.ok(junctionA > 1.5, `junction deck y=${junctionA.toFixed(2)} (was -2.43)`);
  // 鎖全体で急な段差がない（2.5m間隔で0.1m未満）
  for (const l of [a, b]) {
    for (let k = 1; k < l.y.length; k++) {
      assert.ok(Math.abs(l.y[k] - l.y[k - 1]) < 0.1,
        `${l.id} step at ${k}: ${l.y[k - 1].toFixed(2)} -> ${l.y[k].toFixed(2)}`);
    }
  }
  // 枝橋（tertiary）も接続点で同じ橋面高さを継承する
  const branch = byId('way/280780000');
  assert.ok(Math.abs(branch.y[0] - junctionA) < 1e-9, 'branch bridge inherits junction height');
  // 並行歩道橋の分割点も沈まない
  const foot = byId('way/492709021');
  assert.ok(foot.y[foot.y.length - 1] > -0.5,
    `footway junction y=${foot.y[foot.y.length - 1].toFixed(2)} (was -2.14)`);
});

test('Bridge approaches connect smoothly (no dip at abutment)', () => {
  const bridge = byId('way/280780010');
  const approach = byId('way/733921514');
  assert.ok(Math.abs(approach.y[approach.y.length - 1] - bridge.y[0]) < 1e-9,
    'approach endpoint must equal bridge terminal height');
  const north = byId('way/46148499'), northApproach = byId('way/379961706');
  assert.ok(Math.abs(northApproach.y[0] - north.y[north.y.length - 1]) < 1e-9);
});

test('Terrain does not poke through the Sanga bridge deck', () => {
  for (const id of ['way/280780010', 'way/46148499', 'way/280780000']) {
    const l = byId(id);
    l.p.forEach((p, k) => {
      const terr = world.tri(p[0], p[1]);
      assert.ok(terr <= l.y[k] + 0.08 + 0.05,
        `${id} terrain ${terr.toFixed(2)} above deck ${(l.y[k] + 0.08).toFixed(2)} at (${p[0].toFixed(0)},${p[1].toFixed(0)})`);
    });
  }
});

test('roadAt/surfaceAt follow the corrected deck (drawing parity)', () => {
  const l = byId('way/46148499');
  const mid = Math.floor(l.p.length / 2);
  const [x, z] = l.p[mid];
  const road = world.roadAt(x, z, l.y[mid] + 0.08);
  assert.ok(road && road.bridge, 'mid-bridge should be on bridge surface');
  assert.ok(Math.abs(road.y - (l.y[mid] + 0.08)) < 0.35,
    `roadAt y=${road.y.toFixed(2)} deck=${(l.y[mid] + 0.08).toFixed(2)}`);
  const surf = world.surfaceAt(x, z, l.y[mid] + 0.08);
  assert.equal(surf.y, road.y);
  // 橋下（地形高さ基準）では橋面に吸着しない
  const under = world.roadAt(x, z, world.tri(x, z));
  assert.ok(!under || under.y < l.y[mid] - 0.6, 'must not snap to deck from below');
});

test('Portrait UI CSS shrinks minimap and separates hud from pads', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  const portrait = html.split('@media (orientation:portrait)')[1];
  assert.ok(portrait, 'portrait media query exists');
  assert.match(portrait, /#minimapWrap\{width:min\(27vw,108px\)\}/);
  assert.match(portrait, /\.pad button\{width:62px;height:62px/);
  assert.match(portrait, /#hud\{bottom:calc\(env\(safe-area-inset-bottom\) \+ 100px\)\}/);
  // 横画面の既存配置は残っている
  assert.match(html, /@media \(orientation:landscape\) and \(max-height:500px\)/);
});

console.log(`bridgefix: ${passed} tests passed`);
