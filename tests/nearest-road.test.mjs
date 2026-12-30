import fs from 'node:fs'; import assert from 'node:assert';
import { buildWorld, BIKE_RADIUS } from '../src/world.js';
const dir = new URL('../data/tiles/', import.meta.url);
const tiles = fs.readdirSync(dir).map((f) => JSON.parse(fs.readFileSync(new URL(f, dir))));
const w = buildWorld(tiles);

// 駅南口の開始地点付近（道の上）から探すと、すぐ近くの道が返る
let r = w.nearestRoad(0, 8, 0);
assert(r && r.dist < 15, `near spawn ${JSON.stringify(r)}`);
assert(w.roadAt(r.x, r.z, r.y), '着地点は路面の上');
assert(!w.collisionAt(r.x, r.z, r.y, BIKE_RADIUS), '着地点で衝突しない');
// 左側通行: 北向き着地は中心線(-2.28,7.29付近)より西（左車線）にある
assert(r.x < -3.4, `左車線に着地する (${r.x},${r.z})`);

// 道から離れた場所（建物の裏想定）でも路面へ戻れる
for (const [x, z] of [[60, 60], [-120, -40], [200, 150], [-250, 200]]) {
  r = w.nearestRoad(x, z, 90);
  assert(r, `${x},${z} で道が見つかる`);
  assert(w.roadAt(r.x, r.z, r.y), `${x},${z} 着地点は路面`);
  assert(!w.collisionAt(r.x, r.z, r.y, BIKE_RADIUS), `${x},${z} 着地点で衝突しない`);
  assert(Number.isFinite(r.headingDeg) && Number.isFinite(r.y));
}

// 向きは現在の進行方向に近い側（反対向きに180度回らない）
const rN = w.nearestRoad(0, 8, 0), rS = w.nearestRoad(0, 8, 180);
const diff = Math.abs(((rN.headingDeg - rS.headingDeg + 540) % 360) - 180);
assert(diff > 90, `北向き開始と南向き開始で向きが逆になる (${rN.headingDeg} vs ${rS.headingDeg})`);
console.log('nearest-road test PASS', rN.id, rN.dist.toFixed(1) + 'm');
