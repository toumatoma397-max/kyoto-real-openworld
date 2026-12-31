// ミニマップ（北固定・プレイヤー中心）。
// 表示半径は25〜900m。現在の3x3窓（world）で足りない広域表示では、
// 市全域ローダーの区画を裏で読んで道路・線路・水路だけ補う。
import { capCache } from './core/model-lru.js?v=openworldlife1';
export const MIN_RANGE = 25;
export const MINIMAP_TILE_CACHE_CAP = 120; // Phase 8: 区画キャッシュ上限
export const MAX_RANGE = 900;
export const RANGES = [25, 50, 100, 200, 300, 450, 650, 900];

export const clampRange = (r) => Math.min(MAX_RANGE, Math.max(MIN_RANGE, r));
export function stepRange(r, dir) {
  if (dir > 0) return RANGES.find((v) => v > r + 1) ?? MAX_RANGE; // 拡大=半径を小さく
  return [...RANGES].reverse().find((v) => v < r - 1) ?? MIN_RANGE;
}
// heading: 度、0=北(-Z)。画面座標（x右・y下）での進行方向
export function headingVector(headingDeg) {
  const rad = headingDeg * Math.PI / 180;
  return [-Math.sin(rad), -Math.cos(rad)];
}
// ワールド座標→ミニマップ座標（中心cx,cy、半径range mがradiusPxに対応）
export function worldToMap(x, z, px, pz, range, cx, cy, radiusPx) {
  const s = radiusPx / range;
  return [cx + (x - px) * s, cy + (z - pz) * s];
}

const ROAD_W = { motorway: 14, trunk: 12, primary: 10, secondary: 8, tertiary: 7, unclassified: 6, residential: 6, service: 4, track: 3, path: 2, footway: 2, cycleway: 2.5, pedestrian: 4, living_street: 5 };

