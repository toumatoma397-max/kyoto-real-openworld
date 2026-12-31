// フォトモード (Phase 5)。一時停止して自由カメラで撮影する。
// ドラッグで回転、ピンチ/ボタンでズーム、時間・天候の一時変更、
// 撮影して画像保存 (ダウンロード + プレビュー表示)。
// 終了時に時間・天候とカメラを元の状態へ戻す (main側が復帰させる)。
// 操作はフォトモード専用レイヤーで受け、既存の走行操作と競合しない。

// 自由カメラの姿勢 (純粋関数)。target を中心に yaw/pitch/dist で回る。
export function photoCameraPose(target, yawDeg, pitchDeg, dist) {
  const yaw = yawDeg * Math.PI / 180;
  const pitch = Math.max(-10, Math.min(70, pitchDeg)) * Math.PI / 180;
  const d = Math.max(2, Math.min(60, dist));
  return {
    pos: [
      target.x + Math.sin(yaw) * Math.cos(pitch) * d,
      target.y + 1.2 + Math.sin(pitch) * d,
      target.z + Math.cos(yaw) * Math.cos(pitch) * d,
    ],
    look: [target.x, target.y + 1.0, target.z],
    dist: d,
  };
}
export const clampPhotoDist = (d) => Math.max(2, Math.min(60, d));
export const clampPhotoPitch = (p) => Math.max(-10, Math.min(70, p));

export function createPhotoMode({ getTarget, onTimeCycle, onWeatherCycle,
  getTimeLabel, getWeatherLabel, onEnter, onExit, capture }) {
  const el = document.createElement('div');
  el.id = 'photoMode';
  el.style.cssText = 'position:fixed;inset:0;z-index:34;display:none;'
    + 'font-family:sans-serif;color:#fff;touch-action:none;'
    + 'user-select:none;-webkit-user-select:none';
  const btnCss = 'border:0;border-radius:999px;background:#000a;color:#fff;'
    + 'padding:10px 16px;font-size:14px;font-weight:700;min-height:44px';
  el.innerHTML = `
    <div style="position:absolute;top:calc(env(safe-area-inset-top) + 10px);
      left:12px;right:12px;display:flex;gap:8px;align-items:center">
      <div style="font-size:16px;font-weight:800;text-shadow:0 1px 4px #000">
        フォトモード（一時停止中）</div>
      <div style="flex:1"></div>
      <button data-act="time" style="${btnCss}"></button>
      <button data-act="weather" style="${btnCss}"></button>
      <button data-act="close" style="${btnCss}">終了</button>
    </div>
    <div data-role="hint" style="position:absolute;left:50%;
      transform:translateX(-50%);bottom:calc(env(safe-area-inset-bottom) + 86px);
      font-size:13px;text-shadow:0 1px 4px #000;white-space:nowrap">
      ドラッグで回転 / ピンチでズーム</div>
    <div style="position:absolute;left:12px;right:12px;
      bottom:calc(env(safe-area-inset-bottom) + 16px);
      display:flex;gap:8px;align-items:center;justify-content:center">
      <button data-act="zoomout" style="${btnCss}">－ ズーム</button>
      <button data-act="shoot" style="${btnCss};background:#c8102e;
        font-size:17px;padding:12px 30px">撮影する</button>
      <button data-act="zoomin" style="${btnCss}">＋ ズーム</button>
    </div>
    <div data-role="preview" style="position:absolute;inset:0;display:none;
      flex-direction:column;align-items:center;justify-content:center;
      gap:12px;background:rgba(0,0,0,.82);padding:18px">
      <img data-role="img" alt="撮影した写真"
        style="max-width:92vw;max-height:62dvh;border-radius:12px">
      <div style="font-size:13px;text-align:center">
        画像を長押しで保存できます（ダウンロードも開始しました）</div>
      <div style="display:flex;gap:8px">
        <a data-role="download" download="kyoto-ride-photo.png"
          style="${btnCss};background:#2e7dc8;text-decoration:none;
          display:inline-flex;align-items:center">ダウンロード</a>
        <button data-act="back" style="${btnCss}">撮影に戻る</button>
      </div>
    </div>`;
  document.body.appendChild(el);
  const q = (s) => el.querySelector(s);
  let openState = false;
  let yaw = 0, pitch = 14, dist = 9;
  let lastUrl = null;

  function refreshLabels() {
    q('[data-act="time"]').textContent = `時間：${getTimeLabel()}`;
    q('[data-act="weather"]').textContent = `天候：${getWeatherLabel()}`;
  }
  el.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') close();
    else if (act === 'time') { onTimeCycle(); refreshLabels(); }
    else if (act === 'weather') { onWeatherCycle(); refreshLabels(); }
    else if (act === 'zoomin') dist = clampPhotoDist(dist * 0.8);
    else if (act === 'zoomout') dist = clampPhotoDist(dist * 1.25);
    else if (act === 'back') q('[data-role="preview"]').style.display = 'none';
    else if (act === 'shoot') shoot();
  });
  // ドラッグ回転 / ピンチズーム (専用レイヤーで受ける)
  const pointers = new Map();
  let pinchDist = 0;
  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button,a')) return;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    el.setPointerCapture(e.pointerId);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchDist = Math.hypot(a[0] - b[0], a[1] - b[1]);
    }
  });
  el.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    const prev = pointers.get(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinchDist > 0 && d > 0) dist = clampPhotoDist(dist * pinchDist / d);
      pinchDist = d;
    } else if (pointers.size === 1) {
      yaw -= (e.clientX - prev[0]) * 0.35;
      pitch = clampPhotoPitch(pitch + (e.clientY - prev[1]) * 0.25);
    }
  });
  const endPointer = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchDist = 0;
  };
  el.addEventListener('pointerup', endPointer);
  el.addEventListener('pointercancel', endPointer);
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    dist = clampPhotoDist(dist * (e.deltaY > 0 ? 1.1 : 0.9));
  }, { passive: false });

  async function shoot() {
    const blob = await capture();
    if (!blob) return;
    if (lastUrl) URL.revokeObjectURL(lastUrl);
    lastUrl = URL.createObjectURL(blob);
    q('[data-role="img"]').src = lastUrl;
    const link = q('[data-role="download"]');
    link.href = lastUrl;
    q('[data-role="preview"]').style.display = 'flex';
    // ダウンロードも開始する (iOSではプレビューの長押し保存が確実)
    link.click();
  }

  function open(initialYaw = 0) {
    yaw = initialYaw; pitch = 14; dist = 9;
    openState = true;
    el.style.display = 'block';
    q('[data-role="preview"]').style.display = 'none';
    refreshLabels();
    onEnter?.();
  }
  function close() {
    openState = false;
    el.style.display = 'none';
    onExit?.();
  }
  // main の更新ループから呼ぶ。カメラを自由カメラ姿勢へ写す。
  function updateCamera(camera) {
    if (!openState) return;
    const pose = photoCameraPose(getTarget(), yaw, pitch, dist);
    camera.camera.fov = 55;
    camera.setPosition(...pose.pos);
    camera.lookAt(...pose.look);
  }
  return { open, close, updateCamera, refreshLabels,
    get isOpen() { return openState; },
    get state() { return { yaw, pitch, dist }; } };
}
