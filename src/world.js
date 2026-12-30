// 地形・道路の形状生成と当たり判定（描画エンジン非依存）。9区画を一括処理し、継ぎ目と重複を構造的に無くす
import { STATION_SKIP, stationSolids } from './station.js?v=stage10';
import { clamp } from './util.js?v=util1';
import { terrainColor } from './landuse.js?v=shadowwhite1';
export const CHUNK = 500, CELL = 5, BIKE_RADIUS = 0.5;
const N = 301, LIFT = 0.08, SP = 2.5, HASH_CELL = 10, MAX_STEP = 0.4;
const ROAD_W = { motorway: 14, trunk: 12, primary: 10, secondary: 8, tertiary: 7, unclassified: 5.5, residential: 5, service: 3.5, living_street: 4, pedestrian: 4, footway: 2, path: 1.8, cycleway: 2, steps: 2, track: 3 };
const yes = (v) => v !== undefined && v !== 'no';
// 橋の規模分け（ChatGPT仕様をClaudeが補完。橋脚位置は実データに無い推定）
export function bridgeClass(length, clearance) {
  if (length < 18 || clearance < 2.5) return 'small'; // 小橋: 桁+欄干のみ、橋脚なし
  if (length < 60) return 'medium';
  return 'large';
}
export function pierOffsets(length, clearance) {
  const cls = bridgeClass(length, clearance);
  if (cls === 'small') return [];
  const spacing = cls === 'large' ? 32 : 25;
  const n = Math.max(1, Math.round(length / spacing) - 1);
  return Array.from({ length: n }, (_, i) => (i + 1) / (n + 1)); // 橋長に対する割合
}
export const girderDepth = (cls) => cls === 'large' ? 1.2 : cls === 'medium' ? 0.8 : 0.4;

function insertBox(map, minX, minZ, maxX, maxZ, item) {
  const i0 = Math.floor(minX / HASH_CELL), i1 = Math.floor(maxX / HASH_CELL);
  const j0 = Math.floor(minZ / HASH_CELL), j1 = Math.floor(maxZ / HASH_CELL);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const key = `${i},${j}`;
    let list = map.get(key);
    if (!list) { list = []; map.set(key, list); }
    list.push(item);
  }
}

function closestOnSeg(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? clamp(((x - ax) * dx + (z - az) * dz) / len2, 0, 1) : 0;
  const px = ax + dx * t, pz = az + dz * t;
  return { px, pz, t, dist: Math.hypot(x - px, z - pz) };
}

function segPerpNormal(ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) || 1;
  return [-dz / len, dx / len];
}

function triPointY(x, z, ax, az, ay, bx, bz, by, cx, cz, cy) {
  const v0x = bx - ax, v0z = bz - az;
  const v1x = cx - ax, v1z = cz - az;
  const det = v0x * v1z - v1x * v0z;
  if (Math.abs(det) < 1e-8) return null;
  const v2x = x - ax, v2z = z - az;
  const u = (v2x * v1z - v1x * v2z) / det;
  const v = (v0x * v2z - v2x * v0z) / det;
  if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) return ay + (by - ay) * u + (cy - ay) * v;
  return null;
}

function pointInRing(x, z, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) inside = !inside;
  }
  return inside;
}

function closeRing(pts) {
  if (pts.length < 3) return null;
  const a = pts[0], b = pts[pts.length - 1];
  return (a[0] === b[0] && a[1] === b[1]) ? pts : [...pts, a];
}

function nearestRingEdge(x, z, rings) {
  let bestDist = Infinity, bestPx = x, bestPz = z, bestAx = 0, bestAz = 0, bestBx = 1, bestBz = 0;
  for (const pts of rings) for (let k = 1; k < pts.length; k++) {
    const [ax, az] = pts[k - 1], [bx, bz] = pts[k];
    const c = closestOnSeg(x, z, ax, az, bx, bz);
    if (c.dist < bestDist) {
      bestDist = c.dist; bestPx = c.px; bestPz = c.pz;
      bestAx = ax; bestAz = az; bestBx = bx; bestBz = bz;
    }
  }
  return { dist: bestDist, px: bestPx, pz: bestPz, ax: bestAx, az: bestAz, bx: bestBx, bz: bestBz };
}

