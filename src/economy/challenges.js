// チャレンジ / タイムアタック (Phase 7)。実在スポット間の移動を
// 計測し、自己ベストをセーブして達成報酬を払う。
// - 開始は開始スポットの発見半径内、ゴールは到着スポットの半径内。
// - 目標タイム (金/銀/銅) は道路距離・平均速度からの推定。
// - 報酬は直線距離比例の基本額。初回は全額+メダルボーナス
//   (各メダル1回だけ)、繰り返しは逓減し、1チャレンジの累計
//   受取額に上限を設けて無限稼ぎを防ぐ。
// - ワープ等の瞬間移動 (判定間隔で大きく跳ぶ) と、物理的に
//   あり得ない速さ (直線平均62m/s超) は無効にする。
import { spotById } from '../explore/spots.js?v=phase6';
import { earnMoney } from './money-manager.js?v=phase3';

// [id, 名前, 開始spotId, 到着spotId, 金秒, 銀秒, 銅秒] (目標は推定)
const ROWS = [
  ['togetsu-matsuo', '渡月橋 → 松尾大社', 'togetsukyo', 'matsuo-taisha', 240, 330, 450],
  ['kyoto-fushimi', '京都駅 → 伏見稲荷大社', 'kyoto-station', 'fushimi-inari', 360, 480, 660],
  ['nijo-heian', '二条城 → 平安神宮', 'nijo-castle', 'heian-jingu', 480, 630, 840],
  ['ginkaku-kiyomizu', '銀閣寺 → 清水寺', 'ginkakuji', 'kiyomizudera', 600, 780, 1020],
  ['togetsu-kinkaku', '渡月橋 → 金閣寺', 'togetsukyo', 'kinkakuji', 660, 840, 1080],
  ['sonobe-hiyoshi', '園部駅 → 日吉駅', 'sonobe-station', 'hiyoshi-station', 660, 840, 1080],
  ['kameoka-togetsu', '亀岡駅 → 渡月橋', 'kameoka-station', 'togetsukyo', 780, 1020, 1320],
  ['kinkaku-ginkaku', '金閣寺 → 銀閣寺', 'kinkakuji', 'ginkakuji', 900, 1140, 1440],
  ['kameoka-sonobe', '亀岡駅 → 園部駅', 'kameoka-station', 'sonobe-station', 1080, 1380, 1740],
  ['hiyoshi-wachi', '日吉駅 → 和知駅', 'hiyoshi-station', 'wachi-station', 1320, 1680, 2100],
  ['kameoka-kyoto', '亀岡駅 → 京都駅', 'kameoka-station', 'kyoto-station', 1500, 1920, 2460],
  ['saga-kurama', '嵯峨嵐山駅 → 鞍馬寺', 'saga-arashiyama', 'kuramadera', 1500, 1920, 2400],
  ['kameoka-ruri', '亀岡駅 → るり渓温泉', 'kameoka-station', 'ruri-onsen', 1800, 2280, 2880],
  ['kameoka-miyama', '亀岡駅 → 美山かやぶきの里', 'kameoka-station', 'miyama-kayabuki', 3000, 3780, 4740],
];

export const CHALLENGES = ROWS.map(([id, name, fromId, toId, gold, silver, bronze]) => {
  const from = spotById(fromId), to = spotById(toId);
  const straightM = Math.hypot(to.x - from.x, to.z - from.z);
  return { id, name, fromId, toId, from, to, straightM,
    targets: { gold, silver, bronze },
    // 基本報酬: 直線1kmあたり60,000円 (1万円単位、推定)
    baseReward: Math.round(straightM / 1000 * 60_000 / 10_000) * 10_000 };
});
export const challengeById = (id) =>
  CHALLENGES.find((c) => c.id === id) || null;

export const MEDAL_BONUS_RATE = { gold: 0.5, silver: 0.25, bronze: 0.1 };
export const MEDAL_LABELS = { gold: '金', silver: '銀', bronze: '銅' };
// 繰り返し報酬の逓減と累計上限 (基本額の3.5倍まで)
export const REPEAT_CAP_RATE = 3.5;
export function repeatRate(completionsBefore) {
  if (completionsBefore <= 0) return 1;
  return Math.max(0.15, 0.4 * 0.85 ** (completionsBefore - 1));
}

export function createChallenges() {
  return { best: {}, completions: {}, claimedMedals: {}, rewardEarned: {} };
}
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
export function normalizeChallenges(raw) {
  const ch = createChallenges();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return ch;
  for (const c of CHALLENGES) {
    const b = raw.best?.[c.id];
    if (b && isNum(b.timeSec) && b.timeSec > 0)
      ch.best[c.id] = { timeSec: b.timeSec, at: isNum(b.at) ? b.at : 0 };
    if (isNum(raw.completions?.[c.id]) && raw.completions[c.id] > 0)
      ch.completions[c.id] = Math.floor(raw.completions[c.id]);
    if (Array.isArray(raw.claimedMedals?.[c.id]))
      ch.claimedMedals[c.id] = [...new Set(raw.claimedMedals[c.id]
        .filter((m) => m in MEDAL_BONUS_RATE))];
    if (isNum(raw.rewardEarned?.[c.id]) && raw.rewardEarned[c.id] >= 0)
      ch.rewardEarned[c.id] = Math.round(raw.rewardEarned[c.id]);
  }
  return ch;
}

