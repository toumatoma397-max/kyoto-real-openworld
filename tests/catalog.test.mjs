// catalog1: ChatGPT「車両選択方法」計画の3Dガレージ＋カタログ方式
import assert from 'node:assert';
import fs from 'node:fs';
import { formatSpecs, nextIndex, disposePreviewEntity, isSharedPrimitive } from '../src/catalog.js';
import { classifyAlpha } from '../src/vehicles.js';
import { CAR_OPTIONS, BIKE_OPTIONS } from '../src/vehicles.js';
import { VEHICLE_SPECS, BIKE_SPECS } from '../src/vehicle-specs.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const main = read('../src/main.js');
const catalog = read('../src/catalog.js');
const index = read('../index.html');

// 現行ラインナップを落とさない (バイク5・車38、全車種にスペック。
// vehadd1: vehicle-data.js再生成までは旧台数で落ちる)
assert.equal(BIKE_OPTIONS.length, 5);
assert.equal(CAR_OPTIONS.length, 38);
for (const o of CAR_OPTIONS) assert.ok(VEHICLE_SPECS[o.id], `car spec ${o.id}`);
for (const o of BIKE_OPTIONS) assert.ok(BIKE_SPECS[o.id], `bike spec ${o.id}`);

// スペック表示は実データから (駆動・出力・車重・0-100・最高速)
const gtr = Object.fromEntries(formatSpecs('car', VEHICLE_SPECS['gtr-ciasny']));
assert.equal(gtr['駆動方式'], 'AWD');
assert.ok(gtr['出力'].includes('530'));
assert.ok(gtr['車重'].includes('1740'));
assert.ok(gtr['最高速'].includes('315'));
const rx7 = Object.fromEntries(formatSpecs('car', VEHICLE_SPECS.rx7));
assert.equal(rx7['駆動方式'], 'FR');
const zx = Object.fromEntries(formatSpecs('bike', BIKE_SPECS.zx6r));
assert.ok(zx['出力'].includes('124'));
const ff = Object.fromEntries(formatSpecs('car', VEHICLE_SPECS.integradb8));
assert.equal(ff['駆動方式'], 'FF');
const r1 = Object.fromEntries(formatSpecs('bike', BIKE_SPECS.yzfr1));
assert.ok(r1['出力'].includes('200'));

// スワイプ切替は端で循環
assert.equal(nextIndex(0, -1, 38), 37);
assert.equal(nextIndex(37, 1, 38), 0);
assert.equal(nextIndex(1, 1, 5), 2);
assert.equal(nextIndex(4, 1, 5), 0);

// カタログ構成: カテゴリー/スワイプ/360度/スペック/乗車/お気に入り保存
for (const needle of ['data-cat="car"', 'data-cat="bike"', '左右スワイプで車両切替',
  'ドラッグで360度回転', 'data-act="ride"', '乗車', 'お気に入り',
  'kr-vehicle-favorites', 'createPreview(kind, current().id, previewHolder)'])
  assert.ok(catalog.includes(needle), `catalog ${needle}`);
// プレビューは選択中1台だけ (切替時に前を破棄予約)
assert.ok(catalog.includes('clearPreview()') && catalog.includes('pendingDispose'), 'preview dispose');
// main統合: 設定から開く、乗車は既存switch+呼び出し、最後の車両保存は既存キー
assert.ok(main.includes('vehicleCatalog.open()'), 'catalog opens from settings');
assert.ok(main.includes('車両カタログ・販売店を開く'), 'catalog button');
assert.ok(main.includes("switchCar(id, { summon: true })"), 'ride car');
assert.ok(main.includes("switchBike(id, { summon: true })"), 'ride bike');
assert.ok(main.includes("localStorage.setItem('kr-car-model', id)"), 'last car saved');
assert.ok(main.includes("localStorage.setItem('kr-bike-model', id)"), 'last bike saved');
// 駐車場・呼び出し・クレジットは残す
assert.ok(main.includes('駐車場へ行く（車両を引き出す）'), 'garage retained');
assert.ok(main.includes('選択中の車を呼び出す') && main.includes('選択中のバイクを呼び出す'), 'summon retained');
assert.ok(main.includes('クレジット（出典一覧）'), 'credits retained');
assert.ok(index.includes('main.js?v=openworldlife1'), 'cache bust');
// garagefix1: 共有プリミティブメッシュ (接地影plane等) は破棄しない
{
  const destroyed = [];
  const mesh = (name) => ({ name, destroy: () => destroyed.push(name) });
  const mat = (name) => ({ name, diffuseMap: { destroy: () => destroyed.push(name + 'Tex') },
    destroy: () => destroyed.push(name) });
  const ent = (type, m, mt, children = []) => ({
    children, render: { type, meshInstances: [{ mesh: m, material: mt }] },
    destroy: () => destroyed.push('root'),
  });
  const shadow = ent('plane', mesh('sharedPlane'), mat('shadowMat'));
  const body = ent('asset', mesh('bodyMesh'), mat('bodyMat'));
  const holder = { children: [shadow, body], render: null, destroy: () => destroyed.push('holder') };
  assert.ok(isSharedPrimitive(shadow) && !isSharedPrimitive(body), 'primitive detection');
  disposePreviewEntity(holder);
  assert.ok(!destroyed.includes('sharedPlane'), 'shared plane mesh kept');
  assert.ok(destroyed.includes('bodyMesh'), 'own mesh destroyed');
  assert.ok(destroyed.includes('shadowMat') && destroyed.includes('bodyMat'), 'own materials destroyed');
  assert.ok(main.includes('PRIMITIVE_RENDER_TYPES'), 'main destroyMeshEntity guard');
  for (const f of ['../src/vehicles.js', '../src/gtr.js', '../src/bike.js'])
    assert.ok(read(f).includes('破棄済みプレビューへ部品を足さない'), `${f} async guard`);
}
// garagefix1: Huracán等のBLEND+色alpha=1は切り抜き (透け防止)、ガラスは半透明
assert.equal(classifyAlpha({ alpha: 'BLEND', color: [1, 1, 1, 1] }), 'cutout');
assert.equal(classifyAlpha({ alpha: 'BLEND', color: [0, 0, 0, 0.5] }), 'blend');
assert.equal(classifyAlpha({ alpha: 'MASK', color: [1, 1, 1, 1] }), 'cutout');
assert.equal(classifyAlpha({ alpha: 'OPAQUE', color: [1, 1, 1, 1] }), 'opaque');
console.log('catalog ok');
