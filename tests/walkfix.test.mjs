// walkfix1: 徒歩三人称カメラ・車両HUD非表示・人物/NPC接地オフセット
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { PERSON_GROUND_OFFSET } from '../src/person.js';

const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const npc = readFileSync(new URL('../src/npc.js', import.meta.url), 'utf8');
const person = readFileSync(new URL('../src/person.js', import.meta.url), 'utf8');

// 徒歩中は速度・ギアHUDを隠す (レバー重なり防止)
assert.ok(main.includes("document.getElementById('hud').style.display = walkMode ? 'none' : 'block'"),
  'walk hides vehicle HUD');
// 徒歩専用三人称カメラ: 距離4.6m・高さ2.45m・注視は胸元+前方0.7m・速い向き追従
assert.ok(main.includes('orbitDistance(4.6, orb.distScale)'), 'walk cam dist');
assert.ok(main.includes('walkMode ? 2.45'), 'walk cam height');
assert.ok(main.includes('walkMode ? 0.7 : sf.lookAhead'), 'walk look ahead');
assert.ok(main.includes('walkMode ? 1.25'), 'walk look height');
assert.ok(main.includes('Math.exp(-10 * dt)'), 'walk cam heading fast follow');
// 接地: 人物・NPCとも足裏原点+持ち上げ
assert.ok(PERSON_GROUND_OFFSET > 0 && PERSON_GROUND_OFFSET < 0.1, 'person ground offset');
assert.ok(person.includes('y + PERSON_GROUND_OFFSET'), 'person lifted');
assert.ok(npc.includes('npc.y + NPC_GROUND_OFFSET'), 'npc lifted');
// 版数・写真機能なし
assert.ok(index.includes('main.js?v=devunlock1'), 'cache bust');
assert.ok(!index.includes('photoBtn') && !main.includes('photo-mode'), 'photo stays deleted');
console.log('walkfix.test.mjs OK');
// NPC腰埋没: モデル原点保持ホルダー + 会話パネルは画面半分以下
assert.ok(npc.includes('npc-holder-') && npc.includes('holder.addChild(root)'), 'npc holder keeps origin');
assert.ok(npc.includes('max-height:46dvh') && npc.includes('width:min(380px,92vw)'), 'compact talk panel');
// Vinish女性含む22モデル統合
assert.equal((npc.match(/fitting\/npc-/g) || []).length, 22, 'vinish npc models');
assert.ok(npc.includes('holder.addChild(root)'), 'holder for all npc models');
