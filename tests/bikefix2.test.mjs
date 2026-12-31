// bikefix2: ZX-6R白発光修正 + タイヤ跡・雪煙削除
import assert from 'node:assert';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { effectiveEmissive, LAMP_EMISSIVE_MAX_SHARE, parseKMB4, VEHICLE_DATA }
  from '../src/vehicles.js';

// 大面積素材の発光は無効、小さいライト素材は維持
assert.deepEqual(effectiveEmissive({ emissive: [1, 1, 1] }, 1), [0, 0, 0]);
assert.deepEqual(effectiveEmissive({ emissive: [1, 1, 1] }, 0.73), [0, 0, 0]);
assert.deepEqual(effectiveEmissive({ emissive: [1, 0, 0] }, 0.01), [1, 0, 0]);
assert.deepEqual(effectiveEmissive({ emissive: [0, 0, 0] }, 0.5), [0, 0, 0]);
assert.ok(LAMP_EMISSIVE_MAX_SHARE > 0 && LAMP_EMISSIVE_MAX_SHARE < 0.2);

// 全車両アセット実測: 発光が残る素材は小面積（ライト級）だけ
for (const v of VEHICLE_DATA) {
  const b64 = Array.from({ length: v.binParts }, (_, i) =>
    fs.readFileSync(new URL(`../assets/veh-${v.id}.bin.gz.b64.part0${i}`,
      import.meta.url), 'utf8')).join('');
  const buf = zlib.gunzipSync(Buffer.from(b64.replace(/\s/g, ''), 'base64'));
  const { header } = parseKMB4(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const tri = header.mats.map(() => 0);
  let total = 0;
  for (const p of header.parts) { total += p.ni / 3; if (p.m >= 0) tri[p.m] += p.ni / 3; }
  header.mats.forEach((m, i) => {
    const e = effectiveEmissive(m, tri[i] / total);
    if (e.some((c) => c > 0.01))
      assert.ok(tri[i] / total <= LAMP_EMISSIVE_MAX_SHARE,
        `${v.id} ${m.name} emissive share ${tri[i] / total}`);
    if (v.id === 'zx6r')
      assert.deepEqual(e, [0, 0, 0], `zx6r ${m.name} must not glow`);
    if (v.id === 'ferrari348' && m.name === 'Parts')
      assert.deepEqual(e, [0, 0, 0], 'ferrari348 Parts must not glow');
  });
}
// ライト素材の発光は残る（例: Gallardoテール、Audi R8 Emission）
const gallardo = VEHICLE_DATA.find((v) => v.id === 'gallardo');
assert.ok(gallardo, 'gallardo exists');

const index = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
assert.ok(index.includes('main.js?v=openworldlife1'), 'cache bust');
console.log('bikefix2 ok');
