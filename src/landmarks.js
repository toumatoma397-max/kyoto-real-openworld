// 観光名所の簡易再現（Muse担当分、調査 docs/LANDMARKS_RESEARCH_2026-12-30.md §5 優先1〜9）。
// 位置・向き・footprintはOSM実データ（data/city の建物id・線、data/landmarks.json の
// 千本鳥居参道線/大鳥居/銀沙灘・向月台ノード）。寸法は公表値優先、無いものは推定と明記。
// 色は写真参照の近似開始値（推定）。写真自体は保存・素材化していない。
// 精密制作分（京都駅・清水本堂・二の丸御殿群・サンガ精密化・渡月橋意匠）は
// docs/CLAUDE_LANDMARKS_INSTRUCTION_2026-12-30.txt へ分離。宇治平等院・天橋立は範囲外。
// 衝突は既存footprintのまま（サンガ方式）。水路閣は水路衝突を外し通り抜け可（柱衝突は未実装）。

const C = {
  vermilion: [0.78, 0.24, 0.17], vermilion2: [0.84, 0.27, 0.20],
  white: [0.93, 0.90, 0.85], plaster: [0.91, 0.88, 0.82],
  wood: [0.48, 0.35, 0.24], woodDark: [0.36, 0.26, 0.18], woodLight: [0.69, 0.55, 0.37],
  roofTile: [0.29, 0.29, 0.31], roofBark: [0.43, 0.32, 0.22], roofKoke: [0.49, 0.38, 0.28],
  roofGreen: [0.18, 0.42, 0.37], stone: [0.54, 0.53, 0.50], sand: [0.91, 0.89, 0.85],
  brick: [0.62, 0.29, 0.22], brickDark: [0.52, 0.24, 0.19],
  towerWhite: [0.95, 0.94, 0.91], glass: [0.23, 0.29, 0.33], red: [0.78, 0.24, 0.17],
  black: [0.16, 0.14, 0.13], gold: [0.85, 0.66, 0.24],
};
const baseId = (id) => String(id).split('#')[0];

// 差し替え対象（汎用押し出しを止める建物id）。金閣の building:part 群は
// idが多数あるため中心近傍で拾う（landmarkSkipIds）。
export const LANDMARK_IDS = [
  'relation/5333011', // 京都タワー
  'way/187657226',    // 東寺五重塔
  'way/87960601',     // 銀閣観音殿
  'way/105449733',    // 伏見稲荷楼門
  'way/899425893',    // 伏見稲荷本殿
  'way/426155048',    // 平安神宮応天門
  'way/426155053',    // 平安神宮大極殿
  'way/190876301',    // 南禅寺三門
  'way/102164638',    // 清水寺三重塔
  'way/102164608',    // 清水寺仁王門
  'way/99019130',     // 二条城東大手門
  'way/99019140',     // 二条城唐門
];
const KINKAKU = { x: 13340.0, z: -2534.7, r: 13 }; // 舎利殿中心（調査§1）

export function landmarkSkipIds(world) {
  const ids = new Set(LANDMARK_IDS);
  for (const b of world.buildings) {
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    if (Math.hypot(cx - KINKAKU.x, cz - KINKAKU.z) < KINKAKU.r) ids.add(baseId(b.id));
  }
  return ids;
}

