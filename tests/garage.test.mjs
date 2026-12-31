// garage1: GTA風駐車場引き出し + どこでも呼び出し + クレジット一覧
import {
  GARAGE_LOT, GARAGE_BAYS, GARAGE_POLYGON, bayFor, nearestBay, displayBays,
  summonPose, inGarageLot,
} from '../src/garage.js';
import { CREDIT_GROUPS, CREDIT_LINE } from '../src/credits.js';
import { CAR_OPTIONS, BIKE_OPTIONS, VEHICLE_CREDITS } from '../src/vehicles.js';
import assert from 'node:assert';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const main = read('../src/main.js');
const index = read('../index.html');

// 全車両に区画がある (車13+バイク2、id一致・重複なし)
assert.equal(GARAGE_BAYS.length, 15);
assert.deepEqual(
  GARAGE_BAYS.filter((b) => b.kind === 'car').map((b) => b.id).sort(),
  CAR_OPTIONS.map((o) => o.id).sort());
assert.deepEqual(
  GARAGE_BAYS.filter((b) => b.kind === 'bike').map((b) => b.id).sort(),
  BIKE_OPTIONS.map((o) => o.id).sort());
assert.equal(new Set(GARAGE_BAYS.map((b) => b.id)).size, 15);
// 区画は実ポリゴン内・重ならない (中心間隔4m以上)
assert.equal(GARAGE_LOT.osmWay, 577842336, 'real OSM parking way');
assert.equal(GARAGE_POLYGON.length, 9, 'real polygon points');
for (const b of GARAGE_BAYS) {
  assert(inGarageLot(b.x, b.z), `${b.id} center in real lot`);
  const h = b.headingDeg * Math.PI / 180;
  const f = [-Math.sin(h), -Math.cos(h)], r = [Math.cos(h), -Math.sin(h)];
  const L = b.kind === 'car' ? 2.6 : 1.3, W = b.kind === 'car' ? 1.3 : 0.7;
  for (const [a, s2] of [[L, W], [L, -W], [-L, W], [-L, -W]])
    assert(inGarageLot(b.x + f[0] * a + r[0] * s2, b.z + f[1] * a + r[1] * s2),
      `${b.id} corner in real lot`);
  for (const o of GARAGE_BAYS) {
    if (o !== b) assert(Math.hypot(b.x - o.x, b.z - o.z) >= 4, `${b.id}/${o.id} spacing`);
  }
}
assert.equal(bayFor('nsx').kind, 'car');
assert.equal(bayFor('zx6r').kind, 'bike');
assert.equal(bayFor('unknown'), null);

// 近づいた区画だけ引き出し対象
const nsx = bayFor('nsx');
assert.equal(nearestBay(nsx.x + 1, nsx.z + 2).id, 'nsx');
assert.equal(nearestBay(0, 0), null);
assert.equal(nearestBay(nsx.x, nsx.z - 10), null);
// garagefix1: 全区画、通路側の前面 (中心から前方5m) で引き出し対象になる
for (const b of GARAGE_BAYS) {
  const h = b.headingDeg * Math.PI / 180;
  const fx = b.x - Math.sin(h) * 5, fz = b.z - Math.cos(h) * 5;
  assert.equal(nearestBay(fx, fz)?.id, b.id, `${b.id} pullable from aisle front`);
}

// 実モデル表示は近い順に上限まで・使用中は空 (全車原寸同時表示を避ける)
const disp = displayBays(20, 94, { maxDist: 34, maxCount: 3, outIds: ['gtr-ciasny', 'meshy'] });
assert.equal(disp.length, 3);
assert(!disp.some((b) => b.id === 'gtr-ciasny' || b.id === 'meshy'));
assert(disp[0].dist <= disp[1].dist && disp[1].dist <= disp[2].dist, 'sorted by dist');
assert.equal(displayBays(5000, 5000).length, 0);

// どこでも呼び出し: 道路があれば道路上、無ければ後方
assert.deepEqual(
  summonPose({ x: 0, y: 1, z: 0 }, 0, { x: 5, z: 6, y: 2, headingDeg: 90 }),
  { x: 5, z: 6, y: 2, heading: 90 });
const back = summonPose({ x: 0, y: 1, z: 0 }, 0, null);
assert(Math.abs(back.x) < 0.001 && Math.abs(back.z - 4) < 0.001, 'behind fallback');

// main統合: 駐車場引き出し・呼び出し・設定選択維持
assert(main.includes('boardFromGarage'), 'garage board');
assert(main.includes('を引き出す'), 'pull-out prompt');
assert(main.includes('warpToGarage'), 'garage warp');
assert(main.includes('summonCar') && main.includes('summonBike'), 'summon anywhere');
assert(main.includes("switchCar(id, { summon: true })"), 'catalog car summon');
assert(main.includes("switchBike(id, { summon: true })"), 'catalog bike summon');
assert(main.includes('車両選択'), 'settings list retained');
assert(main.includes('displayBays'), 'display LOD');
assert(index.includes('id="garageWarp"') && index.includes('id="summonVehicle"'), 'HUD buttons');
assert(index.includes('main.js?v=garagefix1'), 'cache bust');

// クレジット: 設定画面に一覧、最下部は短縮しつつCC BY維持
assert(main.includes('クレジット（出典一覧）'), 'credits section');
assert(main.includes('VEHICLE_CREDITS') && main.includes('CREDIT_GROUPS'), 'credits merged');
assert(CREDIT_GROUPS.length >= 3);
assert(CREDIT_GROUPS.every((g) => g.title && g.lines.length), 'credit groups');
assert(VEHICLE_CREDITS.every((c) => c.includes('CC BY 4.0')), 'vehicle CC BY');
assert(CREDIT_LINE.includes('CC BY 4.0'), 'bottom line keeps CC BY');
assert(index.includes(CREDIT_LINE), 'bottom credit line in index');
assert(!index.includes('KYOTO TREE FINAL v8（ChatGPT生成） / 通信'), 'bottom line tidied');
console.log('garage ok');