export const medalFor = (challenge, timeSec) =>
  timeSec <= challenge.targets.gold ? 'gold'
    : timeSec <= challenge.targets.silver ? 'silver'
      : timeSec <= challenge.targets.bronze ? 'bronze' : null;

// 計測ラン。main が0.5秒ごとに updateRun へ現在位置を渡す。
export const TELEPORT_JUMP_M = 200; // 0.5秒でこれ以上跳んだらワープ扱い
export const MAX_AVG_SPEED_MS = 62; // 直線平均の上限 (約223km/h)
export function startRun(challenge, x, z, nowMs) {
  const d = Math.hypot(challenge.from.x - x, challenge.from.z - z);
  if (d > challenge.from.radius) return { ok: false, reason: 'not-at-start', dist: d };
  return { ok: true, run: { challengeId: challenge.id, startedAtMs: nowMs,
    lastX: x, lastZ: z } };
}
// 戻り値: {state:'running'|'finished'|'cancelled', ...}
export function updateRun(run, x, z, nowMs) {
  const challenge = challengeById(run.challengeId);
  if (!challenge) return { state: 'cancelled', reason: 'unknown-challenge' };
  const jump = Math.hypot(x - run.lastX, z - run.lastZ);
  run.lastX = x; run.lastZ = z;
  if (jump > TELEPORT_JUMP_M)
    return { state: 'cancelled', reason: 'teleport', challenge };
  const timeSec = (nowMs - run.startedAtMs) / 1000;
  const goalDist = Math.hypot(challenge.to.x - x, challenge.to.z - z);
  if (goalDist <= challenge.to.radius) {
    if (timeSec < challenge.straightM / MAX_AVG_SPEED_MS)
      return { state: 'cancelled', reason: 'too-fast', challenge, timeSec };
    return { state: 'finished', challenge, timeSec };
  }
  return { state: 'running', challenge, timeSec, goalDist };
}

// ゴール処理: 自己ベスト・回数・報酬を確定する。
// 報酬 = 基本額×逓減率 + 未受取メダルのボーナス。累計上限で頭打ち。
// 取引IDは回数で決定的 (challenge:<id>:<回数>) にして二重払いを防ぐ。
export function finishChallenge(player, challenge, timeSec, now = Date.now()) {
  const ch = player.challenges;
  const before = ch.completions[challenge.id] || 0;
  const count = before + 1;
  const medal = medalFor(challenge, timeSec);
  const claimed = ch.claimedMedals[challenge.id] || [];
  const newMedals = medal
    ? ['bronze', 'silver', 'gold']
      .slice(0, ['bronze', 'silver', 'gold'].indexOf(medal) + 1)
      .filter((m) => !claimed.includes(m))
    : [];
  const medalBonus = newMedals.reduce(
    (s, m) => s + Math.round(challenge.baseReward * MEDAL_BONUS_RATE[m]), 0);
  let amount = Math.round(challenge.baseReward * repeatRate(before)) + medalBonus;
  const earnedBefore = ch.rewardEarned[challenge.id] || 0;
  const cap = Math.round(challenge.baseReward * REPEAT_CAP_RATE);
  amount = Math.max(0, Math.min(amount, cap - earnedBefore));
  let paid = 0;
  if (amount > 0) {
    const r = earnMoney(player, amount, {
      reason: `challenge:${challenge.id}:${count}`,
      transactionId: `challenge:${challenge.id}:${count}`,
      now,
    });
    if (r.ok) paid = amount;
    else if (r.reason !== 'duplicate') return { ok: false, reason: r.reason };
  }
  ch.completions[challenge.id] = count;
  ch.claimedMedals[challenge.id] = [...claimed, ...newMedals];
  ch.rewardEarned[challenge.id] = earnedBefore + paid;
  const prevBest = ch.best[challenge.id]?.timeSec ?? null;
  const isBest = prevBest === null || timeSec < prevBest;
  if (isBest) ch.best[challenge.id] = { timeSec, at: now };
  return { ok: true, challenge, timeSec, medal, newMedals, amount: paid,
    count, isBest, prevBest, balance: player.money };
}

export function challengeView(player, x = 0, z = 0) {
  return CHALLENGES.map((c) => ({
    ...c,
    best: player.challenges.best[c.id]?.timeSec ?? null,
    completions: player.challenges.completions[c.id] || 0,
    claimedMedals: player.challenges.claimedMedals[c.id] || [],
    rewardEarned: player.challenges.rewardEarned[c.id] || 0,
    nextReward: Math.round(c.baseReward
      * repeatRate(player.challenges.completions[c.id] || 0)),
    startDist: Math.hypot(c.from.x - x, c.from.z - z),
    atStart: Math.hypot(c.from.x - x, c.from.z - z) <= c.from.radius,
  })).sort((a, b) => a.straightM - b.straightM);
}

export const formatTime = (sec) => {
  if (!isNum(sec)) return '--:--';
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};
