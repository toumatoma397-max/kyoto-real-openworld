// 排気再現: 冷間時は白い水蒸気、暖機後はほぼ見えないことの回帰テスト
import assert from 'node:assert';
import { condensationFor, createExhaustModel } from '../src/exhaust.js';

const run = (model, seconds, state) => {
  let out;
  for (let t = 0; t < seconds; t += 0.1) out = model.step(0.1, state);
  return out;
};

// 寒く湿った条件ほど凝結して白く見える
const dayClear = condensationFor({ weather: 'clear', hour: 12 });
const nightClear = condensationFor({ weather: 'clear', hour: 21 });
const nightRain = condensationFor({ weather: 'rain', hour: 21 });
const snow = condensationFor({ weather: 'snow', hour: 12 });
assert(dayClear < nightClear, `night colder ${dayClear} ${nightClear}`);
assert(nightClear < nightRain, `rain more condensation ${nightClear} ${nightRain}`);
assert(snow > dayClear && snow <= 1, `snow condensation ${snow}`);

// 冷間始動直後は、昼の晴れでもはっきり出る
const cold = createExhaustModel(0);
const coldIdle = run(cold, 1, { gas: false, rev: 0, kmh: 0, weather: 'clear', hour: 12 });
assert(coldIdle.visibility > 0.35, `cold visibility ${coldIdle.visibility}`);
assert(coldIdle.rate > 5 && coldIdle.alpha > 0.05, `cold emission ${coldIdle.rate} ${coldIdle.alpha}`);

// 通常走行で暖機すると、数分で発生量・濃さ・寿命が大きく落ちる
const riding = createExhaustModel(0);
const rideState = { gas: true, rev: 0.55, kmh: 60, weather: 'clear', hour: 12 };
const rideStart = run(riding, 1, rideState);
const ride1m = run(riding, 59, rideState);
const ride3m = run(riding, 120, rideState);
assert(ride1m.visibility < rideStart.visibility * 0.55,
  `1min fade ${rideStart.visibility} -> ${ride1m.visibility}`);
assert(ride3m.warmth > 0.9, `3min warmth ${ride3m.warmth}`);
assert(ride3m.visibility < 0.05, `warm visibility ${ride3m.visibility}`);
assert(ride3m.rate < rideStart.rate * 0.12, `warm rate ${rideStart.rate} -> ${ride3m.rate}`);
assert(ride3m.alpha < rideStart.alpha * 0.35, `warm alpha ${rideStart.alpha} -> ${ride3m.alpha}`);
assert(ride3m.life < rideStart.life * 0.55, `warm life ${rideStart.life} -> ${ride3m.life}`);

// アイドリングだけでも温まるが、走行よりゆっくり
const idle = createExhaustModel(0);
const idle3m = run(idle, 180, { gas: false, rev: 0, kmh: 0, weather: 'clear', hour: 12 });
assert(idle3m.warmth > 0.5 && idle3m.warmth < ride3m.warmth,
  `idle warmup slower ${idle3m.warmth} vs ${ride3m.warmth}`);
assert(idle3m.visibility < coldIdle.visibility * 0.35,
  `idle fade ${coldIdle.visibility} -> ${idle3m.visibility}`);

// 温まっていても急なアクセルでは短く薄い一吹きが残るが、白煙には戻らない
const warm = createExhaustModel(1);
run(warm, 2, { gas: false, rev: 0, kmh: 0, weather: 'clear', hour: 12 });
const blip = warm.step(0.1, { gas: true, rev: 0.65, kmh: 0, weather: 'clear', hour: 12 });
assert(blip.puff > 0.5, `throttle puff ${blip.puff}`);
assert(blip.visibility > 0.03 && blip.visibility < 0.12, `warm blip visibility ${blip.visibility}`);
const afterBlip = run(warm, 2, { gas: false, rev: 0, kmh: 0, weather: 'clear', hour: 12 });
assert(afterBlip.visibility < blip.visibility, 'puff decays');

// 寒い雨のアイドリングでは、温まっても完全には消えず薄く残る
const wetWarm = createExhaustModel(1);
const wetIdle = run(wetWarm, 2, { gas: false, rev: 0, kmh: 0, weather: 'rain', hour: 21 });
assert(wetIdle.visibility > afterBlip.visibility, `wet warm floor ${wetIdle.visibility}`);
assert(wetIdle.visibility < 0.12, `wet warm still faint ${wetIdle.visibility}`);

// アクセルオフでは流量が落ちる
const coast = createExhaustModel(0);
run(coast, 1, { gas: true, rev: 0.6, kmh: 70, weather: 'clear', hour: 12 });
const coastOut = run(coast, 1, { gas: false, rev: 0.45, kmh: 65, weather: 'clear', hour: 12 });
assert(coastOut.load < 0.35, `coast load ${coastOut.load}`);

console.log('exhaust ok', {
  dayClear: +dayClear.toFixed(3),
  nightRain: +nightRain.toFixed(3),
  coldVisibility: +coldIdle.visibility.toFixed(3),
  ride1mVisibility: +ride1m.visibility.toFixed(3),
  ride3mVisibility: +ride3m.visibility.toFixed(3),
  ride3mRate: +ride3m.rate.toFixed(2),
});
