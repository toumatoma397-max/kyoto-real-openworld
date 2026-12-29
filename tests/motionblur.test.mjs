import assert from 'node:assert';
import { createMotionBlur } from '../src/motionblur.js';
import { blurForKmh, createSpeedFx } from '../src/speedfx.js';

// 強さカーブ: 55km/h以下は0、高速ほど強く、上限1
assert.equal(blurForKmh(0), 0);
assert.equal(blurForKmh(55), 0);
assert.ok(blurForKmh(60) > 0 && blurForKmh(60) < 0.2, `60km/hは弱く ${blurForKmh(60)}`);
assert.ok(Math.abs(blurForKmh(100) - 0.47) < 0.05, `100km/h ${blurForKmh(100)}`); // 総合調整で少し弱めた
assert.ok(blurForKmh(140) > blurForKmh(100));
assert.equal(blurForKmh(300), 1);
assert.equal(blurForKmh(-100), blurForKmh(100), 'バックでも同じ');

// speedfx経由で滑らかに立ち上がる（いきなり最大にならない）
{
  const fx = createSpeedFx();
  let r = fx.update(1 / 60, { speed: 100 / 3.6, heading: 0 });
  assert.ok(r.blur < 0.1, `立ち上がりは緩やか ${r.blur}`);
  for (let i = 0; i < 600; i++) r = fx.update(1 / 60, { speed: 100 / 3.6, heading: 0 });
  assert.ok(Math.abs(r.blur - blurForKmh(100)) < 0.02, `定常 ${r.blur}`);
  for (let i = 0; i < 600; i++) r = fx.update(1 / 60, { speed: 30 / 3.6, heading: 0 });
  assert.ok(r.blur < 0.01, `低速で消える ${r.blur}`);
  console.log(`blur: 60km/h=${blurForKmh(60).toFixed(2)} 100km/h=${blurForKmh(100).toFixed(2)} 140km/h=${blurForKmh(140).toFixed(2)}`);
}

// 偽pcで有効化/解除のヒステリシスと切替・失敗フォールバックを確認
function fakePc({ failAdd = false } = {}) {
  const queue = {
    effects: [],
    addEffect(e) { if (failAdd) throw new Error('add失敗'); this.effects.push(e); },
    removeEffect(e) { this.effects = this.effects.filter((x) => x !== e); },
  };
  const pc = {
    SEMANTIC_POSITION: 'position',
    PostEffect: class { constructor(device) { this.device = device; } drawQuad() {} },
    createShaderFromCode: () => ({}),
  };
  const app = { graphicsDevice: { width: 800, height: 400, canvas: { addEventListener() {} }, scope: { resolve: () => ({ setValue() {} }) } } };
  const camera = { postEffects: queue };
  return { pc, app, camera, queue };
}
{
  const { pc, app, camera, queue } = fakePc();
  const mb = createMotionBlur(pc, app, camera);
  mb.update(50, 0);
  assert.equal(mb.active, false, '低速では無効');
  mb.update(80, 0.3);
  assert.equal(mb.active, true, '55km/h超で有効');
  assert.equal(queue.effects.length, 1);
  mb.update(50, 0.05);
  assert.equal(mb.active, true, '45〜55km/hでは維持（ヒステリシス）');
  mb.update(40, 0);
  assert.equal(mb.active, false, '45km/h未満で解除');
  assert.equal(queue.effects.length, 0);
  // 切替オフでは高速でも有効化しない
  assert.equal(mb.toggle(), false);
  mb.update(120, 0.7);
  assert.equal(mb.active, false, '切では無効');
  assert.equal(mb.toggle(), true);
  mb.update(120, 0.7);
  assert.equal(mb.active, true, '入に戻すと有効');
  // 切替オフで即解除
  mb.toggle();
  assert.equal(mb.active, false);
}
{
  // addEffectが失敗しても例外を投げず、二度と試さない
  const { pc, app, camera } = fakePc({ failAdd: true });
  const mb = createMotionBlur(pc, app, camera);
  mb.update(120, 0.7);
  assert.equal(mb.active, false, '失敗時は無効のまま');
  mb.update(120, 0.7);
  assert.equal(mb.active, false);
}
{
  // 高画質CameraFrame併用時の停止（HDR入力で白飛びさせない）
  const { pc, app, camera, queue } = fakePc();
  const mb = createMotionBlur(pc, app, camera);
  mb.update(120, 0.7);
  assert.equal(mb.active, true);
  mb.setSuspended(true);
  assert.equal(mb.active, false, '停止で即解除');
  assert.equal(mb.enabled, false, '停止中は無効表示');
  mb.update(120, 0.7);
  assert.equal(mb.active, false, '停止中は高速でも有効化しない');
  assert.equal(queue.effects.length, 0);
  mb.setSuspended(false);
  mb.update(120, 0.7);
  assert.equal(mb.active, true, '解除後は戻る');
}
console.log('motionblur test PASS');
