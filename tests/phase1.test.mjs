// phase1: プレイヤー基盤 (ChatGPT「追加要素の提案」Phase 1指示書)。
// 指定18項目のうち自動化できるものをここで担保する。
import assert from 'node:assert';
import fs from 'node:fs';
import { GAME_CONFIG } from '../src/config/game-config.js';
import { VEHICLE_REGISTRY, registryEntry } from '../src/vehicles/vehicle-registry.js';
import { createInitialPlayerData, recordDriving } from '../src/core/player-data.js';
import { earnMoney, spendMoney, canAfford } from '../src/economy/money-manager.js';
import { addOwnedVehicle, moveVehicleToGarage, isModelOwned, ownedCount }
  from '../src/vehicles/vehicle-ownership.js';
import { migratePlayerData, parsePlayerData } from '../src/core/data-migration.js';
import { createSaveManager, memoryBackend } from '../src/core/save-manager.js';
import { createGameState, formatMoney } from '../src/core/game-state.js';
import { CAR_OPTIONS, BIKE_OPTIONS } from '../src/vehicles.js';
import { VEHICLE_SPECS, BIKE_SPECS } from '../src/vehicle-specs.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const main = read('../src/main.js');
const catalog = read('../src/catalog.js');
const index = read('../index.html');

// レジストリ: 全43台 (車38・バイク5) すべて登録、表示名は既存UIと一致
assert.equal(VEHICLE_REGISTRY.length, 43);
assert.equal(VEHICLE_REGISTRY.filter((v) => v.category === 'CAR').length, 38);
assert.equal(VEHICLE_REGISTRY.filter((v) => v.category === 'MOTORCYCLE').length, 5);
// レジストリ全台にスペックがあり表示名が完全一致 (vehadd1)
for (const v of VEHICLE_REGISTRY) {
  const spec = v.category === 'CAR' ? VEHICLE_SPECS[v.modelId] : BIKE_SPECS[v.modelId];
  assert.ok(spec, `spec ${v.modelId}`);
  assert.equal(spec.label, v.label, `spec label ${v.modelId}`);
}
for (const o of CAR_OPTIONS) {
  assert.equal(registryEntry(o.id)?.label, o.label, `registry car ${o.id}`);
  assert.equal(registryEntry(o.id)?.category, 'CAR');
}
for (const o of BIKE_OPTIONS) {
  assert.equal(registryEntry(o.id)?.label, o.label, `registry bike ${o.id}`);
  assert.equal(registryEntry(o.id)?.category, 'MOTORCYCLE');
}

// 初期データ: 所有GT-Rのみ (黒・純正)、所持金100万円、現在車両=GT-R
{
  const p = createInitialPlayerData();
  assert.equal(p.money, 1_000_000);
  assert.equal(GAME_CONFIG.initialMoney, 1_000_000);
  assert.equal(ownedCount(p), 1);
  assert.ok(isModelOwned(p, 'gtr-ciasny'));
  assert.ok(!isModelOwned(p, 'nsx'));
  assert.ok(!isModelOwned(p, 'zx6r'));
  const gtr = p.vehicles[0];
  assert.equal(gtr.color, 'black');
  assert.equal(gtr.category, 'CAR');
  assert.equal(p.currentVehicleUid, gtr.uid);
  assert.equal(p.garages.length, 1);
  assert.deepEqual(p.garages[0].vehicleUids, [gtr.uid]);
  assert.equal(p.stats.totalDistanceM, 0);
}

// 経済: 加減算・残高不足・不正金額・二重決済防止
{
  const p = createInitialPlayerData();
  assert.equal(earnMoney(p, 500_000).balance, 1_500_000);
  assert.equal(spendMoney(p, 200_000).balance, 1_300_000);
  const before = p.money;
  assert.equal(spendMoney(p, before + 1).reason, 'insufficient-funds');
  assert.equal(p.money, before, '残高不足で残高が変わらない');
  for (const bad of [-1, 0, NaN, Infinity, -Infinity, '100', null, undefined]) {
    assert.equal(earnMoney(p, bad).ok, false, `earn ${bad}`);
    assert.equal(spendMoney(p, bad).ok, false, `spend ${bad}`);
  }
  assert.equal(p.money, before, '不正金額で残高が変わらない');
  assert.ok(canAfford(p, before) && !canAfford(p, before + 1));
  // 二重決済: 同じ取引IDは1回だけ
  assert.ok(spendMoney(p, 100_000, { transactionId: 'tx-test-1' }).ok);
  const dup = spendMoney(p, 100_000, { transactionId: 'tx-test-1' });
  assert.equal(dup.ok, false);
  assert.equal(dup.reason, 'duplicate');
  assert.equal(p.money, before - 100_000);
  assert.ok(p.transactions.length >= 3, '取引履歴が残る');
}

// 所有・ガレージ: 複数登録、車/バイク分類、上限、複数ガレージ移動
{
  const p = createInitialPlayerData();
  assert.ok(addOwnedVehicle(p, 'zx6r').ok);
  assert.ok(addOwnedVehicle(p, 'nsx').ok);
  assert.equal(ownedCount(p), 3);
  assert.equal(p.vehicles.find((v) => v.modelId === 'zx6r').category, 'MOTORCYCLE');
  assert.equal(addOwnedVehicle(p, 'unknown-car').reason, 'unknown-model');
  // 上限: capacity=1 のガレージは2台目を拒否
  p.garages.push({ id: 'garage-small', name: '小', capacity: 1, vehicleUids: [] });
  const zx = p.vehicles.find((v) => v.modelId === 'zx6r');
  const nsx = p.vehicles.find((v) => v.modelId === 'nsx');
  assert.ok(moveVehicleToGarage(p, zx.uid, 'garage-small').ok);
  assert.equal(moveVehicleToGarage(p, nsx.uid, 'garage-small').reason, 'garage-full');
  assert.equal(zx.garageId, 'garage-small');
}

