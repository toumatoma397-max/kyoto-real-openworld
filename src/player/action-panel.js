// プレイヤー行動パネル (Phase 5)。近くの実在施設・駐車中の車両・
// ガレージ導線・目的地選択をまとめた下部シート。
// 目的地は既存の全体マップ/目的地HUDと統合する (main側で設定)。

export function createActionPanel({ getView, onFacilityDestination,
  onStationDestination, onGarageDestination, onWarpGarage, onOpenGarage,
  onOpenCatalog, onOpenMap, onSummonCar, onSummonBike, onParkedDestination,
  onClearDestination }) {
  const el = document.createElement('div');
  el.id = 'actionPanel';
  el.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:33;'
    + 'display:none;flex-direction:column;max-height:72dvh;'
    + 'background:rgba(8,12,20,.96);color:#fff;font-family:sans-serif;'
    + 'border-radius:18px 18px 0 0;box-shadow:0 -6px 24px #000a;'
    + 'user-select:none;-webkit-user-select:none';
  const btnCss = 'border:0;border-radius:999px;background:#fff2;color:#fff;'
    + 'padding:8px 14px;font-size:14px;font-weight:700;min-height:40px';
  el.innerHTML = `
    <div style="display:flex;gap:8px;align-items:center;padding:12px 14px 4px">
      <div style="font-size:18px;font-weight:800">周辺・目的地</div>
      <div data-role="mode" style="font-size:13px;color:#9db8d8"></div>
      <div style="flex:1"></div>
      <button data-act="close" style="${btnCss}">閉じる</button>
    </div>
    <div data-role="body" style="flex:1;overflow-y:auto;padding:6px 14px;
      min-height:0;padding-bottom:calc(env(safe-area-inset-bottom) + 14px)"></div>`;
  document.body.appendChild(el);
  const q = (s) => el.querySelector(s);
  const bodyEl = q('[data-role="body"]');
  let openState = false;
  let timer = null;

  const section = (title) => {
    const h = document.createElement('div');
    h.style.cssText = 'font-size:14px;font-weight:800;margin:12px 0 6px';
    h.textContent = title;
    bodyEl.appendChild(h);
  };
  const rowBtn = (label, sub, onTap) => {
    const b = document.createElement('button');
    b.style.cssText = 'display:flex;width:100%;gap:8px;align-items:center;'
      + 'text-align:left;border:0;border-radius:12px;background:rgba(255,255,255,.08);'
      + 'color:#fff;padding:10px 12px;margin:0 0 6px;font-size:14px;min-height:44px';
    const main = document.createElement('span');
    main.style.cssText = 'flex:1;font-weight:700;min-width:0';
    main.textContent = label;
    const s = document.createElement('span');
    s.style.cssText = 'font-size:12px;color:#9db8d8;white-space:nowrap';
    s.textContent = sub || '';
    b.append(main, s);
    b.addEventListener('click', onTap);
    bodyEl.appendChild(b);
    return b;
  };
  const chipRow = (items) => {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap';
    for (const [label, onTap] of items) {
      const b = document.createElement('button');
      b.style.cssText = btnCss;
      b.textContent = label;
      b.addEventListener('click', onTap);
      row.appendChild(b);
    }
    bodyEl.appendChild(row);
  };

  function refresh() {
    if (!openState) return;
    const view = getView();
    q('[data-role="mode"]').textContent = view?.modeLabel || '';
    bodyEl.innerHTML = '';
    if (!view) return;

    section('駐車中の車両');
    if (view.parked.length) {
      for (const p of view.parked)
        rowBtn(`${p.label}（駐車中）`,
          `${Math.round(p.dist)}m ${p.bearing}・目的地にする`,
          () => { onParkedDestination(p); close(); });
    } else {
      const d = document.createElement('div');
      d.style.cssText = 'font-size:13px;color:#fffc';
      d.textContent = '駐車中の車両はありません（停車して「降りる」で駐車できます）';
      bodyEl.appendChild(d);
    }
    chipRow([
      ['選択中の車を呼び出す', () => { onSummonCar(); close(); }],
      ['選択中のバイクを呼び出す', () => { onSummonBike(); close(); }],
    ]);

    section('ガレージ');
    chipRow([
      ['マイガレージ（所有車両）', () => { close(); onOpenGarage(); }],
      ['駐車場へ行く', () => { close(); onWarpGarage(); }],
      ['駐車場を目的地にする', () => { onGarageDestination(); close(); }],
      ['車両カタログ・販売店', () => { close(); onOpenCatalog(); }],
    ]);

    section('近くの施設（実在施設・タップで目的地）');
    if (view.facilities.length) {
      for (const f of view.facilities)
        rowBtn(f.name, `${f.label}・${Math.round(f.dist)}m ${f.bearing}`,
          () => { onFacilityDestination(f); close(); });
    } else {
      const d = document.createElement('div');
      d.style.cssText = 'font-size:13px;color:#fffc';
      d.textContent = '近く（400m以内）に施設データがありません';
      bodyEl.appendChild(d);
    }

    section('目的地');
    chipRow([
      ['全体マップで目的地を選ぶ', () => { close(); onOpenMap(); }],
      ...(view.destination
        ? [['目的地を解除', () => { onClearDestination(); refresh(); }]] : []),
    ]);
    if (view.destination) {
      const d = document.createElement('div');
      d.style.cssText = 'font-size:13px;color:#ffd75e;margin-top:6px';
      d.textContent = `現在の目的地: ${view.destination.label || '指定地点'}`
        + `（直線${Math.round(view.destination.dist)}m）`;
      bodyEl.appendChild(d);
    }
    section('最寄り駅を目的地にする');
    for (const st of view.stations.slice(0, 6))
      rowBtn(st.name, `${Math.round(st.dist)}m`,
        () => { onStationDestination(st); close(); });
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
    timer = setInterval(refresh, 1500); // 距離表示を追従させる
  }
  function close() {
    openState = false;
    el.style.display = 'none';
    clearInterval(timer);
  }
  return { open, close, refresh, get isOpen() { return openState; } };
}
