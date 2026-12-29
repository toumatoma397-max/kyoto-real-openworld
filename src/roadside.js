// 道路脇の景色（疾走感の通過感）。
//  電柱・信号・街灯・樹木・送電鉄塔・標識・カーブミラー・ガードレール/フェンス/生垣/塀は
//  すべて実位置データのみ（OSM＋PLATEAU京都市都市設備LOD3、data/roadside）。
//  推定配置の電柱・電線は2026-12-29に透摩指示で削除した（実位置に無いものは
//  置かない）。日本では街路の電柱がOSMにほぼ未整備（亀岡+京都で479本）で、
//  PLATEAU都市設備も先斗町周辺約1kmだけのため、電柱は実物よりかなり少ない。
//  道路標示だけは実道路中心線に沿う生成（路面上の表示のため）。
import { clamp } from './util.js?v=util1';

const mesh = () => ({ positions: [], normals: [], uvs: [], indices: [] });
const KINDS = ['pole', 'canopy', 'canopy2', 'canopy3', 'trunk', 'lamp', 'signal', 'sign', 'mirrorFrame', 'mirrorFace', 'barrier', 'hedge', 'guard', 'marking', 'markingY'];
const hashStr = (s) => { let n = 0; for (const c of String(s)) n = (n * 31 + c.charCodeAt(0)) % 100000; return n; };

function vert(m, x, y, z, nx = 0, ny = 1, nz = 0) {
  m.positions.push(x, y, z); m.normals.push(nx, ny, nz); m.uvs.push(x / 4, z / 4);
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

export function buildRoadside(world, objects = { points: [], lines: [] }) {
  const buildT0 = Date.now();
  const { cx: ccx, cz: ccz } = world.center;
  const MIN_X = ccx * 500 - 750, MAX_X = MIN_X + 1500;
  const MIN_Z = ccz * 500 - 750, MAX_Z = MIN_Z + 1500;
  const inWin = (x, z, m = 15) => x >= MIN_X - m && x <= MAX_X + m && z >= MIN_Z - m && z <= MAX_Z + m;
  const chunks = new Map();
  const get = (x, z) => {
    const key = `${Math.round(x / 500)},${Math.round(z / 500)}`;
    if (!chunks.has(key)) chunks.set(key, Object.fromEntries(KINDS.map((k) => [k, mesh()])));
    return chunks.get(key);
  };
  const stats = { dashes: 0, edgeLines: 0, trees: 0, lamps: 0, signals: 0,
    towers: 0, realPoles: 0, signs: 0, mirrors: 0, mirrorsDirected: 0,
    barriers: 0, skipped: 0 };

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
      if (!best || d < best.d) best = { d, px, pz, dx: dx / Math.sqrt(len2), dz: dz / Math.sqrt(len2) };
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
  for (const p of objects.points || []) {
    if (!inWin(p.x, p.z)) continue;
    const gy = world.tri(p.x, p.z);
    const c = get(p.x, p.z);
    if (p.code === 3) { // 樹木
      if (world.collisionAt(p.x, p.z, gy, 0.3)?.kind === 'building') { stats.skipped++; continue; }
      const h = clamp(p.h || 6.5, 3, 18);
      const crownR = clamp(p.crown ? p.crown / 2 : h * 0.28, 1.1, 4.5);
      prism(c.trunk, p.x, p.z, gy - 0.2, gy + h * 0.48, 0.16, 0.1, 5);
      octa(c[['canopy', 'canopy2', 'canopy3'][hashStr(`${p.x},${p.z}`) % 3]], p.x, gy + h * 0.74, p.z, crownR, h * 0.34, crownR);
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
      addCircle(p.x, p.z, 0.16);
      stats.lamps++;
    } else if (p.code === 4) { // 信号
      const near = nearestRoadSeg(p.x, p.z);
      let ax = 1, az = 0, rdx = 0, rdz = 1;
      if (near) {
        rdx = near.dx; rdz = near.dz;
        if (near.d > 0.5) { ax = (near.px - p.x) / near.d; az = (near.pz - p.z) / near.d; }
      }
      const yaw = Math.atan2(-az, ax);
      prism(c.pole, p.x, p.z, gy - 0.2, gy + 5.6, 0.13, 0.1, 5);
      box(c.pole, p.x + ax * 1.6, gy + 5.5, p.z + az * 1.6, 3.3, 0.11, 0.11, yaw);
      const hx = p.x + ax * 2.9, hz = p.z + az * 2.9;
      const boxYaw = Math.atan2(-rdz, rdx) + Math.PI / 2; // 灯器の長軸は車線方向と直交
      box(c.signal, hx, gy + 5.05, hz, 1.05, 0.38, 0.3, boxYaw);
      for (const s of [1, -1]) for (let i = -1; i <= 1; i++) {
        const lx = hx - rdz * i * 0.32 + rdx * s * 0.17;
        const lz = hz + rdx * i * 0.32 + rdz * s * 0.17;
        box(c.lamp, lx, gy + 5.05, lz, 0.2, 0.2, 0.05, boxYaw);
      }
      addCircle(p.x, p.z, 0.18);
      stats.signals++;
    } else if (p.code === 5) { // 標識（PLATEAU都市設備の実位置）
      const near = nearestRoadSeg(p.x, p.z);
      const yaw = near ? Math.atan2(-near.dz, near.dx) + Math.PI / 2 : 0;
      const h = clamp(p.h || 3, 2, 6);
      prism(c.pole, p.x, p.z, gy - 0.2, gy + h, 0.06, 0.05, 5);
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
    if (l.kind !== 'road' || l.passage || l.w < 5.5) continue;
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
          dashQuad(yellow ? c.markingY : c.marking,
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
        for (const side of [1, -1]) {
          const off = side * (l.w / 2 - 0.45);
          dashQuad(c.marking, (ax + bx) / 2 - dz * off, (az + bz) / 2 + dx * off,
            dx, dz, segLen + 0.05, 0.15, l.y[k - 1] + 0.13, l.y[k] + 0.13);
          stats.edgeLines++;
        }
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
  async function init() {
    if (!manifest) {
      manifest = await doFetch('./data/roadside/manifest.json?v=roadside2');
      for (const s of manifest.supers) superFile.set(`${s.sx},${s.sz}`, s.file);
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
    for (let sz = sz0; sz <= sz1; sz++) for (let sx = sx0; sx <= sx1; sx++) {
      const sup = await loadSuper(sx, sz);
      if (!sup) continue;
      for (const [code, dx, dz, h, crown] of sup.p) {
        points.push({ code, x: sup.x0 + dx / 10, z: sup.z0 + dz / 10, h: h / 10, crown: crown / 10, flag: crown });
      }
      for (const [code, id, enc] of sup.l) {
        if (seenLine.has(id)) continue;
        seenLine.add(id);
        const pts = [];
        for (let i = 0; i < enc.length; i += 2) pts.push([sup.x0 + enc[i] / 10, sup.z0 + enc[i + 1] / 10]);
        lines.push({ code, id, pts });
      }
    }
    return { points, lines };
  }
  return { init, getWindow };
}
