import assert from 'node:assert';
import { ambientParams, dayNightFactors, urbanFactor, nearestWaterDistance } from '../src/ambient.js';

// 昼夜係数: 正午は昼、深夜は夜、朝夕は中間
assert(dayNightFactors(12).day > 0.95 && dayNightFactors(12).night < 0.05);
assert(dayNightFactors(0).night > 0.95);
assert(dayNightFactors(6.5).day > 0.2 && dayNightFactors(6.5).day < 0.8);
assert(Math.abs(dayNightFactors(24).night - dayNightFactors(0).night) < 1e-9);

// 市街度: 京都市中心部 > 亀岡市郊外、建物密度でも上がる
assert(urbanFactor('京都市下京区 東塩小路町', 2000) > 0.8);
assert(urbanFactor('亀岡市 余部町', 300) < 0.35);
assert(urbanFactor('', 3000) > urbanFactor('', 0));

// 川までの距離: 水路ラインの半幅を引いた岸までの距離、遠ければInfinity
const lines = [
  { kind: 'water', w: 13, p: [[-100, 50], [100, 50]] },
  { kind: 'road', w: 7, p: [[-100, 0], [100, 0]] },
];
assert(Math.abs(nearestWaterDistance(lines, 0, 0) - (50 - 6.5)) < 1e-9);
assert.equal(nearestWaterDistance(lines, 0, 48), 0); // 川の中
assert.equal(nearestWaterDistance(lines, 0, -500), Infinity);
assert.equal(nearestWaterDistance([], 0, 0), Infinity);

// 昼の郊外・晴れ: 鳥とざわめきが鳴り、虫は鳴かない
const daySuburb = ambientParams({ hour: 10, weather: 'clear', urban: 0.2, waterDist: Infinity, speedMs: 0 });
assert(daySuburb.bird > 0.03 && daySuburb.birdRate > 3);
assert.equal(daySuburb.insect, 0);
assert(daySuburb.leaves > 0.02);
assert.equal(daySuburb.river, 0); // 川が遠い

// 夜の郊外: 虫が鳴り、鳥は鳴かない。雨では虫もほぼ消える
const nightSuburb = ambientParams({ hour: 21, weather: 'clear', urban: 0.2, speedMs: 0 });
assert(nightSuburb.insect > 0.01 && nightSuburb.bird === 0);
assert(ambientParams({ hour: 21, weather: 'rain', urban: 0.2 }).insect < nightSuburb.insect * 0.2);
assert(ambientParams({ hour: 21, weather: 'snow', urban: 0.2 }).insect === 0);

// 川辺ではせせらぎが大きく、離れると消える
const riverside = ambientParams({ hour: 10, weather: 'clear', urban: 0.3, waterDist: 5 });
const farRiver = ambientParams({ hour: 10, weather: 'clear', urban: 0.3, waterDist: 200 });
assert(riverside.river > 0.07 && farRiver.river === 0);

// 市街では生活音が大きく、鳥は郊外より弱い
const city = ambientParams({ hour: 12, weather: 'clear', urban: 0.95, speedMs: 0 });
assert(city.city > 0.04 && city.bird < daySuburb.bird);

// 高速では走行音に埋もれて環境音が下がる（川音は近ければ残る）
const fast = ambientParams({ hour: 10, weather: 'clear', urban: 0.2, waterDist: 5, speedMs: 30 });
assert(fast.bird < daySuburb.bird * 0.35);
assert(fast.river > 0.02 && fast.river < riverside.river);

// オフでは全部ゼロ
const off = ambientParams({ hour: 10, weather: 'clear', urban: 0.5, waterDist: 0, enabled: false });
assert(Object.values(off).every((v) => v === 0));

console.log('ambient test PASS');
