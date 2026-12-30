// 道路脇の景色（疾走感の通過感）。
//  電柱・信号・街灯・樹木・送電鉄塔・標識・カーブミラー・ガードレール/フェンス/生垣/塀は
//  すべて実位置データのみ（OSM＋PLATEAU京都市都市設備LOD3、data/roadside）。
//  推定配置の電柱・電線は2026-12-29に透摩指示で削除した（実位置に無いものは
//  置かない）。日本では街路の電柱がOSMにほぼ未整備（亀岡+京都で479本）で、
//  PLATEAU都市設備も先斗町周辺約1kmだけのため、電柱は実物よりかなり少ない。
//  道路標示だけは実道路中心線に沿う生成（路面上の表示のため）。
import { clamp } from './util.js?v=util1';
import { pointParts, ROADSIDE_DETAIL_DEFAULTS } from './roadside-details.js?v=citymod1';
import { buildEstimatedRecords } from './estimated-detail.js?v=citymod1';
import { canopyColor, canopyScale, isEvergreen, leafLitterColor, forestCapFor, normalizeRiverRecord, riversideCapFor, riversideLodFor, riversideColor } from './season.js?v=riverside1';
import { stampTree, speciesForHash, treeLodFor, LEAF_CARD_COUNTS } from './trees.js?v=treerealall1';

const mesh = () => ({ positions: [], normals: [], uvs: [], indices: [] });
const KINDS = ['pole', 'canopy', 'leafcard', 'trunk', 'lamp', 'signal', 'sign', 'mirrorFrame', 'mirrorFace', 'barrier', 'hedge', 'guard', 'marking', 'sidewalk', 'glow', 'signalLamp', 'bank', 'detail'];
const COLORED = new Set(['canopy', 'leafcard', 'marking', 'signalLamp', 'sign', 'glow', 'detail', 'bank']); // 頂点色で色違いを1描画に統合
const hashStr = (s) => { let n = 0; for (const c of String(s)) n = (n * 31 + c.charCodeAt(0)) % 100000; return n; };

function vert(m, x, y, z, nx = 0, ny = 1, nz = 0) {
  m.positions.push(x, y, z); m.normals.push(nx, ny, nz); m.uvs.push(x / 4, z / 4);
  if (m.colors) m.colors.push(...(m.curColor || [1, 1, 1, 1]));
  return m.positions.length / 3 - 1;
}
function quad(m, a, b, c, d, n = [0, 1, 0]) { // a-b-c-d の順（a→b, d→c が同じ向き）
  const q = vert(m, ...a, ...n); vert(m, ...b, ...n); vert(m, ...c, ...n); vert(m, ...d, ...n);
  m.indices.push(q, q + 1, q + 2, q, q + 2, q + 3);
}
// 角柱（電柱・幹・支柱）。上面キャップ付き
function prism(m, cx, cz, y0, y1, r0, r1, sides = 5, yaw = 0) {
  const ring = (y, r) => Array.from({ length: sides }, (_, i) => {
    const a = yaw + i / sides * Math.PI * 2;
    return [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
  });
  const bot = ring(y0, r0), top = ring(y1, r1);
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    const a = yaw + (i + 0.5) / sides * Math.PI * 2;
    quad(m, bot[i], bot[j], top[j], top[i], [Math.cos(a), 0, Math.sin(a)]);
  }
  const c = vert(m, cx, y1, cz);
  const tv = top.map((p) => vert(m, ...p));
  for (let i = 0; i < sides; i++) m.indices.push(c, tv[i], tv[(i + 1) % sides]);
}
// yaw回転した箱
function box(m, cx, cy, cz, sx, sy, sz, yaw = 0) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const rot = ([x, y, z]) => [cx + x * cos + z * sin, cy + y, cz - x * sin + z * cos];
  const hx = sx / 2, hy = sy / 2, hz = sz / 2;
  const faces = [
    [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz], [0, 0, 1]],
    [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz], [0, 0, -1]],
    [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz], [1, 0, 0]],
    [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz], [-1, 0, 0]],
    [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz], [0, 1, 0]],
    [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz], [0, -1, 0]],
  ];
  for (const [a, b, c, d, n] of faces) {
    const rn = [n[0] * cos + n[2] * sin, n[1], -n[0] * sin + n[2] * cos];
    quad(m, rot(a), rot(b), rot(c), rot(d), rn);
  }
}
// 2点間の梁（鉄塔の脚・ブレース）
function beam(m, a, b, t) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(...d) || 1;
  const u = d.map((v) => v / len);
  const ref = Math.abs(u[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  let v = [u[1] * ref[2] - u[2] * ref[1], u[2] * ref[0] - u[0] * ref[2], u[0] * ref[1] - u[1] * ref[0]];
  const vl = Math.hypot(...v) || 1; v = v.map((x) => x / vl * t / 2);
  const w = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const corners = (p) => [
    [p[0] + v[0] + w[0], p[1] + v[1] + w[1], p[2] + v[2] + w[2]],
    [p[0] - v[0] + w[0], p[1] - v[1] + w[1], p[2] - v[2] + w[2]],
    [p[0] - v[0] - w[0], p[1] - v[1] - w[1], p[2] - v[2] - w[2]],
    [p[0] + v[0] - w[0], p[1] + v[1] - w[1], p[2] + v[2] - w[2]],
  ];
  const A = corners(a), B = corners(b);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    quad(m, A[i], A[j], B[j], B[i], [0, 1, 0]);
  }
}
// 樹冠（八面体）
function octa(m, cx, cy, cz, rx, ry, rz) {
  const top = [cx, cy + ry, cz], bot = [cx, cy - ry, cz];
  const ring = [[cx + rx, cy, cz], [cx, cy, cz + rz], [cx - rx, cy, cz], [cx, cy, cz - rz]];
  for (let i = 0; i < 4; i++) {
    const a = ring[i], b = ring[(i + 1) % 4];
    for (const [p, q, r] of [[top, a, b], [bot, b, a]]) {
      const n = [(p[0] + q[0] + r[0]) / 3 - cx, (p[1] + q[1] + r[1]) / 3 - cy, (p[2] + q[2] + r[2]) / 3 - cz];
      const nl = Math.hypot(...n) || 1;
      const s = vert(m, ...p, n[0] / nl, n[1] / nl, n[2] / nl);
      vert(m, ...q, n[0] / nl, n[1] / nl, n[2] / nl);
      vert(m, ...r, n[0] / nl, n[1] / nl, n[2] / nl);
      m.indices.push(s, s + 1, s + 2);
    }
  }
}

// 円盤（カーブミラーの鏡面）。法線 (nx,nz) の水平方向を向く。柱は常に垂直
function disc(m, cx, cy, cz, r, nx, nz, sides = 10) {
  const px = -nz, pz = nx; // 円盤の横軸
  const c = vert(m, cx, cy, cz, nx, 0, nz);
  const ring = [];
  for (let i = 0; i < sides; i++) {
    const a = i / sides * Math.PI * 2;
    ring.push(vert(m, cx + px * Math.cos(a) * r, cy + Math.sin(a) * r,
      cz + pz * Math.cos(a) * r, nx, 0, nz));
  }
  for (let i = 0; i < sides; i++) m.indices.push(c, ring[i], ring[(i + 1) % sides]);
}

