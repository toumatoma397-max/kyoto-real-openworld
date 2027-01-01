// 車両カタログ (catalog1): ChatGPT「車両選択方法」計画の3Dガレージ＋カタログ方式。
// カテゴリー(車/バイク) → 横スワイプ一覧 → 詳細(360度回転・スペック) → 乗車。
// お気に入りと最後に乗っていた車両は端末保存。
// プレビューは選択中1台だけ読み込む (全車原寸同時読み込みはしない)。
// 駐車場引き出し・どこでも呼び出し・クレジット一覧は main.js 側にそのまま残す。
// Phase 3: カタログ内ショップ (販売店)。実在販売店の位置データが
// 施設データに無いため、購入・売却はここで行う。価格は実車相場参考の
// 推定。未所有はプレビュー/詳細/購入のみで乗車不可 (ゲーティング)。
// 開発用全車解放 (devunlock1) 中は未所有でも乗車でき、購入も併用できる。

export const CATALOG_STAGE = { x: 0, y: 0, z: 10000 };

export function formatSpecs(kind, spec) {
  if (!spec) return [];
  const rows = [];
  if (spec.grade) rows.push(['グレード', spec.grade]);
  if (kind === 'car' && spec.drive) rows.push(['駆動方式', spec.drive]);
  if (spec.ps) rows.push(['出力', `${spec.ps} PS${spec.label === 'Meshyバイク' ? '（推定）' : ''}`]);
  if (spec.mass) rows.push(['車重', `${spec.mass} kg${spec.label === 'Meshyバイク' ? '（推定）' : ''}`]);
  if (spec.zero100) rows.push(['0-100km/h', `${spec.zero100} 秒`]);
  if (spec.topKmh) rows.push(['最高速', `${spec.topKmh} km/h`]);
  if (spec.wheelbase) rows.push(['ホイールベース', `${spec.wheelbase.toFixed(3)} m`]);
  return rows;
}

export function nextIndex(index, delta, length) {
  if (!length) return 0;
  return ((index + delta) % length + length) % length;
}

// garagefix1: PlayCanvasのプリミティブメッシュ (plane/box/cylinder等) は
// デバイス・種類ごとに共有キャッシュされ、接地影のplaneは実車・名札・
// 看板など全planeと同一メッシュ。プレビュー破棄で共有メッシュまで
// destroyするとindexBufferが空になり、以後のplane描画が毎フレーム
// "Cannot read properties of undefined (reading 'impl')" で落ちて
// 画面が灰色+舞台床だけになる (2026-12-31透摩報告・ヘッドレス再現済み)。
// 破棄してよいのは車両固有メッシュ (meshInstances直接指定) だけ。
export const PRIMITIVE_RENDER_TYPES = new Set(
  ['plane', 'box', 'cylinder', 'sphere', 'cone', 'capsule']);
export const isSharedPrimitive = (entity) =>
  PRIMITIVE_RENDER_TYPES.has(entity?.render?.type);

export function disposePreviewEntity(root) {
  if (!root) return;
  const stack = [root];
  const mats = new Set(), texs = new Set(), meshes = new Set();
  while (stack.length) {
    const e = stack.pop();
    for (const c of e.children || []) stack.push(c);
    for (const mi of e.render?.meshInstances || []) {
      if (!isSharedPrimitive(e) && mi.mesh) meshes.add(mi.mesh);
      if (mi.material) mats.add(mi.material);
    }
  }
  for (const mesh of meshes) mesh.destroy();
  for (const m of mats) {
    for (const k of ['diffuseMap', 'emissiveMap', 'opacityMap', 'normalMap'])
      if (m[k]) texs.add(m[k]);
    m.destroy();
  }
  for (const t of texs) t.destroy();
  root.destroy();
}

const FAV_KEY = 'kr-vehicle-favorites';
function loadFavorites() {
  try {
    const v = JSON.parse(localStorage.getItem(FAV_KEY) || '[]');
    return new Set(Array.isArray(v) ? v : []);
  } catch { return new Set(); }
}

