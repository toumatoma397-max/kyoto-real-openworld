// phase4: 車両カスタマイズ (色・ホイール・車高・チューン・マフラー・
// ライト色・エアロ・アンダーグロー、費用・純正復元・素材分類・物理上乗せ)
import assert from 'node:assert';
import fs from 'node:fs';
import { createGameState } from '../src/core/game-state.js';
import { memoryBackend } from '../src/core/save-manager.js';
import { createInitialPlayerData } from '../src/core/player-data.js';
import { migratePlayerData } from '../src/core/data-migration.js';
import {
  CUSTOM_FIELDS, fieldsForKind, stockCustom, normalizeCustom,
  isStockCustom, planCustomChange, planCustomReset, customSummary,
  tuneCarParams, tuneBikeParams, exhaustAudioScale, TUNE_TOP_CAP,
  RESET_CUSTOM_PRICE, rideHeightOffsetM, wheelScaleFor,
} from '../src/custom/custom-catalog.js';
import { classifyMaterials } from '../src/custom/custom-apply.js';
import { deriveCarParams, deriveBikeParams } from '../src/vehicle-specs.js';
import { CAR } from '../src/car-physics.js';
import { PHYS } from '../src/physics.js';
import { audioParams } from '../src/speedfx.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const main = read('../src/main.js');
const catalog = read('../src/catalog.js');
const garageUi = read('../src/garage/garage-ui.js');
const index = read('../index.html');

// 項目定義: 車/バイク対象の分離、純正値が選択肢に含まれる
assert.ok(fieldsForKind('car').length > fieldsForKind('bike').length);
assert.ok(!fieldsForKind('bike').some((f) => f.id === 'aero'));
assert.ok(fieldsForKind('bike').some((f) => f.id === 'bodyColor'));
for (const f of CUSTOM_FIELDS)
  assert.ok(f.values.some((o) => o.value === f.stock), `stock ${f.id}`);
assert.ok(isStockCustom(stockCustom()));
assert.equal(customSummary(stockCustom()), '純正');

// 正規化: 不正値は純正へ、旧セーブの空customも純正になる
assert.equal(normalizeCustom({ bodyColor: 'nope', engineTune: 9 }).bodyColor, null);
assert.equal(normalizeCustom({ engineTune: 9 }).engineTune, 0);
assert.equal(normalizeCustom({}).finish, 'gloss');
assert.equal(normalizeCustom(null).exhaust, 0);
{
  const p = createInitialPlayerData();
  p.vehicles[0].custom = { bodyColor: 'crimson', engineTune: 2, bogus: 1 };
  const migrated = migratePlayerData(JSON.parse(JSON.stringify(p)));
  assert.equal(migrated.vehicles[0].custom.bodyColor, 'crimson');
  assert.equal(migrated.vehicles[0].custom.engineTune, 2);
  assert.equal(migrated.vehicles[0].custom.bogus, undefined);
}

// 費用計画: 変更分だけ課金、純正へ戻すのも工賃、対象外は拒否
{
  const plan = planCustomChange(stockCustom(), { bodyColor: 'crimson' }, 'car');
  assert.ok(plan.ok && plan.cost === 180000);
  const bikePlan = planCustomChange(stockCustom(), { bodyColor: 'crimson' }, 'bike');
  assert.ok(bikePlan.ok && bikePlan.cost === 60000, 'bike cheaper');
  const noChange = planCustomChange(plan.custom, { bodyColor: 'crimson' }, 'car');
  assert.equal(noChange.cost, 0);
  const back = planCustomChange(plan.custom, { bodyColor: null }, 'car');
  assert.ok(back.ok && back.cost === 30000, 'restore labor fee');
  assert.equal(planCustomChange(stockCustom(), { aero: 2 }, 'bike').ok, false);
  assert.equal(planCustomChange(stockCustom(), { bodyColor: 'x' }, 'car').ok, false);
  const reset = planCustomReset(plan.custom, 'car');
  assert.equal(reset.cost, RESET_CUSTOM_PRICE.car);
  assert.ok(isStockCustom(reset.custom));
  assert.equal(planCustomReset(stockCustom(), 'car').cost, 0);
  assert.equal(rideHeightOffsetM({ rideHeight: -2 }), -0.06);
  assert.ok(Math.abs(wheelScaleFor({ wheelSize: 2 }) - 1.12) < 1e-9);
}

