// 全体マップ＋目的地設定（ChatGPT仕様をClaudeが補完実装。PDFに回答コードが無かったため）
// 座標: X東+ Z南+ 1=1m、heading 0=北(-Z)。外部ライブラリなし。
import { capCache } from './core/model-lru.js?v=openworldlife1';
export const BIGMAP_MIN_RADIUS = 200;
export const BIGMAP_TILE_CACHE_CAP = 300; // Phase 8: 区画キャッシュ上限
export const BIGMAP_MAX_RADIUS = 15000;
export const clampRadius = (r) => Math.min(BIGMAP_MAX_RADIUS, Math.max(BIGMAP_MIN_RADIUS, r));
// 画面(px)→ワールド。view {cx,cz中心ワールド, radius表示半径m, w,h px}
export function screenToWorld(px, py, view) {
  const s = (Math.min(view.w, view.h) / 2) / view.radius;
  return { x: view.cx + (px - view.w / 2) / s, z: view.cz + (py - view.h / 2) / s };
}
export function worldToScreen(x, z, view) {
  const s = (Math.min(view.w, view.h) / 2) / view.radius;
  return [view.w / 2 + (x - view.cx) * s, view.h / 2 + (z - view.cz) * s];
}
// 目的地の距離と、進行方向基準の方位（正面0°、右+90°、左-90°、後ろ±180°）
export function destinationBearing(pos, headingDeg, dest) {
  const dx = dest.x - pos.x, dz = dest.z - pos.z;
  const dist = Math.hypot(dx, dz);
  const absDeg = Math.atan2(-dx, -dz) * 180 / Math.PI; // headingと同じ規約
  let rel = ((headingDeg - absDeg + 540) % 360) - 180; // headingは左旋回で増える規約のため右が+
  return { dist, bearingDeg: rel, absDeg };
}
export function formatDistance(m) {
  return m >= 1000 ? `${(m / 1000).toFixed(m >= 10000 ? 0 : 1)}km` : `${Math.round(m)}m`;
}
export const ARRIVE_RADIUS = 30;
export const hasArrived = (pos, dest) => !!dest && Math.hypot(dest.x - pos.x, dest.z - pos.z) <= ARRIVE_RADIUS;

const ROAD_W = { motorway: 14, trunk: 12, primary: 10, secondary: 8, tertiary: 7, unclassified: 6, residential: 6, service: 4, track: 3, path: 2, footway: 2, cycleway: 2.5, pedestrian: 4, living_street: 5 };
const MAJOR = new Set(['motorway', 'trunk', 'primary', 'secondary']);