export function createVehicleCatalog({ pc, app, camera, carOptions, bikeOptions,
  carSpecs, bikeSpecs, createPreview, getCurrent, onRide,
  getOwnership = () => null, getWallet = () => null,
  getPrice = () => null, onBuy = null, onSell = null, onCustom = null,
  getDevUnlock = () => false }) {
  // Phase 4: 所有車両だけ「カスタム」ボタンが出る (未所有はプレビューのみ)
  // phase3: 所有/未所有・価格 (推定)・所持金の表示と購入/売却。
  // 未所有は購入するまで乗車できない。購入/売却は2回タップ確認で
  // 誤操作と二重決済を防ぐ (決済自体も取引ID・所有チェックで冪等)。
  const favorites = loadFavorites();
  let openState = false;
  let kind = 'car';
  let index = 0;
  let detail = false;
  let rotY = -35;
  let previewHolder = null;
  const pendingDispose = [];

  // ---- 3Dプレビュー舞台 (ワールドから離れた場所に1台だけ置く) ----
  const stage = new pc.Entity('catalog-stage');
  stage.setPosition(CATALOG_STAGE.x, CATALOG_STAGE.y, CATALOG_STAGE.z);
  stage.enabled = false;
  app.root.addChild(stage);
  {
    const floorMat = new pc.StandardMaterial();
    floorMat.diffuse = new pc.Color(0.16, 0.17, 0.20);
    floorMat.gloss = 0.35; floorMat.metalness = 0.1; floorMat.update();
    const floor = new pc.Entity('catalog-floor');
    floor.addComponent('render', { type: 'cylinder', material: floorMat });
    floor.setLocalScale(7.5, 0.12, 7.5);
    floor.setLocalPosition(0, -0.06, 0);
    stage.addChild(floor);
    const ringMat = new pc.StandardMaterial();
    ringMat.diffuse = new pc.Color(0.05, 0.05, 0.06);
    ringMat.emissive = new pc.Color(0.25, 0.55, 0.95);
    ringMat.update();
    const ring = new pc.Entity('catalog-ring');
    ring.addComponent('render', { type: 'cylinder', material: ringMat });
    ring.setLocalScale(7.7, 0.05, 7.7);
    ring.setLocalPosition(0, -0.10, 0);
    stage.addChild(ring);
  }

  const disposeEntity = disposePreviewEntity;

  function clearPreview() {
    if (!previewHolder) return;
    const old = previewHolder;
    previewHolder = null;
    old.enabled = false;
    // 読み込み中のモデルが後から部品を足す場合に備え、少し待ってから破棄する
    pendingDispose.push(old);
    setTimeout(() => {
      const i = pendingDispose.indexOf(old);
      if (i >= 0) pendingDispose.splice(i, 1);
      disposeEntity(old);
    }, 6000);
    while (pendingDispose.length > 3) disposeEntity(pendingDispose.shift());
  }

  // ---- DOM ----
  const el = document.createElement('div');
  el.id = 'vehicleCatalog';
  el.style.cssText = 'position:fixed;inset:0;z-index:30;display:none;flex-direction:column;'
    + 'background:linear-gradient(180deg,rgba(8,12,20,.92),rgba(8,12,20,.25) 28%,rgba(8,12,20,.25) 62%,rgba(8,12,20,.94));'
    + 'color:#fff;font-family:sans-serif;touch-action:none;user-select:none;-webkit-user-select:none';
  const btnCss = 'border:0;border-radius:999px;background:#fff2;color:#fff;'
    + 'padding:9px 16px;font-size:15px;font-weight:700;min-height:42px';
  el.innerHTML = `
    <div style="display:flex;gap:8px;align-items:center;padding:calc(env(safe-area-inset-top) + 10px) 14px 6px">
      <button data-cat="car" style="${btnCss}">車</button>
      <button data-cat="bike" style="${btnCss}">バイク</button>
      <div data-role="wallet" style="font-size:14px;font-weight:700;text-shadow:0 1px 3px #000;white-space:nowrap"></div>
      <div style="flex:1"></div>
      <button data-act="fav" style="${btnCss}">☆ お気に入り</button>
      <button data-act="close" style="${btnCss}">閉じる</button>
    </div>
    <div data-role="stage" style="flex:1;position:relative;min-height:0">
      <div data-role="specs" style="position:absolute;right:14px;top:8px;display:none;
        background:rgba(10,14,22,.72);border-radius:14px;padding:10px 12px;font-size:13px;line-height:1.7;max-width:46vw"></div>
      <div data-role="hint" style="position:absolute;left:50%;transform:translateX(-50%);bottom:6px;
        color:#fffd;font-size:13px;text-shadow:0 1px 3px #000;white-space:nowrap"></div>
    </div>
    <div style="padding:4px 14px calc(env(safe-area-inset-bottom) + 12px)">
      <div data-role="name" style="font-size:24px;font-weight:800;text-align:center;text-shadow:0 2px 6px #000"></div>
      <div data-role="grade" style="font-size:13px;text-align:center;color:#fffc;margin:2px 0 8px"></div>
      <div data-role="list" style="display:flex;gap:6px;overflow-x:auto;padding:2px 2px 8px;scrollbar-width:none"></div>
      <div data-role="shopmsg" style="font-size:14px;font-weight:700;text-align:center;
        min-height:20px;color:#ffd75e;text-shadow:0 1px 3px #000"></div>
      <div style="display:flex;gap:8px;justify-content:center;align-items:center;flex-wrap:wrap">
        <button data-act="prev" style="${btnCss}">◀</button>
        <button data-act="detail" style="${btnCss}">詳細・360度</button>
        <button data-act="ride" style="${btnCss};background:#c8102e;font-size:17px;padding:11px 26px">乗車</button>
        <button data-role="sell" data-act="sell" style="${btnCss};display:none">売却</button>
        <button data-act="custom" style="${btnCss};display:none;background:#2e7dc8">カスタム</button>
        <button data-act="next" style="${btnCss}">▶</button>
      </div>
    </div>`;
  document.body.appendChild(el);
  const q = (s) => el.querySelector(s);
  const stageEl = q('[data-role="stage"]');
  const specsEl = q('[data-role="specs"]');
  const hintEl = q('[data-role="hint"]');
  const nameEl = q('[data-role="name"]');
  const walletEl = q('[data-role="wallet"]');
  const gradeEl = q('[data-role="grade"]');
  const listEl = q('[data-role="list"]');
  const shopMsgEl = q('[data-role="shopmsg"]');
  const yen = (n) => `¥${Math.round(n).toLocaleString('ja-JP')}`;
  let confirmAction = null; // 'buy' | 'sell' (2回タップ確認)
  let shopMessage = '';

  const options = () => (kind === 'car' ? carOptions : bikeOptions);
  const current = () => options()[index];
  const specOf = () => (kind === 'car' ? carSpecs : bikeSpecs)[current().id];

  function showPreview() {
    clearPreview();
    previewHolder = new pc.Entity('catalog-preview');
    previewHolder.setLocalEulerAngles(0, rotY, 0);
    stage.addChild(previewHolder);
    createPreview(kind, current().id, previewHolder);
  }

  function refresh(load = true) {
    const o = current(), spec = specOf();
    for (const b of el.querySelectorAll('[data-cat]'))
      b.style.background = b.dataset.cat === kind ? '#c8102e' : '#fff2';
    q('[data-act="fav"]').textContent = favorites.has(`${kind}:${o.id}`) ? '★ お気に入り' : '☆ お気に入り';
    const owned = getOwnership(kind, o.id);
    const price = getPrice(kind, o.id);
    const dev = getDevUnlock() === true;
    walletEl.textContent = (getWallet() || '')
      + (dev ? '・開発解放中' : '');
    nameEl.textContent = `${favorites.has(`${kind}:${o.id}`) ? '★ ' : ''}${o.label}`
      + (owned === true ? '（所有）'
        : owned === false ? (dev ? '（未所有・開発解放）' : '（未所有）') : '');
    gradeEl.textContent = (spec?.grade || '')
      + (price && owned === false ? `　価格 ${yen(price.price)}（推定）` : '')
      + (price && owned === true ? `　売却 ${yen(price.sellPrice)}（推定）` : '');
    const rideBtn = q('[data-act="ride"]');
    if (owned === false && price && !dev) {
      rideBtn.textContent = confirmAction === 'buy'
        ? `本当に購入する？ ${yen(price.price)}`
        : `購入 ${yen(price.price)}（推定）`;
      rideBtn.style.background = price.canAfford ? '#c8102e' : '#666';
    } else {
      rideBtn.textContent = owned === false && dev ? '乗車（開発解放）' : '乗車';
      rideBtn.style.background = '#c8102e';
    }
    const sellBtn = q('[data-role="sell"]');
    if (owned === false && dev && price && onBuy) {
      // 開発解放中も購入は通常どおり可能 (乗車ボタンと分ける)
      sellBtn.style.display = '';
      sellBtn.dataset.act = 'buy';
      sellBtn.textContent = confirmAction === 'buy'
        ? `本当に購入する？ ${yen(price.price)}`
        : `購入 ${yen(price.price)}（推定）`;
    } else if (owned === true && price && onSell) {
      sellBtn.dataset.act = 'sell';
      sellBtn.style.display = '';
      sellBtn.textContent = confirmAction === 'sell'
        ? `本当に売却する？ ${yen(price.sellPrice)}`
        : `売却 ${yen(price.sellPrice)}`;
    } else sellBtn.style.display = 'none';
    const customBtn = q('[data-act="custom"]');
    customBtn.style.display = owned === true && onCustom ? '' : 'none';
    shopMsgEl.textContent = shopMessage;
    specsEl.style.display = detail ? 'block' : 'none';
    specsEl.innerHTML = formatSpecs(kind, spec)
      .map(([k, v]) => `<div><span style="color:#9db8d8">${k}</span>　${v}</div>`).join('');
    hintEl.textContent = detail ? 'ドラッグで360度回転' : '左右スワイプで車両切替';
    q('[data-act="detail"]').textContent = detail ? '一覧へ戻る' : '詳細・360度';
    listEl.innerHTML = '';
    options().forEach((opt, i) => {
      const b = document.createElement('button');
      const own = getOwnership(kind, opt.id);
      const pr = getPrice(kind, opt.id);
      b.textContent = `${favorites.has(`${kind}:${opt.id}`) ? '★' : ''}${opt.label}`
        + (own === true ? '・所有'
          : own === false && dev ? '・開発解放'
            : own === false && pr ? `・${yen(pr.price)}` : '');
      b.style.cssText = btnCss + `;white-space:nowrap;font-size:13px;padding:7px 12px;min-height:36px;`
        + (i === index ? 'background:#c8102e' : '');
      b.addEventListener('click', () => {
        index = i; confirmAction = null; shopMessage = ''; refresh();
      });
      listEl.appendChild(b);
    });
    listEl.children[index]?.scrollIntoView({ inline: 'center', block: 'nearest' });
    if (load) showPreview();
  }

  function move(delta) {
    index = nextIndex(index, delta, options().length);
    confirmAction = null; shopMessage = '';
    refresh();
  }
  const SHOP_REASONS = {
    'insufficient-funds': '残高不足で購入できません',
    'already-owned': 'すでに所有しています',
    'garage-full': 'ガレージが満杯です',
    'last-vehicle': '最後の1台は売却できません',
    'not-owned': '所有していない車両です',
    'driving': '走行中は売却できません（停車してください）',
    'duplicate': '処理済みです',
  };
  function shopResult(r, okText) {
    confirmAction = null;
    shopMessage = r?.ok ? okText
      : (SHOP_REASONS[r?.reason] || '処理できませんでした');
    refresh(false);
  }

  el.addEventListener('click', (e) => {
    const cat = e.target.closest('[data-cat]')?.dataset.cat;
    if (cat && cat !== kind) {
      kind = cat;
      confirmAction = null; shopMessage = '';
      const cur = getCurrent();
      index = Math.max(0, options().findIndex((o) => o.id === (kind === 'car' ? cur.carId : cur.bikeId)));
      refresh();
      return;
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') close();
    else if (act === 'prev') move(-1);
    else if (act === 'next') move(1);
    else if (act === 'detail') { detail = !detail; refresh(false); }
    else if (act === 'fav') {
      const key = `${kind}:${current().id}`;
      if (favorites.has(key)) favorites.delete(key); else favorites.add(key);
      try { localStorage.setItem(FAV_KEY, JSON.stringify([...favorites])); } catch { /* 保存できなくても切替は効く */ }
      refresh(false);
    } else if (act === 'ride' || act === 'buy') {
      const o = current();
      const owned = getOwnership(kind, o.id);
      // 開発解放中の乗車は購入を経由しない (購入は act='buy')
      if (act === 'ride' && owned === false && getDevUnlock() === true) {
        close();
        onRide(kind, o.id);
        return;
      }
      if (owned === false && onBuy) { // 未所有: 購入 (2回タップ確認)
        if (confirmAction !== 'buy') {
          confirmAction = 'buy';
          const price = getPrice(kind, o.id);
          shopMessage = price && !price.canAfford
            ? `残高不足です（価格 ${yen(price.price)}・推定）`
            : 'もう一度タップで購入を確定します';
          refresh(false);
          return;
        }
        const r = onBuy(kind, o.id);
        shopResult(r, '購入しました。そのまま乗車できます');
        return;
      }
      close();
      onRide(kind, o.id); // 乗車切替＋最後に乗っていた車両の保存は main 側
    } else if (act === 'custom') {
      // Phase 4: 所有車両のカスタマイズ (未所有ではボタン自体が出ない)
      if (onCustom && getOwnership(kind, current().id) === true)
        onCustom(kind, current().id);
    } else if (act === 'sell') {
      const o = current();
      if (!onSell) return;
      if (confirmAction !== 'sell') {
        confirmAction = 'sell';
        shopMessage = 'もう一度タップで売却を確定します';
        refresh(false);
        return;
      }
      const r = onSell(kind, o.id);
      shopResult(r, r?.ok ? `売却しました（${yen(r.price)}）` : '');
    }
  });

  // スワイプ (一覧) / ドラッグ回転 (詳細)
  let drag = null;
  stageEl.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, t: performance.now(), rot: rotY, moved: false };
    stageEl.setPointerCapture(e.pointerId);
  });
  stageEl.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (Math.abs(dx) > 6) drag.moved = true;
    if (detail) {
      rotY = drag.rot + dx * 0.45;
      previewHolder?.setLocalEulerAngles(0, rotY, 0);
    }
  });
  stageEl.addEventListener('pointerup', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dt = performance.now() - drag.t;
    drag = null;
    if (!detail && Math.abs(dx) > 48 && dt < 600) move(dx < 0 ? 1 : -1);
  });
  stageEl.addEventListener('pointercancel', () => { drag = null; });

  function open() {
    const cur = getCurrent();
    kind = cur.kind === 'bike' ? 'bike' : 'car';
    index = Math.max(0, options().findIndex((o) => o.id === (kind === 'car' ? cur.carId : cur.bikeId)));
    detail = false;
    confirmAction = null; shopMessage = '';
    rotY = -35;
    openState = true;
    stage.enabled = true;
    el.style.display = 'flex';
    refresh();
  }
  function close() {
    openState = false;
    el.style.display = 'none';
    stage.enabled = false;
    clearPreview();
  }
  function update() {
    if (!openState) return;
    const dist = kind === 'car' ? 8.6 : 5.2;
    camera.camera.fov = 45;
    camera.setPosition(CATALOG_STAGE.x, 2.1, CATALOG_STAGE.z + dist);
    camera.lookAt(CATALOG_STAGE.x, 0.75, CATALOG_STAGE.z);
  }

  return { open, close, update, refresh: () => refresh(false),
    get isOpen() { return openState; } };
}
