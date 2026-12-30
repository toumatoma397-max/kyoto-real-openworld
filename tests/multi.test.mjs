// multi1: みんなで走る試作の検証・補間・上限
import { validateState, sanitizeName, PeerTracker, MULTI, roomIdFor, topicForRoom, createMultiplayer } from '../src/multi.js';
import assert from 'node:assert';

assert.equal(sanitizeName('<b>透摩</b>1234567890123'), 'b透摩/b1234567');
assert.equal(validateState(null), null);
assert.equal(validateState({ x: 'a', y: 0, z: 0, heading: 0 }), null);
assert.equal(validateState({ x: 999999, y: 0, z: 0, heading: 0 }), null, '範囲外座標棄却');
assert.equal(validateState({ x: 0, y: 0, z: 0, heading: 0, speed: 500 }), null, '異常速度棄却');
const ok = validateState({ x: 10, y: 1, z: -20, heading: 370, speed: 12, kind: 'gtr', light: 2, brake: true, name: 'A' });
assert.equal(ok.heading, 10); assert.equal(ok.kind, 'gtr'); assert.equal(ok.light, 1);
assert.equal(validateState({ x: 0, y: 0, z: 0, heading: 0, kind: 'plane' }).kind, 'bike');

const tr = new PeerTracker(2);
assert(tr.receive('a', { x: 0, y: 0, z: 0, heading: 0, speed: 10 }, 1000));
assert(!tr.receive('a', { x: 0, y: 0, z: -1, heading: 0, speed: 10 }, 1010), '20Hz超は間引く');
assert(tr.receive('a', { x: 0, y: 0, z: -10, heading: 10, speed: 10 }, 2000));
// 補間: renderT=1500+120遅延 → 1000と2000の中間付近
const snap = tr.snapshot(1620);
assert.equal(snap.length, 1);
assert(Math.abs(snap[0].state.z + 5) < 0.6, `interp z ${snap[0].state.z}`);
assert(Math.abs(snap[0].state.heading - 5) < 1, 'interp heading');
// ワープ棄却
assert(!tr.receive('a', { x: 5000, y: 0, z: 5000, heading: 0, speed: 0 }, 2100), 'ワープ棄却');
// 人数上限
assert(tr.receive('b', { x: 0, y: 0, z: 0, heading: 0 }, 2000));
assert(!tr.receive('c', { x: 0, y: 0, z: 0, heading: 0 }, 2000), '上限超過棄却');
// 古い相手は消える
assert.equal(tr.snapshot(2000 + MULTI.staleMs + 1).length, 0, 'stale removal');
// multifix1: 部屋ID・MQTTトピック（合言葉は平文で出さない）・状態表示
assert.equal(roomIdFor(''), MULTI.defaultRoom);
assert.equal(roomIdFor('abc'), 'kyoto-ride-pw-abc');
const topicA = await topicForRoom(roomIdFor('abc'));
assert.equal(topicA, await topicForRoom(roomIdFor('abc')), 'same passphrase same topic');
assert.notEqual(topicA, await topicForRoom(roomIdFor('xyz')));
assert(!topicA.includes('abc'), 'passphrase not in topic');
assert.equal(validateState({ x: 0, y: 0, z: 0, heading: 0, _sid: 'sess1' }).sid, 'sess1');
assert(MULTI.mqttBrokers.length >= 2 && MULTI.mqttBrokers.every((u) => u.startsWith('wss://')));
const mp = createMultiplayer({});
assert.equal(mp.statusText(), '切断中');
mp.send({ x: 0, y: 0, z: 0, heading: 0 }); // OFFでは送信しない（例外なし）
console.log('multi ok');
