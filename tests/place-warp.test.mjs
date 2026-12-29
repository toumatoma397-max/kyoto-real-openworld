import assert from 'node:assert/strict';
import fs from 'node:fs';
import { xzToLatLon, latLonToXz, formatPlace, createPlaceLookup } from '../src/place.js';
import { STATIONS } from '../src/stations.js';

// 原点=亀岡駅南口
const o = xzToLatLon(0, 0);
assert.ok(Math.abs(o.lat - 35.0162453) < 1e-6 && Math.abs(o.lon - 135.5823578) < 1e-6, JSON.stringify(o));
// 京都駅付近の往復変換
const k = latLonToXz(34.985458333333, 135.75775555556);
const back = xzToLatLon(k.x, k.z);
assert.ok(Math.abs(back.lat - 34.985458333333) < 1e-6 && Math.abs(back.lon - 135.75775555556) < 1e-6);
assert.ok(Math.abs(k.x - 15999) < 2 && Math.abs(k.z - 3468) < 2, JSON.stringify(k));

// 地名整形
assert.equal(formatPlace({ address: { city: '亀岡市', quarter: '余部町' } }), '亀岡市 余部町');
assert.equal(formatPlace({ address: { city: '京都市', city_district: '下京区', quarter: '東塩小路町' } }), '京都市下京区 東塩小路町');
assert.equal(formatPlace({ address: { city: '京都市', suburb: '山科区', neighbourhood: '安朱北屋敷町' } }), '京都市 安朱北屋敷町');
assert.equal(formatPlace({ address: {} }), null);

// 逆ジオ: 初回だけ問い合わせ、120m未満では再問い合わせしない。キャッシュも効く
let calls = 0, clock = 0;
const lookup = createPlaceLookup({
  now: () => clock,
  storage: null,
  fetchFn: async () => { calls++; return { ok: true, json: async () => ({ address: { city: '亀岡市', quarter: '追分町' } }) }; },
});
let shown = null;
lookup.update(0, 8, (n) => { shown = n; });
await new Promise((r) => setTimeout(r, 10));
assert.equal(calls, 1);
assert.equal(shown, '亀岡市 追分町');
clock += 1000;
lookup.update(50, 8, (n) => { shown = n; }); // 50m移動: 問い合わせなし
assert.equal(calls, 1);
lookup.update(30, 8, (n) => { shown = n; }); // 同じ約100m格子: キャッシュ
await new Promise((r) => setTimeout(r, 10));
assert.equal(calls, 1);
// 遠くへ動いても5秒以内は問い合わせない
lookup.update(5000, 0, () => {});
assert.equal(calls, 1);
clock += 5000;
lookup.update(5000, 0, () => {});
await new Promise((r) => setTimeout(r, 10));
assert.equal(calls, 2);

// 駅一覧: 重複なし・全駅がマップ区画内
const manifest = JSON.parse(fs.readFileSync(new URL('../data/city_manifest.json', import.meta.url), 'utf8'));
const tiles = new Set(manifest.tiles);
assert.ok(STATIONS.length >= 80, `stations ${STATIONS.length}`);
// 地下鉄・阪急・京阪が絞り込みで引けること
for (const prefix of ['地下鉄', '阪急', '京阪']) {
  assert.ok(STATIONS.filter((s) => s.name.startsWith(prefix)).length >= 8, `${prefix} stations`);
}
assert.equal(new Set(STATIONS.map((s) => s.name)).size, STATIONS.length);
for (const s of STATIONS) {
  assert.ok(Number.isFinite(s.x) && Number.isFinite(s.z), s.name);
  assert.ok(tiles.has(`${Math.round(s.x / 500)},${Math.round(s.z / 500)}`), `${s.name} tile in map`);
}
for (const name of ['亀岡駅', '京都駅', '山科駅', '嵯峨嵐山駅', '地下鉄四条駅', '地下鉄烏丸御池駅', '阪急桂駅', '京阪三条駅']) {
  assert.ok(STATIONS.some((s) => s.name === name), `${name} present`);
}
console.log('PASS place-warp', STATIONS.length, 'stations');
