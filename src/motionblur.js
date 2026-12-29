// モーションブラー（周辺放射ブラー）
// PlayCanvas 2.7.4に標準のモーションブラーが無いため、カスタムPostEffectで実装。
// 速度ベクトル方式ではなく、画面中心から放射状にサンプルするレーシング系の速度ブラー:
// 中心（バイク付近）はシャープなまま、周辺だけが流れる。高速時だけ弱く効く。
// 負荷対策: 55km/hを超えた時だけポストエフェクトを有効化し、45km/hを下回ったら外す
// （低速時はオフスクリーン描画自体を行わない）。失敗したら自動で無効化して走行を続ける。

import { clamp } from './util.js?v=util1';
// 強さの速度カーブは speedfx.js の blurForKmh が担当（ここは描画のみ）

const VERT = `
attribute vec2 aPosition;
varying vec2 vUv0;
void main(void) {
  gl_Position = vec4(aPosition, 0.0, 1.0);
  vUv0 = getImageEffectUV((aPosition.xy + 1.0) * 0.5);
}`;

const FRAG = `
uniform sampler2D uColorBuffer;
uniform float uStrength;
uniform float uAspect;
varying vec2 vUv0;
void main(void) {
  vec2 center = vec2(0.5, 0.5);
  vec2 dir = vUv0 - center;
  // アスペクト補正した距離でマスク（中心はシャープ、周辺だけ流す）
  float dist = length(vec2(dir.x * uAspect, dir.y));
  float mask = smoothstep(0.16, 0.72, dist);
  float amount = uStrength * mask * 0.055;
  if (amount < 0.0004) {
    vec4 c = texture2D(uColorBuffer, vUv0);
    gl_FragColor = vec4(clamp(c.rgb, 0.0, 1.0), 1.0);
    return;
  }
  // 中心方向へ12タップ。手前ほど重みを大きくして残像らしくする
  vec4 sum = vec4(0.0);
  float wsum = 0.0;
  for (int i = 0; i < 12; i++) {
    float t = float(i) / 11.0;
    float w = 1.0 - t * 0.65;
    sum += texture2D(uColorBuffer, vUv0 - dir * amount * t) * w;
    wsum += w;
  }
  gl_FragColor = vec4(clamp((sum / wsum).rgb, 0.0, 1.0), 1.0);
}`;

export function createMotionBlur(pc, app, cameraComponent) {
  const device = app.graphicsDevice;
  let effect = null;
  let active = false;   // ポストエフェクトがキューに入っているか
  let enabled = true;   // ユーザー切替（既定: 入）
  let failed = false;   // 生成失敗時は二度と試さない（ビネットのみで継続）
  let suspended = false; // 高画質CameraFrame併用時は止める（HDR入力で白飛び防止）
  let strength = 0;

  class RadialBlurEffect extends pc.PostEffect {
    constructor() {
      super(device);
      this.shader = pc.createShaderFromCode(device, VERT, FRAG, 'krMotionBlur', {
        aPosition: pc.SEMANTIC_POSITION,
      });
    }
    render(inputTarget, outputTarget, rect) {
      const scope = device.scope;
      scope.resolve('uColorBuffer').setValue(inputTarget.colorBuffer);
      scope.resolve('uStrength').setValue(strength);
      scope.resolve('uAspect').setValue(device.width / Math.max(device.height, 1));
      this.drawQuad(outputTarget, this.shader, rect);
    }
  }

  function setActive(next) {
    if (next === active || failed) return;
    try {
      if (next) {
        if (!effect) effect = new RadialBlurEffect();
        cameraComponent.postEffects.addEffect(effect);
      } else if (effect) {
        cameraComponent.postEffects.removeEffect(effect);
      }
      active = next;
    } catch (err) {
      failed = true;
      active = false;
      if (typeof window !== 'undefined') window.__showError?.(`モーションブラーを無効にしました: ${err.message}`);
    }
  }

  // WebGLコンテキスト復帰時は古いターゲット/シェーダを捨てて作り直す
  device.canvas.addEventListener('webglcontextrestored', () => {
    try { if (active && effect) cameraComponent.postEffects.removeEffect(effect); } catch { /* 無視 */ }
    effect = null;
    active = false;
    failed = false;
  });

  return {
    get enabled() { return enabled && !suspended; },
    setSuspended(v) { suspended = !!v; if (suspended) setActive(false); return suspended; },
    get active() { return active; },
    toggle() {
      enabled = !enabled;
      if (!enabled) setActive(false);
      return enabled;
    },
    // kmh: 現在速度。strengthはspeedfx側で滑らかにした値(0..1)を受け取る
    update(kmh, smoothedStrength) {
      strength = clamp(smoothedStrength || 0, 0, 1);
      if (!enabled || suspended) { setActive(false); return; }
      // ヒステリシス付きで有効化/解除（境界での付け外し連打を防ぐ）
      if (!active && kmh > 55 && strength > 0.01) setActive(true);
      else if (active && kmh < 45) setActive(false);
    },
  };
}