// ---- 頂点色メッシュ生成キット（局所座標: x=間口, z=奥行/正面+, y=絶対高さ） ----
function makeKit() {
  const meshes = {
    landmark: { positions: [], normals: [], uvs: [], colors: [], indices: [] },
    landmarkGold: { positions: [], normals: [], uvs: [], colors: [], indices: [] },
  };
  let frame = { cx: 0, cz: 0, ux: 1, uz: 0, vx: 0, vz: 1 }; // u=局所x軸, v=局所z軸
  const setFrame = (cx, cz, yaw = 0) => {
    frame = { cx, cz, ux: Math.cos(yaw), uz: Math.sin(yaw), vx: -Math.sin(yaw), vz: Math.cos(yaw) };
  };
  const W = ([x, y, z]) => [frame.cx + x * frame.ux + z * frame.vx, y,
    frame.cz + x * frame.uz + z * frame.vz];
  const tri = (m, a, b, c, color) => {
    const [A, B, Cc] = [W(a), W(b), W(c)];
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2];
    const vx = Cc[0] - A[0], vy = Cc[1] - A[1], vz = Cc[2] - A[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const q = m.positions.length / 3;
    for (const p of [A, B, Cc]) {
      m.positions.push(...p); m.normals.push(nx, ny, nz);
      m.uvs.push(p[0] / 4, p[1] / 4); m.colors.push(...color, 1);
    }
    m.indices.push(q, q + 1, q + 2);
  };
  const quad = (m, a, b, c, d, color) => { tri(m, a, b, c, color); tri(m, a, c, d, color); };
  const M = () => meshes.landmark, G = () => meshes.landmarkGold;

  // 直方体（中心x,z / 下端y / サイズ）
  const box = (x, y, z, sx, sy, sz, color, gold = false) => {
    const m = gold ? G() : M(), hx = sx / 2, hz = sz / 2, y1 = y + sy;
    quad(m, [x - hx, y, z + hz], [x + hx, y, z + hz], [x + hx, y1, z + hz], [x - hx, y1, z + hz], color);
    quad(m, [x + hx, y, z - hz], [x - hx, y, z - hz], [x - hx, y1, z - hz], [x + hx, y1, z - hz], color);
    quad(m, [x + hx, y, z + hz], [x + hx, y, z - hz], [x + hx, y1, z - hz], [x + hx, y1, z + hz], color);
    quad(m, [x - hx, y, z - hz], [x - hx, y, z + hz], [x - hx, y1, z + hz], [x - hx, y1, z - hz], color);
    quad(m, [x - hx, y1, z + hz], [x + hx, y1, z + hz], [x + hx, y1, z - hz], [x - hx, y1, z - hz], color);
    quad(m, [x - hx, y, z - hz], [x + hx, y, z - hz], [x + hx, y, z + hz], [x - hx, y, z + hz], color);
  };
  // 寄棟/宝形屋根（軒矩形w×d、下端y、高さh。ridge=棟の半長、0で宝形）
  const hipRoof = (x, y, z, w, d, h, color, ridge = null) => {
    const m = M(), hx = w / 2, hz = d / 2;
    const r = ridge ?? Math.max(0, (w - d) / 2 * 0.85);
    const e = [[x - hx, y, z + hz], [x + hx, y, z + hz], [x + hx, y, z - hz], [x - hx, y, z - hz]];
    const t = [[x - r, y + h, z], [x + r, y + h, z]];
    quad(m, e[0], e[1], t[1], t[0], color);
    quad(m, e[2], e[3], t[0], t[1], color);
    tri(m, e[1], e[2], t[1], color);
    tri(m, e[3], e[0], t[0], color);
    quad(m, e[3], e[2], e[1], e[0], color); // 軒裏
  };
  // 切妻屋根（棟はx方向）
  const gableRoof = (x, y, z, w, d, h, color, wall = null) => {
    const m = M(), hx = w / 2, hz = d / 2;
    quad(m, [x - hx, y, z + hz], [x + hx, y, z + hz], [x + hx, y + h, z], [x - hx, y + h, z], color);
    quad(m, [x + hx, y, z - hz], [x - hx, y, z - hz], [x - hx, y + h, z], [x + hx, y + h, z], color);
    tri(m, [x + hx, y, z + hz], [x + hx, y, z - hz], [x + hx, y + h, z], wall || color);
    tri(m, [x - hx, y, z - hz], [x - hx, y, z + hz], [x - hx, y + h, z], wall || color);
  };
  // テーパー円筒（中心x,z、下端y、高さ、半径下/上）
  const cylinder = (x, y, z, h, r0, r1, color, seg = 20, gold = false) => {
    const m = gold ? G() : M();
    for (let i = 0; i < seg; i++) {
      const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2;
      quad(m,
        [x + Math.cos(a0) * r0, y, z + Math.sin(a0) * r0],
        [x + Math.cos(a1) * r0, y, z + Math.sin(a1) * r0],
        [x + Math.cos(a1) * r1, y + h, z + Math.sin(a1) * r1],
        [x + Math.cos(a0) * r1, y + h, z + Math.sin(a0) * r1], color);
      tri(m, [x, y + h, z],
        [x + Math.cos(a0) * r1, y + h, z + Math.sin(a0) * r1],
        [x + Math.cos(a1) * r1, y + h, z + Math.sin(a1) * r1], color);
    }
  };
  const cone = (x, y, z, h, r, color, seg = 18) => cylinder(x, y, z, h, r, 0.01, color, seg);
  // 柱列（正面z面に等間隔）
  const columns = (x, y, z, w, h, n, color, t = 0.35) => {
    for (let i = 0; i < n; i++)
      box(x - w / 2 + w * (n === 1 ? 0.5 : i / (n - 1)), y, z, t, h, t, color);
  };
  return { meshes, setFrame, box, hipRoof, gableRoof, cylinder, cone, columns, quad, tri, M };
}