// ゲーム状態: 支払い・残高不足拒否・取引履歴・セーブ往復・純正復元
{
  const backend = memoryBackend();
  const gs = await createGameState({ backend, autosave: false });
  const uid = gs.player.currentVehicleUid;
  const r = gs.applyCustom(uid, { bodyColor: 'estoril' });
  assert.ok(r.ok && r.cost === 180000);
  assert.equal(gs.money, 1_000_000 - 180000);
  assert.equal(gs.customOf(uid).bodyColor, 'estoril');
  assert.equal(gs.player.vehicles[0].color, 'estoril');
  assert.ok(gs.player.transactions.some((t) => t.reason.startsWith('custom:')));
  // 残高不足は拒否され、カスタムも残高も変わらない
  const poor = gs.applyCustom(uid, { engineTune: 3 });
  assert.equal(poor.ok, false);
  assert.equal(poor.reason, 'insufficient-funds');
  assert.equal(gs.customOf(uid).engineTune, 0);
  assert.equal(gs.money, 820000);
  // 未所有・存在しない個体は拒否
  assert.equal(gs.applyCustom('nope', { bodyColor: 'crimson' }).reason, 'not-owned');
  // セーブ往復でカスタムが残る
  await gs.saveNow();
  const gs2 = await createGameState({ backend, autosave: false });
  assert.equal(gs2.customOf(uid).bodyColor, 'estoril');
  // 純正復元は有料
  const reset = gs2.resetCustom(uid);
  assert.ok(reset.ok && reset.cost === RESET_CUSTOM_PRICE.car);
  assert.ok(isStockCustom(gs2.customOf(uid)));
  assert.equal(gs2.resetCustom(uid).reason, 'no-change');
}

// 性能チューン: 素性維持のまま倍率上乗せ、最高速上限あり
{
  const base = { ...CAR, ...deriveCarParams('nsx') };
  const tuned = tuneCarParams(base, { engineTune: 3, tire: 2, brake: 2, suspension: 2 });
  assert.ok(tuned.engineAccel > base.engineAccel);
  assert.ok(tuned.topSpeed <= TUNE_TOP_CAP.car);
  assert.ok(tuned.latAccelMax > base.latAccelMax);
  assert.ok(tuned.brakeDecel > base.brakeDecel);
  assert.ok(tuned.suspRollGain < base.suspRollGain, 'stiffer');
  assert.equal(base.engineAccel, deriveCarParams('nsx').engineAccel, 'base untouched');
  const stock = tuneCarParams(base, stockCustom());
  assert.deepEqual(stock, base, 'stock tune = base params');
  // GT-R (deriveが部分パラメータ) でもCAR既定を埋めれば効く
  const gtrBase = { ...CAR, ...deriveCarParams('gtr-ciasny') };
  assert.ok(tuneCarParams(gtrBase, { engineTune: 1 }).engineAccel > CAR.engineAccel);
  assert.ok(tuneCarParams(gtrBase, { engineTune: 3 }).topSpeed <= TUNE_TOP_CAP.car);

  const bikeBase = { ...PHYS, topSpeedMs: 44, powerFadeTopMs: 50, ...deriveBikeParams('zx6r') };
  const bikeTuned = tuneBikeParams(bikeBase, { engineTune: 3, tire: 2, brake: 2, suspension: 2 });
  assert.ok(bikeTuned.engineForce > bikeBase.engineForce);
  assert.ok(bikeTuned.topSpeedMs <= TUNE_TOP_CAP.bike);
  assert.ok(bikeTuned.muRoad > bikeBase.muRoad);
  assert.ok(bikeTuned.brakeForce > bikeBase.brakeForce);
  assert.ok(bikeTuned.suspK > bikeBase.suspK);
  assert.deepEqual(tuneBikeParams(bikeBase, stockCustom()), bikeBase);
}

