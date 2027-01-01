// マイガレージUI (Phase 2)。所有車両の一覧・詳細・お気に入り・
// 乗り換え・ページ切替を出すパネル。実在駐車場 (ワールドタワー
// 駐車場) の区画表示とページが連動する (main.js が両方を更新)。
// 未所有車両はここに出ない (購入はカタログ/販売店、Phase 3)。
// 開発用全車解放 (devunlock1) 中は未所有も「開発解放」表示で並び、
// 乗り換えできる (お気に入り・カスタムは所有車両のみ)。
export function createGarageUI({ getView, onPage, onRide, onToggleFavorite, onWarp,
  onCustom = null }) {
  // Phase 4: 所有車両ごとに「カスタム」ボタン (onCustom指定時)
  const el = document.createElement('div');
  el.id = 'garagePanel';
  el.style.cssText = 'position:fixed;inset:0;z-index:31;display:none;flex-direction:column;'
    + 'background:rgba(8,12,20,.94);color:#fff;font-family:sans-serif;'
    + 'user-select:none;-webkit-user-select:none';
  const btnCss = 'border:0;border-radius:999px;background:#fff2;color:#fff;'
    + 'padding:9px 16px;font-size:15px;font-weight:700;min-height:42px';
  el.innerHTML = `
    <div style="display:flex;gap:8px;align-items:center;padding:calc(env(safe-area-inset-top) + 10px) 14px 6px">
      <div style="font-size:20px;font-weight:800">マイガレージ</div>
      <div data-role="summary" style="font-size:13px;color:#fffc"></div>
      <div style="flex:1"></div>
      <button data-act="warp" style="${btnCss}">駐車場へ行く</button>
      <button data-act="close" style="${btnCss}">閉じる</button>
    </div>
    <div data-role="list" style="flex:1;overflow-y:auto;padding:6px 14px;min-height:0"></div>
    <div style="display:flex;gap:8px;justify-content:center;align-items:center;
      padding:8px 14px calc(env(safe-area-inset-bottom) + 12px)">
      <button data-act="prev" style="${btnCss}">◀ 前のページ</button>
      <div data-role="page" style="font-size:14px;font-weight:700;min-width:110px;text-align:center"></div>
      <button data-act="next" style="${btnCss}">次のページ ▶</button>
    </div>`;
  document.body.appendChild(el);
  const q = (s) => el.querySelector(s);
  const listEl = q('[data-role="list"]');
  let openState = false;
  let selectedUid = null;

  function refresh() {
    const view = getView();
    q('[data-role="summary"]').textContent = view
      ? (view.summaryText
        || `所有 ${view.total}台 / 容量 ${view.capacity}台・${view.moneyText || ''}`)
      : '読み込み中…';
    q('[data-role="page"]').textContent = view
      ? `${view.page + 1} / ${view.pageCount} ページ` : '';
    q('[data-act="prev"]').style.opacity = view && view.page > 0 ? '1' : '0.4';
    q('[data-act="next"]').style.opacity =
      view && view.page < view.pageCount - 1 ? '1' : '0.4';
    listEl.innerHTML = '';
    if (!view || !view.items.length) {
      listEl.innerHTML = '<div style="padding:24px;text-align:center;color:#fffc">'
        + '保管中の車両がありません</div>';
      return;
    }
    for (const item of view.items) {
      const row = document.createElement('div');
      const selected = item.uid === selectedUid;
      row.style.cssText = 'background:rgba(255,255,255,.08);border-radius:14px;'
        + `padding:10px 12px;margin:0 0 8px;${selected ? 'outline:2px solid #c8102e' : ''}`;
      const head = document.createElement('div');
      head.style.cssText = 'display:flex;gap:8px;align-items:center';
      const name = document.createElement('div');
      name.style.cssText = 'flex:1;font-size:17px;font-weight:800;min-width:0';
      name.textContent = `${item.favorite ? '★ ' : ''}${item.label}`
        + `${item.current ? '（現在車両）' : ''}`;
      const kind = document.createElement('div');
      kind.style.cssText = 'font-size:12px;color:#9db8d8';
      kind.textContent = item.kind === 'bike' ? 'バイク' : '車';
      const fav = document.createElement('button');
      fav.style.cssText = btnCss + ';padding:6px 12px;font-size:13px;min-height:36px';
      fav.textContent = item.favorite ? '★ お気に入り' : '☆ お気に入り';
      fav.addEventListener('click', () => { onToggleFavorite(item.uid); refresh(); });
      const ride = document.createElement('button');
      ride.style.cssText = btnCss
        + ';background:#c8102e;padding:6px 18px;font-size:14px;min-height:36px';
      ride.textContent = item.devUnlocked ? '乗り換える（開発解放）' : '乗り換える';
      ride.addEventListener('click', () => { close(); onRide(item); });
      head.append(name, kind);
      if (!item.devUnlocked) head.appendChild(fav);
      if (onCustom && !item.devUnlocked) {
        const custom = document.createElement('button');
        custom.style.cssText = btnCss
          + ';background:#2e7dc8;padding:6px 14px;font-size:13px;min-height:36px';
        custom.textContent = 'カスタム';
        custom.addEventListener('click', () => onCustom(item));
        head.appendChild(custom);
      }
      head.appendChild(ride);
      row.appendChild(head);
      if (selected && item.detailRows?.length) {
        const detail = document.createElement('div');
        detail.style.cssText = 'font-size:13px;line-height:1.7;color:#fffc;margin-top:6px';
        detail.innerHTML = item.detailRows
          .map(([k, v]) => `<div><span style="color:#9db8d8">${k}</span>　${v}</div>`)
          .join('');
        row.appendChild(detail);
      }
      head.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        selectedUid = selected ? null : item.uid;
        refresh();
      });
      listEl.appendChild(row);
    }
  }

  el.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') close();
    else if (act === 'warp') { close(); onWarp(); }
    else if (act === 'prev') { onPage(-1); refresh(); }
    else if (act === 'next') { onPage(1); refresh(); }
  });

  function open() {
    openState = true;
    el.style.display = 'flex';
    refresh();
  }
  function close() {
    openState = false;
    el.style.display = 'none';
  }
  return { open, close, refresh, get isOpen() { return openState; } };
}