// 建物footprintから中心・寸法・向き・地面高さを得る
function frameOf(world, b) {
  const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  let best = 0, yaw = 0;
  for (const ring of b.outer) for (let i = 1; i < ring.length; i++) {
    const dx = ring[i][0] - ring[i - 1][0], dz = ring[i][1] - ring[i - 1][1];
    const len = Math.hypot(dx, dz);
    if (len > best) { best = len; yaw = Math.atan2(dz, dx); }
  }
  const gs = b.outer.flat().map(([x, z]) => world.tri(x, z));
  return { cx, cz, w: b.maxX - b.minX, d: b.maxZ - b.minZ, yaw,
    ground: Math.min(...gs), groundC: world.tri(cx, cz) };
}

// 二層楼門（下層は柱+側壁で開口を残す簡易形）
function twoStoryGate(k, gy, w, d, totalH, wall, roof, opts = {}) {
  const h1 = totalH * 0.42, roofH = totalH * 0.16;
  // 下層: 両脇の壁と柱列
  k.box(-w * 0.36, gy - 0.5, 0, w * 0.28, h1 + 0.5, d * 0.8, wall);
  k.box(w * 0.36, gy - 0.5, 0, w * 0.28, h1 + 0.5, d * 0.8, wall);
  k.columns(0, gy, d * 0.42, w * 0.92, h1, opts.cols || 6, wall, 0.45);
  k.columns(0, gy, -d * 0.42, w * 0.92, h1, opts.cols || 6, wall, 0.45);
  k.box(0, gy + h1 - 0.5, 0, w * 0.98, 0.5, d * 0.9, wall); // 梁
  k.hipRoof(0, gy + h1, 0, w * 1.12, d * 1.5, roofH, roof); // 下層屋根（裳階風）
  const y2 = gy + h1 + roofH * 0.55, h2 = totalH - h1 - roofH * 1.55;
  k.box(0, y2, 0, w * 0.82, h2, d * 0.72, opts.upper || wall);
  if (opts.upperCols) k.columns(0, y2, d * 0.38, w * 0.8, h2, opts.upperCols, wall, 0.35);
  k.hipRoof(0, y2 + h2, 0, w * 1.05, d * 1.35, roofH, roof);
}

// 五重/三重塔（逓減する層+屋根、相輪）
function pagoda(k, gy, baseW, totalH, tiers, wall, roof, opts = {}) {
  const spireH = totalH * 0.14, bodyH = totalH - spireH;
  let y = gy - 0.5, w = baseW;
  for (let i = 0; i < tiers; i++) {
    const th = bodyH / tiers;
    if (i === 0 && opts.mokoshi) { // 初重裳階（東寺）
      k.box(0, y, 0, w * 0.72, th * 0.55, w * 0.72, wall);
      k.hipRoof(0, y + th * 0.55, 0, w * 1.02, w * 1.02, th * 0.3, roof, 0);
      y += th * 0.55;
    }
    k.box(0, y, 0, w * 0.68, th * 0.62, w * 0.68, wall);
    k.hipRoof(0, y + th * 0.62, 0, w, w, th * 0.42, roof, 0);
    y += th; w *= opts.decay || 0.88;
  }
  k.cylinder(0, y - spireH * 0.2, 0, spireH, 0.28, 0.05, C.woodDark, 8); // 相輪（簡易）
  for (let i = 0; i < 4; i++) k.cylinder(0, y + spireH * (0.05 + i * 0.2), 0, 0.18, 0.75 - i * 0.1, 0.75 - i * 0.1, C.woodDark, 10);
}

