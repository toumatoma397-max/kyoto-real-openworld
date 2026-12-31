// 京都探索パネル (Phase 6)。探索率・地域別進捗・スポット一覧
// (お気に入り/目的地設定)・未発見表示モードの切替。
// Phase 7 で「巡り・チャレンジ」「取引履歴」タブが増える
// (extraTabs で main 側から描画関数を渡す)。
import { SPOT_REGIONS, SPOT_CATEGORIES } from './spots.js?v=phase6';
import { HINT_MODES, HINT_MODE_LABELS } from './exploration.js?v=phase6';

export function createExplorePanel({ getView, onDestination, onToggleFavorite,
  onHintMode, extraTabs = [] }) {
  const el = document.createElement('div');
  el.id = 'explorePanel';
  el.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:33;'
    + 'display:none;flex-direction:column;max-height:78dvh;'
    + 'background:rgba(8,12,20,.96);color:#fff;font-family:sans-serif;'
    + 'border-radius:18px 18px 0 0;box-shadow:0 -6px 24px #000a;'
    + 'user-select:none;-webkit-user-select:none';
  const btnCss = 'border:0;border-radius:999px;background:#fff2;color:#fff;'
    + 'padding:8px 14px;font-size:14px;font-weight:700;min-height:40px';
  el.innerHTML = `
    <div style="display:flex;gap:8px;align-items:center;padding:12px 14px 4px">
      <div style="font-size:18px;font-weight:800">京都探索</div>
      <div data-role="rate" style="font-size:13px;color:#ffd75e;font-weight:700"></div>
      <div style="flex:1"></div>
      <button data-act="close" style="${btnCss}">閉じる</button>
    </div>
    <div data-role="tabs" style="display:flex;gap:6px;padding:4px 14px;flex-wrap:wrap"></div>
    <div data-role="body" style="flex:1;overflow-y:auto;padding:6px 14px;
      min-height:0;padding-bottom:calc(env(safe-area-inset-bottom) + 14px)"></div>`;
  document.body.appendChild(el);
  const q = (s) => el.querySelector(s);
  const bodyEl = q('[data-role="body"]');
  const tabsEl = q('[data-role="tabs"]');
  let openState = false;
  let tab = 'spots';
  let region = null; // null = 全地域
  let timer = null;

  const fmtDist = (m) => m >= 1000 ? `${(m / 1000).toFixed(1)}km` : `${Math.round(m)}m`;
  const chip = (label, active, onTap) => {
    const b = document.createElement('button');
    b.style.cssText = btnCss + (active ? ';background:#c8102e' : '');
    b.textContent = label;
    b.addEventListener('click', onTap);
    return b;
  };
  const note = (text) => {
    const d = document.createElement('div');
    d.style.cssText = 'font-size:13px;color:#fffc;margin:6px 0';
    d.textContent = text;
    bodyEl.appendChild(d);
    return d;
  };

  function renderSpots(view) {
    // 地域別進捗
    const prog = document.createElement('div');
    prog.style.cssText = 'font-size:13px;color:#9db8d8;margin:4px 0 8px;line-height:1.7';
    prog.textContent = Object.entries(SPOT_REGIONS).map(([key, label]) => {
      const p = view.regions[key];
      return `${label} ${p.found}/${p.total}`;
    }).join('　');
    bodyEl.appendChild(prog);

    const regionRow = document.createElement('div');
    regionRow.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px';
    regionRow.appendChild(chip('全地域', region === null,
      () => { region = null; refresh(); }));
    for (const [key, label] of Object.entries(SPOT_REGIONS))
      regionRow.appendChild(chip(label, region === key,
        () => { region = key; refresh(); }));
    bodyEl.appendChild(regionRow);

    const hintRow = document.createElement('div');
    hintRow.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;align-items:center';
    const hintLabel = document.createElement('span');
    hintLabel.style.cssText = 'font-size:13px;color:#9db8d8';
    hintLabel.textContent = '未発見の表示:';
    hintRow.appendChild(hintLabel);
    for (const mode of HINT_MODES)
      hintRow.appendChild(chip(HINT_MODE_LABELS[mode], view.hintMode === mode,
        () => { onHintMode(mode); refresh(); }));
    bodyEl.appendChild(hintRow);

    const list = view.spots.filter((s) => !region || s.region === region);
    if (!list.length) note('表示できるスポットがありません（未発見を隠す設定中かもしれません）');
    for (const s of list) {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;gap:8px;align-items:center;'
        + 'background:rgba(255,255,255,.08);border-radius:12px;'
        + 'padding:8px 10px;margin:0 0 6px';
      const main = document.createElement('div');
      main.style.cssText = 'flex:1;min-width:0';
      const title = document.createElement('div');
      title.style.cssText = 'font-size:15px;font-weight:700;'
        + (s.discovered ? '' : 'color:#fffc');
      title.textContent = `${s.favorite ? '★ ' : ''}${s.displayName}`
        + (s.discovered ? '' : '（未発見）');
      const sub = document.createElement('div');
      sub.style.cssText = 'font-size:12px;color:#9db8d8';
      sub.textContent = `${SPOT_REGIONS[s.region]}・${SPOT_CATEGORIES[s.category]}`
        + `・直線${fmtDist(s.dist)}`
        + (s.discovered ? '' : `・ヒント: ${s.hint}`);
      main.append(title, sub);
      const favBtn = document.createElement('button');
      favBtn.style.cssText = btnCss + ';padding:6px 10px;min-height:36px';
      favBtn.textContent = s.favorite ? '★' : '☆';
      favBtn.setAttribute('aria-label', 'お気に入り');
      favBtn.addEventListener('click', () => { onToggleFavorite(s.id); refresh(); });
      const destBtn = document.createElement('button');
      destBtn.style.cssText = btnCss + ';padding:6px 12px;min-height:36px;background:#2e7dc8';
      destBtn.textContent = '目的地';
      destBtn.addEventListener('click', () => { onDestination(s); close(); });
      row.append(main, favBtn, destBtn);
      bodyEl.appendChild(row);
    }
    note('スポット位置は実在データの代表点、発見半径は推定です。近づくと発見が記録されます。');
  }

  function refresh() {
    if (!openState) return;
    const view = getView();
    q('[data-role="rate"]').textContent = view
      ? `探索率 ${Math.round(view.rate * 100)}%（${view.found}/${view.total}）`
        + (view.wallet ? `　${view.wallet}` : '')
      : '';
    tabsEl.innerHTML = '';
    const tabs = [['spots', 'スポット'],
      ...extraTabs.map((t) => [t.id, t.label])];
    for (const [id, label] of tabs)
      tabsEl.appendChild(chip(label, tab === id, () => { tab = id; refresh(); }));
    bodyEl.innerHTML = '';
    if (!view) { note('セーブ読込中…'); return; }
    if (tab === 'spots') renderSpots(view);
    else extraTabs.find((t) => t.id === tab)?.render(bodyEl, view, refresh);
  }

  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-act="close"]')) close();
  });
  for (const ev of ['touchstart', 'touchmove', 'wheel'])
    el.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });

  function open() {
    openState = true;
    el.style.display = 'flex';
    refresh();
    clearInterval(timer);
    timer = setInterval(refresh, 2000); // 距離表示を追従させる
  }
  function close() {
    openState = false;
    el.style.display = 'none';
    clearInterval(timer);
  }
  return { open, close, refresh, get isOpen() { return openState; } };
}
