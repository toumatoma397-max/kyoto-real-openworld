// phase2: 大型ガレージ (所有車両だけが並ぶ・ページング・お気に入り)
import assert from 'node:assert';
import fs from 'node:fs';
import { GAME_CONFIG } from '../src/config/game-config.js';
import { createInitialPlayerData } from '../src/core/player-data.js';
import { addOwnedVehicle, ownedCount } from '../src/vehicles/vehicle-ownership.js';
import { VEHICLE_REGISTRY } from '../src/vehicles/vehicle-registry.js';
import { migratePlayerData } from '../src/core/data-migration.js';
import { createSaveManager, memoryBackend } from '../src/core/save-manager.js';
import { createGameState } from '../src/core/game-state.js';
import { GARAGE_BAYS, nearestBay, displayBays } from '../src/garage.js';
import {
  GARAGE_PAGE_SIZE, paginateOwned, assignBays, sortOwnedVehicles,
  garageCapacityInfo, bayPlateLabel,
} from '../src/garage/garage-system.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const main = read('../src/main.js');
const index = read('../index.html');
const garageSrc = read('../src/garage.js');

// 容量は51台以上対応 (既定60)。旧セーブ容量30は引き上げられる
assert.ok(GAME_CONFIG.garageCapacity >= 51, 'capacity 51+');
{
  const p = createInitialPlayerData();
  assert.equal(p.garages[0].capacity, GAME_CONFIG.garageCapacity);
  const old = JSON.parse(JSON.stringify(p));
  old.garages[0].capacity = 30;
  assert.equal(migratePlayerData(old).garages[0].capacity,
    GAME_CONFIG.garageCapacity, 'old save capacity raised');
}

// 初期状態 (GT-R1台) でもガレージが成立する: 1ページ・1区画だけ
{
  const p = createInitialPlayerData();
  const page = paginateOwned(p.vehicles, 0, GARAGE_BAYS.length);
  assert.equal(page.total, 1);
  assert.equal(page.pageCount, 1);
  const bays = assignBays(page.items, GARAGE_BAYS,
    { currentVehicleUid: p.currentVehicleUid });
  assert.equal(bays.length, 1);
  assert.equal(bays[0].id, 'gtr-ciasny');
  assert.equal(bays[0].current, true);
  assert.equal(bayPlateLabel(bays[0]), 'GT-R R35 ●');
}

// 51台以上: ページングで全台が区画に割り当てられ、重複しない
{
  const p = createInitialPlayerData();
  const models = VEHICLE_REGISTRY.map((v) => v.modelId);
  for (let i = 1; i < 55; i++) {
    const r = addOwnedVehicle(p, models[i % models.length], { now: 1000 + i });
    assert.ok(r.ok, `add ${i}`);
  }
  assert.equal(ownedCount(p), 55);
  const cap = garageCapacityInfo(p);
  assert.equal(cap.used, 55);
  assert.ok(cap.capacity >= 55 && !cap.full);
  const seen = new Set();
  const first = paginateOwned(p.vehicles, 0, GARAGE_BAYS.length);
  assert.equal(first.pageCount, Math.ceil(55 / GARAGE_BAYS.length));
  for (let pg = 0; pg < first.pageCount; pg++) {
    const page = paginateOwned(p.vehicles, pg, GARAGE_BAYS.length);
    const bays = assignBays(page.items, GARAGE_BAYS);
    assert.ok(bays.length <= GARAGE_BAYS.length, 'page fits bays');
    assert.equal(new Set(bays.map((b) => b.slot)).size, bays.length,
      'slots unique per page');
    for (const b of bays) {
      assert.ok(!seen.has(b.uid), 'uid appears once');
      seen.add(b.uid);
      const t = GARAGE_BAYS[b.slot];
      assert.equal(b.x, t.x); assert.equal(b.z, t.z);
    }
  }
  assert.equal(seen.size, 55, 'all 55 assigned across pages');
  // ページ範囲外は丸める (区画数=ページサイズで検証。既定43は下で確認)
  assert.equal(paginateOwned(p.vehicles, 99, GARAGE_BAYS.length).page,
    first.pageCount - 1);
  assert.equal(paginateOwned(p.vehicles, -3, GARAGE_BAYS.length).page, 0);
  assert.equal(GARAGE_PAGE_SIZE, 43); // vehicles43: 区画43面 (車38+バイク5)
}

