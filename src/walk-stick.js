// 徒歩レバー（バーチャルジョイスティック）の純関数。
// 画面座標 dx=右+, dy=下+ を、倒し量0..1と「上=0度・右回り+」の角度へ変換する。

export const WALK_STICK_MAX_SPEED = 6.8; // 従来の全力疾走上限を維持

export function stickVector(dx, dy, radius, deadZone = 0.12) {
  const r = Math.max(1, radius);
  const len = Math.hypot(dx, dy);
  const raw = Math.min(1, len / r);
  if (raw <= deadZone || len === 0) return { x: 0, y: 0, mag: 0, angleDeg: 0 };
  const mag = (raw - deadZone) / (1 - deadZone);
  return {
    // ノブ表示用の正規化座標（半径で頭打ち）
    x: raw >= 1 ? dx / len : dx / r,
    y: raw >= 1 ? dy / len : dy / r,
    mag,
    angleDeg: Math.atan2(dx, -dy) * 180 / Math.PI,
  };
}

// 倒し量→目標速度。少し倒すと歩き（約1m/s）、半分でジョグ、全開で全力疾走。
export function walkSpeedForStick(mag) {
  const m = Math.max(0, Math.min(1, mag));
  return WALK_STICK_MAX_SPEED * Math.pow(m, 1.35);
}

// 現在速度を目標速度へ加減速制限付きで寄せる。
export function stepStickSpeed(speed, target, dt) {
  const rate = target > speed ? 4.5 : 6.5;
  const d = target - speed;
  const step = Math.max(-rate * dt, Math.min(rate * dt, d));
  return speed + step;
}

// headingを目標方向へ最短回りで寄せる（度）。
export function turnTowardDeg(current, target, maxStepDeg) {
  const diff = ((target - current + 540) % 360) - 180;
  const step = Math.max(-maxStepDeg, Math.min(maxStepDeg, diff));
  return current + step;
}