// 鳥居1基（局所: 参道方向=z、間口=x）
function torii(k, gy, w, h, color) {
  const px = w * 0.36;
  for (const s of [-1, 1]) k.box(s * px, gy - 0.3, 0, w * 0.11, h * 0.92, w * 0.11, color);
  k.box(0, gy + h * 0.92, 0, w * 1.18, h * 0.09, w * 0.13, color); // 笠木
  k.box(0, gy + h * 0.83, 0, w * 0.95, h * 0.07, w * 0.11, color); // 島木
  k.box(0, gy + h * 0.62, 0, w * 0.92, h * 0.07, w * 0.09, color); // 貫
  k.box(0, gy + h * 0.62, 0, w * 0.09, h * 0.28, w * 0.09, color); // 額束
}

export function buildLandmarks(world, extra = null) {
  const k = makeKit();
  const built = [];
  let toriiRendered = 0;
  const byId = new Map(world.buildings.map((b) => [baseId(b.id), b]));
  const inWindow = (x, z) => Math.abs(x - world.center.cx * 500) < 780 &&
    Math.abs(z - world.center.cz * 500) < 780; // 3x3窓の内側だけ生成（破棄可能）
  const get = (id) => byId.get(id);

  // 1. 京都タワー（全高131m・台座31m・塔身直径下10m/上5.5m・展望室100m: 公表値）
  {
    const b = get('relation/5333011');
    if (b) {
      const f = frameOf(world, b), gy = f.groundC;
      k.setFrame(f.cx, f.cz, 0);
      k.box(0, gy - 0.5, 0, 24, 31.5, 24, C.plaster); // 台座ビル（footprint 24.9m）
      for (let i = 1; i <= 6; i++) k.box(0, gy + i * 4.6, 0, 24.3, 1.6, 24.3, C.glass); // 窓帯（推定）
      k.cylinder(0, gy + 31, 0, 69, 5, 2.75, C.towerWhite, 24); // 塔身
      k.cylinder(0, gy + 97, 0, 6, 7.2, 7.2, C.glass, 24); // 展望室（径は推定）
      k.cylinder(0, gy + 103, 0, 3, 5.6, 5.6, C.red, 24); // 赤帯
      k.cylinder(0, gy + 106, 0, 14, 3.4, 1.6, C.towerWhite, 18);
      k.cylinder(0, gy + 120, 0, 11, 0.5, 0.05, C.red, 8); // 避雷針部
      built.push('kyoto-tower');
    }
  }
  // 2. 東寺五重塔（高さ54.8m公表、footprint 20.5mは初重軒含み）
  {
    const b = get('way/187657226');
    if (b) {
      const f = frameOf(world, b);
      k.setFrame(f.cx, f.cz, f.yaw);
      k.box(0, f.ground - 0.5, 0, f.w * 0.8, 1.2, f.d * 0.8, C.stone); // 基壇（推定）
      pagoda(k, f.ground + 0.7, f.w * 0.98, 54.8, 5, C.wood, C.roofTile, { mokoshi: true, decay: 0.9 });
      built.push('toji-pagoda');
    }
  }
  // 3. 金閣舎利殿（高さ約12.5m公表、初層素木・二三層金箔・宝形造）
  {
    const near = world.buildings.some((b) => Math.hypot(
      (b.minX + b.maxX) / 2 - KINKAKU.x, (b.minZ + b.maxZ) / 2 - KINKAKU.z) < 6);
    if (near) {
      const gy = world.tri(KINKAKU.x, KINKAKU.z);
      k.setFrame(KINKAKU.x, KINKAKU.z, 0);
      k.box(0, gy - 0.5, 0, 12.5, 3.6, 10.5, C.plaster); // 初層（寸法推定、footprint part最大17.2×14.2は軒含み）
      k.columns(0, gy, 5.3, 12.5, 3.6, 6, C.woodLight, 0.4);
      k.hipRoof(0, gy + 3.6, 0, 14.5, 12.5, 1.5, C.roofKoke);
      k.box(0, gy + 4.6, 0, 11, 3.0, 9.2, C.gold, true); // 二層（金箔）
      k.hipRoof(0, gy + 7.6, 0, 13, 11.2, 1.3, C.roofKoke);
      k.box(0, gy + 8.5, 0, 7.5, 2.6, 7.5, C.gold, true); // 三層（方3間）
      k.hipRoof(0, gy + 11.1, 0, 10.5, 10.5, 1.9, C.roofKoke, 0); // 宝形造
      k.cone(0, gy + 13.0, 0, 0.9, 0.35, C.gold); // 鳳凰（簡易）
      built.push('kinkaku');
    }
  }
  // 4. 銀閣観音殿（初層8.2m級公表・高さ約9m）＋銀沙灘・向月台（実位置ノード）
  {
    const b = get('way/87960601');
    if (b) {
      const f = frameOf(world, b);
      k.setFrame(f.cx, f.cz, f.yaw);
      k.box(0, f.ground - 0.5, 0, 8.2, 3.4, 7.6, C.plaster);
      k.columns(0, f.ground, 3.9, 8.2, 3.4, 5, C.wood, 0.35);
      k.hipRoof(0, f.ground + 3.4, 0, 10, 9.4, 1.1, C.roofKoke);
      k.box(0, f.ground + 4.2, 0, 6.4, 2.6, 6.0, C.wood);
      k.hipRoof(0, f.ground + 6.8, 0, 8.8, 8.4, 2.0, C.roofKoke, 0);
      k.cone(0, f.ground + 8.8, 0, 0.7, 0.3, C.woodDark);
      built.push('ginkaku');
    }
    const sand = extra?.ginkakuSand;
    if (sand?.ginshadan && inWindow(sand.ginshadan[0], sand.ginshadan[1])) {
      const [x, z] = sand.ginshadan, gy = world.tri(x, z);
      k.setFrame(x, z, 0);
      // 銀沙灘: 白砂の段形（平面寸法は推定、位置は実ノード）
      k.box(0, gy - 0.2, 0, 14, 0.5, 9, C.sand);
      k.box(0, gy + 0.3, 0, 12, 0.5, 7.4, C.sand);
      k.box(0, gy + 0.8, 0, 10, 0.5, 5.8, C.sand);
      const [kx, kz] = sand.kogetsudai, kgy = world.tri(kx, kz);
      k.setFrame(kx, kz, 0);
      k.cone(0, kgy - 0.1, 0, 1.8, 2.3, C.sand); // 向月台（高さ約1.8m公表、径推定）
      built.push('ginkaku-sand');
    }
  }
  // 5. 伏見稲荷 楼門・本殿・千本鳥居
  {
    const romon = get('way/105449733');
    if (romon) {
      const f = frameOf(world, romon);
      k.setFrame(f.cx, f.cz, 0); // 表参道は南北軸、間口は東西
      twoStoryGate(k, f.groundC, 12.4, 9, 13.8, C.vermilion2, C.roofBark, { upper: C.plaster, upperCols: 6 });
      built.push('inari-romon');
    }
    const honden = get('way/899425893');
    if (honden) {
      const f = frameOf(world, honden);
      k.setFrame(f.cx, f.cz, 0);
      k.box(0, f.ground - 0.5, 0, 14.2, 5.5, 10, C.plaster); // 本殿（高さ推定。現行3.7mは低すぎるため是正）
      k.columns(0, f.ground, 5.1, 14.2, 5.5, 6, C.vermilion2, 0.45);
      k.hipRoof(0, f.ground + 5.5, 0, 16.5, 12.5, 4.5, C.roofBark); // 五間社流造の簡易形
      k.box(0, f.ground + 9.6, 0, 8, 0.5, 1.2, C.roofBark);
      built.push('inari-honden');
    }
    // 千本鳥居: 参道線（実位置）に沿って等間隔。実基数382+399は間隔約0.25mで
    // 重なりすぎるため描画は0.9m間隔へ間引く（簡略化として明記）
    for (const path of extra?.toriiPaths || []) {
      if (!inWindow(path.pts[0][0], path.pts[0][1])) continue;
      const pts = path.pts;
      let acc = 0, next = 0;
      for (let i = 1; i < pts.length; i++) {
        const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
        const len = Math.hypot(bx - ax, bz - az);
        while (next <= acc + len) {
          const t = len ? (next - acc) / len : 0;
          const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
          const yaw = Math.atan2(bz - az, bx - ax);
          k.setFrame(x, z, yaw + Math.PI / 2); // 間口は参道に直交
          torii(k, world.tri(x, z), 2.6, 3.4, C.vermilion2); // 鳥居寸法は推定
          toriiRendered++;
          next += 0.9;
        }
        acc += len;
      }
      built.push(`senbon-torii:${path.id}`);
    }
  }
  // 6. 平安神宮 応天門・大極殿・大鳥居（朱+緑釉瓦）
  {
    const oten = get('way/426155048');
    if (oten) {
      const f = frameOf(world, oten);
      k.setFrame(f.cx, f.cz, 0);
      twoStoryGate(k, f.groundC, f.w * 0.92, 10, 18.9, C.vermilion, C.roofGreen,
        { upper: C.plaster, upperCols: 8, cols: 8 });
      built.push('heian-otenmon');
    }
    const daigoku = get('way/426155053');
    if (daigoku) {
      const f = frameOf(world, daigoku);
      k.setFrame(f.cx, f.cz, 0);
      const gy = f.groundC, w = f.w * 0.94, d = 13;
      k.box(0, gy - 0.5, 0, w, 6.5, d, C.plaster);
      k.columns(0, gy, d / 2 + 0.2, w, 6.5, 12, C.vermilion, 0.5);
      k.hipRoof(0, gy + 6.5, 0, w * 1.08, d * 1.5, 4.2, C.roofGreen);
      for (const s of [-1, 1]) { // 蒼龍楼・白虎楼（簡易、寸法推定）
        k.box(s * (w / 2 - 4), gy - 0.5, 1.5, 8, 7.5, 8, C.plaster);
        k.columns(s * (w / 2 - 4), gy, 5.6, 8, 7.5, 4, C.vermilion, 0.45);
        k.hipRoof(s * (w / 2 - 4), gy + 7.5, 1.5, 10.5, 10.5, 3.4, C.roofGreen, 0);
      }
      built.push('heian-daigokuden');
    }
    const t = extra?.heianTorii;
    if (t && inWindow(t.pts[0][0], t.pts[0][1])) {
      const xs = t.pts.map((p) => p[0]), zs = t.pts.map((p) => p[1]);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
      const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
      const span = Math.max(...xs) - Math.min(...xs); // footprint長32.4m
      k.setFrame(cx, cz, 0);
      torii(k, world.tri(cx, cz), span * 0.92, t.height || 24.4, C.vermilion);
      built.push('heian-otorii');
    }
  }
  // 7. 南禅寺 三門（高さ約22m公表、本体はfootprint北側）・水路閣（全長93.2m・高さ約9m公表）
  {
    const sanmon = get('way/190876301');
    if (sanmon) {
      const f = frameOf(world, sanmon);
      // footprintは階段（南）込み。本体は北端から約9mの範囲
      k.setFrame(f.cx, sanmon.minZ + 4.5, 0);
      twoStoryGate(k, world.tri(f.cx, sanmon.minZ + 4.5), 19.5, 8.5, 22, C.wood, C.roofTile,
        { upper: C.plaster, upperCols: 6, cols: 6 });
      built.push('nanzenji-sanmon');
    }
    const lines = world.lines.filter((l) => baseId(l.id) === 'way/190871337');
    if (lines.length) {
      // 線データ沿いにアーチを繰り返す。径間7m・幅4mは推定、柱のみ接地
      const pts = [];
      for (const l of lines) l.p.forEach(([x, z], i) => pts.push({ x, z, y: l.y[i] }));
      pts.sort((a, b) => a.x - b.x);
      const span = 7, width = 4;
      let acc = 0, pierAt = 0;
      const sample = (d) => {
        let a = 0;
        for (let i = 1; i < pts.length; i++) {
          const len = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
          if (a + len >= d) {
            const t = len ? (d - a) / len : 0;
            return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t,
              z: pts[i - 1].z + (pts[i].z - pts[i - 1].z) * t,
              y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t,
              yaw: Math.atan2(pts[i].z - pts[i - 1].z, pts[i].x - pts[i - 1].x) };
          }
          a += len;
        }
        return null;
      };
      let total = 0;
      for (let i = 1; i < pts.length; i++)
        total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
      const topY = (s) => Math.max(s.y, world.tri(s.x, s.z) + 6.5); // 水路天端（推定）
      for (let d = 0; d <= total; d += span) {
        const s = sample(Math.min(d, total - 0.01));
        if (!s) break;
        k.setFrame(s.x, s.z, s.yaw);
        const gy = world.tri(s.x, s.z), ty = topY(s);
        k.box(0, gy - 1, 0, 1.4, ty - gy - 1.2, width, C.brick); // 橋脚
        k.box(0, ty - 1.2, 0, span + 0.2, 1.2, width, C.brick); // 上部帯（水路）
        k.box(0, ty, 0, span + 0.2, 0.25, width * 0.55, [0.16, 0.34, 0.48]); // 水面
        // アーチ曲線（半円を8分割の帯で近似）
        const cy = ty - 1.2 - span / 2 * 0.62, r = span / 2 - 0.7;
        for (let i = 0; i < 8; i++) {
          const a0 = Math.PI * i / 8, a1 = Math.PI * (i + 1) / 8;
          const x0 = span / 2 + Math.cos(a0) * r, y0 = cy + Math.sin(a0) * r * 0.62;
          const x1 = span / 2 + Math.cos(a1) * r, y1 = cy + Math.sin(a1) * r * 0.62;
          for (const sgn of [-1, 1]) {
            const zz = sgn * (width / 2 - 0.15);
            k.quad(k.M(), [x0, y0 - 0.55, zz], [x1, y1 - 0.55, zz], [x1, y1, zz], [x0, y0, zz], C.brickDark);
          }
        }
        pierAt++;
      }
      built.push('nanzenji-suirokaku');
    }
  }
  // 8. 清水寺 三重塔（約31m公表・朱塗り）・仁王門（height=14 OSM）
  {
    const pag = get('way/102164638');
    if (pag) {
      const f = frameOf(world, pag);
      k.setFrame(f.cx, f.cz, f.yaw);
      k.box(0, f.ground - 0.5, 0, 11, 1.4, 11, C.stone);
      pagoda(k, f.ground + 0.9, 10.5, 31, 3, C.vermilion, C.roofTile, { decay: 0.86 });
      built.push('kiyomizu-pagoda');
    }
    const gate = get('way/102164608');
    if (gate) {
      const f = frameOf(world, gate);
      k.setFrame(f.cx, f.cz, f.yaw);
      twoStoryGate(k, f.groundC, 13, 8, 14, C.vermilion, C.roofTile, { upper: C.plaster, upperCols: 5 });
      built.push('kiyomizu-niomon');
    }
  }
  // 9. 二条城 東大手門（高さ約13.5m公表）・唐門（簡易、黒漆+金）
  {
    const gate = get('way/99019130');
    if (gate) {
      const f = frameOf(world, gate);
      // footprintは南北30.3m（櫓+塀）。門本体は南側、間口は南北方向
      k.setFrame(f.cx, gate.maxZ - 6.5, Math.PI / 2);
      const gy = world.tri(f.cx, gate.maxZ - 6.5);
      k.box(0, gy - 0.5, 0, 13, 5.5, 9.5, C.stone); // 石垣基部（推定）
      k.box(0, gy + 5, 0, 12, 4.6, 8.6, C.plaster); // 櫓
      k.columns(0, gy + 5, 4.4, 12, 4.6, 6, C.woodDark, 0.4);
      k.hipRoof(0, gy + 9.6, 0, 14.5, 11, 3.9, C.roofTile);
      built.push('nijo-higashi-ootemon');
    }
    const kara = get('way/99019140');
    if (kara) {
      const f = frameOf(world, kara);
      k.setFrame(f.cx, f.cz, 0);
      const gy = f.groundC;
      for (const s of [-1, 1]) k.box(s * 4.6, gy - 0.3, 0, 1.6, 5.2, 6.5, C.black); // 脇壁
      k.columns(0, gy, 3.4, 10.5, 5.2, 5, C.black, 0.55);
      k.columns(0, gy, -3.4, 10.5, 5.2, 5, C.black, 0.55);
      k.box(0, gy + 4.6, 0, 11.5, 0.7, 7.5, C.black);
      for (let i = 0; i < 5; i++) k.box(-4.4 + i * 2.2, gy + 3.6, 3.85, 0.7, 0.7, 0.15, C.gold, true); // 金装飾（簡易）
      k.hipRoof(0, gy + 5.3, 0, 13.5, 10.5, 3.0, C.roofBark); // 唐破風は寄棟で代用（簡易）
      built.push('nijo-karamon');
    }
  }

  let tris = 0;
  for (const m of Object.values(k.meshes)) tris += m.indices.length / 3;
  if (!built.length) return null;
  return { kinds: k.meshes, built, tris, toriiRendered };
}
