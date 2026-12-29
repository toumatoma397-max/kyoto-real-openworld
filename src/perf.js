// 画質ごとのフレーム時間の集計（端末内のメモリのみ。送信しない）
export function createPerf(modes, warmup = 2) {
  const S = {};
  let skip = warmup;
  const reset = () => { for (const m of modes) S[m] = { n: 0, time: 0, slow: 0, hist: new Array(201).fill(0) }; skip = warmup; };
  reset();
  return {
    reset,
    pause() { skip = warmup; }, // 画質切替・画面復帰の直後は数えない
    add(mode, dt) {
      if (!(dt > 0) || dt > 0.5) { skip = warmup; return; }
      if (skip > 0) { skip -= dt; return; }
      const s = S[mode];
      s.n++; s.time += dt; if (dt > 0.02) s.slow++;
      s.hist[Math.min(200, Math.round(dt * 1000))]++;
    },
    summary(mode) {
      const s = S[mode];
      if (!s.n) return null;
      let acc = 0, p95 = 0;
      while (p95 < 200 && (acc += s.hist[p95]) < s.n * 0.95) p95++;
      const fps = s.n / s.time, slow = 100 * s.slow / s.n;
      return { seconds: s.time, fps, slow, p95, verdict: s.time < 30 ? '計測中' : fps >= 50 && slow < 5 ? '達成' : '未達' };
    },
  };
}
