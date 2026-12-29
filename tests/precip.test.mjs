import assert from 'node:assert';
import {
  PRECIP_MAX, PRECIP_LAYERS, wrapOffset, precipAlpha, streakAxes, createPrecipField,
} from '../src/precip.js';

// 折り返し: 箱の範囲に収まり、中心移動で粒がワールドに留まる
assert.strictEqual(wrapOffset(0, 10), -5);
assert.ok(Math.abs(wrapOffset(13, 10) - -2) < 1e-9);
for (let v = -100; v < 100; v += 3.7) {
  const w = wrapOffset(v, 34);
  assert.ok(w >= -17 && w < 17, `wrap範囲 ${v} -> ${w}`);
}

// 2層構成: 近層（小さい箱）と遠層（大きい箱）で奥行きを作る
assert.ok(PRECIP_LAYERS[0].box[0] < PRECIP_LAYERS[1].box[0], '近層は小さい箱');
const field = createPrecipField();
assert.strictEqual(field.particles.length, PRECIP_MAX);
const nearCount = field.particles.filter((p) => p.layer === 0).length;
assert.ok(nearCount > PRECIP_MAX * 0.3 && nearCount < PRECIP_MAX * 0.55, `近層の割合 ${nearCount}`);

// 個体差: 雪片の大きさ・落下・揺れに幅がある（全部同じだと平たく見える）
const sizes = field.particles.map((p) => field.snowSize(p));
assert.ok(Math.max(...sizes) / Math.min(...sizes) > 2.5, '雪片サイズに3倍近い開き');
assert.ok(new Set(field.particles.slice(0, 50).map((p) => p.phase.toFixed(3))).size > 40, '揺れ位相がばらばら');
assert.ok(field.particles.some((p) => p.rotSpeed > 0.3) && field.particles.some((p) => p.rotSpeed < -0.3), '回転方向も両方');

// 落下: 雪はゆっくり、雨は速い。進めても箱の中に収まる
const snowField = createPrecipField(200, 7);
const y0 = snowField.particles.map((p) => p.y);
for (let i = 0; i < 60; i++) snowField.step(1 / 60, 'snow');
for (const p of snowField.particles) {
  const box = PRECIP_LAYERS[p.layer].box;
  assert.ok(p.x >= 0 && p.x < box[0] && p.y >= 0 && p.y < box[1] && p.z >= 0 && p.z < box[2], '箱内');
}
const rainVel = field.rainVelocity(field.particles[0]);
assert.ok(-rainVel[1] > 6 && -rainVel[1] < 14, `雨の落下速度 ${rainVel[1]}`);
assert.ok(rainVel[0] > 0, '雨は風で斜めに降る');
const streak = field.rainStreak(field.particles[0]);
assert.ok(streak.length > streak.width * 15, '雨は細長い筋');

// ワールド座標: 中心まわりの箱内に分布し、中心が動いても粒は置いていかれない
const center = [100, 5, -40];
for (const p of field.particles.slice(0, 300)) {
  const [x, y, z] = field.positionOf(p, center, 'snow');
  const box = PRECIP_LAYERS[p.layer].box;
  assert.ok(Math.abs(x - center[0]) <= box[0] / 2 + 0.6, 'x分布');
  assert.ok(Math.abs(z - center[2]) <= box[2] / 2 + 0.6, 'z分布');
  assert.ok(y > center[1] - box[1] && y < center[1] + box[1], 'y分布');
}
// 同じ粒は、中心が少し動いてもほぼ同じワールド位置（視差の前提）
const p0 = field.particles.find((p) => {
  const [x, , z] = field.positionOf(p, center, 'rain');
  return Math.abs(x - center[0]) < 3 && Math.abs(z - center[2]) < 3;
});
const a = field.positionOf(p0, center, 'rain');
const b = field.positionOf(p0, [center[0] + 2, center[1], center[2] + 1], 'rain');
assert.ok(Math.hypot(a[0] - b[0], a[2] - b[2]) < 0.01, '中心移動で粒がついてこない（視差が出る）');

// 濃さ: カメラ直前と遠方で消え、中距離で濃い。大きい雪片は少し薄い
assert.ok(precipAlpha('snow', 0.3) < 0.05, '直前は消える');
assert.ok(precipAlpha('snow', 5) > 0.8, '中距離は濃い');
assert.ok(precipAlpha('snow', 30) === 0, '遠方は消える');
assert.ok(precipAlpha('rain', 25) > precipAlpha('snow', 25), '雨は雪より遠くまで見える');
assert.ok(precipAlpha('snow', 5, 1) < precipAlpha('snow', 5, 0), '大きい雪片は薄い');

// 雨筋の軸: alongは落下方向、sideはalongと視線の両方に垂直
const { along, side } = streakAxes([1.7, -10, 0.65], [0, 0, -1]);
const dot = along[0] * side[0] + along[1] * side[1] + along[2] * side[2];
assert.ok(Math.abs(dot) < 1e-9, 'sideはalongに垂直');
assert.ok(along[1] < -0.95, 'alongはほぼ真下（風で少し斜め）');
assert.ok(Math.abs(Math.hypot(...side) - 1) < 1e-9, 'sideは単位ベクトル');

console.log('precip ok', { nearCount, maxSize: Math.max(...sizes).toFixed(3) });