export function buildWorld(tiles, center = { cx: 0, cz: 0 }, landSample = null, opts = {}) {
  // 3x3区画の窓。中心区画(center)を指定すれば亀岡市全域のどこでも同じ処理で組める
  const MIN_X = center.cx * CHUNK - 750, MIN_Z = center.cz * CHUNK - 750;
  const LIMIT = { minX: MIN_X + 10, maxX: MIN_X + 1490, minZ: MIN_Z + 10, maxZ: MIN_Z + 1490 };
  // 駅舎は station.js の形状で置き換える
  // 1) DEMを1枚に結合
  const raw = new Float32Array(N * N);
  for (const t of tiles) {
    const [x0, z0] = t.bounds_xz;
    const oi = Math.round((x0 - MIN_X) / CELL), oj = Math.round((z0 - MIN_Z) / CELL);
    t.dem.rows_z_asc.forEach((row, j) => row.forEach((h, i) => { raw[(oj + j) * N + oi + i] = h; }));
  }
  // DEM平滑化: 5m格子のノイズで舗装面までガタガタになるため、[1,2,1]分離フィルタを2回。
  // 線形の斜面は保存され、短波長の凹凸だけが落ちる
  for (let pass = 0; pass < 2; pass++) {
    const tmp = new Float32Array(raw);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = raw[j * N + Math.max(0, i - 1)], b = raw[j * N + i], c = raw[j * N + Math.min(N - 1, i + 1)];
      tmp[j * N + i] = (a + 2 * b + c) / 4;
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = tmp[Math.max(0, j - 1) * N + i], b = tmp[j * N + i], c = tmp[Math.min(N - 1, j + 1) * N + i];
      raw[j * N + i] = (a + 2 * b + c) / 4;
    }
  }
  // 描画三角形(a,c,b / b,c,d)と同じ補間
  const tri = (g, x, z) => {
    const fx = clamp((x - MIN_X) / CELL, 0, N - 1.001), fz = clamp((z - MIN_Z) / CELL, 0, N - 1.001);
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, a = j * N + i;
    return u + v <= 1 ? g[a] + (g[a + 1] - g[a]) * u + (g[a + N] - g[a]) * v
      : g[a + N + 1] + (g[a + N] - g[a + N + 1]) * (1 - u) + (g[a + 1] - g[a + N + 1]) * (1 - v);
  };
  // 駅前平坦化: 駅舎・南口広場・ロータリー・線路まわりは実物も造成で平ら。
  // 楕円の内側を基準高さへ寄せ、縁で滑らかに元の地形へ戻す（推定範囲）
  const nearStation = MIN_X <= 0 && MIN_X + 1500 >= 0 && MIN_Z <= 8 && MIN_Z + 1500 >= 8;
  const FLAT_Y = nearStation ? tri(raw, 0, 8) : 0;
  const flatF = (x, z) => {
    const d = Math.hypot(x / 115, (z + 35) / 80); // 中心(0,-35)、半径115×80m
    if (d <= 0.72) return 1;
    if (d >= 1) return 0;
    const t = (1 - d) / 0.28;
    return t * t * (3 - 2 * t); // smoothstep
  };
  const applyFlat = (x, z, y) => { if (!nearStation) return y; const f = flatF(x, z); return f ? y + (FLAT_Y - y) * f : y; };
  // 2) 線要素をidで重複排除し、2.5m以下に分割して縦断を作る
  const lines = [], buildings = [], seen = new Set();
  let buildingIgnoredRoofs = 0;
  for (const t of tiles) for (const f of t.features) {
    const tg = f.tags || {};
    if (seen.has(f.id)) continue;
    if (f.kind === 'building') {
      seen.add(f.id);
      if (STATION_SKIP.has(f.id)) continue;
      const layer = Number(tg.layer || 0) || 0;
      // 駅南口などの上空屋根(roof, layer>=1)は下を通れるため除外する
      if (tg.building === 'roof' && layer >= 1) { buildingIgnoredRoofs++; continue; }
      const outer = [], inner = [];
      if (f.pts) {
        const r = closeRing(f.pts);
        if (r) outer.push(r);
      } else if (f.rings) {
        for (const ring of f.rings) {
          const r = ring.pts && closeRing(ring.pts);
          if (!r) continue;
          if (ring.role === 'inner') inner.push(r);
          else outer.push(r);
        }
      }
      if (!outer.length) continue;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const r of outer) for (const [x, z] of r) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
      if (maxX < MIN_X - 50 || minX > MIN_X + 1550 || maxZ < MIN_Z - 50 || minZ > MIN_Z + 1550) continue;
      buildings.push({ id: f.id, tags: tg, outer, inner, allRings: [...outer, ...inner], minX, minZ, maxX, maxZ });
      continue;
    }
    if (!f.pts || f.pts.length < 2) continue;
    let kind, w;
    if (f.kind === 'highway') { kind = 'road'; w = ROAD_W[tg.highway] || 5; }
    else if (f.kind === 'railway' && tg.railway === 'rail') { kind = 'rail'; w = 3.6; }
    else if (f.kind === 'waterway') { kind = 'water'; w = { river: 13, canal: 7, stream: 3, ditch: 1.4, drain: 1.4 }[tg.waterway] || 4; }
    else continue;
    seen.add(f.id);
    if (yes(tg.area) || (yes(tg.tunnel) && tg.tunnel !== 'building_passage')) continue;
    const p = [f.pts[0]];
    for (let k = 1; k < f.pts.length; k++) {
      const [ax, az] = f.pts[k - 1], [bx, bz] = f.pts[k];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / SP));
      for (let s = 1; s <= n; s++) p.push([ax + (bx - ax) * s / n, az + (bz - az) * s / n]);
    }
    const bridge = yes(tg.bridge), layer = Number(tg.layer || 0) || 0, passage = tg.tunnel === 'building_passage';
    const h = p.map(([x, z]) => tri(raw, x, z));
    let y;
    if (bridge) { // 橋は両端を直線で結ぶ
      const d = [0];
      for (let k = 1; k < p.length; k++) d.push(d[k - 1] + Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]));
      y = p.map((_, k) => h[0] + (h[h.length - 1] - h[0]) * d[k] / (d[d.length - 1] || 1));
    } else { // 縦断の平滑化: 拡散で舗装路らしい滑らかな勾配にする（端点は交差点整合のため固定）。
      // 32回だと登りの勾配変化まで均されて一定勾配の直線ランプに見えたため12回に抑える
      y = h.slice();
      for (let iter = 0; iter < 12; iter++) {
        const prev = y.slice();
        for (let k = 1; k < y.length - 1; k++) y[k] += 0.35 * ((prev[k - 1] + prev[k + 1]) / 2 - prev[k]);
      }
    }
    if (!bridge) y = y.map((v, k) => applyFlat(p[k][0], p[k][1], v)); // 駅前は平らに
    lines.push({ id: f.id, kind, w, p, y, bridge, layer, passage, highway: tg.highway || null, sub: tg.waterway || tg.railway || null });
  }
  // 2a) トンネル（分離データ data/tunnels/、実中心線・坑口）。
  // 路面は道路網へ入れるが地形整地・capYの対象外（山を削って溝にしない）。
  // 縦断は坑口高さ（取付道路端点、無ければDEM）の距離比例。B/C類型（浅い覆蓋・
  // アンダーパス）は地表面-内空高を上限に路面を沈める推定縦断（坑口で滑らかに接続）。
  for (const t of opts.tunnels || []) {
    const xs = t.pts.map((p) => p[0]), zs = t.pts.map((p) => p[1]);
    if (Math.max(...xs) < MIN_X - 60 || Math.min(...xs) > MIN_X + 1560 ||
        Math.max(...zs) < MIN_Z - 60 || Math.min(...zs) > MIN_Z + 1560) continue;
    const p = [t.pts[0]];
    for (let k = 1; k < t.pts.length; k++) {
      const [ax, az] = t.pts[k - 1], [bx, bz] = t.pts[k];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / SP));
      for (let s2 = 1; s2 <= n; s2++) p.push([ax + (bx - ax) * s2 / n, az + (bz - az) * s2 / n]);
    }
    const cum = [0];
    for (let k = 1; k < p.length; k++) cum.push(cum[k - 1] + Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]));
    const total = cum[cum.length - 1] || 1;
    const portalY = (pt) => {
      let best = null;
      for (const l of lines) {
        if (l.kind !== 'road' || l.tunnel) continue;
        for (const end of [0, 1]) {
          const q = end ? l.p[l.p.length - 1] : l.p[0];
          const d = Math.hypot(q[0] - pt[0], q[1] - pt[1]);
          if (d < 3 && (!best || d < best.d)) best = { d, y: end ? l.y[l.y.length - 1] : l.y[0] };
        }
      }
      return best ? best.y : tri(raw, pt[0], pt[1]);
    };
    const yA = portalY(p[0]), yB = portalY(p[p.length - 1]);
    const cls = t.estimated?.cls || 'C', clearance = t.estimated?.clearance || 4.5;
    let y = p.map(([x, z], k) => {
      const lin = yA + (yB - yA) * cum[k] / total;
      if (cls === 'A') return lin;
      const dPortal = Math.min(cum[k], total - cum[k]);
      const f0 = clamp(dPortal / 25, 0, 1), f = f0 * f0 * (3 - 2 * f0);
      const cap = tri(raw, x, z) - (clearance + 0.5);
      return Math.max(lin - 6, Math.min(lin, lin * (1 - f) + cap * f));
    });
    for (let iter = 0; iter < 8; iter++) { // 沈み込みの角を均す（端点固定）
      const prev = y.slice();
      for (let k = 1; k < y.length - 1; k++) y[k] += 0.35 * ((prev[k - 1] + prev[k + 1]) / 2 - prev[k]);
    }
    lines.push({ id: t.id, kind: 'road', w: ROAD_W[t.highway] || 5, p, y, bridge: false,
      layer: t.layer ?? -1, passage: false, tunnel: true, tunnelCls: cls, clearance,
      portals: t.portals || [true, true], highway: t.highway, sub: null, length: total,
      name: t.name || null });
  }
  // 2b) 橋面プロファイル是正（2026-12-30 実機「サンガに向かう橋落ちてまんで」）。
  // 橋が複数のwayに分割されていると、分割点のDEMは橋下（川底・地面）の高さのため、
  // wayごとに両端DEMを直線で結ぶ旧方式では橋面が分割点で沈み落ちて見えた
  // （例: 亀岡園部線 way/280780010+46148499 は接続点(425,-68)で y=-2.43、
  //  両端は1.34/2.79、並行歩道橋面は同地点で約1.6）。
  // 同種別・同道路種別の橋wayを接続成分（鎖）としてまとめ、鎖の両端（取付部）の
  // 高さだけから距離比例で橋面を決める。取付部の高さは端点DEMでなく接続する
  // 非橋道路の12m先の高さ（取付盛土の縦断）を使い、取付道路側も18mかけて
  // 橋面高さへ滑らかに寄せて段差・窪みを無くす。他の橋の途中に接続する枝橋は
  // 接続先の橋面高さを継承する。分岐・環状など単純な鎖でない成分は旧方式のまま。
  {
    const endKey = (p) => `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;
    const endsAt = new Map(); // key -> [{l, end}]（全線）
    for (const l of lines) for (const end of [0, 1]) {
      const key = endKey(end ? l.p[l.p.length - 1] : l.p[0]);
      if (!endsAt.has(key)) endsAt.set(key, []);
      endsAt.get(key).push({ l, end });
    }
    const sampleFromEnd = (l, end, dist) => { // 端点からdist先のy（線が短ければ反対端）
      const idx = end ? l.p.map((_, k) => l.p.length - 1 - k) : l.p.map((_, k) => k);
      let acc = 0;
      for (let s = 1; s < idx.length; s++) {
        const a = l.p[idx[s - 1]], b = l.p[idx[s]];
        const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (acc + seg >= dist) {
          const t = seg > 0 ? (dist - acc) / seg : 0;
          return l.y[idx[s - 1]] + (l.y[idx[s]] - l.y[idx[s - 1]]) * t;
        }
        acc += seg;
      }
      return l.y[idx[idx.length - 1]];
    };
    const groupOf = (l) => `${l.kind}|${l.highway || l.sub || ''}`;
    const bridgeLines = lines.filter((l) => l.bridge);
    // 同グループ内で端点を共有する橋wayの成分
    const comps = [], seenLine = new Set();
    for (const seed of bridgeLines) {
      if (seenLine.has(seed)) continue;
      const comp = [], stack = [seed];
      seenLine.add(seed);
      while (stack.length) {
        const l = stack.pop();
        comp.push(l);
        for (const end of [0, 1]) {
          const key = endKey(end ? l.p[l.p.length - 1] : l.p[0]);
          for (const o of endsAt.get(key) || []) {
            if (o.l.bridge && groupOf(o.l) === groupOf(l) && !seenLine.has(o.l)) {
              seenLine.add(o.l); stack.push(o.l);
            }
          }
        }
      }
      comps.push(comp);
    }
    const solvedAt = new Map(); // 端点key -> 是正後の橋面高さ
    const blendApproach = (key, h, kind) => {
      for (const o of endsAt.get(key) || []) {
        if (o.l.bridge || o.l.kind !== kind) continue;
        const idx = o.end ? o.l.p.map((_, k) => o.l.p.length - 1 - k) : o.l.p.map((_, k) => k);
        let acc = 0;
        for (let s = 0; s < idx.length; s++) {
          if (s > 0) {
            const a = o.l.p[idx[s - 1]], b = o.l.p[idx[s]];
            acc += Math.hypot(b[0] - a[0], b[1] - a[1]);
          }
          if (acc >= 18) break;
          const t = 1 - acc / 18, w = t * t * (3 - 2 * t);
          o.l.y[idx[s]] += (h - o.l.y[idx[s]]) * w;
        }
      }
    };
    let pending = comps.slice();
    for (let round = 0; round < 8 && pending.length; round++) {
      const rest = [];
      for (const comp of pending) {
        const deg = new Map();
        for (const l of comp) for (const end of [0, 1]) {
          const key = endKey(end ? l.p[l.p.length - 1] : l.p[0]);
          if (!deg.has(key)) deg.set(key, []);
          deg.get(key).push({ l, end });
        }
        const terminals = [...deg.entries()].filter(([, v]) => v.length === 1)
          .map(([key, v]) => ({ key, l: v[0].l, end: v[0].end }));
        if (terminals.length !== 2 || [...deg.values()].some((v) => v.length > 2)) continue; // 単純な鎖でない
        const heights = terminals.map((t) => {
          if (solvedAt.has(t.key)) return solvedAt.get(t.key);
          const others = (endsAt.get(t.key) || []).filter((o) => o.l.bridge && !comp.includes(o.l));
          if (others.length) return null; // 他の橋の途中: 先にそちらを解く
          const dem = t.end ? t.l.y[t.l.y.length - 1] : t.l.y[0];
          const approaches = (endsAt.get(t.key) || [])
            .filter((o) => !o.l.bridge && o.l.kind === t.l.kind)
            .sort((a, b) => ((groupOf(b.l) === groupOf(t.l)) - (groupOf(a.l) === groupOf(t.l))) || (b.l.w - a.l.w));
          if (!approaches.length) return dem;
          const sample = sampleFromEnd(approaches[0].l, approaches[0].end, 12);
          return dem + clamp(sample - dem, -2.5, 2.5);
        });
        if (heights.some((h) => h === null)) { rest.push(comp); continue; }
        // 鎖を端から辿って累積距離で橋面高さを割り当てる
        const ordered = [];
        let cur = terminals[0].l, curEnd = terminals[0].end;
        const used = new Set();
        while (cur && !used.has(cur)) {
          used.add(cur);
          ordered.push({ l: cur, fromEnd: curEnd });
          const farKey = endKey(curEnd ? cur.p[0] : cur.p[cur.p.length - 1]);
          const next = (deg.get(farKey) || []).find((o) => o.l !== cur);
          if (!next) break;
          cur = next.l; curEnd = next.end;
        }
        if (ordered.length !== comp.length) continue;
        let total = 0;
        const spans = ordered.map(({ l }) => {
          let len = 0;
          for (let k = 1; k < l.p.length; k++) len += Math.hypot(l.p[k][0] - l.p[k - 1][0], l.p[k][1] - l.p[k - 1][1]);
          const span = { start: total, len };
          total += len;
          return span;
        });
        ordered.forEach(({ l, fromEnd }, ci) => {
          let acc = 0;
          const idx = fromEnd ? l.p.map((_, k) => l.p.length - 1 - k) : l.p.map((_, k) => k);
          for (let s = 0; s < idx.length; s++) {
            if (s > 0) {
              const a = l.p[idx[s - 1]], b = l.p[idx[s]];
              acc += Math.hypot(b[0] - a[0], b[1] - a[1]);
            }
            const f = total > 0 ? (spans[ci].start + acc) / total : 0;
            l.y[idx[s]] = heights[0] + (heights[1] - heights[0]) * f;
          }
          solvedAt.set(endKey(l.p[0]), l.y[0]);
          solvedAt.set(endKey(l.p[l.p.length - 1]), l.y[l.y.length - 1]);
        });
        terminals.forEach((t, i) => {
          const onOtherBridge = (endsAt.get(t.key) || []).some((o) => o.l.bridge && !comp.includes(o.l));
          if (!onOtherBridge) blendApproach(t.key, heights[i], t.l.kind);
        });
      }
      if (rest.length === pending.length) break; // これ以上解けない（循環接続等は旧方式）
      pending = rest;
    }
  }
  // 3) 道路の下の地形を路面高さへ整地（橋は除く）。
  // 以前は近傍の最低値をそのまま入れていたため5m格子ごとに段差ができた。
  // 距離重み付き平均を目標にし、路肩から7mかけて元の地形へ滑らかに戻す
  const wSum = new Float32Array(N * N), ySum = new Float32Array(N * N);
  const wMax = new Float32Array(N * N); // 整地の効き具合は合計でなく最大重みで決める
  const capY = new Float32Array(N * N).fill(Infinity); // 路面を地形が突き抜けない上限
  for (const l of lines) {
    if (l.kind === 'water' || l.tunnel) continue; // 川は整地しない。トンネルは山を削らない
    const hw = l.w / 2, core = hw + 1, R = l.bridge ? hw + CELL : hw + 7;
    l.p.forEach(([x, z], k) => {
      for (let j = Math.max(0, Math.ceil((z - R - MIN_Z) / CELL)); j <= Math.min(N - 1, Math.floor((z + R - MIN_Z) / CELL)); j++)
        for (let i = Math.max(0, Math.ceil((x - R - MIN_X) / CELL)); i <= Math.min(N - 1, Math.floor((x + R - MIN_X) / CELL)); i++) {
          const d = Math.hypot(MIN_X + i * CELL - x, MIN_Z + j * CELL - z);
          if (d > R) continue;
          if (l.bridge) { // 橋は整地しないが、橋面より高い地形が橋面を突き抜ける分だけ抑える
            const idx = j * N + i;
            if (l.y[k] < capY[idx]) capY[idx] = l.y[k];
            continue;
          }
          const idx = j * N + i;
          const t = clamp((R - d) / (R - core), 0, 1);
          const w = t * t * (3 - 2 * t);
          wSum[idx] += w; ySum[idx] += w * l.y[k];
          if (w > wMax[idx]) wMax[idx] = w;
          if (d <= hw + CELL) capY[idx] = Math.min(capY[idx], l.y[k]);
        }
    });
  }
  // トンネル内空への地形の張り出しだけを抑える（2026-12-30 実機「線路に
  // ぶち当たってる」）。従来はトンネルを整地対象外にしたため、浅いアンダー
  // パスでは盛土の地形面が内壁の内側に山として残り、路面を塞いで見えた。
  // 内空（路面〜天井）に入り込む格子点だけ路面下へ落とし、天井より十分
  // 高い山・盛土はそのまま残す。横方向は内壁の少し外まで効かせ、斜面が
  // 内壁の外で始まるようにする（地形全体は壊さない）。
  const tunnelCap = new Float32Array(N * N).fill(Infinity);
  for (const l of lines) {
    if (!l.tunnel) continue;
    const hw = l.w / 2 + 0.9, R = hw + 3.0;
    const clear = (l.clearance || 4.5) + 0.4;
    const intrudeTop = l.tunnelCls === 'A' ? clear + 0.6 : clear + 2.4;
    l.p.forEach(([x, z], k) => {
      for (let j = Math.max(0, Math.ceil((z - R - MIN_Z) / CELL)); j <= Math.min(N - 1, Math.floor((z + R - MIN_Z) / CELL)); j++)
        for (let i = Math.max(0, Math.ceil((x - R - MIN_X) / CELL)); i <= Math.min(N - 1, Math.floor((x + R - MIN_X) / CELL)); i++) {
          const d = Math.hypot(MIN_X + i * CELL - x, MIN_Z + j * CELL - z);
          if (d > R) continue;
          const idx = j * N + i, v = raw[idx];
          if (v <= l.y[k] - 0.15 || v >= l.y[k] + intrudeTop) continue; // 内空に入っていない
          const t = clamp((R - d) / (R - hw - 0.9), 0, 1), w = t * t * (3 - 2 * t); // 内壁+0.9mまで全開
          const cap = v + ((l.y[k] - 0.25) - v) * w;
          if (cap < tunnelCap[idx]) tunnelCap[idx] = cap;
        }
    });
  }
  const grid = raw.map((v, k) => {
    let g = v;
    if (wSum[k] > 0) {
      // 以前は重みの合計を1で頭打ちにしていたため、路肩から7m先でも
      // 沿道の点の重みが積み上がって整地が全開になり、登り道の両脇まで
      // 真っ直ぐな台地（ベンチ）になっていた。最大重みなら路面上1→路肩外0へ素直に落ちる
      const alpha = wMax[k];
      g = v + (ySum[k] / wSum[k] - v) * alpha;
    }
    if (capY[k] !== Infinity) g = Math.min(g, capY[k]);
    // 駅前平坦化（地形側。道路・線路の縦断にも同じ係数を適用済み）
    const x = MIN_X + (k % N) * CELL, z = MIN_Z + Math.floor(k / N) * CELL;
    g = applyFlat(x, z, g);
    if (tunnelCap[k] !== Infinity) g = Math.min(g, tunnelCap[k]); // 平坦化で内空へ戻さない
    return g;
  });
  // 橋の桁深さを規模で決める（描画セグメントと橋脚で一致させる）
  for (const l of lines) {
    if (!l.bridge || l.kind !== 'road') continue;
    let total = 0;
    for (let k = 1; k < l.p.length; k++) total += Math.hypot(l.p[k][0] - l.p[k - 1][0], l.p[k][1] - l.p[k - 1][1]);
    const mid = l.p[Math.floor(l.p.length / 2)];
    const clearance = (l.y[Math.floor(l.y.length / 2)] + LIFT) - tri(grid, mid[0], mid[1]);
    l._girderDepth = girderDepth(bridgeClass(total, clearance));
  }
  // 4) 区画ごと・素材ごとに1メッシュへ結合（当たり判定も同一データから構築）
  const chunks = new Map();
  const get = (cx, cz) => {
    const key = `${cx},${cz}`;
    if (!chunks.has(key)) chunks.set(key, { road: mesh(), roadLight: mesh(), roadDirt: mesh(), rail: mesh(), sleeper: mesh(), steel: mesh(), water: mesh(), terrain: mesh(), skirt: mesh(), bridge: mesh(), bridgeRail: mesh(), bridgeWood: mesh(), bridgeRailWood: mesh(), tunnelRoad: mesh() });
    return chunks.get(key);
  };
  function mesh() { return { positions: [], normals: [], uvs: [], colors: [], indices: [] }; }
  const vert = (m, x, y, z, nx = 0, ny = 1, nz = 0, color = null) => {
    m.positions.push(x, y, z); m.normals.push(nx, ny, nz); m.uvs.push(x / 4, z / 4);
    if (color) m.colors.push(color[0], color[1], color[2], 1);
    return m.positions.length / 3 - 1;
  };
  for (let cz = center.cz - 1; cz <= center.cz + 1; cz++) for (let cx = center.cx - 1; cx <= center.cx + 1; cx++) {
    const m = get(cx, cz).terrain, i0 = (cx - center.cx + 1) * 100, j0 = (cz - center.cz + 1) * 100;
    for (let j = j0; j <= j0 + 100; j++) for (let i = i0; i <= i0 + 100; i++) {
      const a = grid[j * N + Math.max(0, i - 1)], b = grid[j * N + Math.min(N - 1, i + 1)];
      const c = grid[Math.max(0, j - 1) * N + i], d = grid[Math.min(N - 1, j + 1) * N + i];
      const nx = a - b, ny = 2 * CELL, nz = c - d, len = Math.hypot(nx, ny, nz);
      const vx = MIN_X + i * CELL, vz = MIN_Z + j * CELL, vy = grid[j * N + i];
      const slope = Math.hypot(b - a, d - c) / (2 * CELL);
      const code = landSample ? landSample(vx, vz) : 0;
      vert(m, vx, vy, vz, nx / len, ny / len, nz / len, terrainColor(code, vx, vz, vy, slope, opts.season || 'summer'));
    }
    for (let j = 0; j < 100; j++) for (let i = 0; i < 100; i++) {
      const a = j * 101 + i, b = a + 1, c = a + 101, d = c + 1;
      m.indices.push(a, c, b, b, c, d);
    }
  }
  const hash = new Map();         // 路面判定用（描画四角形と同一データ、10mマス）
  const railHash = new Map();     // 線路衝突判定用（描画線路と同一データ、10mマス）
  const waterHash = new Map();    // 水路衝突判定用（描画水路と同一データ、10mマス）
  for (const { id, ring } of (Math.abs(center.cx) <= 1 && Math.abs(center.cz) <= 1 ? stationSolids() : [])) {
    const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]), r = [...ring, ring[0]];
    buildings.push({ id, custom: true, tags: {}, outer: [r], inner: [], allRings: [r], minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) });
  }
  // 踏切範囲（実ノード中心＋道路/線路方向、data/crossings/）。
  // 平面交差の踏切は線路衝突で塞がれていたため、道路幅×線路占有幅の矩形だけ免除する
  const crossingHash = new Map();
  for (const site of opts.crossings || []) {
    if (!site.railTypes?.includes('rail') || !site.road) continue;
    const [cx, cz] = site.center, [urx, urz] = site.road.dir;
    const angle = (site.estimated?.angleDeg || 90) * Math.PI / 180;
    const a = (site.trackSpread || 0) / 2 + 2.3; // 線路占有半幅（推定）
    const b = (ROAD_W[site.road.highway] || 5) / 2;
    const rect = { cx, cz, urx, urz, halfAlong: a / Math.max(0.42, Math.sin(angle)) + 1.2, halfAcross: b + 0.6 };
    const r = Math.hypot(rect.halfAlong, rect.halfAcross);
    insertBox(crossingHash, cx - r, cz - r, cx + r, cz + r, rect);
  }
  const inCrossing = (x, z) => {
    const list = crossingHash.get(`${Math.floor(x / HASH_CELL)},${Math.floor(z / HASH_CELL)}`);
    if (!list) return false;
    for (const r of list) {
      const dx = x - r.cx, dz = z - r.cz;
      const along = dx * r.urx + dz * r.urz;
      const across = -dx * r.urz + dz * r.urx;
      if (Math.abs(along) <= r.halfAlong && Math.abs(across) <= r.halfAcross) return true;
    }
    return false;
  };
  let crossingColliders = []; // 踏切設備柱（表示ON時のみ main が設定）
  const buildingHash = new Map(); // 建物衝突判定用（10mマス）
  let roadSegs = 0, railSegs = 0, waterSegs = 0;
  for (const b of buildings) insertBox(buildingHash, b.minX, b.minZ, b.maxX, b.maxZ, b);

  for (const l of lines) {
    // 歩道・小径は車道より3cm低く描く。交差部で車道と同高だと灰色面が
    // 車道を横切って浮いて見えた（2026-12-30 stage9実機スクショ）。
    // 判定(roadAt)は描画四角形と同一データのまま高さだけ下げる
    const lightRoad = l.kind === 'road' && ['footway', 'path', 'cycleway', 'steps', 'pedestrian', 'living_street'].includes(l.highway);
    const off = l.kind === 'water' ? 0.05 : l.kind === 'rail' ? LIFT + 0.03 : lightRoad ? LIFT - 0.03 : LIFT;
    const hw = l.w / 2;
    // 路面の種類分け（歩道・小径は明るい舗装、農道は土）。衝突は共通
    const drawKind = l.tunnel ? 'tunnelRoad' : l.kind !== 'road' ? l.kind
      : l.highway === 'track' ? 'roadDirt'
      : ['footway', 'path', 'cycleway', 'steps', 'pedestrian', 'living_street'].includes(l.highway) ? 'roadLight'
      : 'road';
    let railAcc = 0; // 枕木の間隔（線路の実形状に沿って刻む）
    const side = l.p.map(([x, z], k) => {
      const a = l.p[Math.max(0, k - 1)], b = l.p[Math.min(l.p.length - 1, k + 1)];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [-(b[1] - a[1]) / len * hw, (b[0] - a[0]) / len * hw];
    });
    for (let k = 1; k < l.p.length; k++) {
      if (String(l.id).split('#')[0] === 'way/190871337') continue; // 南禅寺水路閣はlandmarks.js
      const [ax, az] = l.p[k - 1], [bx, bz] = l.p[k], [sx, sz] = side[k - 1], [tx, tz] = side[k];
      const cx = Math.round((ax + bx) / 2 / CHUNK), cz = Math.round((az + bz) / 2 / CHUNK);
      if (Math.abs(cx - center.cx) > 1 || Math.abs(cz - center.cz) > 1) continue; // 3x3の外は描かない
      const m = get(cx, cz)[drawKind], y0 = l.y[k - 1] + off, y1 = l.y[k] + off;
      // 線路のバラストは衝突幅(3.6m)より広く見せる
      const vis = l.kind === 'rail' ? 1.28 : 1;
      const q0x = ax + sx * vis, q0z = az + sz * vis, q1x = ax - sx * vis, q1z = az - sz * vis;
      const q2x = bx + tx * vis, q2z = bz + tz * vis, q3x = bx - tx * vis, q3z = bz - tz * vis;
      const v = vert(m, q0x, y0, q0z);
      vert(m, q1x, y0, q1z); vert(m, q2x, y1, q2z); vert(m, q3x, y1, q3z);
      m.indices.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
      if (l.kind === 'rail') {
        // 枕木とレール（1067mm軌間）。実線路形状に沿う生成
        const segLen = Math.hypot(bx - ax, bz - az) || 1;
        const ux = (bx - ax) / segLen, uz = (bz - az) / segLen;
        const px = -uz, pz = ux;
        const chunk = get(cx, cz);
        while (railAcc < segLen) {
          const t = railAcc / segLen;
          const mx = ax + (bx - ax) * t, mz = az + (bz - az) * t;
          const my = y0 + (y1 - y0) * t + 0.07;
          const sv = vert(chunk.sleeper, mx + px * 1.1 - ux * 0.28, my, mz + pz * 1.1 - uz * 0.28);
          vert(chunk.sleeper, mx - px * 1.1 - ux * 0.28, my, mz - pz * 1.1 - uz * 0.28);
          vert(chunk.sleeper, mx + px * 1.1 + ux * 0.28, my, mz + pz * 1.1 + uz * 0.28);
          vert(chunk.sleeper, mx - px * 1.1 + ux * 0.28, my, mz - pz * 1.1 + uz * 0.28);
          chunk.sleeper.indices.push(sv, sv + 2, sv + 1, sv + 1, sv + 2, sv + 3);
          railAcc += 1.35;
        }
        railAcc -= segLen;
        for (const sg of [1, -1]) { // レール2本（鋼の帯）
          const ox = px * sg * 0.535, oz = pz * sg * 0.535;
          const wx = px * 0.04, wz = pz * 0.04;
          const rv = vert(chunk.steel, ax + ox + wx, y0 + 0.16, az + oz + wz);
          vert(chunk.steel, ax + ox - wx, y0 + 0.16, az + oz - wz);
          vert(chunk.steel, bx + ox + wx, y1 + 0.16, bz + oz + wz);
          vert(chunk.steel, bx + ox - wx, y1 + 0.16, bz + oz - wz);
          chunk.steel.indices.push(rv, rv + 2, rv + 1, rv + 1, rv + 2, rv + 3);
        }
        insertBox(railHash, Math.min(ax, bx) - hw, Math.min(az, bz) - hw, Math.max(ax, bx) + hw, Math.max(az, bz) + hw,
          { id: l.id, ax, az, bx, bz, y0, y1, hw, bridge: l.bridge, layer: l.layer });
        railSegs++;
        continue;
      }
      if (l.kind === 'water') {
        insertBox(waterHash, Math.min(ax, bx) - hw, Math.min(az, bz) - hw, Math.max(ax, bx) + hw, Math.max(az, bz) + hw,
          { id: l.id, ax, az, bx, bz, y0, y1, hw, bridge: l.bridge, layer: l.layer });
        waterSegs++;
        continue;
      }
      if (!l.bridge && !l.tunnel) for (const sg of [1, -1]) { // 浮いた路肩は側面の壁で塞ぐ
        const e0x = ax + sg * sx, e0z = az + sg * sz, e1x = bx + sg * tx, e1z = bz + sg * tz;
        const g0 = tri(grid, e0x, e0z), g1 = tri(grid, e1x, e1z);
        if (y0 - g0 < 0.2 && y1 - g1 < 0.2) continue;
        const s2 = get(cx, cz).skirt, len = Math.hypot(sx, sz) || 1, nx = sg * sx / len, nz = sg * sz / len;
        const q = vert(s2, e0x, y0, e0z, nx, 0, nz);
        vert(s2, e1x, y1, e1z, nx, 0, nz); vert(s2, e0x, g0 - 0.1, e0z, nx, 0, nz); vert(s2, e1x, g1 - 0.1, e1z, nx, 0, nz);
        if (sg > 0) s2.indices.push(q, q + 2, q + 1, q + 1, q + 2, q + 3);
        else s2.indices.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
      }

      if (l.bridge && l.kind === 'road') {
        // 橋桁（側面+下面）と欄干。橋面高さは変えない
        const chunkB = get(cx, cz);
        const woodBridge = String(l.id).split('#')[0] === 'way/28640677'; // 渡月橋
        const girderMesh = woodBridge ? chunkB.bridgeWood : chunkB.bridge;
        const railMesh = woodBridge ? chunkB.bridgeRailWood : chunkB.bridgeRail;
        const depth = l._girderDepth ?? 0.8;
        const quad2 = (m, a, b, c, d, n) => {
          const v0 = vert(m, ...a, ...n); vert(m, ...b, ...n); vert(m, ...c, ...n); vert(m, ...d, ...n);
          m.indices.push(v0, v0 + 1, v0 + 2, v0 + 1, v0 + 3, v0 + 2);
        };
        for (const sg of [1, -1]) {
          const e0x = ax + sg * sx * 0.92, e0z = az + sg * sz * 0.92;
          const e1x = bx + sg * tx * 0.92, e1z = bz + sg * tz * 0.92;
          const lenS = Math.hypot(sx, sz) || 1, nx = sg * sx / lenS, nz = sg * sz / lenS;
          quad2(girderMesh, [e0x, y0, e0z], [e1x, y1, e1z], [e0x, y0 - depth, e0z], [e1x, y1 - depth, e1z], [nx, 0, nz]);
          // 欄干: 上桟+中桟+支柱（外向き面、両面素材）
          const r0x = ax + sg * sx * 0.97, r0z = az + sg * sz * 0.97;
          const r1x = bx + sg * tx * 0.97, r1z = bz + sg * tz * 0.97;
          quad2(railMesh, [r0x, y0 + 1.05, r0z], [r1x, y1 + 1.05, r1z], [r0x, y0 + 0.92, r0z], [r1x, y1 + 0.92, r1z], [nx, 0, nz]);
          quad2(railMesh, [r0x, y0 + 0.58, r0z], [r1x, y1 + 0.58, r1z], [r0x, y0 + 0.5, r0z], [r1x, y1 + 0.5, r1z], [nx, 0, nz]);
          quad2(railMesh, [r0x, y0 + 1.05, r0z], [r0x + (r1x - r0x) * 0.08, y0 + (y1 - y0) * 0.08 + 1.05, r0z + (r1z - r0z) * 0.08],
            [r0x, y0, r0z], [r0x + (r1x - r0x) * 0.08, y0 + (y1 - y0) * 0.08, r0z + (r1z - r0z) * 0.08], [nx, 0, nz]);
        }
        // 桁下面
        quad2(girderMesh,
          [ax + sx * 0.92, y0 - depth, az + sz * 0.92], [bx + tx * 0.92, y1 - depth, bz + tz * 0.92],
          [ax - sx * 0.92, y0 - depth, az - sz * 0.92], [bx - tx * 0.92, y1 - depth, bz - tz * 0.92], [0, -1, 0]);
      }
      const seg = { id: l.id, ax, az, bx, bz, y0, y1, hw, bridge: l.bridge, layer: l.layer, passage: l.passage, tunnel: !!l.tunnel, surface: drawKind, q0x, q0z, q1x, q1z, q2x, q2z, q3x, q3z };
      const minX = Math.min(ax - hw, bx - hw, q0x, q1x, q2x, q3x);
      const maxX = Math.max(ax + hw, bx + hw, q0x, q1x, q2x, q3x);
      const minZ = Math.min(az - hw, bz - hw, q0z, q1z, q2z, q3z);
      const maxZ = Math.max(az + hw, bz + hw, q0z, q1z, q2z, q3z);
      insertBox(hash, minX, minZ, maxX, maxZ, seg);
      roadSegs++;
    }
  }

  // 橋脚・橋台（位置は推定。川中/道路上/線路上には立てない）
  let bridgePiers = 0;
  const boxMesh = (m, cx0, cz0, yBot, yTop, ux, uz, halfAlong, halfAcross) => {
    const px = -uz, pz = ux;
    const corner = (a, b, y) => [cx0 + ux * a + px * b, y, cz0 + uz * a + pz * b];
    const faces = [
      [corner(-halfAlong, -halfAcross, yTop), corner(halfAlong, -halfAcross, yTop), corner(-halfAlong, -halfAcross, yBot), corner(halfAlong, -halfAcross, yBot), [-px, 0, -pz]],
      [corner(halfAlong, halfAcross, yTop), corner(-halfAlong, halfAcross, yTop), corner(halfAlong, halfAcross, yBot), corner(-halfAlong, halfAcross, yBot), [px, 0, pz]],
      [corner(halfAlong, -halfAcross, yTop), corner(halfAlong, halfAcross, yTop), corner(halfAlong, -halfAcross, yBot), corner(halfAlong, halfAcross, yBot), [ux, 0, uz]],
      [corner(-halfAlong, halfAcross, yTop), corner(-halfAlong, -halfAcross, yTop), corner(-halfAlong, halfAcross, yBot), corner(-halfAlong, -halfAcross, yBot), [-ux, 0, -uz]],
    ];
    for (const [a, b, c, d, n] of faces) {
      const v0 = vert(m, ...a, ...n); vert(m, ...b, ...n); vert(m, ...c, ...n); vert(m, ...d, ...n);
      m.indices.push(v0, v0 + 1, v0 + 2, v0 + 1, v0 + 3, v0 + 2);
    }
  };
  for (const l of lines) {
    if (!l.bridge || l.kind !== 'road' || l.p.length < 2) continue;
    const cum = [0];
    for (let k = 1; k < l.p.length; k++) cum.push(cum[k - 1] + Math.hypot(l.p[k][0] - l.p[k - 1][0], l.p[k][1] - l.p[k - 1][1]));
    const total = cum[cum.length - 1];
    if (total < 4) continue;
    const atDist = (d) => {
      let k = 1; while (k < cum.length - 1 && cum[k] < d) k++;
      const t = (d - cum[k - 1]) / Math.max(0.001, cum[k] - cum[k - 1]);
      return { x: l.p[k - 1][0] + (l.p[k][0] - l.p[k - 1][0]) * t,
               z: l.p[k - 1][1] + (l.p[k][1] - l.p[k - 1][1]) * t,
               y: l.y[k - 1] + (l.y[k] - l.y[k - 1]) * t + LIFT,
               ux: (l.p[k][0] - l.p[k - 1][0]), uz: (l.p[k][1] - l.p[k - 1][1]) };
    };
    const mid = atDist(total / 2);
    const clearance = mid.y - tri(grid, mid.x, mid.z);
    const cls = bridgeClass(total, clearance);
    const depth = girderDepth(cls);
    const chunkOf = (x, z) => {
      const cx = Math.round(x / CHUNK), cz = Math.round(z / CHUNK);
      return (Math.abs(cx - center.cx) <= 1 && Math.abs(cz - center.cz) <= 1) ? get(cx, cz) : null;
    };
    // 橋台（両端）
    for (const d of [0.6, total - 0.6]) {
      const a = atDist(d), len = Math.hypot(a.ux, a.uz) || 1;
      const chunk = chunkOf(a.x, a.z);
      if (!chunk) continue;
      const gy = tri(grid, a.x, a.z);
      if (a.y - depth - gy < 0.3) continue;
      boxMesh(chunk.bridge, a.x, a.z, gy - 0.5, a.y - depth + 0.1, a.ux / len, a.uz / len, 0.7, l.w / 2 + 0.4);
    }
    // 橋脚
    for (const frac of pierOffsets(total, clearance)) {
      const a = atDist(total * frac), len = Math.hypot(a.ux, a.uz) || 1;
      const ux = a.ux / len, uz = a.uz / len;
      const gy = tri(grid, a.x, a.z);
      if (a.y - depth - gy < 2.2) continue; // 低い場所には立てない
      // 川・線路・他道路の上を避ける
      let blocked = false;
      for (const o of lines) {
        if (o === l) continue;
        if (o.kind === 'road' && o.bridge) continue;
        for (let k = 1; k < o.p.length && !blocked; k++) {
          const c = closestOnSeg(a.x, a.z, o.p[k - 1][0], o.p[k - 1][1], o.p[k][0], o.p[k][1]);
          if (c.dist < o.w / 2 + 1.6) blocked = true;
        }
        if (blocked) break;
      }
      if (blocked) continue;
      const chunk = chunkOf(a.x, a.z);
      if (!chunk) continue;
      boxMesh(chunk.bridge, a.x, a.z, gy - 0.6, a.y - depth, ux, uz, 0.65, Math.min(2.4, l.w * 0.36));
      bridgePiers++;
    }
  }
  // 描画四角形(q0,q2,q1 / q1,q2,q3)と同一の三角形補間＋カーブ継ぎ目用カプセル判定
  function roadAt(x, z, prevY) {
    // 改訂（路面埋没防止）: 描画四角形と同一データの候補から、
    // 現在高さ以下で最も高い面を選ぶ（交差点の重なり対応）。
    // 上の橋面（現在高さ+0.6m超）は候補から外し、橋下で吸着しない。
    // 路面が地形より低くても路面を優先する（旧: 地形-0.01m未満は不採用で埋没した）。
    const best = tri(grid, x, z);
    const ref = prevY ?? best;
    const list = hash.get(`${Math.floor(x / HASH_CELL)},${Math.floor(z / HASH_CELL)}`);
    if (!list) return null;
    // 候補は2段構え: 描画三角形そのものの候補を正とし、カプセル候補は
    // カーブ継ぎ目の隙間を埋める予備に限る（2026-12-30 坂道カックン修正）。
    // 旧方式は両者を同列に「最も高い面」で選んでいたため、隣の区間の
    // カプセル候補（次頂点の高さで一定）が描画路面より高くなり、坂道の
    // 路面判定が2.5mごとの階段（勾配9%で段差約0.13m）になっていた。
    // バイクは毎段で発射判定→滞空→着地を繰り返しカックンカクッと動いた。
    let pick = null, stepUp = null, pickCap = null, stepCap = null;
    const considerY = (y, s, capsule) => {
      if (y === null || y > ref + 0.6) return; // 頭上の面には吸着しない
      const cand = { y, id: s.id, bridge: s.bridge, layer: s.layer, passage: s.passage, tunnel: s.tunnel,
        surface: s.surface || 'road', hw: s.hw, ax: s.ax, az: s.az, bx: s.bx, bz: s.bz };
      if (y <= ref + 0.35) {
        if (capsule) { if (!pickCap || y > pickCap.y) pickCap = cand; }
        else if (!pick || y > pick.y) pick = cand;
      } else if (capsule) { if (!stepCap || y < stepCap.y) stepCap = cand; }
      else if (!stepUp || y < stepUp.y) stepUp = cand; // 段差を上がる場合
    };
    for (const s of list) {
      const yA = triPointY(x, z, s.q0x, s.q0z, s.y0, s.q2x, s.q2z, s.y1, s.q1x, s.q1z, s.y0);
      const yB = triPointY(x, z, s.q1x, s.q1z, s.y0, s.q2x, s.q2z, s.y1, s.q3x, s.q3z, s.y1);
      if (yA !== null || yB !== null) {
        considerY(yA, s, false);
        considerY(yB, s, false);
      } else {
        const c = closestOnSeg(x, z, s.ax, s.az, s.bx, s.bz);
        if (c.dist <= s.hw) considerY(s.y0 + (s.y1 - s.y0) * c.t, s, true);
      }
    }
    return pick || pickCap || stepUp || stepCap;
  }
  // 物理の接地点サンプル用。路面があれば路面、なければ地形
  function surfaceAt(x, z, prevY) {
    const road = roadAt(x, z, prevY);
    if (road) return { y: road.y, onRoad: true, surface: road.surface, bridge: road.bridge, layer: road.layer };
    return { y: tri(grid, x, z), onRoad: false, surface: 'offroad', bridge: false, layer: 0 };
  }
  // 路面があれば路面、なければ地形。prevYに近い面を選ぶので橋の下も通れる
  function heightAt(x, z, prevY) {
    const best = tri(grid, x, z);
    const road = roadAt(x, z, prevY ?? best);
    return road ? road.y : best;
  }
  // 建物・線路・水路との衝突判定（路面・橋・アンダーパスとの整合性を維持）
  function collisionAt(x, z, prevY, radius = BIKE_RADIUS) {
    const best = tri(grid, x, z);
    const road = roadAt(x, z, prevY ?? best);
    const i0 = Math.floor((x - radius) / HASH_CELL), i1 = Math.floor((x + radius) / HASH_CELL);
    const j0 = Math.floor((z - radius) / HASH_CELL), j1 = Math.floor((z + radius) / HASH_CELL);
    let worst = null;
    const consider = (hit) => { if (!worst || hit.depth > worst.depth) worst = hit; };

    // 1) 建物（building_passage・トンネル路面の上は通過可）
    if (!(road && (road.passage || road.tunnel))) {
      const checkedB = new Set();
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const list = buildingHash.get(`${i},${j}`);
        if (!list) continue;
        for (const b of list) {
          if (checkedB.has(b)) continue;
          checkedB.add(b);
          if (x + radius < b.minX || x - radius > b.maxX || z + radius < b.minZ || z - radius > b.maxZ) continue;
          const inside = b.outer.some((r) => pointInRing(x, z, r)) && !b.inner.some((r) => pointInRing(x, z, r));
          const e = nearestRingEdge(x, z, b.allRings);
          if (!inside && e.dist >= radius) continue;
          let nx, nz, depth;
          if (inside) {
            if (e.dist > 1e-6) { nx = (e.px - x) / e.dist; nz = (e.pz - z) / e.dist; }
            else [nx, nz] = segPerpNormal(e.ax, e.az, e.bx, e.bz);
            depth = e.dist + radius;
          } else {
            if (e.dist > 1e-6) { nx = (x - e.px) / e.dist; nz = (z - e.pz) / e.dist; }
            else [nx, nz] = segPerpNormal(e.ax, e.az, e.bx, e.bz);
            depth = radius - e.dist;
          }
          consider({ kind: 'building', id: b.id, nx, nz, depth, dist: e.dist });
        }
      }
    }

    // 2) 線路（橋・立体交差・踏切範囲では通過可）
    const crossingFree = inCrossing(x, z);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const list = railHash.get(`${i},${j}`);
      if (!list) continue;
      for (const s of list) {
        const c = closestOnSeg(x, z, s.ax, s.az, s.bx, s.bz);
        const lim = s.hw + radius;
        if (c.dist >= lim) continue;
        const railY = s.y0 + (s.y1 - s.y0) * c.t;
        if (crossingFree || (road && (road.bridge || road.tunnel || road.layer !== 0 || Math.abs(road.y - railY) > 0.8))) continue;
        let nx, nz;
        if (c.dist > 1e-6) { nx = (x - c.px) / c.dist; nz = (z - c.pz) / c.dist; }
        else [nx, nz] = segPerpNormal(s.ax, s.az, s.bx, s.bz);
        consider({ kind: 'rail', id: s.id, nx, nz, depth: lim - c.dist, dist: c.dist });
      }
    }

    // 3) 水路（道路の橋・暗渠上のみ通過可）
    if (!road) {
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const list = waterHash.get(`${i},${j}`);
        if (!list) continue;
        for (const s of list) {
          const c = closestOnSeg(x, z, s.ax, s.az, s.bx, s.bz);
          const lim = s.hw + radius;
          if (c.dist >= lim) continue;
          let nx, nz;
          if (c.dist > 1e-6) { nx = (x - c.px) / c.dist; nz = (z - c.pz) / c.dist; }
          else [nx, nz] = segPerpNormal(s.ax, s.az, s.bx, s.bz);
          consider({ kind: 'water', id: s.id, nx, nz, depth: lim - c.dist, dist: c.dist });
        }
      }
    }
    // 4) 踏切設備柱（推定配置、表示ON時のみ）
    for (const c of crossingColliders) {
      const dx = x - c.x, dz = z - c.z, dist = Math.hypot(dx, dz), lim = 0.35 + radius;
      if (dist >= lim || dist < 1e-6) continue;
      consider({ kind: 'crossing_pole', id: c.id, nx: dx / dist, nz: dz / dist, depth: lim - dist, dist });
    }
    return worst;
  }

  // すり抜け防止サブステップ＋壁沿いスライド移動解決
  function resolveMove(prevX, prevZ, nextX, nextZ, prevY, radius = BIKE_RADIUS) {
    const tx = clamp(nextX, LIMIT.minX, LIMIT.maxX);
    const tz = clamp(nextZ, LIMIT.minZ, LIMIT.maxZ);
    let cx = clamp(prevX, LIMIT.minX, LIMIT.maxX);
    let cz = clamp(prevZ, LIMIT.minZ, LIMIT.maxZ);
    let cy = prevY ?? heightAt(cx, cz);
    let lastRoad = roadAt(cx, cz, cy);
    let hit = null;
    const totalDx = tx - cx, totalDz = tz - cz;
    const totalDist = Math.hypot(totalDx, totalDz);
    const steps = Math.max(1, Math.ceil(totalDist / MAX_STEP));
    let stepX = totalDx / steps, stepZ = totalDz / steps;

    for (let s = 0; s < steps; s++) {
      const candX = clamp(cx + stepX, LIMIT.minX, LIMIT.maxX);
      const candZ = clamp(cz + stepZ, LIMIT.minZ, LIMIT.maxZ);
      const col = collisionAt(candX, candZ, cy, radius);
      if (col) {
        hit = col;
        // 法線方向へ押し出してスライドさせる（角では最大3回反復）
        let px = candX, pz = candZ, cur = col, ok = false;
        for (let iter = 0; iter < 3; iter++) {
          const push = cur.depth + 0.005;
          px = clamp(px + cur.nx * push, LIMIT.minX, LIMIT.maxX);
          pz = clamp(pz + cur.nz * push, LIMIT.minZ, LIMIT.maxZ);
          cur = collisionAt(px, pz, cy, radius);
          if (!cur) { ok = true; break; }
        }
        const moveDist = Math.hypot(px - cx, pz - cz);
        if (ok && moveDist <= Math.hypot(stepX, stepZ) + col.depth + 0.05) {
          const slideRoad = roadAt(px, pz, cy);
          // 高い橋の側面・トンネル内壁から落ちるのを防ぐ
          if (lastRoad && ((lastRoad.bridge && lastRoad.y - tri(grid, cx, cz) > 0.5) || lastRoad.tunnel) && !slideRoad) break;
          cx = px; cz = pz; lastRoad = slideRoad;
          cy = lastRoad ? lastRoad.y : tri(grid, cx, cz);
          const vn = stepX * col.nx + stepZ * col.nz;
          if (vn < 0) { stepX -= vn * col.nx; stepZ -= vn * col.nz; }
        } else {
          break;
        }
        continue;
      }
      const candRoad = roadAt(candX, candZ, cy);
      if (lastRoad && ((lastRoad.bridge && lastRoad.y - tri(grid, cx, cz) > 0.5) || lastRoad.tunnel) && !candRoad) {
        const c = closestOnSeg(candX, candZ, lastRoad.ax, lastRoad.az, lastRoad.bx, lastRoad.bz);
        let nx, nz;
        if (c.dist > 1e-6) { nx = (c.px - candX) / c.dist; nz = (c.pz - candZ) / c.dist; }
        else [nx, nz] = segPerpNormal(lastRoad.ax, lastRoad.az, lastRoad.bx, lastRoad.bz);
        hit = { kind: lastRoad.tunnel ? 'tunnel_wall' : 'bridge_edge', id: lastRoad.id, nx, nz, depth: 0, dist: c.dist };
        break;
      }
      cx = candX; cz = candZ; lastRoad = candRoad;
      cy = lastRoad ? lastRoad.y : tri(grid, cx, cz);
    }
    return { x: cx, z: cz, y: cy, hit: !!hit, kind: hit ? hit.kind : null, id: hit ? hit.id : null, nx: hit ? hit.nx : 0, nz: hit ? hit.nz : 0, onRoad: !!lastRoad };
  }

  // 近くの道へ戻る: 現在地から一番近い車道（歩道・小径は除く）の中心点を探す。
  // 橋・高架は下の道を優先するため距離に下駄を履かせ、着地点が建物等と
  // 衝突する候補は飛ばす。向きは今の進行方向に近い側へ合わせる
  function nearestRoad(x, z, headingDeg = 0) {
    const rad = headingDeg * Math.PI / 180;
    const fx = -Math.sin(rad), fz = -Math.cos(rad); // 現在の進行方向
    const cands = [];
    for (const l of lines) {
      if (l.kind !== 'road' || l.w < 3.5 || l.passage || (l.tunnel && l.length > 150)) continue;
      for (let k = 1; k < l.p.length; k++) {
        const [ax, az] = l.p[k - 1], [bx, bz] = l.p[k];
        const cx = Math.round((ax + bx) / 2 / CHUNK), cz = Math.round((az + bz) / 2 / CHUNK);
        if (Math.abs(cx - center.cx) > 1 || Math.abs(cz - center.cz) > 1) continue; // 描画中の窓の外は対象外
        const c = closestOnSeg(x, z, ax, az, bx, bz);
        const score = c.dist + (l.bridge ? 30 : 0) + (l.tunnel ? 25 : 0) + (l.layer ? 15 : 0);
        cands.push({ score, dist: c.dist, x: c.px, z: c.pz, ax, az, bx, bz, id: l.id, w: l.w, y: l.y[k - 1] + (l.y[k] - l.y[k - 1]) * c.t + LIFT });
      }
    }
    cands.sort((a, b) => a.score - b.score);
    for (const c of cands.slice(0, 60)) {
      let dx = c.bx - c.ax, dz = c.bz - c.az;
      const len = Math.hypot(dx, dz) || 1; dx /= len; dz /= len;
      if (dx * fx + dz * fz < 0) { dx = -dx; dz = -dz; } // 進行方向に近い向き
      // 左側通行: 中心線ではなく進行方向の左車線へ着地する。
      // 左ベクトルは (dz,-dx)。オフセットは車線中心の目安 w/4（上限1.9m）
      const off = Math.min(c.w / 4, 1.9);
      const lx = c.x + dz * off, lz = c.z - dx * off;
      const useLeft = !collisionAt(lx, lz, c.y, BIKE_RADIUS);
      const px2 = useLeft ? lx : c.x, pz2 = useLeft ? lz : c.z;
      if (collisionAt(px2, pz2, c.y, BIKE_RADIUS)) continue; // 建物の中等には戻さない
      return { x: px2, z: pz2, y: heightAt(px2, pz2, c.y), dist: c.dist, id: c.id,
        headingDeg: Math.atan2(-dx, -dz) * 180 / Math.PI };
    }
    return null;
  }

  const stats = { buildings: buildings.length, buildingIgnoredRoofs, roadSegs, railSegs, waterSegs, bridgePiers, tunnels: lines.filter((l) => l.tunnel).length, crossings: crossingHash.size };
  return { buildings, chunks, heightAt, roadAt, surfaceAt, collisionAt, resolveMove, nearestRoad, lines, grid, center, limit: LIMIT, tri: (x, z) => tri(grid, x, z), stats, inCrossing, setCrossingColliders: (list) => { crossingColliders = list || []; } };
}
