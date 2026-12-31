import { parseMeshyBike, MESHY_AXLES, MESHY_STEER_SCALE, WHEEL_R } from '../src/bike.js';
import assert from 'node:assert';
import fs from 'node:fs';
import zlib from 'node:zlib';

const load = (name) => {
  const b64 = name.includes('full')
    ? [0, 1, 2].map((i) => fs.readFileSync(new URL(`../assets/${name}.part0${i}`, import.meta.url), 'utf8')).join('')
    : fs.readFileSync(new URL(`../assets/${name}`, import.meta.url), 'utf8');
  const buf = name.endsWith('.gz.b64') ? zlib.gunzipSync(Buffer.from(b64.replace(/\s/g, ''), 'base64')) : Buffer.from(b64.replace(/\s/g, ''), 'base64');
  return { buf, parts: parseMeshyBike(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)) };
};
// 3版: 軽量30,884面（既定）/ 中間100,496面 / 原寸407,382面（元GLBそのまま）
// 7部品: body/frontTire/frontRim/rearTire/rearRim/steer/screen
const variants = {
  light: load('bike-meshy-light.bin.gz.b64'),
  mid: load('bike-meshy-mid.bin.gz.b64'),
  full: load('bike-meshy-full.bin.gz.b64'),
};
const expectTris = { light: [18998, 1199, 1800, 1199, 1500, 4499, 1689], mid: [64000, 3999, 6500, 3999, 5500, 13999, 2499], full: [302138, 8211, 23926, 4951, 15196, 48905, 4055] };
for (const [name, { parts }] of Object.entries(variants)) {
  assert.equal(parts.length, 7, `${name} 7 parts`);
  assert.deepEqual(parts.map((p) => p.indices.length / 3), expectTris[name], `${name} tris`);
}
const jpg = fs.statSync(new URL('../assets/bike-meshy.jpg.b64', import.meta.url));
assert(variants.light.buf.length + jpg.size < 1536 * 1024, 'light assets under 1.5MB');
assert(variants.full.buf.length < 9 * 1024 * 1024, 'full bin under 9MB');
// 車体寸法: 全長約1.85m・全幅(ミラー)約0.91m・高さ約1.14m、前が-Z
const [body] = variants.light.parts;
const steer = variants.light.parts[5], screen = variants.light.parts[6];
assert(body.lo[2] < -0.8 && body.hi[2] > 0.95, `body z ${body.lo[2]}..${body.hi[2]}`);
assert(steer.hi[0] - steer.lo[0] > 0.85 && steer.hi[0] - steer.lo[0] < 0.95, 'mirror width');
assert(body.hi[1] > 1.1 && body.hi[1] < 1.2, `height ${body.hi[1]}`);
assert(screen.lo[1] > 0.7 && screen.hi[2] < -0.4, 'screen at front upper');
// 車輪: 車軸原点で半径がほぼWHEEL_R、接地が地面(y=0)に一致（全版共通の切り分け）
for (const { parts } of Object.values(variants)) {
  for (const [[tire, rim], axle] of [[[parts[1], parts[2]], MESHY_AXLES.front], [[parts[3], parts[4]], MESHY_AXLES.rear]]) {
    let rMax = 0;
    for (const wheel of [tire, rim]) {
      for (let i = 0; i < wheel.positions.length; i += 3)
        rMax = Math.max(rMax, Math.hypot(wheel.positions[i + 1], wheel.positions[i + 2]));
      assert(wheel.indices.every((i) => i < wheel.positions.length / 3), 'indices in range');
    }
    assert(rMax > WHEEL_R - 0.02 && rMax < WHEEL_R + 0.02, `wheel radius ${rMax}`);
    assert(Math.abs(axle[1] + Math.min(tire.lo[1], rim.lo[1])) < 0.01, 'ground contact');
  }
}
assert(body.positions.every(Number.isFinite) && body.uvs.every(Number.isFinite), 'finite');
// 車軸位置が物理の接地点(±0.68)から大きく外れていない
assert(Math.abs(MESHY_AXLES.front[2] + 0.68) < 0.02, 'front axle z');
assert(Math.abs(MESHY_AXLES.rear[2] - 0.68) < 0.03, 'rear axle z');
// 操舵はハンドル・フォーク・前輪一体で入力角と一致
assert.equal(MESHY_STEER_SCALE, 1.0, 'steer scale');
// CC BY 4.0 の出典表示がゲーム内にあること (garage1: 設定画面クレジット一覧へ集約、最下部は短縮)
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const vehSrc = fs.readFileSync(new URL('../src/vehicles.js', import.meta.url), 'utf8');
assert(vehSrc.includes('Meshy AI (CC BY 4.0)'), 'Meshy credit in settings credits');
assert(html.includes('CC BY 4.0'), 'CC BY kept in bottom line');
// 切り替えパラメータが実装されていること
const bikeSrc = fs.readFileSync(new URL('../src/bike.js', import.meta.url), 'utf8');
assert(bikeSrc.includes("'mid', 'full'") && bikeSrc.includes("'legacy'"), 'bike variants');
console.log(`meshybike.test PASS (light/mid/full tris ${Object.values(expectTris).map((t) => t.reduce((a, b) => a + b, 0)).join('/')})`);
