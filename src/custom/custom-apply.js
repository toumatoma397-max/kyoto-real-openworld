// カスタムの見た目反映 (Phase 4)。モデル実体 (entityツリー) に対して
// 素材を分類し、個体ごとに複製した素材へ色・仕上げ・ライト色を写す。
// 共有素材は直接書き換えない (カタログ/ガレージ/乗車中は別実体だが、
// 同一実体内でも元素材は保持し、純正復元で元へ戻せる)。
// Huracán不透明化 (cutout)・ZX-6R発光修正 (effectiveEmissive) 等の
// 既存素材修正は複製時にそのまま引き継ぐ (opacity/blend/alphaTest/
// emissive を落とさない)。分類は素材名が取れない車種でも効くよう
// 面積比・色・金属感・配置 (車輪ピボット配下か) の推定で行う。
import {
  BODY_COLORS, WHEEL_COLORS, LIGHT_COLORS, GLOW_COLORS, FINISHES,
  normalizeCustom, colorRgb, rideHeightOffsetM, wheelScaleFor,
} from './custom-catalog.js?v=phase4';

const lum = (rgb) => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];

// 素材グループ記述子 -> 分類。純粋関数 (テスト可能)。
// d: { diffuse:[r,g,b], metalness, gloss, opacity, blend, alphaTest,
//      emissive:[r,g,b], hasMap, triShare, wheelOnly, nameHint }
// 戻り値: Map index -> 'paint'|'rim'|'tire'|'glass'|'lamp'|'shadow'|'trim'
export function classifyMaterials(descs) {
  const out = new Map();
  descs.forEach((d, i) => {
    const hint = d.nameHint || '';
    if (/shadow/i.test(hint)) { out.set(i, 'shadow'); return; }
    if (/lamp/i.test(hint)) { out.set(i, 'lamp'); return; }
    const emissiveMax = Math.max(...(d.emissive || [0, 0, 0]));
    // 小面積の発光素材はランプ (bikefix2の面積判定と同じ考え方。
    // 車体全体の発光は既に無効化済みなのでここには残らない)
    if (emissiveMax > 0.25 && d.triShare < 0.08) { out.set(i, 'lamp'); return; }
    if (d.blend && d.opacity < 0.92) { out.set(i, 'glass'); return; }
    if (d.wheelOnly) {
      out.set(i, lum(d.diffuse) < 0.16 && d.metalness < 0.35 ? 'tire' : 'rim');
      return;
    }
    out.set(i, 'trim');
  });
  // ボディ塗装: 車輪以外・不透明 (cutout含む)・ランプ/ガラス以外で
  // 面積が最大の素材を主塗装とし、色が近い素材も同じ塗装とみなす。
  // クローム (金属感が極端に高い) は塗装候補から外す。
  const candidates = descs.map((d, i) => [d, i])
    .filter(([d, i]) => out.get(i) === 'trim' && !d.wheelOnly
      && d.metalness < 0.78 && d.gloss >= 0.22 && d.triShare > 0.005);
  if (candidates.length) {
    candidates.sort((a, b) => b[0].triShare - a[0].triShare);
    const [primary, pi] = candidates[0];
    out.set(pi, 'paint');
    // クリア塗装級の艶 (従来バイクの塗装素材等) も塗装とみなす
    for (const [d, i] of candidates.slice(1))
      if (d.gloss >= 0.9 && d.metalness <= 0.3) out.set(i, 'paint');
    for (const [d, i] of candidates.slice(1)) {
      const dist = Math.hypot(
        d.diffuse[0] - primary.diffuse[0],
        d.diffuse[1] - primary.diffuse[1],
        d.diffuse[2] - primary.diffuse[2]);
      if (dist < 0.14 && d.triShare > 0.01) out.set(i, 'paint');
    }
  }
  return out;
}

function collectInstances(root) {
  const list = [];
  const walk = (e, ancestors) => {
    const names = [...ancestors, e.name || ''];
    for (const mi of e.render?.meshInstances || [])
      list.push({ entity: e, mi, names });
    for (const c of e.children || []) walk(c, names);
  };
  walk(root, []);
  return list;
}
const triCountOf = (mi) => {
  const prim = mi.mesh?.primitive?.[0];
  return prim ? prim.count / 3 : 0;
};