// 走行統計: 距離・最高速・時間、不正値は無視
{
  const p = createInitialPlayerData();
  recordDriving(p, { distanceM: 100, speedKmh: 80, dtSec: 5 });
  recordDriving(p, { distanceM: 50, speedKmh: 120, dtSec: 2 });
  recordDriving(p, { distanceM: -10, speedKmh: NaN, dtSec: -1 });
  assert.equal(p.stats.totalDistanceM, 150);
  assert.equal(p.stats.topSpeedKmh, 120);
  assert.equal(p.stats.driveTimeSec, 7);
}

// セーブ/ロード往復・初回作成・破損時処理・バックアップ復旧
{
  const backend = memoryBackend();
  const sm = createSaveManager(backend);
  const first = await sm.load();
  assert.ok(first.created, '初回起動で初期データ作成');
  assert.equal(first.player.money, 1_000_000);
  first.player.money = 777_000;
  await sm.save(first.player);
  const second = await createSaveManager(backend).load();
  assert.equal(second.created, false);
  assert.equal(second.player.money, 777_000, '再起動復元');
  // 破損: 本体を壊すとバックアップ (直前) から復旧し、元データは退避
  second.player.money = 555_000;
  await sm.save(second.player); // backup=777000, main=555000
  await backend.set('main', '{broken json');
  const recovered = await createSaveManager(backend).load();
  assert.ok(recovered.recovered);
  assert.equal(recovered.player.money, 777_000, 'バックアップから復旧');
  assert.equal(await backend.get('corrupt'), '{broken json', '破損データ退避');
  // バックアップも壊れていれば初期データで起動
  await backend.set('main', 'garbage');
  await backend.set('backup', 'garbage2');
  const fresh = await createSaveManager(backend).load();
  assert.ok(fresh.recovered);
  assert.equal(fresh.player.money, 1_000_000);
  assert.equal(ownedCount(fresh.player), 1);
}

// バージョン移行: v0形式と欠落項目の補完、新しすぎる形式は拒否
{
  const migrated = migratePlayerData({ money: 42_000 });
  assert.equal(migrated.version, GAME_CONFIG.saveVersion);
  assert.equal(migrated.money, 42_000);
  assert.ok(isModelOwned(migrated, 'gtr-ciasny'));
  const partial = parsePlayerData(JSON.stringify({
    version: 1, money: -5, vehicles: [{ uid: 'u1', modelId: 'rx7' }, { uid: 'u2', modelId: 'nope' }],
  }));
  assert.equal(partial.money, 1_000_000, '不正な所持金は初期値へ');
  assert.equal(partial.vehicles.length, 1, '未知車種は落とす');
  assert.equal(partial.currentVehicleUid, 'u1');
  assert.equal(migratePlayerData({ version: 999 }), null);
  assert.equal(parsePlayerData('not json'), null);
  assert.equal(parsePlayerData(''), null);
}

// game-state: 購入土台 (支払い+所有の一体処理・巻き戻し) と保存
{
  const backend = memoryBackend();
  const gs = await createGameState({ backend, autosave: false });
  assert.ok(gs.created);
  assert.equal(formatMoney(gs.money), '¥1,000,000');
  assert.equal(gs.ownedCount, 1);
  const bought = gs.buyVehicle('zx6r', 600_000, { transactionId: 'buy-zx6r-1' });
  assert.ok(bought.ok);
  assert.equal(gs.money, 400_000);
  assert.ok(gs.isOwned('zx6r'));
  assert.equal(gs.buyVehicle('zx6r', 1).reason, 'already-owned');
  assert.equal(gs.buyVehicle('mclarenp1', 999_000_000).reason, 'insufficient-funds');
  assert.equal(gs.money, 400_000, '購入失敗で残高不変');
  gs.recordDriving({ distanceM: 1000, speedKmh: 150, dtSec: 30 });
  await gs.saveNow();
  const gs2 = await createGameState({ backend, autosave: false });
  // Phase 3走行距離報酬 (1km分) が加算されて保存される
  assert.equal(gs2.money, 400_000 + GAME_CONFIG.driveRewardPerKm);
  assert.equal(gs2.ownedCount, 2);
  assert.equal(gs2.player.stats.totalDistanceM, 1000);
  // 二重決済はセーブをまたいでも効く
  assert.equal(gs2.spend(1000, { transactionId: 'buy-zx6r-1' }).reason, 'duplicate');
  gs.dispose(); gs2.dispose();
}

// 既存ゲームとの接続: 所有表示・所持金表示・統計記録・版数
assert.ok(index.includes('main.js?v=openworldlife1'), 'cache bust');
assert.ok(main.includes("from './core/game-state.js?v=phase7'"));
assert.ok(main.includes('getOwnership'), 'カタログへ所有状態を渡す');
assert.ok(main.includes('recordDriving'), '走行統計を記録する');
assert.ok(main.includes('walletHud'), '所持金HUD');
assert.ok(catalog.includes('未所有'), 'カタログ未所有表示');
assert.ok(catalog.includes('getWallet'), 'カタログ所持金表示');
// 変更禁止の回帰確認: 物理・季節粒子・一般車両に触れていない
assert.ok(main.includes("from './car.js?v=vehadd1'"), '車物理はcarphys2のまま');
assert.ok(main.includes("from './season.js?v=particlefix2'"), '季節粒子は未変更');
assert.ok(!main.includes('traffic'), '一般車両を追加していない');

console.log('phase1.test.mjs OK');
