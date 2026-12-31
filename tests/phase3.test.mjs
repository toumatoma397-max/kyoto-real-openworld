// phase3: 車両販売店・購入・売却・未所有ゲーティング・走行距離報酬
import assert from 'node:assert';
import fs from 'node:fs';
import { GAME_CONFIG } from '../src/config/game-config.js';
import { VEHICLE_REGISTRY } from '../src/vehicles/vehicle-registry.js';
import { createInitialPlayerData } from '../src/core/player-data.js';
import { createGameState } from '../src/core/game-state.js';
import { memoryBackend } from '../src/core/save-manager.js';
import {
  VEHICLE_PRICES, DEFAULT_VEHICLE_PRICE, priceOf, sellPriceOf, SELL_RATE,
} from '../src/economy/vehicle-prices.js';
import {
  canUseVehicle, accessDeniedMessage, firstOwnedModel,
} from '../src/vehicles/vehicle-access.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const main = read('../src/main.js');
const catalog = read('../src/catalog.js');
const index = read('../index.html');

// 価格表: レジストリ全車種に価格、初期100万円で買える入門枠、スーパーカーは高額
for (const v of VEHICLE_REGISTRY)
  assert.ok(VEHICLE_PRICES[v.modelId] > 0, `price ${v.modelId}`);
assert.ok(priceOf('meshy') <= 1_000_000, 'entry bike affordable');
assert.ok(priceOf('zx6r') <= 1_000_000, 'zx6r affordable');
assert.ok(priceOf('mustang') <= 1_000_000, 'entry old car affordable');
assert.ok(priceOf('huracan') >= 20_000_000, 'supercar tens of millions');
assert.ok(priceOf('countach') >= 50_000_000);
assert.ok(priceOf('mclarenp1') >= 100_000_000);
// 価格未設定の新規車両は既定価格で破綻しない
assert.equal(priceOf('unknown-future-car'), DEFAULT_VEHICLE_PRICE.CAR);
assert.equal(sellPriceOf('zx6r'), Math.floor(920_000 * SELL_RATE / 1000) * 1000);
assert.equal(SELL_RATE, 0.6);

// ゲーティング判定: 所有のみ使用可、未所有は理由+価格
{
  const p = createInitialPlayerData(); // GT-Rのみ所有
  assert.equal(canUseVehicle(p, 'gtr-ciasny').ok, true);
  const denied = canUseVehicle(p, 'nsx');
  assert.equal(denied.ok, false);
  assert.equal(denied.reason, 'not-owned');
  assert.equal(denied.price, priceOf('nsx'));
  assert.ok(accessDeniedMessage('nsx').includes('未所有'));
  assert.ok(accessDeniedMessage('nsx').includes('推定'));
  assert.equal(canUseVehicle(null, 'nsx').ok, true, 'loading tolerated');
  assert.equal(firstOwnedModel(p, 'CAR'), 'gtr-ciasny');
  assert.equal(firstOwnedModel(p, 'MOTORCYCLE'), null);
}

// 購入: 初期100万円で入門バイク購入→所有登録・残高・二重購入防止
{
  const backend = memoryBackend();
  const gs = await createGameState({ backend, autosave: false });
  assert.equal(gs.money, 1_000_000);
  const r = gs.buyPricedVehicle('zx6r');
  assert.ok(r.ok, 'buy zx6r');
  assert.equal(gs.money, 1_000_000 - priceOf('zx6r'));
  assert.ok(gs.isOwned('zx6r'));
  assert.equal(gs.ownedCount, 2);
  // ガレージ保管されている
  assert.ok(gs.player.garages[0].vehicleUids.includes(r.vehicle.uid));
  // 二重購入は拒否され残高不変
  const again = gs.buyPricedVehicle('zx6r');
  assert.equal(again.ok, false);
  assert.equal(again.reason, 'already-owned');
  assert.equal(gs.money, 1_000_000 - priceOf('zx6r'));
  // 残高不足は拒否され残高・所有不変
  const poor = gs.buyPricedVehicle('huracan');
  assert.equal(poor.ok, false);
  assert.equal(poor.reason, 'insufficient-funds');
  assert.ok(!gs.isOwned('huracan'));
  assert.equal(gs.money, 1_000_000 - priceOf('zx6r'));
  // 取引履歴に購入が残る
  assert.ok(gs.player.transactions.some((t) => t.reason === 'buy:zx6r'));
  await gs.saveNow();
  const gs2 = await createGameState({ backend, autosave: false });
  assert.ok(gs2.isOwned('zx6r'), 'ownership saved');
  gs.dispose(); gs2.dispose();
}