// 素材の複製。既存修正 (cutout/発光/両面等) を落とさないよう
// 関係するプロパティを明示的に引き継ぐ。
function cloneMaterial(pc, src) {
  const m = new pc.StandardMaterial();
  m.name = src.name || '';
  m.useMetalness = src.useMetalness;
  m.useLighting = src.useLighting;
  m.diffuse = src.diffuse?.clone ? src.diffuse.clone() : new pc.Color(1, 1, 1);
  m.diffuseMap = src.diffuseMap || null;
  m.emissive = src.emissive?.clone ? src.emissive.clone() : new pc.Color(0, 0, 0);
  m.emissiveMap = src.emissiveMap || null;
  m.opacityMap = src.opacityMap || null;
  if (src.opacityMapChannel) m.opacityMapChannel = src.opacityMapChannel;
  m.normalMap = src.normalMap || null;
  m.metalness = src.metalness;
  m.gloss = src.gloss;
  m.opacity = src.opacity;
  m.blendType = src.blendType;
  m.alphaTest = src.alphaTest;
  m.depthWrite = src.depthWrite;
  m.cull = src.cull;
  m.twoSidedLighting = src.twoSidedLighting;
  if (src.envMapIntensity !== undefined) m.envMapIntensity = src.envMapIntensity;
  m.update();
  return m;
}

function stateOf(root) {
  if (!root.__krCustom)
    root.__krCustom = { originals: new Map(), clones: [], extras: null,
      holder: null, spinScales: [], lightColors: [] };
  return root.__krCustom;
}
// 元素材・元の見た目へ戻す (再適用の前処理と純正復元で使う)
export function restoreCustomVisual(root) {
  const st = root?.__krCustom;
  if (!st) return;
  for (const [mi, mat] of st.originals) mi.material = mat;
  st.originals.clear();
  for (const m of st.clones) m.destroy?.();
  st.clones = [];
  if (st.extras) { st.extras.destroy(); st.extras = null; }
  if (st.holder) st.holder.setLocalPosition(0, 0, 0);
  for (const e of st.spinScales) e.setLocalScale(1, 1, 1);
  st.spinScales = [];
  for (const [light, color] of st.lightColors) light.color = color;
  st.lightColors = [];
}

// 車体寸法の推定 (スポイラー・マフラー・アンダーグローの配置用)。
// 部品ジオメトリのAABBを実体のローカル位置で寄せて求める推定値。
function estimateBounds(root, instances) {
  let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const posOf = (e) => {
    let x = 0, y = 0, z = 0, cur = e;
    while (cur && cur !== root) {
      const p = cur.getLocalPosition?.();
      if (p) { x += p.x; y += p.y; z += p.z; }
      cur = cur.parent;
    }
    return [x, y, z];
  };
  for (const { entity, mi, names } of instances) {
    if (names.some((n) => /shadow|lamp-face/i.test(n))) continue;
    const bb = mi.mesh?.aabb;
    if (!bb) continue;
    const [ox, oy, oz] = posOf(entity);
    const c = bb.center, h = bb.halfExtents;
    // 車輪部品は車軸中心基準で小さい。車体寸法は大きい部品で決める
    if (h.x < 0.2 && h.z < 0.45) continue;
    min = [Math.min(min[0], ox + c.x - h.x), Math.min(min[1], oy + c.y - h.y),
      Math.min(min[2], oz + c.z - h.z)];
    max = [Math.max(max[0], ox + c.x + h.x), Math.max(max[1], oy + c.y + h.y),
      Math.max(max[2], oz + c.z + h.z)];
  }
  if (!Number.isFinite(min[0])) return null;
  return { min, max,
    width: max[0] - min[0], height: max[1] - min[1], length: max[2] - min[2] };
}

