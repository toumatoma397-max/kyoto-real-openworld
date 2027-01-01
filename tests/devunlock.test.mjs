// devunlock1: 開発用全車解放 (?dev=1 / 設定トグル)。
// 開発モード中は未所有でも乗車可能、OFFでは従来どおり不可。
// セーブの所有データ・所持金は開発モードで変化しない。
import assert from 'node:assert';
import fs from 'node:fs';
import { createInitialPlayerData } from '../src/core/player-data.js';
import { createGameState } from '../src/core/game-state.js';
import { memoryBackend } from '../src/core/save-manager.js';
import { VEHICLE_REGISTRY } from '../src/vehicles/vehicle-registry.js';
import {
  canUseVehicle, resolveDevUnlock, devGarageVehicles, isDevVehicleUid,
  DEV_UNLOCK_KEY,
} from '../src/vehicles/vehicle-access.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const main = read('../src/main.js');
const catalog = read('../src/catalog.js');
const garageUi = read('../src/garage/garage-ui.js');
const index = read('../index.html');

// 有効化判定: URLパラメータ優先、無ければ保存状態
assert.equal(resolveDevUnlock('?dev=1', null), true);
assert.equal(resolveDevUnlock('?dev=1', 'off'), true);
assert.equal(resolveDevUnlock('?dev=0', 'on'), false);
assert.equal(resolveDevUnlock('', 'on'), true);
assert.equal(resolveDevUnlock('', 'off'), false);
assert.equal(resolveDevUnlock('', null), false);
assert.equal(DEV_UNLOCK_KEY, 'kr-dev-unlock');

// ゲーティング: OFFは未所有不可、ONは全車種可 (将来追加分も含む)
{
  const p = createInitialPlayerData(); // GT-Rのみ所有
  assert.equal(canUseVehicle(p, 'gtr-ciasny').ok, true, 'owned ok');
  assert.equal(canUseVehicle(p, 'nsx').ok, false, 'unowned denied');
  assert.equal(canUseVehicle(p, 'nsx', { devUnlock: false }).ok, false);
  for (const v of VEHICLE_REGISTRY) {
    const r = canUseVehicle(p, v.modelId, { devUnlock: true });
    assert.equal(r.ok, true, `dev unlock ${v.modelId}`);
  }
  assert.equal(canUseVehicle(p, 'nsx', { devUnlock: true }).reason,
    'dev-unlock');
  // 未知の将来車種でも判定は許可 (表示側の選択肢に載れば使える)
  assert.equal(canUseVehicle(p, 'future-car', { devUnlock: true }).ok, true);
}

// ガレージ表示リスト: 所有 + 未所有疑似レコードで全車種、セーブ不変
{
  const p = createInitialPlayerData();
  const before = JSON.stringify(p);
  const list = devGarageVehicles(p);
  assert.equal(list.length, VEHICLE_REGISTRY.length, 'all vehicles listed');
  assert.equal(new Set(list.map((v) => v.modelId)).size,
    VEHICLE_REGISTRY.length, 'no duplicates');
  const dev = list.filter((v) => v.devUnlocked);
  assert.equal(dev.length, VEHICLE_REGISTRY.length - 1, 'unowned are dev');
  assert.ok(dev.every((v) => isDevVehicleUid(v.uid)));
  assert.ok(!list.find((v) => v.modelId === 'gtr-ciasny').devUnlocked,
    'owned stays owned');
  assert.equal(JSON.stringify(p), before, 'player data unchanged');
}

// セーブ往復: 開発判定を使っても所有・所持金は変わらない
{
  const backend = memoryBackend();
  const gs = await createGameState({ backend, autosave: false });
  assert.equal(gs.ownedCount, 1);
  assert.equal(gs.money, 1_000_000);
  // 開発モードで未所有車両の使用判定・ガレージ一覧を作っても不変
  assert.equal(canUseVehicle(gs.player, 'huracan',
    { devUnlock: true }).ok, true);
  devGarageVehicles(gs.player);
  assert.equal(gs.setCurrentVehicle('dev:huracan'), false,
    'dev uid cannot become current vehicle');
  await gs.saveNow();
  const gs2 = await createGameState({ backend, autosave: false });
  assert.equal(gs2.ownedCount, 1, 'ownership unchanged after save/load');
  assert.equal(gs2.money, 1_000_000, 'money unchanged');
  assert.equal(gs2.isOwned('huracan'), false);
  // 購入・売却の通常仕様は維持
  const buy = gs2.buyPricedVehicle('zx6r');
  assert.ok(buy.ok, 'buy still works');
  assert.equal(gs2.ownedCount, 2);
}

// 配線: URL/トグル/バッジ/カタログ/ガレージ表示
assert.ok(index.includes('main.js?v=devunlock1'), 'cache bust');
assert.ok(main.includes('resolveDevUnlock(location.search'), 'url param');
assert.ok(main.includes('開発用：全車解放'), 'settings toggle');
assert.ok(main.includes('開発：全車解放中'), 'hud badge');
assert.ok(main.includes('canUseVehicle(gameState?.player || null, modelId, { devUnlock })'),
  'gate uses devUnlock');
assert.ok(main.includes('if (!gameState || devUnlock) return;'),
  'ownership start correction skipped in dev');
assert.ok(main.includes('devGarageVehicles(gameState.player)'),
  'garage occupants dev list');
assert.ok(catalog.includes('乗車（開発解放）'), 'catalog ride label');
assert.ok(catalog.includes('未所有・開発解放'), 'catalog ownership label');
assert.ok(garageUi.includes('乗り換える（開発解放）'), 'garage ride label');
console.log('devunlock.test.mjs OK');
