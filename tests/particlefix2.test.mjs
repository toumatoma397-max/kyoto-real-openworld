// particlefix2: 季節粒子が白い正方形にならないこと（同梱エンジンで実際に生成して確認）
import assert from 'node:assert';
import * as pc from '../vendor/playcanvas.min.mjs';
import { createSeasonParticles, particleSizeFor } from '../src/season.js';

// Nodeにはcanvasが無いので、描画命令を受け流すスタブを使う
const gradient = { addColorStop() {} };
const ctx = new Proxy({}, { get: (_, k) => /Gradient$/.test(k) ? () => gradient : () => {} });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
const canvas = { width: 1, height: 1, id: 'test', addEventListener() {}, removeEventListener() {} };
const device = new pc.NullGraphicsDevice(canvas);
pc.Texture.prototype.setSource = function () {};
const added = [];
const app = { graphicsDevice: device, root: { addChild: (e) => added.push(e) } };
// render コンポーネントはアプリ無しでは作れないため、渡された MeshInstance を受け取る
pc.Entity.prototype.addComponent = function (type, data) { this[type] = data; };

createSeasonParticles(pc, app);
const mi = added[0].render.meshInstances[0];
assert.ok(mi._shaderDefs & pc.SHADERDEF_UV0, 'particle shader must use UV0 (texture shape)');
assert.ok(mi._shaderDefs & pc.SHADERDEF_VCOLOR, 'particle shader must use vertex color (fade)');
// 粒子は実寸級（半幅size: 花びら2.5〜4.5cm、葉4〜7cm、枯れ葉3.5〜6cm）
for (const [kind, lo, hi] of [['petal', 0.025, 0.045], ['leaf', 0.04, 0.07], ['deadleaf', 0.035, 0.06]]) {
  assert.ok(Math.abs(particleSizeFor(kind, () => 0) - lo) < 1e-9, `${kind} min size`);
  assert.ok(Math.abs(particleSizeFor(kind, () => 1) - hi) < 1e-9, `${kind} max size`);
}
console.log('particlefix2 PASS');