export function createMinimap({ canvas, label, zoomIn, zoomOut, fetchTile, onTap,
  getSpots = null }) {
  const g = canvas.getContext('2d');
  let range = 200;
  let destination = null;
  let dirty = true;
  let timer = 0;
  let lastX = Infinity, lastZ = Infinity, lastHeading = Infinity;
  const extra = new Map(); // "cx,cz" -> {lines} | null(読込中/なし)
  let fetchChain = Promise.resolve();
  let lastFetchTry = 0;

  const setRange = (r) => {
    range = clampRange(Math.round(r));
    label.textContent = `半径${range}m`;
    dirty = true;
  };
  setRange(range);

  const tap = (el, fn) => {
    let last = 0;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      const now = Date.now();
      if (now - last < 250) return;
      last = now;
      fn();
    });
  };
  tap(zoomIn, () => setRange(stepRange(range, -1)));   // ＋ = 拡大（半径小）
  tap(zoomOut, () => setRange(stepRange(range, 1)));   // − = 縮小（半径大）
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    setRange(range * (e.deltaY > 0 ? 1.2 : 1 / 1.2));
  }, { passive: false });
  // ピンチで連続ズーム
  const pointers = new Map();
  let pinchDist = 0, pinchRange = range;
  let downInfo = null;
  canvas.addEventListener('pointerdown', (e) => {
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 1) downInfo = { x: e.clientX, y: e.clientY, t: Date.now() };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (!pinchDist) { pinchDist = d; pinchRange = range; }
      else if (d > 0) setRange(pinchRange * pinchDist / d);
    }
  });
  const endPointer = (e) => {
    const wasTap = downInfo && pointers.size === 1 && e.type === 'pointerup'
      && Math.hypot(e.clientX - downInfo.x, e.clientY - downInfo.y) < 10 && Date.now() - downInfo.t < 400;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchDist = 0;
    if (pointers.size === 0) downInfo = null;
    if (wasTap) onTap?.();
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  // 広域表示で窓の外に出る区画を裏読み（1区画ずつ直列・失敗したら次回再試行）
  function ensureExtra(pos) {
    if (!fetchTile || range <= 450) return;
    const now = performance.now();
    if (now - lastFetchTry < 1000) return;
    lastFetchTry = now;
    const cx0 = Math.ceil((pos.x - range - 250) / 500), cx1 = Math.floor((pos.x + range + 250) / 500);
    const cz0 = Math.ceil((pos.z - range - 250) / 500), cz1 = Math.floor((pos.z + range + 250) / 500);
    for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
      const key = `${cx},${cz}`;
      if (extra.has(key)) continue;
      extra.set(key, null);
      fetchChain = fetchChain.then(async () => {
        try {
          const tile = await fetchTile(cx, cz);
          if (!tile) { extra.delete(key); return; } // 市域外/未準備は次回再判定
          const lines = [];
          for (const f of tile.features) {
            if (!f.pts || f.pts.length < 2) continue;
            const tg = f.tags || {};
            if (f.kind === 'highway') lines.push({ id: f.id, kind: 'road', w: ROAD_W[tg.highway] || 5, p: f.pts });
            else if (f.kind === 'railway' && tg.railway === 'rail') lines.push({ id: f.id, kind: 'rail', w: 3.6, p: f.pts });
            else if (f.kind === 'waterway') lines.push({ id: f.id, kind: 'water', w: 4, p: f.pts });
          }
          extra.set(key, { lines });
          capCache(extra, MINIMAP_TILE_CACHE_CAP);
          dirty = true;
        } catch { extra.delete(key); }
      });
    }
  }

  function draw(pos, heading, world) {
    const W = canvas.width, H = canvas.height;
    const cx = W / 2, cy = H / 2, R = Math.min(W, H) / 2 - 4;
    const s = R / range;
    g.clearRect(0, 0, W, H);
    g.save();
    g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.clip();
    g.fillStyle = 'rgba(38,52,40,0.88)';
    g.fillRect(0, 0, W, H);

    const inView = (x, z, m = 0) => Math.abs(x - pos.x) <= range + m && Math.abs(z - pos.z) <= range + m;
    const path = (pts) => {
      g.beginPath();
      let started = false, lx = 0, ly = 0;
      for (const [x, z] of pts) {
        const [mx, my] = worldToMap(x, z, pos.x, pos.z, range, cx, cy, R);
        if (!started) { g.moveTo(mx, my); started = true; lx = mx; ly = my; }
        else if (Math.hypot(mx - lx, my - ly) >= 1.5) { g.lineTo(mx, my); lx = mx; ly = my; }
      }
      return started;
    };
    const drawLine = (l) => {
      if (!l.p.some(([x, z]) => inView(x, z, 60))) return;
      if (l.kind === 'water') { g.strokeStyle = 'rgba(90,160,220,0.9)'; g.lineWidth = Math.max(2, l.w * s); }
      else if (l.kind === 'rail') { g.strokeStyle = 'rgba(200,200,200,0.85)'; g.lineWidth = Math.max(1.5, l.w * s * 0.6); }
      else { g.strokeStyle = l.w >= 8 ? 'rgba(255,235,190,0.95)' : 'rgba(240,240,240,0.9)'; g.lineWidth = Math.max(1.2, l.w * s); }
      g.lineCap = 'round'; g.lineJoin = 'round';
      if (path(l.p)) g.stroke();
    };

    // 窓の外の補完（worldと重複するidは描かない）
    if (range > 450) {
      const seen = new Set();
      for (const l of world?.lines || []) seen.add(l.id);
      for (const tile of extra.values()) if (tile)
        for (const l of tile.lines) if (!seen.has(l.id)) { seen.add(l.id); drawLine(l); }
    }
    // 建物は近距離だけ（広域では潰れて見にくい＋重い）
    if (range <= 300 && world?.buildings) {
      g.fillStyle = 'rgba(210,190,160,0.75)';
      for (const b of world.buildings) {
        if (!inView((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2, 40)) continue;
        for (const ring of b.outer) if (path(ring)) { g.closePath(); g.fill(); }
      }
    }
    for (const kind of ['water', 'rail', 'road'])
      for (const l of world?.lines || []) if (l.kind === kind) drawLine(l);

    // 亀岡駅の目印（原点=南口T字路）
    if (inView(0, 0)) {
      const [mx, my] = worldToMap(0, 0, pos.x, pos.z, range, cx, cy, R);
      g.fillStyle = '#ffd34d';
      g.beginPath(); g.arc(mx, my, 5, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = 1.5; g.stroke();
      if (range >= 100) {
        g.fillStyle = '#fff'; g.font = 'bold 17px system-ui,sans-serif';
        g.textAlign = 'left'; g.textBaseline = 'middle';
        g.shadowColor = '#000'; g.shadowBlur = 3;
        g.fillText('亀岡駅', mx + 8, my);
        g.shadowBlur = 0;
      }
    }
    // Phase 6 探索スポット: 発見済み=金色点、未発見=灰色? (名前なし)
    for (const sp of getSpots?.() || []) {
      if (!inView(sp.x, sp.z)) continue;
      const [mx, my] = worldToMap(sp.x, sp.z, pos.x, pos.z, range, cx, cy, R);
      if (Math.hypot(mx - cx, my - cy) > R - 8) continue;
      if (sp.discovered) {
        g.fillStyle = sp.favorite ? '#ff8ac2' : '#ffd34d';
        g.beginPath(); g.arc(mx, my, 5, 0, Math.PI * 2); g.fill();
        g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = 1.5; g.stroke();
      } else {
        g.fillStyle = 'rgba(210,210,210,0.9)';
        g.beginPath(); g.arc(mx, my, 6, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#333'; g.font = 'bold 9px system-ui,sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('?', mx, my);
      }
    }
    // 半径リング
    g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 1;
    g.beginPath(); g.arc(cx, cy, R / 2, 0, Math.PI * 2); g.stroke();
    g.restore();

    // 外枠と北
    g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 2.5;
    g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#fff'; g.font = 'bold 19px system-ui,sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = '#000'; g.shadowBlur = 3;
    g.fillText('N', cx, cy - R + 14);
    g.shadowBlur = 0;

    // 目的地ピン（範囲外は縁に方向矢印）
    if (destination) {
      const [mx, my] = worldToMap(destination.x, destination.z, pos.x, pos.z, range, cx, cy, R);
      const ddx = mx - cx, ddy = my - cy, dd = Math.hypot(ddx, ddy);
      if (dd <= R - 12) {
        g.fillStyle = '#e33';
        g.beginPath(); g.arc(mx, my - 10, 8, 0, Math.PI * 2); g.fill();
        g.beginPath(); g.moveTo(mx - 6, my - 5); g.lineTo(mx + 6, my - 5); g.lineTo(mx, my + 3); g.closePath(); g.fill();
        g.fillStyle = '#fff'; g.beginPath(); g.arc(mx, my - 10, 3, 0, Math.PI * 2); g.fill();
      } else if (dd > 0) {
        const ex = cx + ddx / dd * (R - 16), ey = cy + ddy / dd * (R - 16);
        const ang = Math.atan2(ddy, ddx);
        g.save(); g.translate(ex, ey); g.rotate(ang);
        g.beginPath(); g.moveTo(11, 0); g.lineTo(-7, -8); g.lineTo(-7, 8); g.closePath();
        g.fillStyle = '#e33'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke();
        g.restore();
      }
    }
    // プレイヤー矢印（中心・進行方向）
    const [dx, dy] = headingVector(heading);
    const px2 = -dy, py2 = dx;
    g.beginPath();
    g.moveTo(cx + dx * 15, cy + dy * 15);
    g.lineTo(cx - dx * 9 + px2 * 8, cy - dy * 9 + py2 * 8);
    g.lineTo(cx - dx * 4, cy - dy * 4);
    g.lineTo(cx - dx * 9 - px2 * 8, cy - dy * 9 - py2 * 8);
    g.closePath();
    g.fillStyle = '#ff4d4d'; g.fill();
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
  }

  return {
    getRange: () => range,
    setRange,
    markDirty: () => { dirty = true; },
    refreshSpots: () => { dirty = true; }, // Phase 6 発見直後の再描画
    setDestination: (dest) => { destination = dest; dirty = true; },
    update(dt, pos, heading, world) {
      timer += dt;
      ensureExtra(pos);
      const moved = Math.hypot(pos.x - lastX, pos.z - lastZ);
      let dh = Math.abs(heading - lastHeading) % 360;
      if (dh > 180) dh = 360 - dh;
      if (!dirty && (timer < 0.1 || (moved < 1 && dh < 2))) return;
      timer = 0; dirty = false;
      lastX = pos.x; lastZ = pos.z; lastHeading = heading;
      draw(pos, heading, world);
    },
  };
}