export function createBigMap({ fetchTile, stations = [], onSetDestination, onClose,
  getSpots = null } = {}) {
  const root = document.createElement('div');
  root.style.cssText = 'position:fixed;inset:0;z-index:40;display:none;background:#1d2b22;touch-action:none';
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;touch-action:none';
  root.appendChild(canvas);
  const bar = document.createElement('div');
  bar.style.cssText = 'position:absolute;left:0;right:0;bottom:calc(env(safe-area-inset-bottom) + 10px);display:flex;gap:8px;justify-content:center;padding:0 10px;box-sizing:border-box';
  const mkBtn = (text) => {
    const b = document.createElement('button');
    b.textContent = text;
    b.style.cssText = 'min-height:48px;min-width:44px;padding:10px 16px;border:0;border-radius:999px;background:#000c;color:#fff;font-size:15px;touch-action:manipulation';
    bar.appendChild(b);
    return b;
  };
  const setBtn = mkBtn('目的地に設定');
  const clearBtn = mkBtn('目的地を消す');
  const closeBtn = mkBtn('閉じる');
  root.appendChild(bar);
  const zoomBox = document.createElement('div');
  zoomBox.style.cssText = 'position:absolute;right:calc(env(safe-area-inset-right) + 12px);top:calc(env(safe-area-inset-top) + 12px);display:flex;flex-direction:column;gap:8px';
  const mkZoom = (t) => {
    const b = document.createElement('button');
    b.textContent = t;
    b.style.cssText = 'width:48px;height:48px;border:0;border-radius:50%;background:#000c;color:#fff;font-size:22px;touch-action:manipulation';
    zoomBox.appendChild(b);
    return b;
  };
  const zoomIn = mkZoom('＋'), zoomOut = mkZoom('−');
  root.appendChild(zoomBox);
  const info = document.createElement('div');
  info.style.cssText = 'position:absolute;left:calc(env(safe-area-inset-left) + 12px);top:calc(env(safe-area-inset-top) + 12px);background:#000a;color:#fff;font-size:13px;padding:7px 12px;border-radius:999px;pointer-events:none';
  root.appendChild(info);
  document.body.appendChild(root);

  const g = canvas.getContext('2d');
  const view = { cx: 0, cz: 0, radius: 1000, w: 300, h: 300 };
  let openFlag = false, pos = { x: 0, z: 0 }, heading = 0, destination = null, pin = null;
  const cache = new Map(); // "cx,cz" -> lines | null(読込中)
  let fetchChain = Promise.resolve();

  function ensureTiles() {
    if (!fetchTile) return;
    const cx0 = Math.floor((view.cx - view.radius) / 500), cx1 = Math.floor((view.cx + view.radius) / 500);
    const cz0 = Math.floor((view.cz - view.radius) / 500), cz1 = Math.floor((view.cz + view.radius) / 500);
    if ((cx1 - cx0 + 1) * (cz1 - cz0 + 1) > 900) return; // 広域は中心付近だけ（負荷上限）
    for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
      const key = `${cx},${cz}`;
      if (cache.has(key)) continue;
      cache.set(key, null);
      fetchChain = fetchChain.then(async () => {
        try {
          const tile = await fetchTile(cx, cz);
          if (!tile) { cache.delete(key); return; }
          const lines = [];
          for (const f of tile.features || []) {
            if (!f.pts || f.pts.length < 2) continue;
            const tg = f.tags || {};
            if (f.kind === 'highway') lines.push({ kind: 'road', w: ROAD_W[tg.highway] || 5, major: MAJOR.has(tg.highway), p: f.pts });
            else if (f.kind === 'railway' && tg.railway === 'rail') lines.push({ kind: 'rail', w: 3.6, major: true, p: f.pts });
            else if (f.kind === 'waterway') lines.push({ kind: 'water', w: 5, major: true, p: f.pts });
          }
          cache.set(key, lines);
          capCache(cache, BIGMAP_TILE_CACHE_CAP);
          if (openFlag) draw();
        } catch { cache.delete(key); }
      });
    }
  }

  function draw() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = root.clientWidth, h = root.clientHeight;
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) { canvas.width = w * dpr; canvas.height = h * dpr; }
    view.w = w; view.h = h;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#243528'; g.fillRect(0, 0, w, h);
    const s = (Math.min(w, h) / 2) / view.radius;
    const majorOnly = view.radius > 3000;
    const drawLine = (l) => {
      if (majorOnly && !l.major) return;
      g.beginPath();
      let started = false, lx = 0, ly = 0;
      for (const [x, z] of l.p) {
        const [mx, my] = worldToScreen(x, z, view);
        if (mx < -60 || mx > w + 60 || my < -60 || my > h + 60) { started = false; continue; }
        if (!started) { g.moveTo(mx, my); started = true; lx = mx; ly = my; }
        else if (Math.hypot(mx - lx, my - ly) >= 1.5) { g.lineTo(mx, my); lx = mx; ly = my; }
      }
      if (l.kind === 'water') { g.strokeStyle = 'rgba(90,160,220,0.9)'; g.lineWidth = Math.max(2, l.w * s); }
      else if (l.kind === 'rail') { g.strokeStyle = 'rgba(200,200,200,0.85)'; g.lineWidth = Math.max(1.5, l.w * s * 0.6); }
      else { g.strokeStyle = l.w >= 8 ? 'rgba(255,235,190,0.95)' : 'rgba(240,240,240,0.88)'; g.lineWidth = Math.max(1.2, l.w * s); }
      g.lineCap = 'round'; g.lineJoin = 'round';
      g.stroke();
    };
    for (const kind of ['water', 'rail', 'road'])
      for (const lines of cache.values()) if (lines)
        for (const l of lines) if (l.kind === kind) drawLine(l);
    // 駅
    for (const st of stations) {
      const [mx, my] = worldToScreen(st.x, st.z, view);
      if (mx < -40 || mx > w + 40 || my < -40 || my > h + 40) continue;
      g.fillStyle = '#ffd34d';
      g.beginPath(); g.arc(mx, my, 4, 0, Math.PI * 2); g.fill();
      if (view.radius <= 5000) {
        g.fillStyle = '#fff'; g.font = '12px system-ui,sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
        g.shadowColor = '#000'; g.shadowBlur = 3;
        g.fillText(st.name, mx + 7, my);
        g.shadowBlur = 0;
      }
    }
    // Phase 6 探索スポット: 発見済み=金色★+名前、未発見=灰色? (名前なし)
    // getSpots は main が探索状態から作るマーカー一覧を返す。
    for (const sp of getSpots?.() || []) {
      const [mx, my] = worldToScreen(sp.x, sp.z, view);
      if (mx < -40 || mx > w + 40 || my < -40 || my > h + 40) continue;
      if (sp.discovered) {
        g.fillStyle = sp.favorite ? '#ff8ac2' : '#ffd34d';
        g.font = 'bold 15px system-ui,sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.shadowColor = '#000'; g.shadowBlur = 3;
        g.fillText('★', mx, my);
        if (view.radius <= 3000 && sp.label) {
          g.fillStyle = '#fff'; g.font = '11px system-ui,sans-serif';
          g.textAlign = 'left';
          g.fillText(sp.label, mx + 9, my);
        }
        g.shadowBlur = 0;
      } else {
        g.fillStyle = 'rgba(200,200,200,0.85)';
        g.beginPath(); g.arc(mx, my, 7, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#333'; g.font = 'bold 10px system-ui,sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('?', mx, my);
        if (view.radius <= 3000 && sp.label) {
          g.fillStyle = '#ddd'; g.font = '11px system-ui,sans-serif';
          g.textAlign = 'left'; g.shadowColor = '#000'; g.shadowBlur = 3;
          g.fillText(sp.label, mx + 9, my);
          g.shadowBlur = 0;
        }
      }
    }
    const drawPin = (p, color) => {
      const [mx, my] = worldToScreen(p.x, p.z, view);
      g.fillStyle = color;
      g.beginPath(); g.arc(mx, my - 14, 9, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.moveTo(mx - 7, my - 8); g.lineTo(mx + 7, my - 8); g.lineTo(mx, my + 2); g.closePath(); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(mx, my - 14, 3.5, 0, Math.PI * 2); g.fill();
    };
    if (destination) {
      const [ax, ay] = worldToScreen(pos.x, pos.z, view);
      const [bx, by] = worldToScreen(destination.x, destination.z, view);
      g.strokeStyle = 'rgba(255,90,90,0.9)'; g.lineWidth = 2.5; g.setLineDash([8, 7]);
      g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke(); g.setLineDash([]);
      drawPin(destination, '#e33');
    }
    if (pin) drawPin(pin, '#f90');
    // 現在地矢印
    const [px, py] = worldToScreen(pos.x, pos.z, view);
    const rad = heading * Math.PI / 180;
    const dx = -Math.sin(rad), dy = -Math.cos(rad);
    g.beginPath();
    g.moveTo(px + dx * 16, py + dy * 16);
    g.lineTo(px - dx * 10 - dy * 9, py - dy * 10 + dx * 9);
    g.lineTo(px - dx * 4, py - dy * 4);
    g.lineTo(px - dx * 10 + dy * 9, py - dy * 10 - dx * 9);
    g.closePath();
    g.fillStyle = '#ff4d4d'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
    // 北・縮尺
    g.fillStyle = '#fff'; g.font = 'bold 16px system-ui,sans-serif'; g.textAlign = 'center';
    g.fillText('N↑', w / 2, 26);
    const target = pin || destination;
    info.textContent = `半径${formatDistance(view.radius)}`
      + (target ? ` / 目的地まで${formatDistance(Math.hypot(target.x - pos.x, target.z - pos.z))}（直線）` : ' / タップでピンを置く');
    setBtn.style.opacity = pin ? '1' : '0.45';
  }

  // ドラッグでパン、ピンチでズーム、小さい移動のタップでピン
  const pointers = new Map();
  let dragStart = null, pinchDist = 0, pinchRadius = 1000, moved = 0, downAt = 0;
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    canvas.setPointerCapture?.(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 1) { dragStart = { x: e.clientX, y: e.clientY, cx: view.cx, cz: view.cz }; moved = 0; downAt = Date.now(); }
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchDist = Math.hypot(a[0] - b[0], a[1] - b[1]); pinchRadius = view.radius;
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    e.preventDefault(); e.stopPropagation();
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (d > 0 && pinchDist > 0) { view.radius = clampRadius(pinchRadius * pinchDist / d); draw(); }
      moved = 99;
    } else if (dragStart) {
      const s = (Math.min(view.w, view.h) / 2) / view.radius;
      moved = Math.max(moved, Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y));
      view.cx = dragStart.cx - (e.clientX - dragStart.x) / s;
      view.cz = dragStart.cz - (e.clientY - dragStart.y) / s;
      draw();
    }
  });
  const endPointer = (e) => {
    const wasTap = pointers.size === 1 && moved < 10 && Date.now() - downAt < 400;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchDist = 0;
    if (wasTap && e.type === 'pointerup') {
      const r = canvas.getBoundingClientRect();
      pin = screenToWorld(e.clientX - r.left, e.clientY - r.top, view);
      draw();
    }
    if (pointers.size === 0) { dragStart = null; ensureTiles(); draw(); }
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault(); e.stopPropagation();
    view.radius = clampRadius(view.radius * (e.deltaY > 0 ? 1.2 : 1 / 1.2));
    ensureTiles(); draw();
  }, { passive: false });
  root.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

  const tapBtn = (el, fn) => el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); fn(); });
  tapBtn(zoomIn, () => { view.radius = clampRadius(view.radius / 1.5); ensureTiles(); draw(); });
  tapBtn(zoomOut, () => { view.radius = clampRadius(view.radius * 1.5); ensureTiles(); draw(); });
  tapBtn(setBtn, () => { if (!pin) return; destination = pin; pin = null; onSetDestination?.({ ...destination }); close(); });
  tapBtn(clearBtn, () => { destination = null; pin = null; onSetDestination?.(null); draw(); });
  tapBtn(closeBtn, () => close());

  function open(p, h, dest) {
    pos = { x: p.x, z: p.z }; heading = h || 0;
    if (dest !== undefined) destination = dest;
    pin = null;
    view.cx = pos.x; view.cz = pos.z; view.radius = 1000;
    openFlag = true;
    root.style.display = 'block';
    ensureTiles();
    draw();
  }
  function close() {
    if (!openFlag) return;
    openFlag = false;
    root.style.display = 'none';
    onClose?.();
  }
  return {
    open, close,
    isOpen: () => openFlag,
    setDestination(dest) { destination = dest; if (openFlag) draw(); },
    update(p, h) { pos = { x: p.x, z: p.z }; heading = h || 0; if (openFlag) draw(); },
  };
}