// 未所有は並ばない: owned=false は一覧・区画から除外
{
  const p = createInitialPlayerData();
  addOwnedVehicle(p, 'nsx', { now: 2000 });
  p.vehicles[1].owned = false;
  const page = paginateOwned(p.vehicles, 0);
  assert.equal(page.total, 1);
  assert.equal(page.items[0].modelId, 'gtr-ciasny');
  assert.equal(sortOwnedVehicles(p.vehicles).length, 1);
}

// バイクはバイク区画を優先する
{
  const p = createInitialPlayerData();
  addOwnedVehicle(p, 'zx6r', { now: 3000 });
  const bays = assignBays(paginateOwned(p.vehicles, 0).items, GARAGE_BAYS);
  const zx = bays.find((b) => b.id === 'zx6r');
  assert.equal(zx.kind, 'bike');
  assert.equal(GARAGE_BAYS[zx.slot].kind, 'bike');
}

// お気に入り: 並び順で優先・名札★・セーブ往復で保持
{
  const backend = memoryBackend();
  const gs = await createGameState({ backend, autosave: false });
  const r = gs.buyVehicle('zx6r', 100);
  assert.ok(r.ok);
  assert.equal(gs.toggleFavorite(r.vehicle.uid), true);
  assert.equal(gs.ownedVehicles()[0].modelId, 'gtr-ciasny');
  assert.equal(sortOwnedVehicles(gs.ownedVehicles())[0].modelId, 'zx6r',
    'favorite first');
  await gs.saveNow();
  const gs2 = await createGameState({ backend, autosave: false });
  const zx = gs2.ownedVehicles().find((v) => v.modelId === 'zx6r');
  assert.equal(zx.favorite, true, 'favorite saved');
  assert.equal(gs2.toggleFavorite('no-such-uid'), null);
  // 現在車両追従 (uid単位)
  assert.equal(gs2.setCurrentVehicle(zx.uid), true);
  assert.equal(gs2.currentVehicle.modelId, 'zx6r');
  assert.equal(gs2.setCurrentVehicle('no-such-uid'), false);
  gs.dispose(); gs2.dispose();
}

// 動的区画: nearestBay / displayBays が現在ページの区画だけを見る
{
  const p = createInitialPlayerData();
  const bays = assignBays(paginateOwned(p.vehicles, 0).items, GARAGE_BAYS);
  const b = bays[0];
  assert.equal(nearestBay(b.x, b.z, 7.5, bays).uid, b.uid);
  assert.equal(nearestBay(0, 0, 7.5, bays), null);
  const disp = displayBays(b.x, b.z, { bays, maxDist: 34, maxCount: 3 });
  assert.equal(disp.length, 1);
  assert.equal(displayBays(b.x, b.z,
    { bays, outUids: [b.uid] }).length, 0, 'out uid hidden');
}

// main統合: 所有だけ並べる・UI・ページ連動・現在車両追従
for (const needle of ['refreshGarageOccupants', 'garage.setOccupants',
  'paginateOwned', 'assignBays', 'createGarageUI', 'マイガレージ（所有車両）',
  'setCurrentVehicle(bay.uid)', 'currentGarageBays'])
  assert.ok(main.includes(needle), `main ${needle}`);
assert.ok(garageSrc.includes('setOccupants'), 'garage occupants api');
assert.ok(index.includes('main.js?v=openworldlife1'), 'cache bust phase2');
assert.ok(main.includes("from './season.js?v=particlefix2'"),
  'particlefix2 retained');
console.log('phase2.test.mjs OK');
