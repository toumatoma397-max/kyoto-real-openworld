import assert from 'node:assert';
import fs from 'node:fs';
import {
  NPC_CATEGORIES, roleForFacility, activityForHour, targetCount,
  lodForDistance, nameFor, dialogueFor, jobFor, shopFor, stepToward,
} from '../src/npc-core.js';

assert.equal(NPC_CATEGORIES.length, 6, '6分類');
assert.equal(roleForFacility('convenience_store').category, 'staff');
assert.equal(roleForFacility('station').category, 'worker');
assert.equal(roleForFacility('bank').category, 'company');
assert.equal(roleForFacility('unknown_cat').category, 'citizen');
// 生活AI: 朝夕が多く深夜は少ない、medium範囲
assert.ok(targetCount(8, 'high') >= 30 && targetCount(8, 'high') <= 40);
assert.ok(targetCount(3, 'high') < targetCount(8, 'high'));
assert.ok(activityForHour(12).density > activityForHour(3).density);
// LOD
assert.equal(lodForDistance(10), 'near');
assert.equal(lodForDistance(50), 'mid');
assert.equal(lodForDistance(100), 'far');
// 名前・会話・仕事・買い物
assert.ok(nameFor(123).includes(' '));
const npc = { seed: 42, category: 'staff', x: 0, z: 0 };
assert.ok(dialogueFor(npc, 12).length > 5);
const job = jobFor(npc, { name: '亀岡駅', x: 300, z: 400 });
assert.equal(job.dist, 500);
assert.ok(job.reward > 8000);
assert.ok(shopFor(npc).some((i) => i.price > 0));
assert.ok(shopFor({ category: 'worker' }).some((i) => i.id === 'repair'));
assert.ok(shopFor({ category: 'company' }).some((i) => i.id === 'contract'));
// 歩行: 目標へ近づく
const walker = { x: 0, z: 0, tx: 0, tz: -10, heading: 0, speed: 1.3 };
for (let i = 0; i < 60; i++) stepToward(walker, 1 / 60);
assert.ok(walker.z < -1, '北へ進む');
// 統合確認
const main = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const index = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
assert.ok(main.includes("from './npc.js?v=walkfix1'"), 'npc import');
assert.ok(main.includes('npcSystem.update'), 'npc update接続');
assert.ok(!main.includes('photo-mode'), '写真機能を復活させていない');
assert.ok(index.includes('main.js?v=devunlock1'), 'cache bust');
const credits = fs.readFileSync(new URL('../src/credits.js', import.meta.url), 'utf8');
assert.ok(credits.includes('Rocketbox') && credits.includes('Cool Man') && credits.includes('Vinish'), 'NPCクレジット');
console.log('npc.test.mjs OK');