export function buildRoadside(world, objects = { points: [], lines: [] }, options = {}) {
  const buildT0 = Date.now();
  const { cx: ccx, cz: ccz } = world.center;
  const MIN_X = ccx * 500 - 750, MAX_X = MIN_X + 1500;
  const MIN_Z = ccz * 500 - 750, MAX_Z = MIN_Z + 1500;
  const inWin = (x, z, m = 15) => x >= MIN_X - m && x <= MAX_X + m && z >= MIN_Z - m && z <= MAX_Z + m;
  const chunks = new Map();
  const get = (x, z) => {
    const key = `${Math.round(x / 500)},${Math.round(z / 500)}`;
    if (!chunks.has(key)) chunks.set(key, Object.fromEntries(KINDS.map((k) => [k, COLORED.has(k) ? { ...mesh(), colors: [], curColor: [1, 1, 1, 1] } : mesh()])));
    return chunks.get(key);
  };
  const season = options.season || 'summer';
  const snowAmt = Math.min(1, Math.max(0, options.snowAmount || 0));
  // treerealall1: 既定は全ての木がreal方式（葉カード）。近・中GLB hero以外も
  // 実在木・推定森林・川辺の低木/水辺樹木まで葉カードLODで刻む。
  // ?tree=cluster / alt のときだけ従来クラスタ葉（比較用）。
  const realLeaves = (options.treeMode || 'real') === 'real';
  const cardScale = options.quality === 'high' ? 1.3 : options.quality === 'lite' ? 0.7 : 1;
  const stampV8 = (c, x, z, gy, h, crownR, th, extra = {}) => {
    const dist = Math.hypot(x - ccx * 500, z - ccz * 500);
    const lod = Math.min(3, treeLodFor(dist, options.quality || 'standard') + (extra.lodBoost || 0));
    const evergreen = extra.evergreen ?? isEvergreen(th);
    stats.treeTris += stampTree(c.canopy, { x, z, gy, h, crownR, th, lod,
      species: speciesForHash(th), evergreen, season, snow: snowAmt,
      leafCards: realLeaves ? LEAF_CARD_COUNTS[lod] * cardScale : 0,
      cardMesh: realLeaves ? c.leafcard : null,
      yaw: (hashStr(`${Math.round(x)},${Math.round(z)}`) % 628) / 100, ...extra });
    if (realLeaves && !(season === 'winter' && !evergreen)) stats.leafCards += LEAF_CARD_COUNTS[lod] * cardScale;
    stats.v8Trees++; stats.treeLod[lod]++;
  };
  const stats = { dashes: 0, edgeLines: 0, trees: 0, heroTrees: 0, lamps: 0, signals: 0,
    towers: 0, realPoles: 0, signs: 0, mirrors: 0, mirrorsDirected: 0,
    barriers: 0, skipped: 0, vending: 0, busStops: 0, benches: 0, bollards: 0,
    cycleBarriers: 0, gates: 0, retainingWalls: 0, retainingSkipped: 0,
    estimatedPoles: 0, estimatedWires: 0, estimatedCurbs: 0, estimatedDrainage: 0,
    estimatedGuardrails: 0, estimatedPatches: 0, crosswalks: 0, crosswalkDup: 0, sidewalks: 0, sidewalkSkipped: 0, banks: 0, catenary: 0, riverGrass: 0, riverStairs: 0, forestTrees: 0, leafLitter: 0, riverside: 0, riversideSkipped: 0, v8Trees: 0, treeTris: 0, treeLod: [0, 0, 0, 0], leafCards: 0, signalsHanging: 0, signalPolesOnRoad: 0 };

  // ---- 衝突（円柱＋柵/壁/ガードレールの線分） ----
  const circleHash = new Map(), segHash = new Map();
  const pushHash = (map, cell, x, z, item) => {
    const key = `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  };
  const addCircle = (x, z, r, kind = 'pole') => pushHash(circleHash, 10, x, z, { x, z, r, kind });
  const addSegCollider = (ax, az, bx, bz) => {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 10));
    for (let i = 0; i <= n; i++) pushHash(segHash, 10, ax + (bx - ax) * i / n, az + (bz - az) * i / n,
      { ax, az, bx, bz });
  };
  function collide(x, z, radius = 0.5) {
    let worst = null;
    const consider = (nx, nz, depth, kind) => {
      if (depth > 0 && (!worst || depth > worst.depth)) worst = { nx, nz, depth, kind };
    };
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      for (const c of circleHash.get(`${Math.floor(x / 10) + i},${Math.floor(z / 10) + j}`) || []) {
        const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz), lim = c.r + radius;
        if (d < lim) consider(d > 1e-6 ? dx / d : 1, d > 1e-6 ? dz / d : 0, lim - d, c.kind);
      }
      const seenSeg = new Set();
      for (const s of segHash.get(`${Math.floor(x / 10) + i},${Math.floor(z / 10) + j}`) || []) {
        if (seenSeg.has(s)) continue;
        seenSeg.add(s);
        const dx = s.bx - s.ax, dz = s.bz - s.az, len2 = dx * dx + dz * dz || 1;
        const t = clamp(((x - s.ax) * dx + (z - s.az) * dz) / len2, 0, 1);
        const px = s.ax + dx * t, pz = s.az + dz * t;
        const ddx = x - px, ddz = z - pz, d = Math.hypot(ddx, ddz), lim = radius + 0.15;
        if (d < lim) {
          let nx, nz;
          if (d > 1e-6) { nx = ddx / d; nz = ddz / d; }
          else { const l = Math.sqrt(len2); nx = -dz / l; nz = dx / l; }
          consider(nx, nz, lim - d, 'barrier');
        }
      }
    }
    return worst;
  }

  // ---- 近傍道路セグメント（街灯・信号の向き、交差点判定用） ----
  const roadSegHash = new Map();
  for (const l of world.lines) {
    if (l.kind !== 'road' || l.w < 3.5) continue;
    for (let k = 1; k < l.p.length; k++) {
      const [ax, az] = l.p[k - 1], [bx, bz] = l.p[k];
      if (!inWin((ax + bx) / 2, (az + bz) / 2, 60)) continue;
      const seg = { id: l.id, ax, az, bx, bz, w: l.w };
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 25));
      for (let i = 0; i <= n; i++) pushHash(roadSegHash, 25, ax + (bx - ax) * i / n, az + (bz - az) * i / n, seg);
    }
  }
  const segsNear = (x, z, cells = 1) => {
    const out = [], seen = new Set();
    for (let j = -cells; j <= cells; j++) for (let i = -cells; i <= cells; i++)
      for (const s of roadSegHash.get(`${Math.floor(x / 25) + i},${Math.floor(z / 25) + j}`) || [])
        if (!seen.has(s)) { seen.add(s); out.push(s); }
    return out;
  };
  function nearestRoadSeg(x, z) {
    let best = null;
    for (const s of segsNear(x, z, 2)) {
      const dx = s.bx - s.ax, dz = s.bz - s.az, len2 = dx * dx + dz * dz || 1;
      const t = clamp(((x - s.ax) * dx + (z - s.az) * dz) / len2, 0, 1);
      const px = s.ax + dx * t, pz = s.az + dz * t, d = Math.hypot(x - px, z - pz);
      if (!best || d < best.d) best = { d, px, pz, dx: dx / Math.sqrt(len2), dz: dz / Math.sqrt(len2), w: s.w };
    }
    return best && best.d <= 70 ? best : null;
  }
  // 交差点付近か（別道路が近くを横切る）。標示を交差点内に引かないため
  function nearCrossing(x, z, ownId, ownDx, ownDz) {
    for (const s of roadSegHash.get(`${Math.floor(x / 25)},${Math.floor(z / 25)}`) || []) {
      if (s.id === ownId || s.w < 5) continue;
      const dx = s.bx - s.ax, dz = s.bz - s.az, len = Math.hypot(dx, dz) || 1;
      if (Math.abs((dx / len) * ownDx + (dz / len) * ownDz) > 0.86) continue; // 平行路は無視
      const t = clamp(((x - s.ax) * dx + (z - s.az) * dz) / (len * len), 0, 1);
      if (Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t)) < 4) return true;
    }
    return false;
  }

  // ---- OSM実位置オブジェクト ----
  const drawPole = (x, z, gy, h, yaw, crossLen = 1.8) => {
    const c = get(x, z);
    prism(c.pole, x, z, gy - 0.2, gy + h, 0.17, 0.12, 5, yaw);
    box(c.pole, x, gy + h - 0.5, z, crossLen, 0.12, 0.09, yaw);
    box(c.pole, x, gy + h - 1.15, z, crossLen * 0.78, 0.1, 0.08, yaw);
  };
  const signalPts = [];
  for (const p of objects.points || []) {
    if (p.code === 4) signalPts.push([p.x, p.z]);
    if (!inWin(p.x, p.z)) continue;
    const gy = world.tri(p.x, p.z);
    const c = get(p.x, p.z);
    if (p.code === 3) { // 樹木
      if (world.collisionAt(p.x, p.z, gy, 0.3)?.kind === 'building') { stats.skipped++; continue; }
      const h = clamp(p.h || 6.5, 3, 18);
      const crownR = clamp(p.crown ? p.crown / 2 : h * 0.28, 1.1, 4.5);
      // 近距離hero（原寸GLB）以外は全てv8減面LODで刻む（treeall1）。
      // 冬の落葉樹は幹・枝のみで、白い三角錐樹冠は出さない。
      const hero = options.heroKeys?.has(`${p.x},${p.z}`);
      if (hero) stats.heroTrees++;
      const gh = hashStr(`${p.x},${p.z}`);
      const th = (gh % 1000) / 1000;
      if (!hero) stampV8(c, p.x, p.z, gy, h, crownR, th);
      if (season === 'autumn' || season === 'winter') { // 落ち葉絨毯（実在木の下）
        c.detail.curColor = leafLitterColor(th);
        const lr = crownR * 1.25;
        quad(c.detail, [p.x - lr, gy + 0.06, p.z - lr], [p.x + lr, gy + 0.06, p.z - lr],
          [p.x + lr, gy + 0.06, p.z + lr], [p.x - lr, gy + 0.06, p.z + lr]);
        stats.leafLitter++;
      }
      addCircle(p.x, p.z, 0.28, 'tree');
      stats.trees++;
    } else if (p.code === 2) { // 街灯
      const near = nearestRoadSeg(p.x, p.z);
      let ax = 1, az = 0;
      if (near && near.d > 0.5) { ax = (near.px - p.x) / near.d; az = (near.pz - p.z) / near.d; }
      const yaw = Math.atan2(-az, ax);
      prism(c.pole, p.x, p.z, gy - 0.2, gy + 7, 0.1, 0.07, 5);
      box(c.pole, p.x + ax * 0.8, gy + 6.95, p.z + az * 0.8, 1.7, 0.09, 0.09, yaw);
      box(c.lamp, p.x + ax * 1.55, gy + 6.88, p.z + az * 1.55, 0.75, 0.12, 0.28, yaw);
      // 夜の光だまり（実位置の街灯下。昼は不透明度0）。
      // 頂点アルファの放射グラデーションで縁を滑らかに消す（ベタ塗り八角形対策。
      // 描画回数は同じ、三角形は10→30/基）
      {
        const gx = p.x + ax * 1.55, gz = p.z + az * 1.55, r = 5.2, seg = 12;
        const ring = (rr, alpha) => {
          c.glow.curColor = [1, 1, 1, alpha];
          return Array.from({ length: seg }, (_, i) => {
            const a = i / seg * Math.PI * 2;
            return vert(c.glow, gx + Math.cos(a) * rr, gy + 0.16, gz + Math.sin(a) * rr);
          });
        };
        c.glow.curColor = [1, 1, 1, 1];
        const ctr = vert(c.glow, gx, gy + 0.16, gz);
        const mid = ring(r * 0.5, 0.42), outer = ring(r, 0);
        for (let i = 0; i < seg; i++) {
          const j = (i + 1) % seg;
          c.glow.indices.push(ctr, mid[j], mid[i]);
          c.glow.indices.push(mid[i], mid[j], outer[j], mid[i], outer[j], outer[i]);
        }
        c.glow.curColor = [1, 1, 1, 1];
      }
      addCircle(p.x, p.z, 0.16);
      stats.lamps++;
    } else if (p.code === 4) { // 信号
      // signalhang1（透摩指摘「道路の真ん中に刺さってる信号機は多分吊るされてる
      // タイプ」）: OSMノードが車道上（中心線から道路半幅以内）なら支柱を
      // 真ん中に刺さず、両側歩道側の支柱＋ワイヤー吊り下げ式にする（推定配置、
      // 灯器位置はノード実位置の上空）。歩道側ノードは従来の支柱＋アーム式。
      const near = nearestRoadSeg(p.x, p.z);
      let ax = 1, az = 0, rdx = 0, rdz = 1;
      if (near) {
        rdx = near.dx; rdz = near.dz;
        if (near.d > 0.5) { ax = (near.px - p.x) / near.d; az = (near.pz - p.z) / near.d; }
      }
      const boxYaw = Math.atan2(-rdz, rdx) + Math.PI / 2; // 灯器の長軸は車線方向と直交
      const drawHead = (hx, hz, hy) => {
        box(c.signal, hx, hy, hz, 1.05, 0.38, 0.3, boxYaw);
        for (const s of [1, -1]) for (let i = -1; i <= 1; i++) {
          const lx = hx - rdz * i * 0.32 + rdx * s * 0.17;
          const lz = hz + rdx * i * 0.32 + rdz * s * 0.17;
          // 灯色: 青(i=-1)・黄(0)・赤(1)。点灯サイクルは未実装で全灯色付き
          c.signalLamp.curColor = [[0.1, 0.85, 0.4, 1], [1, 0.72, 0.12, 1], [0.95, 0.14, 0.1, 1]][i + 1];
          box(c.signalLamp, lx, hy, lz, 0.2, 0.2, 0.05, boxYaw);
        }
      };
      const onCarriageway = (x, z) => {
        const r = world.roadAt(x, z, world.tri(x, z));
        return r && r.surface !== 'roadLight'; // 歩道・小径は支柱位置として可
      };
      const onRoad = near && near.d < near.w / 2 - 0.3;
      if (onRoad) {
        // 吊り下げ式: 道路直交方向の両端（車道外）へ支柱、ワイヤーを張る
        const pxn = -rdz, pzn = rdx; // 道路直交（左手系の向きは問わない）
        const poles = [];
        for (const side of [1, -1]) {
          // 交差点では直交側が交差道路の上になるため、道路方向へずらした
          // 候補も含め車道外・建物外の最寄りを選ぶ（角の歩道側へ寄せる）
          let qx = near.px + pxn * side * (near.w / 2 + 0.8);
          let qz = near.pz + pzn * side * (near.w / 2 + 0.8), bestScore = 1e9;
          for (let off = near.w / 2 + 0.8; off <= near.w / 2 + 14; off += 0.9)
            for (const along of [0, 2.5, -2.5, 5, -5, 8, -8, 12, -12, 16, -16, 20, -20, 26, -26]) {
              const tx = near.px + pxn * side * off + rdx * along;
              const tz = near.pz + pzn * side * off + rdz * along;
              const ty = world.tri(tx, tz);
              if (onCarriageway(tx, tz)) continue;
              if (world.collisionAt(tx, tz, ty, 0.3)?.kind === 'building') continue;
              const score = off + Math.abs(along) * 0.6;
              if (score < bestScore) { bestScore = score; qx = tx; qz = tz; }
            }
          const qy = world.tri(qx, qz);
          prism(c.pole, qx, qz, qy - 0.2, gy + 6.1, 0.13, 0.1, 5);
          if (onCarriageway(qx, qz)) stats.signalPolesOnRoad++;
          addCircle(qx, qz, 0.18);
          poles.push([qx, qz]);
        }
        // ワイヤー（両支柱間、わずかに垂れる2区間）と吊り金具
        const midY = gy + 5.85;
        beam(c.pole, [poles[0][0], gy + 6.05, poles[0][1]], [p.x, midY, p.z], 0.035);
        beam(c.pole, [p.x, midY, p.z], [poles[1][0], gy + 6.05, poles[1][1]], 0.035);
        beam(c.pole, [p.x, midY, p.z], [p.x, gy + 5.28, p.z], 0.05);
        drawHead(p.x, p.z, gy + 5.05);
        stats.signalsHanging++;
      } else {
        const yaw = Math.atan2(-az, ax);
        prism(c.pole, p.x, p.z, gy - 0.2, gy + 5.6, 0.13, 0.1, 5);
        if (onCarriageway(p.x, p.z)) stats.signalPolesOnRoad++;
        box(c.pole, p.x + ax * 1.6, gy + 5.5, p.z + az * 1.6, 3.3, 0.11, 0.11, yaw);
        drawHead(p.x + ax * 2.9, p.z + az * 2.9, gy + 5.05);
        addCircle(p.x, p.z, 0.18);
      }
      stats.signals++;
    } else if (p.code === 5) { // 標識（PLATEAU都市設備の実位置）
      const near = nearestRoadSeg(p.x, p.z);
      const yaw = near ? Math.atan2(-near.dz, near.dx) + Math.PI / 2 : 0;
      const h = clamp(p.h || 3, 2, 6);
      prism(c.pole, p.x, p.z, gy - 0.2, gy + h, 0.06, 0.05, 5);
      c.sign.curColor = [[0.15, 0.35, 0.75, 1], [0.92, 0.92, 0.9, 1], [0.8, 0.15, 0.12, 1]][hashStr(`${p.x},${p.z}`) % 3];
      box(c.sign, p.x, gy + h - 0.35, p.z, 0.75, 0.6, 0.05, yaw);
      addCircle(p.x, p.z, 0.12);
      stats.signs++;
    } else if (p.code === 6) { // カーブミラー（実位置。形状はChatGPT版、接続のみ既存方式へ）
      // 路面上・建物内のノードは置かない（位置の推定をしないため）
      if (world.roadAt(p.x, p.z, gy) ||
          world.collisionAt(p.x, p.z, gy, 0.3)?.kind === 'building') { stats.skipped++; continue; }
      const near = nearestRoadSeg(p.x, p.z);
      // 道路側が特定できない場合は推測して置かない（ChatGPT版の条件）
      if (!near || near.d < 0.25 || near.d > 15) { stats.skipped++; continue; }
      let nx, nz;
      if (p.flag >= 0) { // directionタグあり（北=0度・時計回り）: 実データの向きを優先
        const a = p.flag * Math.PI / 180;
        nx = Math.sin(a); nz = -Math.cos(a);
        stats.mirrorsDirected++;
      } else {
        // 向き未確認: 最寄り道路の方向を向くと推定（記録済みの推定）
        nx = (near.px - p.x) / near.d; nz = (near.pz - p.z) / near.d;
      }
      // 支柱・支持アームは既存pole素材を再利用（描画回数を増やさない）
      prism(c.pole, p.x, p.z, gy - 0.2, gy + 2.65, 0.055, 0.045, 8); // 柱は垂直
      const cx = p.x + nx * 0.12, cz = p.z + nz * 0.12, cy = gy + 3.0; // 鏡の中心
      beam(c.pole, [p.x, gy + 2.55, p.z], [cx, cy, cz], 0.045); // 支持アーム
      // 橙色の円形フレーム（半径0.40、12分割の梁）
      const rx = nz, rz = -nx, radius = 0.40, segments = 12, rim = [];
      for (let i = 0; i < segments; i++) {
        const a = i / segments * Math.PI * 2;
        rim.push([cx + rx * Math.cos(a) * radius, cy + Math.sin(a) * radius,
          cz + rz * Math.cos(a) * radius]);
      }
      for (let i = 0; i < segments; i++) beam(c.mirrorFrame, rim[i], rim[(i + 1) % segments], 0.065);
      // 銀色の鏡面（半径0.32、フレームから前方へ0.025）
      disc(c.mirrorFace, cx + nx * 0.025, cy, cz + nz * 0.025, 0.32, nx, nz, segments);
      addCircle(p.x, p.z, 0.12, 'mirror'); // 支柱のみ衝突
      stats.mirrors++;
    } else if (p.code === 0) { // 実在の電柱
      const near = nearestRoadSeg(p.x, p.z);
      const yaw = near ? Math.atan2(-near.dz, near.dx) + Math.PI / 2 : hashStr(`${p.x},${p.z}`) % 180 * Math.PI / 180;
      drawPole(p.x, p.z, gy, clamp(p.h || 10, 6, 16), yaw);
      addCircle(p.x, p.z, 0.22);
      stats.realPoles++;
    } else if (p.code === 1) { // 送電鉄塔（簡略ラチス）
      const h = clamp(p.h || 32, 15, 60);
      const baseR = clamp(h * 0.11, 2.2, 5), topR = baseR * 0.32;
      const yaw = hashStr(`${p.x},${p.z}`) % 90 * Math.PI / 180;
      const corner = (r, y, i) => {
        const a = yaw + Math.PI / 4 + i * Math.PI / 2;
        return [p.x + Math.cos(a) * r, gy + y, p.z + Math.sin(a) * r];
      };
      for (let i = 0; i < 4; i++) {
        beam(c.pole, corner(baseR, -0.2, i), corner(topR, h * 0.82, i), 0.22);
        for (const f of [0.3, 0.55]) {
          const r0 = baseR + (topR - baseR) * f, r1 = baseR + (topR - baseR) * (f + 0.25);
          beam(c.pole, corner(r0, h * 0.82 * f, i), corner(r1, h * 0.82 * (f + 0.25), (i + 1) % 4), 0.09);
          beam(c.pole, corner(r0, h * 0.82 * f, (i + 1) % 4), corner(r1, h * 0.82 * (f + 0.25), i), 0.09);
        }
      }
      [0.86, 0.93, 1.0].forEach((f, i) => {
        box(c.pole, p.x, gy + h * f, p.z, h * (0.3 - i * 0.035), 0.28, 0.28, yaw);
      });
      prism(c.pole, p.x, p.z, gy + h * 0.8, gy + h * 1.04, 0.3, 0.12, 4, yaw);
      addCircle(p.x, p.z, baseR * 0.8, 'tower');
      stats.towers++;
    }
  }
  const BARRIER_H = [0.65, 1.4, 1.1, 1.7]; // guard_rail, fence, hedge, wall
  for (const l of objects.lines || []) {
    const h = BARRIER_H[l.code] ?? 1.2;
    for (let k = 1; k < l.pts.length; k++) {
      const [ax, az] = l.pts[k - 1], [bx, bz] = l.pts[k];
      if (!inWin((ax + bx) / 2, (az + bz) / 2)) continue;
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.3) continue;
      const n = Math.max(1, Math.ceil(len / 10));
      const kind = l.code === 0 ? 'guard' : l.code === 2 ? 'hedge' : 'barrier';
      for (let i = 1; i <= n; i++) {
        const x0 = ax + (bx - ax) * (i - 1) / n, z0 = az + (bz - az) * (i - 1) / n;
        const x1 = ax + (bx - ax) * i / n, z1 = az + (bz - az) * i / n;
        const y0 = world.tri(x0, z0), y1 = world.tri(x1, z1);
        const dx = x1 - x0, dz = z1 - z0, dl = Math.hypot(dx, dz) || 1;
        const nrm = [-dz / dl, 0, dx / dl];
        const c = get((x0 + x1) / 2, (z0 + z1) / 2);
        quad(c[kind], [x0, y0 - 0.1, z0], [x1, y1 - 0.1, z1], [x1, y1 + h, z1], [x0, y0 + h, z0], nrm);
        if (l.code === 0) { // 支柱（実ライン上、4m間隔）
          const nPost = Math.max(1, Math.round(len / 4));
          for (let pi = 0; pi < nPost; pi++) {
            const t = pi / nPost;
            const gx = ax + (bx - ax) * t, gz = az + (bz - az) * t;
            const gy2 = world.tri(gx, gz);
            prism(get(gx, gz).pole, gx, gz, gy2 - 0.1, gy2 + h - 0.05, 0.07, 0.07, 4);
          }
        }
        if (l.code === 0) { // ガードレールの上部ビーム
          quad(c.guard, [x0, y0 + h - 0.28, z0], [x1, y1 + h - 0.28, z1],
            [x1, y1 + h, z1], [x0, y0 + h, z0], nrm);
        }
        stats.barriers++;
      }
      // 衝突: 生垣以外。路面を横切る部分（門など）は塞がない
      if (l.code !== 2) {
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        if (!world.roadAt(mx, mz, world.tri(mx, mz))) addSegCollider(ax, az, bx, bz);
      }
    }
  }


  // ---- 実位置の詳細物（ChatGPT roadside-details 土台、結合メッシュ化） ----
  // 位置はOSM実データ（data/details）。向き・寸法・擁壁高さはタグがほぼ無い
  // ため推定として分離明記（向きは最寄り道路方向、寸法はモジュール既定値、
  // 擁壁高さ1.2m）。部品は pointParts（x/zオフセット修正済み）で生成し、
  // chunk×detail の頂点色結合メッシュ1描画にまとめる。
  const DETAIL_TYPE = { 7: 'vending_machine', 8: 'bus_stop', 9: 'bench',
    10: 'bollard', 11: 'barrier', 12: 'gate' };
  const DETAIL_COLOR = { concrete: [0.52, 0.51, 0.48, 1], metal: [0.25, 0.27, 0.28, 1],
    machine: [0.72, 0.73, 0.70, 1], glass: [0.15, 0.35, 0.45, 1],
    dark: [0.10, 0.10, 0.10, 1], sign: [0.85, 0.85, 0.82, 1], wood: [0.40, 0.27, 0.16, 1] };
  const VENDING_COLOR = { 1: [0.72, 0.18, 0.16, 1], 2: [0.45, 0.46, 0.48, 1],
    3: [0.55, 0.75, 0.85, 1], 4: [0.16, 0.32, 0.22, 1] };
  for (const p of objects.points || []) {
    const type = DETAIL_TYPE[p.code];
    if (!type || !inWin(p.x, p.z)) continue;
    const gy = world.tri(p.x, p.z);
    // バス停ノードは代表点（柱の実位置でない）: 車道上のものは置かない
    if (p.code === 8 && world.roadAt(p.x, p.z, gy)) { stats.skipped++; continue; }
    if ((p.code === 7 || p.code === 8 || p.code === 9) &&
        world.collisionAt(p.x, p.z, gy, 0.3)?.kind === 'building') { stats.skipped++; continue; }
    let nx = 0, nz = 1;
    if (p.dir >= 0) { const a = p.dir * Math.PI / 180; nx = Math.sin(a); nz = -Math.cos(a); }
    else {
      const near = nearestRoadSeg(p.x, p.z);
      if (near && near.d > 0.3) { nx = (near.px - p.x) / near.d; nz = (near.pz - p.z) / near.d; }
      else if (near) { nx = -near.dz; nz = near.dx; }
    }
    const yawDeg = Math.atan2(nx, nz) * 180 / Math.PI;
    const record = { id: `osm-${p.code}-${p.x},${p.z}`, type, geometry: 'point',
      x: p.x, z: p.z, directionDeg: yawDeg, verified: true,
      estimatedDimensions: true, evidenceRef: 'OSM real position (data/details)' };
    const c = get(p.x, p.z);
    for (const part of pointParts(record, gy, ROADSIDE_DETAIL_DEFAULTS)) {
      c.detail.curColor = (type === 'vending_machine' && part.name === 'vending-cabinet' &&
        VENDING_COLOR[p.attr]) || DETAIL_COLOR[part.material] || DETAIL_COLOR.concrete;
      box(c.detail, part.x, part.y, part.z, part.sx, part.sy, part.sz, yawDeg * Math.PI / 180);
    }
    if (p.code === 8 && (p.attr & 1)) { // 上屋あり明示（shelter=yes）のみ屋根
      c.detail.curColor = DETAIL_COLOR.metal;
      box(c.detail, p.x, gy + 2.35, p.z, 2.4, 0.08, 1.2, yawDeg * Math.PI / 180);
    }
    const collideR = { 7: 0.55, 8: 0.12, 9: 0.45, 10: 0.16, 11: 0.55, 12: 0.55 }[p.code];
    addCircle(p.x, p.z, collideR, 'detail');
    if (p.code === 7) stats.vending++;
    else if (p.code === 8) stats.busStops++;
    else if (p.code === 9) stats.benches++;
    else if (p.code === 10) stats.bollards++;
    else if (p.code === 11) stats.cycleBarriers++;
    else stats.gates++;
  }
  // 擁壁（実ライン。高さ1.2mは推定、厚みは面で表現）
  for (const l of objects.lines || []) {
    if (l.code !== 4) continue;
    for (let k = 1; k < l.pts.length; k++) {
      const [ax, az] = l.pts[k - 1], [bx, bz] = l.pts[k];
      if (!inWin((ax + bx) / 2, (az + bz) / 2)) continue;
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.3) continue;
      const n = Math.max(1, Math.ceil(len / 10));
      const H = 1.2; // 推定高さ（heightタグはほぼ無い）
      for (let i = 1; i <= n; i++) {
        const x0 = ax + (bx - ax) * (i - 1) / n, z0 = az + (bz - az) * (i - 1) / n;
        const x1 = ax + (bx - ax) * i / n, z1 = az + (bz - az) * i / n;
        const y0 = world.tri(x0, z0), y1 = world.tri(x1, z1);
        const dx = x1 - x0, dz = z1 - z0, dl = Math.hypot(dx, dz) || 1;
        const nrm = [-dz / dl, 0, dx / dl];
        const c = get((x0 + x1) / 2, (z0 + z1) / 2);
        c.detail.curColor = [0.50, 0.49, 0.45, 1];
        // 厚み±0.14mの両面。同一面に表裏2枚を重ねるとz-fightingで
        // チカチカする（2026-12-30実機指摘）ため面を分ける
        const tx = -dz / dl * 0.14, tz = dx / dl * 0.14;
        quad(c.detail, [x0 + tx, y0 - 0.3, z0 + tz], [x1 + tx, y1 - 0.3, z1 + tz],
          [x1 + tx, y1 + H, z1 + tz], [x0 + tx, y0 + H, z0 + tz], nrm);
        quad(c.detail, [x1 - tx, y1 - 0.3, z1 - tz], [x0 - tx, y0 - 0.3, z0 - tz],
          [x0 - tx, y0 + H, z0 - tz], [x1 - tx, y1 + H, z1 - tz],
          [-nrm[0], 0, -nrm[2]]);
        quad(c.detail, [x0 - tx, y0 + H, z0 - tz], [x1 - tx, y1 + H, z1 - tz],
          [x1 + tx, y1 + H, z1 + tz], [x0 + tx, y0 + H, z0 + tz]);
        stats.retainingWalls++;
      }
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      if (!world.roadAt(mx, mz, world.tri(mx, mz))) addSegCollider(ax, az, bx, bz);
      else stats.retainingSkipped++;
    }
  }

  // ---- 推定配置（既定OFF。設定でONのときだけ実道路中心線から生成） ----
  if (options.showEstimated) {
    const est = buildEstimatedRecords(world, inWin, (x, z) => world.tri(x, z));
    const poleById = new Map();
    for (const pole of est.poles) {
      const c = get(pole.x, pole.z);
      const yaw = (pole.directionDeg || 0) * Math.PI / 180;
      prism(c.pole, pole.x, pole.z, pole.y - 0.2, pole.y + pole.height, 0.15, 0.11, 5, yaw);
      box(c.pole, pole.x, pole.y + 8.9, pole.z, 1.8, 0.1, 0.09, yaw + Math.PI / 2);
      addCircle(pole.x, pole.z, 0.2, 'pole');
      poleById.set(pole.id, pole);
      stats.estimatedPoles++;
    }
    for (const wire of est.wires) {
      const a = poleById.get(wire.fromPoleId), b = poleById.get(wire.toPoleId);
      if (!a || !b) continue;
      beam(get((a.x + b.x) / 2, (a.z + b.z) / 2).pole,
        [a.x, a.y + 8.9, a.z], [b.x, b.y + 8.9, b.z], 0.035);
      stats.estimatedWires++;
    }
    const lineQuads = (records, kind, h, yOff, counter) => {
      for (const rec of records) {
        for (let k = 1; k < rec.points.length; k++) {
          const [ax, ay, az] = rec.points[k - 1], [bx, by, bz] = rec.points[k];
          if (!inWin((ax + bx) / 2, (az + bz) / 2, 0)) continue;
          const len = Math.hypot(bx - ax, bz - az);
          if (len < 0.5 || len > 60) continue;
          const nrm = [-(bz - az) / len, 0, (bx - ax) / len];
          quad(get((ax + bx) / 2, (az + bz) / 2)[kind],
            [ax, ay + yOff, az], [bx, by + yOff, bz],
            [bx, by + yOff + h, bz], [ax, ay + yOff + h, az], nrm);
          stats[counter]++;
        }
      }
    };
    lineQuads(est.curbs, 'sidewalk', 0.14, 0, 'estimatedCurbs');
    lineQuads(est.drainage, 'barrier', 0.03, 0.01, 'estimatedDrainage');
    lineQuads(est.guardrails, 'guard', 0.3, 0.35, 'estimatedGuardrails');
    for (const patch of est.patches) {
      const [a, b, cc, d] = patch.polygon;
      const c = get(a[0], a[2]);
      c.marking.curColor = [0.16, 0.16, 0.17, 1];
      quad(c.marking, a, b, cc, d);
      stats.estimatedPatches++;
    }
    stats.estimatedMarkingsValidated = est.counts.markings;
    stats.estimatedFacadeValidated = est.facadeAccepted;
  }

  // ---- 道路標示（中心線・車線境界・路側帯線） ----
  const dashQuad = (m, cx, cz, dx, dz, len, wid, y0, y1) => {
    const px = -dz * wid / 2, pz = dx * wid / 2;
    quad(m,
      [cx - dx * len / 2 + px, y0, cz - dz * len / 2 + pz],
      [cx - dx * len / 2 - px, y0, cz - dz * len / 2 - pz],
      [cx + dx * len / 2 - px, y1, cz + dz * len / 2 - pz],
      [cx + dx * len / 2 + px, y1, cz + dz * len / 2 + pz]);
  };
  for (const l of world.lines) {
    if (l.kind !== 'road' || l.passage || l.tunnel || l.w < 5.5) continue;
    const isMotorway = l.highway === 'motorway';
    const yellow = l.w >= 10 && !isMotorway;
    const period = l.w >= 10 ? 12 : 9, dashLen = l.w >= 10 ? 4 : 3;
    const lanes = isMotorway ? [-l.w / 6, l.w / 6] : [0];
    let acc = 0;
    for (let k = 1; k < l.p.length; k++) {
      const [ax, az] = l.p[k - 1], [bx, bz] = l.p[k];
      const segLen = Math.hypot(bx - ax, bz - az);
      if (segLen < 0.01 || !inWin((ax + bx) / 2, (az + bz) / 2, 0)) { acc = (acc + segLen) % period; continue; }
      const dx = (bx - ax) / segLen, dz = (bz - az) / segLen;
      // 中心線ダッシュ
      for (let s = period - acc; s <= segLen; s += period) {
        const t = s / segLen;
        const cxp = ax + (bx - ax) * t, czp = az + (bz - az) * t;
        const y = l.y[k - 1] + (l.y[k] - l.y[k - 1]) * t + 0.13;
        if (!isMotorway && nearCrossing(cxp, czp, l.id, dx, dz)) continue;
        const c = get(cxp, czp);
        for (const off of lanes) {
          c.marking.curColor = yellow ? [0.95, 0.72, 0.16, 1] : [0.93, 0.93, 0.91, 1];
          dashQuad(c.marking,
            cxp - dz * off, czp + dx * off, dx, dz, dashLen, 0.16,
            y - (l.y[k] - l.y[k - 1]) * dashLen / 2 / segLen,
            y + (l.y[k] - l.y[k - 1]) * dashLen / 2 / segLen);
          stats.dashes++;
        }
      }
      acc = (acc + segLen) % period;
      // 路側帯線（幹線のみ・連続）
      if (l.w >= 10) {
        const c = get((ax + bx) / 2, (az + bz) / 2);
        c.marking.curColor = [0.93, 0.93, 0.91, 1];
        for (const side of [1, -1]) {
          const off = side * (l.w / 2 - 0.45);
          dashQuad(c.marking, (ax + bx) / 2 - dz * off, (az + bz) / 2 + dx * off,
            dx, dz, segLen + 0.05, 0.15, l.y[k - 1] + 0.13, l.y[k] + 0.13);
          stats.edgeLines++;
        }
      }
    }
  }


  // ---- 横断歩道・停止線（信号のある交差点＋幹線交差点。位置は実道路網から生成） ----
  {
    const ends = new Map();
    for (const l of world.lines) {
      if (l.kind !== 'road' || l.passage || l.tunnel || l.w < 5.5 || l.bridge) continue;
      for (const end of [0, 1]) {
        const i = end === 0 ? 0 : l.p.length - 1, j = end === 0 ? 1 : l.p.length - 2;
        if (!l.p[j]) continue;
        const [x, z] = l.p[i];
        if (!inWin(x, z, 0)) continue;
        const key = `${Math.round(x * 2)},${Math.round(z * 2)}`;
        if (!ends.has(key)) ends.set(key, []);
        const segLen = Math.hypot(l.p[j][0] - x, l.p[j][1] - z) || 1;
        ends.get(key).push({ id: l.id, w: l.w, x, z,
          dx: (l.p[j][0] - x) / segLen, dz: (l.p[j][1] - z) / segLen,
          y: l.y[i], slope: (l.y[j] - l.y[i]) / segLen });
      }
    }
    const placedCross = []; // 近い交差点ノード同士の二重生成を防ぐ
    for (const apps of ends.values()) {
      const uniq = [...new Map(apps.map((a) => [a.id + ':' + a.dx.toFixed(2), a])).values()];
      if (uniq.length < 3) continue;
      const { x, z } = uniq[0];
      const maxW = Math.max(...uniq.map((a) => a.w));
      const signalized = signalPts.some(([sx, sz]) => (sx - x) ** 2 + (sz - z) ** 2 < 32 * 32);
      if (!signalized && maxW < 11) continue;
      for (const a of uniq) {
        const crossHalf = Math.max(...uniq.filter((o) => o !== a).map((o) => o.w)) / 2;
        const dist = crossHalf + 2.4;
        const cxp = a.x + a.dx * dist, czp = a.z + a.dz * dist;
        // 駅前など交差点ノードが10m弱しか離れていない場所では、同じ接近方向の
        // 横断歩道が2組重なって巨大に見えた（stage9実機）。中心が近く向きも
        // 近いものは先に置いた方だけ残す
        if (placedCross.some((p) => {
          const d = Math.hypot(p.x - cxp, p.z - czp);
          return d < 3.2 || (d < 7 && Math.abs(p.dx * a.dx + p.dz * a.dz) > 0.65);
        })) { stats.crosswalkDup++; continue; }
        placedCross.push({ x: cxp, z: czp, dx: a.dx, dz: a.dz });
        const y = a.y + a.slope * dist + 0.14;
        const c = get(cxp, czp);
        c.marking.curColor = [0.93, 0.93, 0.91, 1];
        const px = -a.dz, pz = a.dx;
        for (let o = -a.w / 2 + 0.7; o <= a.w / 2 - 0.7; o += 0.92) {
          dashQuad(c.marking, cxp + px * o, czp + pz * o, a.dx, a.dz, 2.8, 0.45,
            y - a.slope * 1.5, y + a.slope * 1.5);
        }
        // 停止線（左側通行: 進入側の左半分）
        const sDist = dist + 2.6;
        const sxp = a.x + a.dx * sDist, szp = a.z + a.dz * sDist;
        const sy = a.y + a.slope * sDist + 0.14;
        const left = 1; // 進行方向(-dx,-dz)の左ベクトルは (tz,-tx)=(-dz,dx)=(px,pz) そのもの
        dashQuad(c.marking, sxp + px * left * a.w / 4, szp + pz * left * a.w / 4,
          px, pz, a.w / 2 - 0.4, 0.42, sy, sy);
        // 車線矢印（直進、停止線の手前）
        const aDist = sDist + 6.5;
        const axp = a.x + a.dx * aDist + px * left * a.w / 4;
        const azp = a.z + a.dz * aDist + pz * left * a.w / 4;
        const ay = a.y + a.slope * aDist + 0.14;
        dashQuad(c.marking, axp, azp, a.dx, a.dz, 2.6, 0.36, ay - a.slope * 1.3, ay + a.slope * 1.3);
        const tipX = axp - a.dx * 2.0, tipZ = azp - a.dz * 2.0;
        const baseX = axp - a.dx * 1.0, baseZ = azp - a.dz * 1.0;
        const q = vert(c.marking, tipX, ay + 0.01, tipZ);
        vert(c.marking, baseX + px * 0.65, ay + 0.01, baseZ + pz * 0.65);
        vert(c.marking, baseX - px * 0.65, ay + 0.01, baseZ - pz * 0.65);
        c.marking.indices.push(q, q + 1, q + 2);
        stats.crosswalks++;
      }
    }
  }
  // ---- 歩道＋縁石（幹線道路の両側。実道路中心線・幅員から生成） ----
  for (const l of world.lines) {
    if (l.kind !== 'road' || l.passage || l.tunnel || l.bridge || l.w < 9.5) continue;
    if (!['primary', 'secondary', 'tertiary', 'trunk', 'primary_link', 'secondary_link'].includes(l.highway)) continue;
    for (let k = 1; k < l.p.length; k++) {
      const [ax, az] = l.p[k - 1], [bx, bz] = l.p[k];
      const segLen = Math.hypot(bx - ax, bz - az);
      if (segLen < 1 || !inWin((ax + bx) / 2, (az + bz) / 2, 0)) continue;
      const dx = (bx - ax) / segLen, dz = (bz - az) / segLen;
      const px = -dz, pz = dx;
      const c = get((ax + bx) / 2, (az + bz) / 2);
      for (const side of [1, -1]) {
        const o0 = side * (l.w / 2 + 0.05), o1 = side * (l.w / 2 + 1.85);
        const yA = l.y[k - 1], yB = l.y[k];
        // 交差点の口や側道の上では歩道帯を引かない（車道を横切る灰色面防止）
        const om = (o0 + o1) / 2;
        let overRoad = false;
        for (const t of [0.25, 0.5, 0.75]) {
          const sxp = ax + (bx - ax) * t + px * om, szp = az + (bz - az) * t + pz * om;
          const r = world.roadAt(sxp, szp, Math.max(yA, yB) + 0.25);
          if (r && r.id !== l.id && r.surface === 'road' && r.hw >= 2.5) { overRoad = true; break; }
        }
        if (overRoad) { stats.sidewalkSkipped++; continue; }
        // 舗装面
        quad(c.sidewalk,
          [ax + px * o0, yA + 0.15, az + pz * o0], [bx + px * o0, yB + 0.15, bz + pz * o0],
          [bx + px * o1, yB + 0.15, bz + pz * o1], [ax + px * o1, yA + 0.15, az + pz * o1]);
        // 縁石の立ち上がり
        quad(c.sidewalk,
          [ax + px * o0, yA - 0.05, az + pz * o0], [bx + px * o0, yB - 0.05, bz + pz * o0],
          [bx + px * o0, yB + 0.15, bz + pz * o0], [ax + px * o0, yA + 0.15, az + pz * o0],
          [-px * side, 0, -pz * side]);
        stats.sidewalks++;
      }
    }
  }


  // ---- 河川敷・川辺（実水路中心線・幅員が土台。護岸斜面は従来どおり、
  //      草地帯・護岸ブロック目地・階段は寸法推定として stats で数える。
  //      遊歩道/サイクリングロードは実在の footway/cycleway 線が道路として
  //      既に描かれるため重複生成しない） ----
  for (const l of world.lines) {
    if (l.kind !== 'water' || l.w < 6) continue;
    const rec = normalizeRiverRecord({ type: 'revetment', verified: true, estimated: true,
      evidenceRef: 'OSM waterway centreline/width class; bank dimensions estimated' });
    if (!rec) continue;
    let lastI = 0, acc = 0;
    for (let k = 1; k < l.p.length; k++) {
      const [ax, az] = l.p[lastI], [bx, bz] = l.p[k];
      const segLen = Math.hypot(bx - ax, bz - az);
      if (segLen < 6 && k < l.p.length - 1) continue;
      lastI = k;
      if (segLen < 1 || !inWin((ax + bx) / 2, (az + bz) / 2, 0)) continue;
      acc += segLen;
      const dx = (bx - ax) / segLen, dz = (bz - az) / segLen;
      const px = -dz, pz = dx;
      const c = get((ax + bx) / 2, (az + bz) / 2);
      const grassCol = season === 'autumn' ? [0.58, 0.50, 0.26, 1]
        : season === 'winter' ? [0.55, 0.52, 0.38, 1]
        : season === 'spring' ? [0.42, 0.60, 0.30, 1] : [0.36, 0.52, 0.27, 1];
      for (const side of [1, -1]) {
        const o0 = side * (l.w / 2), o1 = side * (l.w / 2 + 1.7), o2 = side * (l.w / 2 + 6.2);
        const yA0 = l.y[k - 1] + 0.02, yB0 = l.y[k] + 0.02;
        const yA1 = Math.max(yA0 + 0.25, world.tri(ax + px * o1, az + pz * o1) + 0.08);
        const yB1 = Math.max(yB0 + 0.25, world.tri(bx + px * o1, bz + pz * o1) + 0.08);
        // 護岸斜面（コンクリート寄りの色。頂点色で草地と分ける）
        c.bank.curColor = [0.52, 0.53, 0.48, 1];
        quad(c.bank,
          [ax + px * o0, yA0, az + pz * o0], [bx + px * o0, yB0, bz + pz * o0],
          [bx + px * o1, yB1, bz + pz * o1], [ax + px * o1, yA1, az + pz * o1],
          [-px * side * 0.6, 0.8, -pz * side * 0.6]);
        stats.banks++;
        // 河川敷草地帯（地形に沿わせる。道路・建物の上には引かない）
        const mx = (ax + bx) / 2 + px * (o1 + o2) / 2, mz = (az + bz) / 2 + pz * (o1 + o2) / 2;
        if (!world.roadAt(mx, mz, Math.max(yA1, yB1) + 1.2)) {
          const yA2 = Math.max(yA1, world.tri(ax + px * o2, az + pz * o2) + 0.06);
          const yB2 = Math.max(yB1, world.tri(bx + px * o2, bz + pz * o2) + 0.06);
          c.bank.curColor = snowAmt > 0.3 ? [0.90, 0.92, 0.97, 1] : grassCol;
          quad(c.bank,
            [ax + px * o1, yA1, az + pz * o1], [bx + px * o1, yB1, bz + pz * o1],
            [bx + px * o2, yB2, bz + pz * o2], [ax + px * o2, yA2, az + pz * o2]);
          stats.riverGrass++;
        }
        // 護岸ブロック目地（斜面を横切る暗い帯。推定寸法）
        if (acc % 12 < segLen) {
          c.detail.curColor = [0.38, 0.39, 0.36, 1];
          const t = 0.5, cxp = ax + (bx - ax) * t, czp = az + (bz - az) * t;
          const cy0 = yA0 + (yB0 - yA0) * t, cy1 = yA1 + (yB1 - yA1) * t;
          quad(c.detail,
            [cxp + px * o0 - dx * 0.14, cy0 + 0.03, czp + pz * o0 - dz * 0.14],
            [cxp + px * o0 + dx * 0.14, cy0 + 0.03, czp + pz * o0 + dz * 0.14],
            [cxp + px * o1 + dx * 0.14, cy1 + 0.03, czp + pz * o1 + dz * 0.14],
            [cxp + px * o1 - dx * 0.14, cy1 + 0.03, czp + pz * o1 - dz * 0.14],
            [-px * side * 0.6, 0.8, -pz * side * 0.6]);
        }
        // 水辺へ降りる階段（約90mごと・片側のみ。位置・寸法は推定）
        if (side === 1 && acc % 90 < segLen && l.w >= 10) {
          c.detail.curColor = [0.60, 0.59, 0.55, 1];
          const cxp = (ax + bx) / 2, czp = (az + bz) / 2;
          for (let st = 0; st < 4; st++) {
            const oo = side * (l.w / 2 + 0.4 + st * 0.42);
            const yy = yA0 + (yA1 - yA0) * (st / 4) + 0.10;
            box(c.detail, cxp + px * oo, yy, czp + pz * oo, 2.2, 0.16, 0.45, Math.atan2(-dz, dx));
          }
          stats.riverStairs++;
        }
      }
    }
  }


  // ---- 川沿い植生（Module 10 riverside-vegetation。推定植生は既定OFF、
  //      設定「川辺植生」でON。実在木は上のcode=3が通常表示で分離。
  //      水面(w/2内)・護岸斜面(+1.7まで)・道路・建物と重ならない位置だけ。
  //      草本は細い束＋穂、低木・水辺の木は丸い樹冠（既存octa再利用）。
  //      窓中心からの距離LODと画質上限で性能を守る） ----
  if (options.showRiverside) {
    const cap = riversideCapFor(options.quality || 'standard');
    const land = options.landSample || null;
    const centerX = ccx * 500, centerZ = ccz * 500;
    outerR:
    for (const l of world.lines) {
      if (l.kind !== 'water' || l.w < 6) continue;
      const step = options.quality === 'high' ? 6 : options.quality === 'standard' ? 8 : 11;
      let carry = step / 2; // 細分化された水路点列を沿線距離でサンプリング
      for (let k = 1; k < l.p.length; k++) {
        const [ax, az] = l.p[k - 1], [bx, bz] = l.p[k];
        const segLen = Math.hypot(bx - ax, bz - az);
        if (segLen < 0.01) continue;
        const dx = (bx - ax) / segLen, dz = (bz - az) / segLen;
        const px = -dz, pz = dx;
        for (let sPos = carry; sPos < segLen; sPos += step) {
          if (stats.riverside >= cap) break outerR;
          for (const side of [1, -1]) {
            if (stats.riverside >= cap) break outerR;
            const hsh = hashStr(`${Math.round(ax + dx * sPos)},${Math.round(az + dz * sPos)},${side}`);
            const th = (hsh % 1000) / 1000;
            if (th > 0.62) continue;
            const off = side * (l.w / 2 + 2.3 + ((hsh >> 4) % 100) / 100 * 3.2);
            const x = ax + dx * sPos + px * off, z = az + dz * sPos + pz * off;
            if (!inWin(x, z, 0)) continue;
            const dist = Math.hypot(x - centerX, z - centerZ);
            const lod = riversideLodFor(dist);
            if (lod === 2 && th > 0.3) continue;
            const gy = world.tri(x, z);
            if (land && land(x, z) === 6) { stats.riversideSkipped++; continue; }
            if (world.roadAt(x, z, gy + 1.2)) { stats.riversideSkipped++; continue; }
            if (world.collisionAt(x, z, gy, 0.4)?.kind === 'building') { stats.riversideSkipped++; continue; }
            const kind = th < 0.34 ? 'reed' : th < 0.5 ? 'susuki' : th < 0.58 ? 'shrub' : 'tree';
            const c = get(x, z);
            if (kind === 'reed' || kind === 'susuki') {
              const blades = lod === 0 ? 7 : lod === 1 ? 4 : 3;
              const hgt = (kind === 'reed' ? 1.7 : 1.4) * (0.8 + th * 0.5);
              c.canopy.curColor = riversideColor(kind, season, th, snowAmt);
              for (let i = 0; i < blades; i++) {
                const a = (hsh >> (i * 3)) % 628 / 100;
                const lean = 0.18 + ((hsh >> i) % 10) / 40;
                beam(c.canopy, [x + Math.cos(a) * 0.14, gy - 0.05, z + Math.sin(a) * 0.14],
                  [x + Math.cos(a) * lean, gy + hgt * (0.85 + (i % 3) * 0.1), z + Math.sin(a) * lean], 0.035);
              }
              // 穂（細長い小塊。板にしない）
              c.canopy.curColor = riversideColor(kind, season, (th + 0.5) % 1, snowAmt);
              octa(c.canopy, x, gy + hgt + 0.16, z, 0.09, 0.24, 0.09);
            } else if (kind === 'shrub') {
              // 低木もv8葉LODを縮小して使う（冬は常緑扱いで葉を残す）
              const r = 0.7 + th * 0.9;
              stampV8(c, x, z, gy - r * 0.9, r * 2.4, r, th,
                { shrub: true, evergreen: true, lodBoost: 1 });
            } else { // 水辺の樹木（v8減面LOD、衝突なしの推定）
              const h = 5.5 + th * 5, crownR = 1.4 + th * 1.6;
              stampV8(c, x, z, gy, h, crownR, th, { lodBoost: 1 });
            }
            stats.riverside++;
          }
        }
        carry = (carry - segLen) % step; if (carry < 0) carry += step;
      }
    }
  }

  // ---- 山の木（推定森林。既定OFF、設定「推定森林」でON。
  //      実在の木は上の code=3 が通常表示。こちらは土地利用=森林 or
  //      急斜面に決定的ハッシュで配置する推定で、実位置ではない） ----
  if (options.showForest) {
    const cap = forestCapFor(options.quality || 'standard');
    const step = options.quality === 'high' ? 13 : options.quality === 'standard' ? 16 : 20;
    const land = options.landSample || null;
    outer:
    for (let gz = MIN_Z + step / 2; gz < MIN_Z + 1500; gz += step) {
      for (let gx = MIN_X + step / 2; gx < MIN_X + 1500; gx += step) {
        if (stats.forestTrees >= cap) break outer;
        const hsh = hashStr(`${Math.round(gx)},${Math.round(gz)}`);
        const th = (hsh % 1000) / 1000;
        const x = gx + ((hsh >> 3) % 100) / 100 * step * 0.7 - step * 0.35;
        const z = gz + ((hsh >> 7) % 100) / 100 * step * 0.7 - step * 0.35;
        const code = land ? land(x, z) : 0;
        const gy = world.tri(x, z);
        const slope = Math.hypot(world.tri(x + 6, z) - world.tri(x - 6, z),
          world.tri(x, z + 6) - world.tri(x, z - 6)) / 12;
        const forest = code === 1 || (slope > 0.38 && ![6, 7, 8, 12].includes(code));
        if (!forest || th > 0.82) continue;
        if (world.roadAt(x, z, gy + 1.5)) continue;
        if (world.collisionAt(x, z, gy, 0.4)?.kind === 'building') continue;
        const c = get(x, z);
        const h = 7 + th * 8, crownR = 1.8 + th * 1.9;
        const evergreen = isEvergreen(th) || slope > 0.55;
        stampV8(c, x, z, gy, h, crownR, th, { evergreen, lodBoost: 1 });
        stats.forestTrees++;
      }
    }
  }

  // ---- 架線柱（推定配置: 実線路中心線沿い55m間隔。実位置データは無いため
  //      規則を明記し、?city=plain とは別に将来外せるよう stats.catenary で数える） ----
  {
    const mastCells = new Set();
    for (const l of world.lines) {
      if (l.kind !== 'rail') continue;
      let acc = 20;
      for (let k = 1; k < l.p.length; k++) {
        const [ax, az] = l.p[k - 1], [bx, bz] = l.p[k];
        const segLen = Math.hypot(bx - ax, bz - az);
        if (segLen < 0.01) continue;
        const dx = (bx - ax) / segLen, dz = (bz - az) / segLen;
        for (let sPos = 55 - acc; sPos <= segLen; sPos += 55) {
          const t = sPos / segLen;
          const cxp = ax + (bx - ax) * t, czp = az + (bz - az) * t;
          if (!inWin(cxp, czp, 0)) continue;
          const cell = `${Math.round(cxp / 14)},${Math.round(czp / 14)}`;
          if (mastCells.has(cell)) continue;
          mastCells.add(cell);
          const px = -dz, pz = dx;
          const gy = l.y[k - 1] + (l.y[k] - l.y[k - 1]) * t;
          const c = get(cxp, czp);
          for (const side of [1, -1]) {
            const mx = cxp + px * side * 3.4, mz = czp + pz * side * 3.4;
            prism(c.pole, mx, mz, gy - 0.2, gy + 6.4, 0.14, 0.11, 5);
            addCircle(mx, mz, 0.2, 'catenary');
          }
          beam(c.pole, [cxp - px * 3.4, gy + 6.2, czp - pz * 3.4],
            [cxp + px * 3.4, gy + 6.2, czp + pz * 3.4], 0.16);
          stats.catenary++;
        }
        acc = (acc + segLen) % 55;
      }
    }
  }

  // 性能予算の実測値（種類別結合メッシュ＝描画回数は空でない chunk×kind 数）
  let tris = 0, draws = 0, maxChunkTris = 0;
  for (const c of chunks.values()) {
    let chunkTris = 0;
    for (const k of KINDS) {
      const t = c[k].indices.length / 3;
      tris += t; chunkTris += t;
      if (t > 0) draws++;
    }
    maxChunkTris = Math.max(maxChunkTris, chunkTris);
  }
  stats.tris = tris;
  stats.draws = draws;
  stats.maxChunkTris = maxChunkTris;
  stats.buildMs = Date.now() - buildT0;
  return { chunks, stats, collide };
}

// data/roadside の遅延読み込み（city.jsと同じ方式）
export function createRoadsideLoader(fetchJson) {
  const doFetch = fetchJson || (async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    return res.json();
  });
  let manifest = null;
  const superFile = new Map(), superCache = new Map();
  const detailFile = new Map(), detailCache = new Map();
  async function init() {
    if (!manifest) {
      manifest = await doFetch('./data/roadside/manifest.json?v=roadside2');
      for (const s of manifest.supers) superFile.set(`${s.sx},${s.sz}`, s.file);
      try {
        const dm = await doFetch('./data/details/manifest.json?v=citymod1');
        manifest.details = dm;
        for (const s of dm.supers) detailFile.set(`${s.sx},${s.sz}`, s.file);
      } catch { manifest.details = null; } // 詳細データ無しでも従来表示は維持
    }
    return manifest;
  }
  function loadSuper(sx, sz) {
    const key = `${sx},${sz}`;
    if (!superCache.has(key)) {
      const file = superFile.get(key);
      if (!file) return Promise.resolve(null);
      superCache.set(key, doFetch(`./data/roadside/${file}?v=roadside2`)
        .catch((err) => { superCache.delete(key); throw err; }));
    }
    return superCache.get(key);
  }
  // 中心区画の3x3窓にかかるsupertile分のオブジェクトを集める
  async function getWindow(cx, cz) {
    await init();
    const minX = cx * 500 - 750, minZ = cz * 500 - 750;
    const sx0 = Math.floor((minX + 250) / 2500), sx1 = Math.floor((minX + 1500 + 250) / 2500);
    const sz0 = Math.floor((minZ + 250) / 2500), sz1 = Math.floor((minZ + 1500 + 250) / 2500);
    const points = [], lines = [], seenLine = new Set();
    const loadDetail = (sx, sz) => {
      const key = `${sx},${sz}`;
      if (!detailCache.has(key)) {
        const file = detailFile.get(key);
        if (!file) return Promise.resolve(null);
        detailCache.set(key, doFetch(`./data/details/${file}?v=citymod1`)
          .catch((err) => { detailCache.delete(key); throw err; }));
      }
      return detailCache.get(key);
    };
    for (let sz = sz0; sz <= sz1; sz++) for (let sx = sx0; sx <= sx1; sx++) {
      const sup = await loadSuper(sx, sz);
      if (sup) {
        for (const [code, dx, dz, h, crown] of sup.p) {
          points.push({ code, x: sup.x0 + dx / 10, z: sup.z0 + dz / 10, h: h / 10, crown: crown / 10, flag: crown, dir: code === 6 ? crown : -1, attr: 0 });
        }
        for (const [code, id, enc] of sup.l) {
          if (seenLine.has(id)) continue;
          seenLine.add(id);
          const pts = [];
          for (let i = 0; i < enc.length; i += 2) pts.push([sup.x0 + enc[i] / 10, sup.z0 + enc[i + 1] / 10]);
          lines.push({ code, id, pts });
        }
      }
      const det = await loadDetail(sx, sz).catch(() => null);
      if (det) {
        for (const [code, dx, dz, h, attr, dir] of det.p) {
          points.push({ code, x: det.x0 + dx / 10, z: det.z0 + dz / 10, h: h / 10, crown: 0, flag: attr, attr, dir });
        }
        for (const [code, id, enc] of det.l) {
          if (seenLine.has(id)) continue;
          seenLine.add(id);
          const pts = [];
          for (let i = 0; i < enc.length; i += 2) pts.push([det.x0 + enc[i] / 10, det.z0 + enc[i + 1] / 10]);
          lines.push({ code, id, pts });
        }
      }
    }
    return { points, lines };
  }
  return { init, getWindow };
}
