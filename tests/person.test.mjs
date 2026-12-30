// 人物 Street Runner 統合の純関数テスト
import assert from 'node:assert';
import { walkAnimForSpeed, stepWalkSpeed, PERSON } from '../src/person.js';

assert.equal(walkAnimForSpeed(0), 'Idle');
assert.equal(walkAnimForSpeed(1.5), 'Walk');
assert.equal(walkAnimForSpeed(3), 'Jog');
assert.equal(walkAnimForSpeed(6), 'Sprint');
assert.equal(walkAnimForSpeed(-1), 'Walk');
// アクセル保持で歩く→走る→全力疾走へ加速し上限で止まる
let v = 0;
for (let i = 0; i < 600; i++) v = stepWalkSpeed(v, 1 / 60, { gas: true, brake: false });
assert.ok(v > 6 && v <= 6.8, 'sprint cap ' + v);
// 離すと止まる
for (let i = 0; i < 300; i++) v = stepWalkSpeed(v, 1 / 60, { gas: false, brake: false });
assert.equal(v, 0);
// ブレーキで後退、下限あり
for (let i = 0; i < 300; i++) v = stepWalkSpeed(v, 1 / 60, { gas: false, brake: true });
assert.ok(v >= -1.4 && v < 0, 'back ' + v);
assert.ok(PERSON.credit.includes('CC BY 4.0'));
console.log('PASS person');