function buildExtras(pc, root, custom, bounds, kind) {
  if (!bounds) return null;
  const extras = new pc.Entity('kr-custom-extras');
  const stdMat = (rgb, metalness, gloss, extra = {}) => {
    const m = new pc.StandardMaterial();
    m.useMetalness = true;
    m.diffuse = new pc.Color(...rgb);
    m.metalness = metalness; m.gloss = gloss;
    m.cull = pc.CULLFACE_NONE; m.twoSidedLighting = true;
    Object.assign(m, extra);
    m.update();
    return m;
  };
  const box = (mat, sx, sy, sz, x, y, z, rx = 0) => {
    const e = new pc.Entity();
    e.addComponent('render', { type: 'box', material: mat, castShadows: true });
    e.setLocalScale(sx, sy, sz);
    e.setLocalPosition(x, y, z);
    if (rx) e.setLocalEulerAngles(rx, 0, 0);
    extras.addChild(e);
    return e;
  };
  const paintRgb = colorRgb(BODY_COLORS, custom.bodyColor) || [0.05, 0.05, 0.06];
  const rearZ = bounds.max[2], topY = bounds.max[1];
  const w = Math.max(0.8, bounds.width);
  if (kind === 'car' && custom.aero === 1) {
    // リップスポイラー (手続き生成、配置は車体寸法からの推定)
    box(stdMat(paintRgb, 0.3, 0.6), w * 0.78, 0.045, 0.22,
      0, Math.min(topY * 0.94, topY - 0.06), rearZ - 0.10, -8);
  } else if (kind === 'car' && custom.aero === 2) {
    // GTウイング: 翼+支柱2本+端板 (手続き生成・推定配置)
    const wingMat = stdMat([0.06, 0.06, 0.07], 0.4, 0.55);
    const wingY = topY + 0.16;
    box(wingMat, w * 0.92, 0.035, 0.34, 0, wingY, rearZ - 0.05, -10);
    for (const s of [-1, 1]) {
      box(wingMat, 0.05, Math.max(0.12, wingY - topY * 0.82), 0.16,
        s * w * 0.30, (wingY + topY * 0.82) / 2, rearZ - 0.12);
      box(stdMat(paintRgb, 0.3, 0.6), 0.025, 0.20, 0.42,
        s * w * 0.46, wingY, rearZ - 0.05);
    }
  }
  if (custom.exhaust > 0) {
    // マフラー出口 (手続き生成・推定配置)。レーシングは大径+焼け色
    const racing = custom.exhaust >= 2;
    const tipMat = stdMat(racing ? [0.30, 0.32, 0.62] : [0.55, 0.57, 0.60],
      0.9, 0.7);
    const r = racing ? 0.055 : 0.045;
    const spots = kind === 'car'
      ? [[-w * 0.30, 0.24], [w * 0.30, 0.24]]
      : [[w * 0.42, 0.30]];
    for (const [x, y] of spots) {
      const e = new pc.Entity();
      e.addComponent('render', { type: 'cylinder', material: tipMat, castShadows: true });
      e.setLocalScale(r * 2, 0.16, r * 2);
      e.setLocalPosition(x, y, rearZ + 0.02);
      e.setLocalEulerAngles(90, 0, 0);
      extras.addChild(e);
    }
  }
  if (kind === 'car' && custom.underglow) {
    const rgb = colorRgb(GLOW_COLORS, custom.underglow) || [0.1, 0.85, 1];
    const m = new pc.StandardMaterial();
    m.useLighting = false;
    m.diffuse = new pc.Color(0, 0, 0);
    m.emissive = new pc.Color(...rgb);
    m.opacity = 0.32;
    m.blendType = pc.BLEND_ADDITIVEALPHA ?? pc.BLEND_NORMAL;
    m.depthWrite = false;
    m.cull = pc.CULLFACE_NONE;
    m.update();
    const e = new pc.Entity('kr-underglow');
    e.addComponent('render', { type: 'plane', material: m, castShadows: false });
    e.setLocalScale(w * 1.25, 1, bounds.length * 1.05);
    e.setLocalPosition(0, 0.04, (bounds.min[2] + bounds.max[2]) / 2);
    extras.addChild(e);
  }
  if (!extras.children.length) return null;
  root.addChild(extras);
  return extras;
}

