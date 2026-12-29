import assert from 'node:assert';
import { lightingFor, hourForPreset, nextPreset, TIME_PRESETS, WEATHER_PRESETS, TIME_LABELS, WEATHER_LABELS, fogEndCombined, HEADLIGHT_BEAM, headlightDirection } from '../src/timeweather.js';

const noon = lightingFor({ preset: 'day' });
assert.ok(noon.sunElevationDeg > 20 && noon.sunIntensity > 1, '昼は太陽が高い');
assert.strictEqual(noon.headlight, 0, '昼は前照灯なし');
assert.strictEqual(noon.fogEnd, 6500, '快晴フォグは現行6500m維持');

const night = lightingFor({ preset: 'night' });
assert.ok(night.isNight && night.headlight === 1, '夜は前照灯全開');
assert.ok(night.sunIntensity < noon.sunIntensity * 0.2, '夜は太陽光が弱い');
assert.ok(night.sky[2] > night.sky[0], '夜空は青寄り');

const dusk = lightingFor({ preset: 'dusk' });
assert.ok(dusk.sunColor[0] > dusk.sunColor[2], '夕方は赤寄り');

const rain = lightingFor({ preset: 'day', weather: 'rain', quality: 'high' });
assert.ok(rain.fogEnd < noon.fogEnd && rain.particleCount === 1500, '雨は霧+粒子');
assert.strictEqual(lightingFor({ preset: 'day', weather: 'rain', quality: 'light' }).particleCount, 450, '軽量は粒子を減らす');
assert.ok(lightingFor({ preset: 'day', weather: 'snow' }).gripMul < 1, '雪はグリップ低下係数');
assert.strictEqual(lightingFor({ preset: 'day', weather: 'snow', quality: 'high' }).particleCount, 1200, '雪は3D粒子1200');
assert.strictEqual(lightingFor({ preset: 'day', weather: 'snow', quality: 'standard' }).particleCount, 720, '標準は雪720');

// 統合まわり: ボタン表示・速度フォグ合成・夜の環境反射低下
assert.deepStrictEqual(TIME_PRESETS.map((p) => TIME_LABELS[p]), ['自動', '朝', '昼', '夕', '夜']);
assert.deepStrictEqual(WEATHER_PRESETS.map((p) => WEATHER_LABELS[p]), ['晴', '曇', '雨', '雪']);
assert.strictEqual(fogEndCombined(5000, 6500), 5000, '快晴の高速は速度フォグ');
assert.strictEqual(fogEndCombined(6500, 2200), 2200, '雨は天候フォグが勝つ');
assert.ok(night.envIntensity < noon.envIntensity * 0.3, '夜は環境反射を落として白くしない');
assert.ok(Math.abs(noon.exposure - 0.82) < 0.02 && Math.abs(noon.sunIntensity - 1.22) < 0.05, '昼は現行の露出・太陽光と同等');

assert.strictEqual(hourForPreset('dawn'), 6.5);
assert.strictEqual(nextPreset(TIME_PRESETS, 'night'), 'auto');
assert.strictEqual(nextPreset(WEATHER_PRESETS, 'snow'), 'clear');
// 連続性: 1時間刻みで露出が跳ねない
let prev = lightingFor({ preset: 'auto', date: new Date(2026, 11, 29, 0) }).exposure;
for (let h = 1; h < 24; h++) {
  const e = lightingFor({ preset: 'auto', date: new Date(2026, 11, 29, h) }).exposure;
  assert.ok(Math.abs(e - prev) < 0.15, `露出が急変しない h=${h}`);
  prev = e;
}
// 前照灯: PlayCanvas スポットの光軸は -Y。X回転87°で前方(-Z)・3°下向きになる。
// 以前の -7° はほぼ真下を照らしていた回帰を防ぐ。
assert.strictEqual(HEADLIGHT_BEAM.eulerXDeg, 90 - HEADLIGHT_BEAM.downDeg, '光軸は前方から downDeg だけ下向き');
const beam = headlightDirection();
assert.ok(beam[2] < -0.99 && Math.abs(beam[1]) < 0.06, `光軸は下でなく前を向く (${beam})`);
const groundHitM = HEADLIGHT_BEAM.heightM / Math.tan(HEADLIGHT_BEAM.downDeg * Math.PI / 180);
assert.ok(groundHitM > 10 && groundHitM < 25, `光軸は前方10〜25mの路面に当たる (${groundHitM.toFixed(1)}m)`);
assert.ok(HEADLIGHT_BEAM.rangeM > groundHitM * 2, '照射距離は路面到達点より十分先まで届く');
assert.ok(HEADLIGHT_BEAM.innerConeDeg < HEADLIGHT_BEAM.outerConeDeg, 'コーン角の大小');

console.log('timeweather ok');
