// GT-R R35 M3: 補正アセット (12部品KMB3) と配置定数、モデル差し替え設計の確認
import { parseMeshyBike } from '../src/bike.js';
import { GTR_PARK, GTR_AXLES, GTR_PART_COUNT, GTR_MODELS, GTR_LIGHTS, gtrVariant, gtrModel } from '../src/gtr.js';
import { HEADLIGHT_BEAM } from '../src/timeweather.js';
import assert from 'node:assert';
import fs from 'node:fs';
import zlib from 'node:zlib';

const load = (variant) => {
  const files = variant === 'full'
    ? [0, 1].map((i) => `gtr-r35-full.bin.gz.b64.part0${i}`)
    : [`gtr-r35-${variant}.bin.gz.b64`];
  const b64 = files.map((f) => fs.readFileSync(new URL(`../assets/${f}`, import.meta.url), 'utf8')).join('');
  const buf = zlib.gunzipSync(Buffer.from(b64.replace(/\s/g, ''), 'base64'));
  return parseMeshyBike(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
};
// 部品順: body, trim, steer_FL, steer_FR, tire/rim x4輪
const expectTotal = { light: 29998, mid: 99998, full: 142446 };
for (const [variant, total] of Object.entries(expectTotal)) {
  const parts = load(variant);
  assert.equal(parts.length, GTR_PART_COUNT, `${variant} 12 parts`);
  assert.equal(parts.reduce((s, p) => s + p.indices.length / 3, 0), total, `${variant} total tris`);
  for (const p of parts) {
    assert(p.positions.every(Number.isFinite), `${variant} finite positions`);
    let mx = 0; for (const i of p.indices) if (i > mx) mx = i;
    assert(mx < p.positions.length / 3, `${variant} indices in range`);
  }
}
// 車体寸法 (light): 全長4.67m・全幅約1.85m・全高約1.37m、前が-Z、接地面y=0
const parts = load('light');
const bounds = (list) => {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of list) for (let i = 0; i < p.positions.length; i++) {
    const a = i % 3;
    lo[a] = Math.min(lo[a], p.positions[i]); hi[a] = Math.max(hi[a], p.positions[i]);
  }
  return { lo, hi };
};
const body = bounds([parts[0], parts[1]]);
assert(Math.abs((body.hi[2] - body.lo[2]) - 4.67) < 0.05, `length ${body.hi[2] - body.lo[2]}`);
assert(Math.abs(body.hi[1] - 1.37) < 0.05, `height ${body.hi[1]}`);
assert(Math.abs(body.lo[1]) < 0.05, `ground y ${body.lo[1]}`);
// 車輪: 前輪外端がフェンダー内、後輪もほぼ面一 (補正前は前+11cmはみ出し/後引っ込み)
// 部品ローカルxは車軸エンティティ原点基準。外端 = |車軸x| + 外向き最大張り出し
const wheelOuter = (tire, rim, side) => {
  const b = bounds([parts[tire], parts[rim]]);
  return GTR_AXLES.front.x + (side < 0 ? -b.lo[0] : b.hi[0]);
};
const frontOuter = Math.max(wheelOuter(4, 5, -1), wheelOuter(6, 7, 1));
const rearOuter = Math.max(wheelOuter(8, 9, -1), wheelOuter(10, 11, 1));
assert(frontOuter > 0.90 && frontOuter < 0.99, `front outer ${frontOuter}`);
assert(rearOuter > 0.90 && rearOuter < 0.99, `rear outer ${rearOuter}`);
// 配置: 駅ロータリー東側、バイク開始地点 (0,8) の北東で視界内
assert(GTR_PARK.x > 0 && GTR_PARK.z < 8, 'parked north-east of bike start');
// URLパラメータ: 既定light、mid/full/off切替、モデルは meshy/ciasny
const q = (s) => new URLSearchParams(s);
assert.equal(gtrVariant(q('')), 'light');
assert.equal(gtrVariant(q('gtr=mid')), 'mid');
assert.equal(gtrVariant(q('gtr=full')), 'full');
assert.equal(gtrVariant(q('gtr=off')), 'off');
assert.equal(gtrVariant(q('gtr=ciasny')), 'light');
assert.equal(gtrModel(q('')), 'ciasny');
assert.equal(gtrModel(q('gtr=meshy')), 'meshy');
assert.equal(gtrModel(q('gtrmodel=meshy&gtr=full')), 'meshy');
assert.equal(gtrModel(q('gtr=ciasny')), 'ciasny');
assert.equal(gtrModel(q('gtrmodel=ciasny&gtr=mid')), 'ciasny');
// 第二候補Ciasny (ciasny1): 透摩が入手し統合済み。減面なし原寸566,475面・黒ボディ
assert.equal(GTR_MODELS.ciasny.available, true);
assert.equal(GTR_MODELS.meshy.available, true);
{
  const b64 = [0, 1, 2, 3].map((i) =>
    fs.readFileSync(new URL(`../assets/gtr-ciasny-full.bin.gz.b64.part0${i}`, import.meta.url), 'utf8')).join('');
  const buf = zlib.gunzipSync(Buffer.from(b64.replace(/\s/g, ''), 'base64'));
  const cp = parseMeshyBike(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  assert.equal(cp.length, GTR_PART_COUNT, 'ciasny 12 parts');
  assert.equal(cp.reduce((s, p) => s + p.indices.length / 3, 0), 566475, 'ciasny full tris (no decimation)');
  for (const p of cp) assert(p.positions.every(Number.isFinite), 'ciasny finite');
  const cb = bounds([cp[0], cp[1]]);
  assert(cb.lo[2] < -2.3 && cb.hi[2] > 2.4, `ciasny length ${cb.hi[2] - cb.lo[2]}`);
  assert(Math.abs(cb.hi[1] - 1.415) < 0.02, `ciasny height ${cb.hi[1]}`);
  // 車輪が4輪とも切り分けられ、タイヤ下端が接地面付近
  for (const t of [4, 6, 8, 10]) {
    const wb = bounds([cp[t]]);
    assert(wb.hi[2] - wb.lo[2] > 0.7, 'tire diameter');
    assert(Math.abs((GTR_MODELS.ciasny.axles.front.y + wb.lo[1])) < 0.02, 'tire ground');
  }
  console.log('ciasny gtr ok');
}
console.log('gtr.test.mjs OK');

// ライト(lampface1): スポット位置は実測した元ヘッドライト面（重心z-1.88・y0.61）
// に合わせ、発光は追加レンズでなく元ライト面の抽出（tests/lampface.test.mjs）
assert(Math.abs(GTR_LIGHTS.head.z + 1.88) < 0.15, `headlight z ${GTR_LIGHTS.head.z} vs measured face`);
assert(Math.abs(GTR_LIGHTS.head.y - 0.61) < 0.1, `headlight y ${GTR_LIGHTS.head.y} vs measured face`);
assert(GTR_LIGHTS.head.x < 0.93, 'lamps within body width');
assert(GTR_LIGHTS.head.intensity * 2 >= HEADLIGHT_BEAM.intensity, 'two spots >= bike headlight');
assert(GTR_LIGHTS.head.rangeM >= HEADLIGHT_BEAM.rangeM, 'range >= bike');
console.log('gtr lights ok');
