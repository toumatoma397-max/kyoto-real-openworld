// vehicles1/vehadd1: 追加車両40台 (バイク4台+車36台) のアセット・車輪切り分け・
// 選択UI・出典・選択時のみ読み込みの確認 (yzfr1m/silvias15のみ減面)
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

// 選択肢: 車38種 (GT-R2種+追加36種)・バイク5種、既定は現行のまま
assert.equal(CAR_OPTIONS.length, 38);
assert.equal(BIKE_OPTIONS.length, 5);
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
  bmwm3e30: 117261, chiron: 97485, supramk4: 28056, corvettec7: 165902,
  challenger: 114010, charger1969: 138071, superbird: 55663, ae86: 29608,
  senna: 224241, impreza2006: 18697, evo9: 44432, silvias15: 243054,
  nissan350z: 27476, integradb8: 24766, gr86: 80728, bmwm3e36: 23450,
  bmwm3g80: 6618, bmwm5e39: 208294, huayra: 12342, zondarev: 97610,
  ferrari288: 101451, aventador: 183305, aventadorsvj: 508324,
  mclaren720s: 383544, urus: 364971,
  yzfr1: 99351, panigalev4: 372664, yzfr1m: 318723,
};
assert.equal(VEHICLE_DATA.length, 40);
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
    assert(v.dims[2] > 4 && v.dims[2] < 5.7, `${v.id} length ${v.dims[2]}`);
    // 前輪は-Z側・後輪は+Z側、車軸高さ=半径
    assert(v.axles.wheelFL.c[2] < 0 && v.axles.wheelRL.c[2] > 0, `${v.id} axle z`);
    assert(Math.abs(v.axles.wheelFL.c[1] - v.axles.wheelFL.r) < 0.01, `${v.id} axle y`);
  } else {
    for (const b of ['body', 'wheelF', 'wheelR'])
      assert(buckets.has(b), `${v.id} bucket ${b}`);
    if (v.id === 'zx6r') assert(buckets.has('steer'), 'zx6r steer bucket');
    assert(v.dims[2] > 1.9 && v.dims[2] < 2.2, `${v.id} length ${v.dims[2]}`);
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
assert(VEHICLE_CREDITS.length >= 42);
assert(VEHICLE_CREDITS.every((c) => c.includes('CC BY 4.0')));

// main統合: 設定画面リスト・保存・選択時のみ読み込み (キャッシュ経由)
assert(main.includes('車両選択'), 'settings vehicle list');
assert(main.includes('kr-car-model') && main.includes('kr-bike-model'), 'selection stored');
assert(main.includes('carModels.get(id)'), 'lazy car load');
assert(main.includes('isKmbBike(id) && !kmbBikeModels.has(id)'),
  'lazy kmb bike load (vehicles43 generalized)');
assert(main.includes('VEHICLE_CREDITS'), 'credits in settings');
assert(index.includes('main.js?v=openworldlife1'), 'cache bust');
assert(index.includes('3Dモデル各作者（CC BY 4.0）'), 'credit line (garage1 shortened, CC BY kept)');
console.log('vehicles ok');
