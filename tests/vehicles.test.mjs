// vehicles1: 追加車両12台 (ZX-6R+車11台) の原寸アセット・車輪切り分け・
// 選択UI・出典・選択時のみ読み込みの確認
import {
  VEHICLE_DATA, CAR_OPTIONS, BIKE_OPTIONS, VEHICLE_CREDITS,
  resolveCarId, resolveBikeId, carLabel, parseKMB4,
} from '../src/vehicles.js';
import assert from 'node:assert';
import fs from 'node:fs';
import zlib from 'node:zlib';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const main = read('../src/main.js');
const index = read('../index.html');

// 選択肢: 車13種 (GT-R2種+追加11種)・バイク2種、既定は現行のまま
assert.equal(CAR_OPTIONS.length, 13);
assert.equal(BIKE_OPTIONS.length, 2);
assert.equal(resolveCarId(new URLSearchParams(''), null), 'gtr-ciasny');
assert.equal(resolveCarId(new URLSearchParams('car=nsx'), null), 'nsx');
assert.equal(resolveCarId(new URLSearchParams('car=unknown'), 'r34'), 'gtr-ciasny');
assert.equal(resolveCarId(null, 'huracan'), 'huracan');
assert.equal(resolveBikeId(new URLSearchParams('bikemodel=zx6r'), null), 'zx6r');
assert.equal(resolveBikeId(new URLSearchParams(''), null), 'meshy');
assert.equal(carLabel('gtr-ciasny'), 'GT-R R35');

// 全車両アセット: 減面なし面数・車輪バケット・寸法・車軸
const expectTris = {
  zx6r: 335509, nsx: 100362, rx7: 37112, r34: 62468, gallardo: 88920,
  countach: 48643, huracan: 356784, porsche911: 241386, ferrari348: 6574,
  mclarenp1: 150954, mustang: 236705, audir8: 455252,
};
assert.equal(VEHICLE_DATA.length, 12);
for (const v of VEHICLE_DATA) {
  assert.equal(v.tris, expectTris[v.id], `${v.id} tris`);
  const b64 = Array.from({ length: v.binParts },
    (_, i) => read(`../assets/veh-${v.id}.bin.gz.b64.part0${i}`)).join('');
  const buf = zlib.gunzipSync(Buffer.from(b64.replace(/\s/g, ''), 'base64'));
  const { header, parts } = parseKMB4(
    buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  assert.equal(parts.reduce((s, p) => s + p.indices.length / 3, 0), v.tris, `${v.id} packed tris`);
  const buckets = new Set(parts.map((p) => p.bucket));
  if (v.kind === 'car') {
    for (const b of ['body', 'wheelFL', 'wheelFR', 'wheelRL', 'wheelRR'])
      assert(buckets.has(b), `${v.id} bucket ${b}`);
    assert(v.dims[2] > 4 && v.dims[2] < 4.8, `${v.id} length ${v.dims[2]}`);
    // 前輪は-Z側・後輪は+Z側、車軸高さ=半径
    assert(v.axles.wheelFL.c[2] < 0 && v.axles.wheelRL.c[2] > 0, `${v.id} axle z`);
    assert(Math.abs(v.axles.wheelFL.c[1] - v.axles.wheelFL.r) < 0.01, `${v.id} axle y`);
  } else {
    for (const b of ['body', 'steer', 'wheelF', 'wheelR'])
      assert(buckets.has(b), `${v.id} bucket ${b}`);
    assert(Math.abs(v.dims[2] - 2.025) < 0.01, 'zx6r length');
  }
  for (const p of parts) {
    assert(p.positions.every(Number.isFinite), `${v.id} finite`);
    let mx = 0; for (const i of p.indices) if (i > mx) mx = i;
    assert(mx < p.positions.length / 3, `${v.id} indices in range`);
  }
  // テクスチャファイル実在
  for (const t of v.tex) assert(fs.existsSync(new URL(`../assets/${t}`, import.meta.url)), t);
  // 出典 (GLB内メタデータ由来)
  assert(v.author && v.title && v.source.includes('sketchfab.com'), `${v.id} credit`);
}
assert(VEHICLE_CREDITS.length >= 14);
assert(VEHICLE_CREDITS.every((c) => c.includes('CC BY 4.0')));

// main統合: 設定画面リスト・保存・選択時のみ読み込み (キャッシュ経由)
assert(main.includes('車両選択'), 'settings vehicle list');
assert(main.includes('kr-car-model') && main.includes('kr-bike-model'), 'selection stored');
assert(main.includes('carModels.get(id)'), 'lazy car load');
assert(main.includes("if (id === 'zx6r' && !zx6rBike)"), 'lazy bike load');
assert(main.includes('VEHICLE_CREDITS'), 'credits in settings');
assert(index.includes('main.js?v=garagefix1'), 'cache bust');
assert(index.includes('3Dモデル各作者（CC BY 4.0）'), 'credit line (garage1 shortened, CC BY kept)');
console.log('vehicles ok');
