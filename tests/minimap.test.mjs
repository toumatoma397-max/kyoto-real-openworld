// ミニマップの範囲・座標変換テスト（DOM不要な純関数だけ）
import assert from 'node:assert';
import { MIN_RANGE, MAX_RANGE, RANGES, clampRange, stepRange, headingVector, worldToMap } from '../src/minimap.js';

assert.equal(MIN_RANGE, 25);
assert.equal(MAX_RANGE, 900);
assert.equal(RANGES[0], 25);
assert.equal(RANGES.at(-1), 900);
assert.equal(clampRange(1), 25);
assert.equal(clampRange(5000), 900);
assert.equal(clampRange(200), 200);

// ＋(拡大)で半径が小さく、−(縮小)で大きく、端で止まる
assert.equal(stepRange(200, -1), 100);
assert.equal(stepRange(200, 1), 300);
assert.equal(stepRange(25, -1), 25);
assert.equal(stepRange(900, 1), 900);
assert.equal(stepRange(650, 1), 900);
assert.equal(stepRange(37, -1), 25); // ピンチ後の途中値からも段へ戻れる

// heading 0=北は画面上、90=西は画面左（fwd=(-sin,-cos)）
assert.deepEqual(headingVector(0).map(Math.round), [0, -1]);
assert.deepEqual(headingVector(90).map(Math.round), [-1, 0]);
assert.deepEqual(headingVector(180).map(Math.round), [0, 1]);

// 中心は中心、半径range m先の北が円の上端、東が右端
assert.deepEqual(worldToMap(10, 20, 10, 20, 200, 148, 148, 144), [148, 148]);
assert.deepEqual(worldToMap(10, 20 - 200, 10, 20, 200, 148, 148, 144), [148, 4]);
assert.deepEqual(worldToMap(10 + 900, 20, 10, 20, 900, 148, 148, 144), [292, 148]);
assert.deepEqual(worldToMap(10 + 25, 20, 10, 20, 25, 148, 148, 144), [292, 148]);

console.log('minimap test PASS');
