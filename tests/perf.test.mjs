import assert from 'node:assert';
import { createPerf } from '../src/perf.js';
const p = createPerf(['lite', 'high']);
for (let i = 0; i < 2400; i++) p.add('lite', 1 / 60);
const a = p.summary('lite');
assert(Math.abs(a.fps - 60) < 0.1 && a.slow === 0 && a.verdict === '達成');
p.pause();
for (let i = 0; i < 1000; i++) p.add('high', 0.04);
const b = p.summary('high');
assert(Math.round(b.fps) === 25 && b.slow === 100 && b.p95 === 40 && b.verdict === '未達');
p.add('lite', 3); // 画面復帰などの長い停止は数えない
assert(p.summary('lite').seconds === a.seconds);
p.reset(); assert(p.summary('lite') === null);
console.log('PASS perf');
