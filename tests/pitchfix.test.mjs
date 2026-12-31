// pitchfix1: 徒歩開始時にpitchDegがNaN化してカメラが空だけ描く不具合の再発防止
import assert from 'node:assert';
import fs from 'node:fs';
const main = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
// 徒歩分岐はprを上書きしないため初期値にpitchDegが必須
assert.ok(/let pr = \{[^}]*pitchDeg: 0/.test(main), 'pr initial pitchDeg');
// 徒歩時は路面勾配からピッチを求める
assert.ok(main.includes('(LEGACY_PHYS || walkMode)'), 'walk pitch from slope');
// NaN防御（平滑化ではNaNから戻れない）
assert.ok(main.includes('Number.isFinite(wantPitchRaw)'), 'wantPitch finite guard');
assert.ok(main.includes('if (!Number.isFinite(pitchDeg)) pitchDeg = wantPitch;'),
  'pitchDeg NaN recovery');
console.log('pitchfix.test.mjs OK');