// 売却: 60%入金・最後の1台不可・現在車両売却で現在車両が移る
{
  const gs = await createGameState({ backend: memoryBackend(), autosave: false });
  // 最後の1台 (初期GT-R) は売却不可
  const last = gs.sellVehicle('gtr-ciasny');
  assert.equal(last.ok, false);
  assert.equal(last.reason, 'last-vehicle');
  assert.ok(gs.isOwned('gtr-ciasny'));
  // 未所有は売却不可
  assert.equal(gs.sellVehicle('nsx').reason, 'not-owned');
  // 購入してから売却
  assert.ok(gs.buyPricedVehicle('meshy').ok);
  const before = gs.money;
  const sold = gs.sellVehicle('meshy');
  assert.ok(sold.ok);
  assert.equal(sold.price, sellPriceOf('meshy'));
  assert.equal(gs.money, before + sellPriceOf('meshy'));
  assert.ok(!gs.isOwned('meshy'));
  assert.equal(gs.ownedCount, 1);
  // 現在車両を売却したら残りへ移る
  assert.ok(gs.buyPricedVehicle('meshy').ok);
  const zx = gs.ownedVehicles().find((v) => v.modelId === 'meshy');
  gs.setCurrentVehicle(zx.uid);
  assert.ok(gs.sellVehicle('meshy').ok);
  assert.equal(gs.currentVehicle.modelId, 'gtr-ciasny');
  gs.dispose();
}

// 走行距離報酬: 1kmごとに支払い、二重取得なし、セーブ跨ぎでも継続
{
  const backend = memoryBackend();
  const gs = await createGameState({ backend, autosave: false });
  const start = gs.money;
  gs.recordDriving({ distanceM: 2500, speedKmh: 60, dtSec: 60 });
  assert.equal(gs.money, start + 2 * GAME_CONFIG.driveRewardPerKm);
  assert.equal(gs.player.driveRewardKm, 2);
  // 同じ距離を再記録しても増えない (累計km基準+取引ID冪等)
  gs.recordDriving({ distanceM: 100, speedKmh: 60, dtSec: 10 });
  assert.equal(gs.money, start + 2 * GAME_CONFIG.driveRewardPerKm);
  assert.ok(gs.player.transactions.some(
    (t) => t.id === 'drive-reward:1-2'));
  await gs.saveNow();
  const gs2 = await createGameState({ backend, autosave: false });
  assert.equal(gs2.player.driveRewardKm, 2, 'claimed km saved');
  gs2.recordDriving({ distanceM: 1000, speedKmh: 60, dtSec: 60 });
  assert.equal(gs2.money, start + 3 * GAME_CONFIG.driveRewardPerKm);
  gs.dispose(); gs2.dispose();
}

// main統合: ゲーティング入口・ショップ接続・開始時是正
for (const needle of ['gateVehicle(carId)', 'gateVehicle(bikeId)',
  'gateVehicle(bay.id)', 'applyOwnershipStart', 'buyPricedVehicle',
  'sellVehicle', 'accessDeniedMessage', '車両カタログ・販売店を開く'])
  assert.ok(main.includes(needle), `main ${needle}`);
for (const needle of ['本当に購入する？', '本当に売却する？', '残高不足',
  '最後の1台は売却できません', '購入しました。そのまま乗車できます',
  'カタログ内ショップ'])
  assert.ok(catalog.includes(needle), `catalog ${needle}`);
assert.ok(index.includes('main.js?v=openworldlife1'), 'cache bust phase3');
console.log('phase3.test.mjs OK');
