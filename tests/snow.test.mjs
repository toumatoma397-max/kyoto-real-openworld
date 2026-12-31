// 雪表現の純関数テスト
import assert from 'node:assert';
import { updateSnowCover, snowMaterialParams, snowFrictionScale } from '../src/snow.js';
import { wetMaterialParams } from '../src/wetness.js';

// 積もる・溶ける
let c = 0;
for (let i = 0; i < 90; i++) c = updateSnowCover(c, 'snow', 1);
assert.ok(c >= 0.99, 'cover full ' + c);
for (let i = 0; i < 600; i++) c = updateSnowCover(c, 'clear', 1);
assert.ok(c < 0.4 && c > 0.2, 'melt ' + c);
// 雪なしは従来の濡れパラメータと一致
const wet = wetMaterialParams('road', 0.5);
const dry = snowMaterialParams('road', 0, wet, [1, 1, 1]);
assert.ok(Math.abs(dry.gloss - wet.gloss) < 1e-9);
assert.ok(Math.abs(dry.diffuse[0] - wet.diffuseScale) < 1e-9);
assert.equal(dry.emissiveScale, 0);
// 積雪で白く・bump・透け感
const snowy = snowMaterialParams('road', 1, wetMaterialParams('road', 0.35), [1, 1, 1]);
assert.ok(snowy.diffuse[2] > 0.85, 'snow white ' + snowy.diffuse);
assert.ok(snowy.bumpFactor > 0.3 && snowy.emissiveScale > 0.02);
assert.ok(snowy.metalness < 0.05);
// 摩擦は積雪で落ちる
assert.equal(snowFrictionScale(0), 1);
assert.ok(snowFrictionScale(1) < 0.65);
console.log('PASS snow');

// nosnowcap1: 車体の雪付着は削除。bikefix2: タイヤ跡・雪煙も仕様ごと削除
// （白い帯）。降雪・路面積雪・雪摩擦・接地AOは維持。
{
  const { readFileSync } = await import('node:fs');
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const snow = readFileSync(new URL('../src/snow.js', import.meta.url), 'utf8');
  assert.ok(!main.includes('snowCap'), 'vehicle snow cap removed');
  assert.ok(!main.includes('TireTracks') && !main.includes('SnowSpray')
    && !snow.includes('createTireTracks') && !snow.includes('createSnowSpray'),
    'tire tracks and snow spray deleted');
  assert.ok(main.includes('createGroundAO') && main.includes('snowFrictionScale'),
    'ground AO and snow friction kept');
}
console.log('nosnowcap1+bikefix2 PASS');
