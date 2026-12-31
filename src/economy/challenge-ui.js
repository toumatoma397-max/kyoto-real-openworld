// 経済タブ描画 (Phase 7)。探索パネルの extraTabs として
// 「巡り・チャレンジ」「取引履歴」を描く。状態は gameState の
// economyView から受け取り、開始/中止/目的地は main へ委譲する。
import { formatTime, MEDAL_LABELS } from './challenges.js?v=phase7';
import { DISCOVERY_REWARD } from './rewards.js?v=phase7';

const btnCss = 'border:0;border-radius:999px;background:#fff2;color:#fff;'
  + 'padding:8px 14px;font-size:14px;font-weight:700;min-height:40px';
const yen = (n) => `¥${Math.round(n).toLocaleString('ja-JP')}`;
const fmtDist = (m) => m >= 1000 ? `${(m / 1000).toFixed(1)}km` : `${Math.round(m)}m`;

function heading(body, text) {
  const h = document.createElement('div');
  h.style.cssText = 'font-size:15px;font-weight:800;margin:14px 0 6px';
  h.textContent = text;
  body.appendChild(h);
}
function note(body, text) {
  const d = document.createElement('div');
  d.style.cssText = 'font-size:13px;color:#fffc;margin:4px 0;line-height:1.6';
  d.textContent = text;
  body.appendChild(d);
  return d;
}
function row(body) {
  const r = document.createElement('div');
  r.style.cssText = 'display:flex;gap:8px;align-items:center;'
    + 'background:rgba(255,255,255,.08);border-radius:12px;'
    + 'padding:8px 10px;margin:0 0 6px';
  body.appendChild(r);
  return r;
}
function mainCell(title, sub) {
  const main = document.createElement('div');
  main.style.cssText = 'flex:1;min-width:0';
  const t = document.createElement('div');
  t.style.cssText = 'font-size:15px;font-weight:700';
  t.textContent = title;
  const s = document.createElement('div');
  s.style.cssText = 'font-size:12px;color:#9db8d8;line-height:1.6';
  s.textContent = sub;
  main.append(t, s);
  return main;
}
function actionBtn(label, color, onTap) {
  const b = document.createElement('button');
  b.style.cssText = btnCss + `;padding:6px 12px;min-height:36px;background:${color}`;
  b.textContent = label;
  b.addEventListener('click', onTap);
  return b;
}

export function renderEconomyTab(body, view, refresh, handlers) {
  const eco = view.economy;
  if (!eco) { note(body, 'セーブ読込中…'); return; }
  note(body, `所持金 ${yen(eco.money)}　走行報酬 ${yen(eco.driveRewardPerKm)}/km`
    + `　発見報酬 S${yen(DISCOVERY_REWARD.S)} / A${yen(DISCOVERY_REWARD.A)}`
    + ` / B${yen(DISCOVERY_REWARD.B)} / C${yen(DISCOVERY_REWARD.C)}（初回のみ）`);

  heading(body, '観光スポット巡り（全発見で1回だけボーナス）');
  for (const t of eco.tours) {
    const r = row(body);
    r.appendChild(mainCell(
      `${t.claimed ? '★ ' : ''}${t.name}`,
      `${t.found}/${t.total} 発見　ボーナス ${yen(t.reward)}`
        + (t.claimed ? '（受取済み）' : t.complete ? '（制覇！）' : '')));
  }

  heading(body, 'チャレンジ / タイムアタック');
  note(body, '開始スポットの近くで「開始」を押し、到着スポットまで走ると'
    + 'タイムと報酬が確定します。目標タイムと報酬は推定です。'
    + '繰り返し報酬は逓減し、累計上限があります。ワープすると中止になります。');
  if (eco.activeChallenge) {
    const r = row(body);
    r.appendChild(mainCell(`計測中: ${eco.activeChallenge.name}`,
      `経過 ${formatTime(eco.activeChallenge.elapsedSec)}`
        + `　ゴールまで直線${fmtDist(eco.activeChallenge.goalDist)}`));
    r.appendChild(actionBtn('中止', '#666',
      () => { handlers.onCancelChallenge(); refresh(); }));
  }
  for (const c of eco.challenges) {
    const r = row(body);
    const medals = c.claimedMedals.map((m) => MEDAL_LABELS[m]).join('');
    r.appendChild(mainCell(c.name,
      `直線${fmtDist(c.straightM)}　金${formatTime(c.targets.gold)}`
        + ` 銀${formatTime(c.targets.silver)} 銅${formatTime(c.targets.bronze)}`
        + `　基本報酬 ${yen(c.baseReward)}（次回 ${yen(c.nextReward)}）`
        + (c.best ? `　自己ベスト ${formatTime(c.best)}` : '')
        + (c.completions ? `　${c.completions}回達成${medals ? `・${medals}` : ''}` : '')
        + (c.atStart ? '　開始地点にいます' : `　開始地点まで直線${fmtDist(c.startDist)}`)));
    if (c.atStart && !eco.activeChallenge)
      r.appendChild(actionBtn('開始', '#c8102e',
        () => { handlers.onStartChallenge(c.id); }));
    else if (!eco.activeChallenge)
      r.appendChild(actionBtn('開始地点へ', '#2e7dc8',
        () => handlers.onDestination(c.from)));
  }
}

export function renderHistoryTab(body, view) {
  const eco = view.economy;
  if (!eco) { note(body, 'セーブ読込中…'); return; }
  heading(body, `取引履歴（直近${eco.transactions.length}件）`);
  note(body, `所持金 ${yen(eco.money)}　総走行 ${(eco.totalDistanceM / 1000).toFixed(1)}km`
    + `　走行報酬受取済み ${eco.driveRewardKm}km`);
  if (!eco.transactions.length) note(body, 'まだ取引がありません');
  for (const tx of eco.transactions) {
    const r = row(body);
    const when = tx.at ? new Date(tx.at).toLocaleString('ja-JP',
      { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
    r.appendChild(mainCell(
      `${tx.type === 'earn' ? '+' : '-'}${yen(tx.amount)}　${tx.reason || ''}`,
      `${when}　残高 ${yen(tx.balanceAfter ?? 0)}`));
  }
}
