// 共通の小さな数値ヘルパー（各モジュールで重複定義しない）
export const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
// 指数平滑化: rateが大きいほど速くtargetへ寄る
export const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
// 区分線形カーブ: points=[[x,value],...]（x昇順）。範囲外は端の値
export const curve = (x, points) => {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    if (x <= points[i][0]) {
      const [x0, y0] = points[i - 1], [x1, y1] = points[i];
      return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
    }
  }
  return points[points.length - 1][1];
};
