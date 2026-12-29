import assert from 'node:assert';
import { clamp, damp, curve } from '../src/util.js';

assert.equal(clamp(5, 0, 3), 3);
assert.equal(clamp(-1, 0, 3), 0);
assert.equal(clamp(2, 0, 3), 2);
assert.equal(damp(0, 10, 0, 1), 0); // rate 0 は動かない
assert.ok(damp(0, 10, 5, 1) > 9 && damp(0, 10, 5, 1) < 10);
const pts = [[0, 0], [10, 100], [20, 100]];
assert.equal(curve(-5, pts), 0);
assert.equal(curve(5, pts), 50);
assert.equal(curve(99, pts), 100);
console.log('util test PASS');
