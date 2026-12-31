// garage1: GTA風駐車場引き出し + どこでも呼び出し + クレジット一覧
import {
  GARAGE_LOT, GARAGE_BAYS, GARAGE_POLYGON, GARAGE_LAYOUT,
  GARAGE_CAR_SLOT_CAPACITY, GARAGE_BIKE_SLOT_CAPACITY, layoutBays,
  bayFor, nearestBay, displayBays, summonPose, inGarageLot,
} from '../src/garage.js';
import { CREDIT_GROUPS, CREDIT_LINE } from '../src/credits.js';
import { CAR_OPTIONS, BIKE_OPTIONS, VEHICLE_CREDITS } from '../src/vehicles.js';
import assert from 'node:assert';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const main = read('../src/main.js');
const index = read('../index.html');

// 全車両に区画がある (idは CAR/BIKE_OPTIONS 駆動・一致・重複なし)。
// vehicles43: 車38+バイク5=43台が目標。vehicle-data.js 更新前は
// 現行台数分だけ区画が出るため、台数は OPTIONS との一致で検証し、
// 43台分の幾何は下の合成レイアウトで先行検証する。
assert.equal(GARAGE_BAYS.length, CAR_OPTIONS.length + BIKE_OPTIONS.length);
assert.deepEqual(
  GARAGE_BAYS.filter((b) => b.kind === 'car').map((b) => b.id).sort(),
  CAR_OPTIONS.map((o) => o.id).sort());
assert.deepEqual(
  GARAGE_BAYS.filter((b) => b.kind === 'bike').map((b) => b.id).sort(),
  BIKE_OPTIONS.map((o) => o.id).sort());
assert.equal(new Set(GARAGE_BAYS.map((b) => b.id)).size, GARAGE_BAYS.length);
// 区画容量は43台以上 (車58+バイク6まで幾何学的に収まる)
assert.ok(GARAGE_CAR_SLOT_CAPACITY >= 38, 'car slots for 38');
assert.ok(GARAGE_BIKE_SLOT_CAPACITY >= 5, 'bike slots for 5');
assert.equal(GARAGE_LAYOUT.spacingM, 3.2);

// 区画は実ポリゴン内・重ならない。中心間隔は旧4m以上から3.0m以上へ
// 緩和: 43台を実敷地に収めるため間隔3.2m (実駐車場の区画幅2.5mより
// 広く、区画線2.6m幅でも隣と0.6m空く) としたため。
function assertBayGeometry(bays, label) {
  for (const b of bays) {
    assert(inGarageLot(b.x, b.z), `${label} ${b.id} center in real lot`);
    const h = b.headingDeg * Math.PI / 180;
    const f = [-Math.sin(h), -Math.cos(h)], r = [Math.cos(h), -Math.sin(h)];
    const L = b.kind === 'car' ? 2.6 : 1.3, W = b.kind === 'car' ? 1.3 : 0.7;
    for (const [a, s2] of [[L, W], [L, -W], [-L, W], [-L, -W]])
      assert(inGarageLot(b.x + f[0] * a + r[0] * s2, b.z + f[1] * a + r[1] * s2),
        `${label} ${b.id} corner in real lot`);
    for (const o of bays) {
      if (o !== b) assert(Math.hypot(b.x - o.x, b.z - o.z) >= 3.0,
        `${label} ${b.id}/${o.id} spacing`);
    }
    // 通路側の前面で引き出し対象になる (車は中心から前方5m、
    // バイクは区画長2.6mに合わせ前方2.5m)
    const front = b.kind === 'car' ? 5 : 2.5;
    const fx = b.x - Math.sin(h) * front, fz = b.z - Math.cos(h) * front;
    assert.equal(nearestBay(fx, fz, 7.5, bays)?.id, b.id,
      `${label} ${b.id} pullable from aisle front`);
  }
}
assert.equal(GARAGE_LOT.osmWay, 577842336, 'real OSM parking way');
assert.equal(GARAGE_POLYGON.length, 9, 'real polygon points');
assertBayGeometry(GARAGE_BAYS, 'current');
// 合成43台 (車38+バイク5): 北13・南13・南第2列12+東端バイク5
{
  const cars = Array.from({ length: 38 }, (_, i) => `car${i}`);
  const bikes = Array.from({ length: 5 }, (_, i) => `bike${i}`);
  const bays = layoutBays(cars, bikes);
  assert.equal(bays.length, 43);
  const byRow = {};
  for (const b of bays) byRow[b.row] = (byRow[b.row] || 0) + 1;
  assert.deepEqual(byRow, { north: 13, south: 13, south2: 12, east: 5 });
  assertBayGeometry(bays, 'synthetic43');
  // 満容量 (車58+バイク6) でもポリゴン内・間隔・引き出しが成立
  const full = layoutBays(
    Array.from({ length: GARAGE_CAR_SLOT_CAPACITY }, (_, i) => `car${i}`),
    Array.from({ length: GARAGE_BIKE_SLOT_CAPACITY }, (_, i) => `bike${i}`));
  assert.equal(full.length, GARAGE_CAR_SLOT_CAPACITY + GARAGE_BIKE_SLOT_CAPACITY);
  assertBayGeometry(full, 'full');
}
assert.equal(bayFor('nsx').kind, 'car');
assert.equal(bayFor('zx6r').kind, 'bike');
assert.equal(bayFor('unknown'), null);

// 近づいた区画だけ引き出し対象
const nsx = bayFor('nsx');
assert.equal(nearestBay(nsx.x + 1, nsx.z + 2).id, 'nsx');
assert.equal(nearestBay(0, 0), null);
assert.equal(nearestBay(nsx.x, nsx.z - 10), null);
// garagefix1: 全区画前面5mから引き出し可能は assertBayGeometry で検証済み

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
// vehicles43: モデルLRU破棄 (車4/KMBバイク2/ガレージ6、表示・乗車中は保護)
assert(main.includes("from './core/model-lru.js?v=openworldlife1'"), 'LRU module'); // Phase 8で抽出
assert(main.includes('disposePreviewEntity'), 'shared-primitive-safe dispose');
assert(main.includes('lruEvict(carModels'), 'car LRU');
assert(main.includes('lruEvict(garageModels'), 'garage LRU');
assert(main.includes('lruEvict(kmbBikeModels'), 'bike LRU');
// vehicles43: KMB4バイク一般化 (zx6r専用分岐はフォールバック定義の1箇所だけ)
assert(main.includes('createKmbBike(pc, app, lean, root, bay.id)'), 'garage kmb bike');
assert(main.includes('createKmbBike(pc, app, lean, root, id)'), 'catalog kmb bike');
assert.equal((main.match(/=== 'zx6r'/g) || []).length, 1, 'no zx6r hardcode branches');
assert(index.includes('id="garageWarp"') && index.includes('id="summonVehicle"'), 'HUD buttons');
assert(index.includes('main.js?v=openworldlife1'), 'cache bust');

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