// マフラー音: 純正は従来と完全一致、交換で高音・音量が増える
{
  assert.deepEqual(exhaustAudioScale(0), { level: 0, hz: 1, filterHz: 1, engGain: 1 });
  const stock = audioParams(100, true);
  const racing = audioParams(100, true, exhaustAudioScale(2));
  assert.ok(racing.filterHz > stock.filterHz);
  assert.ok(racing.engGain > stock.engGain);
  assert.ok(racing.hz > stock.hz);
  assert.equal(racing.windGain, stock.windGain, 'wind unchanged');
}

// 素材分類: 塗装/リム/タイヤ/ガラス/ランプ/影、Huracán cutoutは塗装候補
{
  const desc = (o) => ({
    diffuse: [0.5, 0.5, 0.5], metalness: 0.2, gloss: 0.6, opacity: 1,
    blend: false, alphaTest: 0, emissive: [0, 0, 0], hasMap: false,
    triShare: 0.01, wheelOnly: false, nameHint: '', ...o,
  });
  const classes = classifyMaterials([
    desc({ diffuse: [0.9, 0.4, 0.02], triShare: 0.45 }), // ボディ塗装 (最大)
    desc({ diffuse: [0.88, 0.42, 0.03], triShare: 0.05 }), // 同色パネル
    desc({ diffuse: [0.05, 0.06, 0.08], opacity: 0.4, blend: true, triShare: 0.08 }), // ガラス
    desc({ diffuse: [0.07, 0.07, 0.07], metalness: 0, gloss: 0.2, wheelOnly: true, triShare: 0.1 }), // タイヤ
    desc({ diffuse: [0.55, 0.57, 0.6], metalness: 0.85, wheelOnly: true, triShare: 0.06 }), // リム
    desc({ diffuse: [0.9, 0.9, 0.9], emissive: [1, 1, 1], triShare: 0.01 }), // ランプ
    desc({ diffuse: [0, 0, 0], opacity: 0.32, blend: true, nameHint: 'car-contact-shadow' }), // 影
    desc({ diffuse: [0.7, 0.72, 0.75], metalness: 0.92, triShare: 0.03 }), // クローム
  ]);
  assert.equal(classes.get(0), 'paint');
  assert.equal(classes.get(1), 'paint');
  assert.equal(classes.get(2), 'glass');
  assert.equal(classes.get(3), 'tire');
  assert.equal(classes.get(4), 'rim');
  assert.equal(classes.get(5), 'lamp');
  assert.equal(classes.get(6), 'shadow');
  assert.equal(classes.get(7), 'trim', 'chrome not paint');
  // Huracán: BLEND+alphaTest (cutout) のボディは不透明として塗装になる
  const huracan = classifyMaterials([
    desc({ diffuse: [0.85, 0.45, 0.05], blend: true, alphaTest: 0.5, triShare: 0.6 }),
    desc({ diffuse: [0.05, 0.06, 0.08], opacity: 0.35, blend: true, triShare: 0.1 }),
  ]);
  assert.equal(huracan.get(0), 'paint');
  assert.equal(huracan.get(1), 'glass');
}

// main/catalog/garage統合と版数
assert.ok(index.includes('main.js?v=openworldlife1'), 'cache bust phase4');
assert.ok(main.includes("from './custom/custom-ui.js?v=phase4'"));
assert.ok(main.includes('watchCustom'), 'visual apply wired');
assert.ok(main.includes('tuneCarParams') && main.includes('tuneBikeParams'));
assert.ok(main.includes('setExhaust'), 'exhaust audio wired');
assert.ok(catalog.includes('data-act="custom"'), 'catalog custom button');
assert.ok(catalog.includes('owned === true && onCustom'), 'owned only');
assert.ok(garageUi.includes('onCustom'), 'garage custom button');
// 物理の素性ファイルは未変更 (carphys2のまま)
assert.ok(main.includes("from './car.js?v=vehadd1'") || main.includes("from './car.js?v=carphys2'"));

console.log('phase4.test.mjs OK');