// カスタムを見た目へ反映する。root は車両モデルのルート実体。
// kind: 'car'|'bike'。戻り値 { instances, painted, rims, lamps }
// モデル未読込 (部品がまだ無い) 場合は instances が少なく、
// 呼び出し側が読込後に再適用する。
export function applyCustomVisual(pc, root, customRaw, kind = 'car') {
  if (!root) return { instances: 0, painted: 0, rims: 0, lamps: 0 };
  const custom = normalizeCustom(customRaw);
  restoreCustomVisual(root);
  const st = stateOf(root);
  const instances = collectInstances(root)
    .filter(({ names }) => !names.includes('kr-custom-extras')
      // 人物・ヘルメットと、別バイクのホルダーは塗装対象にしない
      && !names.some((n) => /person|helmet|kmb-bike-lean/i.test(n)));
  const totalTris = instances.reduce((s, x) => s + triCountOf(x.mi), 0) || 1;
  // 素材ごとにグループ化して分類する
  const groups = new Map();
  for (const inst of instances) {
    const mat = inst.mi.material;
    if (!mat) continue;
    if (!groups.has(mat)) groups.set(mat, []);
    groups.get(mat).push(inst);
  }
  const mats = [...groups.keys()];
  const descs = mats.map((mat) => {
    const list = groups.get(mat);
    return {
      diffuse: mat.diffuse ? [mat.diffuse.r, mat.diffuse.g, mat.diffuse.b] : [1, 1, 1],
      metalness: mat.metalness ?? 0,
      gloss: mat.gloss ?? 0.5,
      opacity: mat.opacity ?? 1,
      blend: mat.blendType !== undefined && mat.blendType !== pc.BLEND_NONE,
      alphaTest: mat.alphaTest || 0,
      emissive: mat.emissive ? [mat.emissive.r, mat.emissive.g, mat.emissive.b] : [0, 0, 0],
      hasMap: !!mat.diffuseMap,
      triShare: list.reduce((s, x) => s + triCountOf(x.mi), 0) / totalTris,
      wheelOnly: list.every(({ names }) =>
        names.some((n) => /spin|steer/i.test(n))),
      nameHint: list.map(({ names }) => names.join('/')).join(' '),
    };
  });
  const classes = classifyMaterials(descs);
  const finish = FINISHES.find((f) => f.id === custom.finish) || FINISHES[0];
  const bodyRgb = colorRgb(BODY_COLORS, custom.bodyColor);
  const wheelRgb = colorRgb(WHEEL_COLORS, custom.wheelColor);
  const lightRgb = colorRgb(LIGHT_COLORS, custom.lightColor);
  let painted = 0, rims = 0, lamps = 0;
  mats.forEach((mat, i) => {
    const cls = classes.get(i);
    const wantPaint = cls === 'paint' && (bodyRgb || custom.finish !== 'gloss');
    const wantRim = cls === 'rim' && wheelRgb;
    const wantLamp = cls === 'lamp' && lightRgb
      && !/lamp-face/i.test(descs[i].nameHint); // ランプ面は元の色模様を保つ
    if (!wantPaint && !wantRim && !wantLamp) return;
    const clone = cloneMaterial(pc, mat);
    if (wantPaint) {
      if (bodyRgb) {
        clone.diffuse = new pc.Color(...bodyRgb);
        // 塗装テクスチャの色が残ると指定色にならないため外す
        // (デカール・パネル陰影も消える簡易塗装。推定として明記)
        clone.diffuseMap = null;
      }
      clone.gloss = finish.gloss;
      clone.metalness = finish.metalness;
      painted++;
    } else if (wantRim) {
      clone.diffuse = new pc.Color(...wheelRgb);
      clone.diffuseMap = null;
      clone.metalness = 0.75;
      clone.gloss = 0.62;
      rims++;
    } else if (wantLamp) {
      clone.diffuse = new pc.Color(
        lightRgb[0] * 0.7, lightRgb[1] * 0.7, lightRgb[2] * 0.7);
      clone.emissive = new pc.Color(
        lightRgb[0] * 1.1, lightRgb[1] * 1.1, lightRgb[2] * 1.1);
      lamps++;
    }
    clone.update();
    st.clones.push(clone);
    for (const { mi } of groups.get(mat)) {
      if (!st.originals.has(mi)) st.originals.set(mi, mat);
      mi.material = clone;
    }
  });
  // ライト色は前照灯スポットの色にも写す (夜間の照射色)
  if (lightRgb) {
    const walkLights = (e) => {
      if (e.light?.type === 'spot') {
        st.lightColors.push([e.light, e.light.color?.clone?.() || e.light.color]);
        e.light.color = new pc.Color(...lightRgb);
      }
      for (const c of e.children || []) walkLights(c);
    };
    walkLights(root);
  }
  // 車高: 車体だけ上下させるため、影以外の子をホルダーへ寄せる
  const offset = kind === 'car' ? rideHeightOffsetM(custom) : 0;
  if (offset !== 0) {
    if (!st.holder) {
      const holder = new pc.Entity('kr-ride-height');
      const kids = [...root.children].filter((c) =>
        !/shadow/i.test(c.name || '') && c.name !== 'kr-custom-extras');
      root.addChild(holder);
      for (const k of kids) holder.addChild(k);
      st.holder = holder;
    }
    st.holder.setLocalPosition(0, offset, 0);
  }
  // ホイール径: スピンピボットを拡縮する (車軸中心基準)
  const ws = kind === 'car' ? wheelScaleFor(custom) : 1;
  if (ws !== 1) {
    const walkSpin = (e) => {
      if (/spin/i.test(e.name || '')) {
        e.setLocalScale(1, ws, ws);
        st.spinScales.push(e);
      }
      for (const c of e.children || []) walkSpin(c);
    };
    walkSpin(root);
  }
  st.extras = buildExtras(pc, root, custom, estimateBounds(root, instances), kind);
  return { instances: instances.length, painted, rims, lamps };
}
