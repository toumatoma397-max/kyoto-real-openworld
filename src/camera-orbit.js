// 視点移動（オービット）: バイク中心にカメラだけ回す。物理・進行方向には影響しない。
// yawOffset: 後方視点からの左右オフセット度（±180で一周）。pitchOffset: 上下度。
// distScale: 速度連動カメラ距離への倍率（実距離は3〜12mにクランプ）。
export const ORBIT_MIN_DIST = 3;
export const ORBIT_MAX_DIST = 12;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const wrapDeg = (d) => ((d + 540) % 360) - 180;
export const orbitDistance = (baseDist, distScale) =>
  clamp(baseDist * distScale, ORBIT_MIN_DIST, ORBIT_MAX_DIST);

export function createOrbit() {
  const s = { yaw: 0, pitch: 0, distScale: 1, dragging: false, lastDragEnd: -Infinity, active: false };
  return {
    state: s,
    drag(dxPx, dyPx) {
      s.yaw = wrapDeg(s.yaw - dxPx * 0.35);   // 右へドラッグで景色が左へ流れる向き
      s.pitch = clamp(s.pitch - dyPx * 0.22, -18, 38);
      s.active = true;
    },
    pinch(ratio) { // ratio>1 = 指を広げた = 近づく
      if (ratio > 0) s.distScale = clamp(s.distScale / ratio, 0.35, 2.4);
      s.active = true;
    },
    wheel(deltaY) {
      s.distScale = clamp(s.distScale * (deltaY > 0 ? 1.12 : 1 / 1.12), 0.35, 2.4);
      s.active = true;
    },
    setDragging(v, nowSec) {
      s.dragging = v;
      if (!v) s.lastDragEnd = nowSec;
    },
    reset() { s.yaw = 0; s.pitch = 0; s.distScale = 1; s.active = false; },
    // 走行中は離して1.2秒後から滑らかに後方へ戻る。停止中は保持。
    update(dt, speedMs, nowSec) {
      if (!s.active || s.dragging) return s;
      if (Math.abs(speedMs) < 1.5) return s; // 停止中は戻さない
      if (nowSec - s.lastDragEnd < 1.2) return s;
      const k = 1 - Math.exp(-2.2 * dt);
      s.yaw = wrapDeg(s.yaw * (1 - k));
      s.pitch *= (1 - k);
      s.distScale += (1 - s.distScale) * k;
      if (Math.abs(s.yaw) < 0.4 && Math.abs(s.pitch) < 0.4 && Math.abs(s.distScale - 1) < 0.02) {
        s.yaw = 0; s.pitch = 0; s.distScale = 1; s.active = false;
      }
      return s;
    },
  };
}
