// 雨・雪の3D粒子。以前は画面に貼った2Dキャンバスだったため、
// 大きさも速さも奥行きと無関係で平たく見えた（透摩指摘「立体的に降ってる感じがない。特に雪」）。
// ここではカメラ／バイク周りの実空間（ワールド座標）に粒子を置く:
//  - 近い粒は大きく速く流れ、遠い粒は小さくゆっくり見える（視差）
//  - 建物・駅舎の後ろでは深度テストで隠れる
//  - 雪は1粒ごとに落下速度・揺れ・回転・大きさが違い、ふわりと舞う
//  - 雨は落下方向に伸びた筋で、風で斜めに降る。地面には水しぶきの輪が出る
//  - 夜は前照灯の光の範囲に入った粒だけ濃く見える
// 描画は粒子全体で1メッシュ・1回（水しぶきでもう1回）。外部素材なし。

import { clamp } from './util.js?v=util1';

export const PRECIP_MAX = 1500;
// 近層（小さい箱・大きめの粒）と遠層（大きい箱・小さめの粒）の2層で奥行きを作る
export const PRECIP_LAYERS = [
  { box: [15, 10, 15], share: 0.42 },  // 近層: カメラのすぐ周り
  { box: [34, 16, 34], share: 0.58 },  // 遠層: 街並みの中まで
];
const WIND = { rain: [1.7, 0, 0.65], snow: [0.75, 0, 0.3] }; // m/s（見た目用の推定）

// 値を [-size/2, size/2) へ折り返す。中心が動いても粒はワールドに留まり、
// 箱の端で反対側へ回る（遠くで薄く消えるので継ぎ目は見えない）
export function wrapOffset(value, size) {
  return ((value % size) + size) % size - size / 2;
}

const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// 距離による濃さ: カメラ直前では消し（画面を覆わない）、遠くでは霞に溶ける
export function precipAlpha(kind, dist, sizeFactor = 0.5) {
  const near = smooth(0.45, 1.7, dist);
  const far = 1 - smooth(kind === 'rain' ? 17 : 14, kind === 'rain' ? 31 : 26, dist);
  // 大きい粒（近い雪片）は少し薄くして、ぼけた前景らしくする
  const soft = kind === 'snow' ? 1 - 0.38 * clamp(sizeFactor, 0, 1) : 1;
  return clamp(near * far * soft, 0, 1);
}

// 雨筋の軸: along=落下方向、side=視線に垂直な幅方向
export function streakAxes(vel, viewDir) {
  const vl = Math.hypot(...vel) || 1;
  const along = vel.map((v) => v / vl);
  let side = [
    along[1] * viewDir[2] - along[2] * viewDir[1],
    along[2] * viewDir[0] - along[0] * viewDir[2],
    along[0] * viewDir[1] - along[1] * viewDir[0],
  ];
  const sl = Math.hypot(...side);
  if (sl < 1e-5) side = [1, 0, 0];
  else side = side.map((v) => v / sl);
  return { along, side };
}

// 粒子の純粋モデル（描画から分けてテストできる）
export function createPrecipField(max = PRECIP_MAX, seed = 20261229) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const particles = Array.from({ length: max }, (_, i) => {
    const layer = (i % 100) / 100 < PRECIP_LAYERS[0].share ? 0 : 1;
    const box = PRECIP_LAYERS[layer].box;
    return {
      layer,
      // 箱の中の位置(m)。ワールドへの写し方は positionOf() 参照
      x: rnd() * box[0], y: rnd() * box[1], z: rnd() * box[2],
      fall: 0.55 + rnd() * 0.9,        // 落下速度の個体差（雪0.6〜1.6 / 雨7〜13 m/s へ写す）
      size: rnd(),                     // 大きさの個体差 0..1
      alpha: 0.55 + rnd() * 0.45,      // 濃さの個体差
      phase: rnd() * Math.PI * 2,      // 揺れ・回転の位相
      swayFreq: 0.5 + rnd() * 0.9,     // 雪の揺れの速さ(Hz相当)
      swayAmp: 0.14 + rnd() * 0.34,    // 雪の揺れの幅(m)
      rot: rnd() * Math.PI * 2,
      rotSpeed: (rnd() - 0.5) * 1.6,   // 雪片の回転(rad/s)
    };
  });
  let time = 0;
  return {
    particles,
    get time() { return time; },
    // 落下と風。雪は揺れながらゆっくり、雨は速く斜めに
    step(dt, kind) {
      const d = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.05);
      time += d;
      const wind = WIND[kind] || WIND.snow;
      for (const p of particles) {
        const box = PRECIP_LAYERS[p.layer].box;
        const vy = kind === 'rain'
          ? 7 + p.fall * 4.2
          : (0.55 + p.fall * 0.75) * (1 + 0.28 * Math.sin(time * p.swayFreq * 2.1 + p.phase));
        p.y -= vy * d;
        p.x += wind[0] * d * (kind === 'snow' ? 0.5 + p.fall * 0.5 : 1);
        p.z += wind[2] * d;
        p.x = ((p.x % box[0]) + box[0]) % box[0];
        p.y = ((p.y % box[1]) + box[1]) % box[1];
        p.z = ((p.z % box[2]) + box[2]) % box[2];
      }
    },
    // 中心(center=[x,地面y,z])まわりのワールド座標。雪は揺れを足す
    positionOf(p, center, kind) {
      const box = PRECIP_LAYERS[p.layer].box;
      const anchorY = center[1] + box[1] * 0.32; // 地面下〜頭上まで分布させる
      let x = center[0] + wrapOffset(p.x - center[0], box[0]);
      const y = anchorY + wrapOffset(p.y - anchorY, box[1]);
      let z = center[2] + wrapOffset(p.z - center[2], box[2]);
      if (kind === 'snow') {
        x += Math.sin(time * p.swayFreq * Math.PI * 2 + p.phase) * p.swayAmp;
        z += Math.cos(time * p.swayFreq * Math.PI * 1.7 + p.phase * 1.3) * p.swayAmp * 0.7;
      }
      return [x, y, z];
    },
    // 雪片の直径(m)。近層は大きめ、個体差で3倍以上開く
    snowSize(p) {
      return (p.layer === 0 ? 0.034 : 0.026) * (0.55 + p.size * 1.55);
    },
    // 雨筋の長さ・幅(m)。速い粒ほど長い
    rainStreak(p) {
      const vy = 7 + p.fall * 4.2;
      return { length: vy * (0.038 + p.size * 0.02), width: 0.007 + p.size * 0.009 };
    },
    rainVelocity(p) {
      return [WIND.rain[0], -(7 + p.fall * 4.2), WIND.rain[2]];
    },
  };
}

// ---- 描画（PlayCanvas） ----
const MAX_SPLASH = 90;

function flakeTexture(pc, app) {
  // まん丸でなく、寄り集まった結晶らしい不規則な雪片
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  let s = 41;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2, r = Math.pow(rnd(), 1.6) * 17;
    const x = 32 + Math.cos(a) * r, y = 32 + Math.sin(a) * r;
    const rad = 4 + rnd() * 9 * (1 - r / 26);
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, 'rgba(255,255,255,0.85)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath(); g.arc(x, y, rad, 0, 6.29); g.fill();
  }
  g.strokeStyle = 'rgba(255,255,255,0.5)';
  g.lineWidth = 1.6;
  for (let i = 0; i < 6; i++) { // 六方向の枝（うっすら）
    const a = i * Math.PI / 3 + 0.4;
    g.beginPath();
    g.moveTo(32, 32);
    g.lineTo(32 + Math.cos(a) * 21, 32 + Math.sin(a) * 21);
    g.stroke();
  }
  const t = new pc.Texture(app.graphicsDevice, { width: 64, height: 64, mipmaps: true });
  t.setSource(c);
  return t;
}

function streakTexture(pc, app) {
  // 縦に長い筋。横は中心が濃く、両端（上下）は消える
  const c = document.createElement('canvas');
  c.width = 16; c.height = 64;
  const g = c.getContext('2d');
  const img = g.createImageData(16, 64);
  for (let y = 0; y < 64; y++) {
    const vFade = Math.sin((y / 63) * Math.PI);
    for (let x = 0; x < 16; x++) {
      const uFade = Math.exp(-Math.pow((x - 7.5) / 2.6, 2));
      const o = (y * 16 + x) * 4;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = 255;
      img.data[o + 3] = Math.round(255 * uFade * Math.pow(vFade, 0.7));
    }
  }
  g.putImageData(img, 0, 0);
  const t = new pc.Texture(app.graphicsDevice, { width: 16, height: 64, mipmaps: true });
  t.setSource(c);
  return t;
}

function ringTexture(pc, app) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = 5;
  g.beginPath(); g.arc(32, 32, 24, 0, 6.29); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.35)';
  g.lineWidth = 10;
  g.beginPath(); g.arc(32, 32, 24, 0, 6.29); g.stroke();
  const t = new pc.Texture(app.graphicsDevice, { width: 64, height: 64, mipmaps: true });
  t.setSource(c);
  return t;
}

function quadMesh(pc, app, max) {
  const pos = new Float32Array(max * 12);
  const col = new Uint8Array(max * 16).fill(255);
  const uv = new Float32Array(max * 8);
  const idx = new Uint32Array(max * 6);
  for (let i = 0; i < max; i++) {
    uv.set([0, 0, 1, 0, 1, 1, 0, 1], i * 8);
    idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    for (let k = 0; k < 4; k++) col[i * 16 + k * 4 + 3] = 0;
  }
  const mesh = new pc.Mesh(app.graphicsDevice);
  mesh.setPositions(pos);
  mesh.setColors32(col);
  mesh.setUvs(0, uv);
  mesh.setIndices(idx);
  mesh.update(pc.PRIMITIVE_TRIANGLES);
  return { mesh, pos, col };
}

function precipMaterial(pc, texture) {
  const m = new pc.StandardMaterial();
  m.useLighting = false;
  m.diffuse = new pc.Color(0, 0, 0);
  m.emissive = new pc.Color(0.8, 0.85, 0.95);
  m.opacityMap = texture;
  m.opacityMapChannel = 'a';
  m.opacityVertexColor = true;
  m.opacityVertexColorChannel = 'a';
  m.blendType = pc.BLEND_NORMAL;
  m.depthWrite = false;   // 深度は読む（建物の後ろで隠れる）が書かない
  m.cull = pc.CULLFACE_NONE;
  m.update();
  return m;
}

export function createPrecip(pc, app, camera) {
  const field = createPrecipField();
  const snowTex = flakeTexture(pc, app);
  const rainTex = streakTexture(pc, app);
  const material = precipMaterial(pc, snowTex);
  const { mesh, pos, col } = quadMesh(pc, app, PRECIP_MAX);
  const instance = new pc.MeshInstance(mesh, material);
  instance.cull = false;
  instance.renderOrder = 13; // 排気(12)より後
  const entity = new pc.Entity('precip3d');
  entity.addComponent('render', { meshInstances: [instance], castShadows: false, receiveShadows: false });
  entity.enabled = false;
  app.root.addChild(entity);

  // 雨の水しぶき（地面の輪）。奥行きの手がかりになる
  const splashMat = precipMaterial(pc, ringTexture(pc, app));
  const splash = quadMesh(pc, app, MAX_SPLASH);
  const splashInst = new pc.MeshInstance(splash.mesh, splashMat);
  splashInst.cull = false;
  splashInst.renderOrder = 11;
  const splashEntity = new pc.Entity('rainSplash');
  splashEntity.addComponent('render', { meshInstances: [splashInst], castShadows: false, receiveShadows: false });
  splashEntity.enabled = false;
  app.root.addChild(splashEntity);
  const splashes = Array.from({ length: MAX_SPLASH }, () => ({ age: 9, life: 0.4, x: 0, y: 0, z: 0, r: 0.14 }));
  let splashSeed = 97;
  const splashRnd = () => (splashSeed = (splashSeed * 16807) % 2147483647) / 2147483647;

  let curKind = null, curBrightness = -1;
  const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

  // opts: { kind, count, center:[x,地面y,z], brightness:0..1,
  //         beam:{origin:[x,y,z],dir:[x,y,z],range,cosOuter,intensity}|null,
  //         groundAt:(x,z)=>y }
  function update(dt, opts = {}) {
    const kind = opts.kind;
    const count = (kind === 'rain' || kind === 'snow')
      ? clamp(Math.round(opts.count || 0), 0, PRECIP_MAX) : 0;
    if (!count) {
      entity.enabled = false;
      splashEntity.enabled = false;
      curKind = null;
      return;
    }
    const center = opts.center || [0, 0, 0];
    const brightness = clamp(opts.brightness ?? 0.8, 0.12, 1);
    if (kind !== curKind || Math.abs(brightness - curBrightness) > 0.02) {
      curKind = kind; curBrightness = brightness;
      material.opacityMap = kind === 'snow' ? snowTex : rainTex;
      const base = kind === 'snow' ? [0.94, 0.96, 1.0] : [0.62, 0.72, 0.86];
      material.emissive.set(base[0] * brightness, base[1] * brightness, base[2] * brightness);
      material.update();
      splashMat.emissive.set(0.55 * brightness, 0.65 * brightness, 0.78 * brightness);
      splashMat.update();
    }
    field.step(dt, kind);
    const camPos = camera.getPosition();
    const m = camera.getWorldTransform().data; // 右(0..2)・上(4..6)・後ろ(8..10)
    const camRight = [m[0], m[1], m[2]], camUp = [m[4], m[5], m[6]];
    const viewDir = [-m[8], -m[9], -m[10]];
    const beam = opts.beam?.intensity > 0.02 ? opts.beam : null;
    const baseAlpha = kind === 'snow' ? 0.92 : 0.5;

    for (let i = 0; i < PRECIP_MAX; i++) {
      const o = i * 12;
      if (i >= count) {
        for (let k = 0; k < 12; k++) pos[o + k] = 0;
        for (let c = 0; c < 4; c++) col[i * 16 + c * 4 + 3] = 0;
        continue;
      }
      const p = field.particles[i];
      const [x, y, z] = field.positionOf(p, center, kind);
      const dx = x - camPos.x, dy = y - camPos.y, dz = z - camPos.z;
      const dist = Math.hypot(dx, dy, dz);
      let alpha = baseAlpha * p.alpha * precipAlpha(kind, dist, p.size);
      if (beam) { // 前照灯の光に入った粒は濃く見える（夜の雪・雨らしい）
        const bx = x - beam.origin[0], by = y - beam.origin[1], bz = z - beam.origin[2];
        const bd = Math.hypot(bx, by, bz);
        if (bd > 0.4 && bd < beam.range) {
          const cos = (bx * beam.dir[0] + by * beam.dir[1] + bz * beam.dir[2]) / bd;
          const inBeam = smooth(beam.cosOuter, beam.cosOuter + 0.08, cos)
            * (1 - bd / beam.range) * beam.intensity;
          alpha = clamp(alpha * (1 + 1.7 * inBeam) + 0.3 * inBeam, 0, 1);
        }
      }
      if (kind === 'snow') {
        const h = field.snowSize(p) / 2;
        const ang = p.rot + field.time * p.rotSpeed;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        for (let c = 0; c < 4; c++) {
          const [sx, sy] = CORNERS[c];
          const rx = (sx * ca - sy * sa) * h, ry = (sx * sa + sy * ca) * h;
          pos[o + c * 3] = x + camRight[0] * rx + camUp[0] * ry;
          pos[o + c * 3 + 1] = y + camRight[1] * rx + camUp[1] * ry;
          pos[o + c * 3 + 2] = z + camRight[2] * rx + camUp[2] * ry;
          col[i * 16 + c * 4 + 3] = Math.round(clamp(alpha, 0, 1) * 255);
        }
      } else {
        const { length, width } = field.rainStreak(p);
        const { along, side } = streakAxes(field.rainVelocity(p), viewDir);
        for (let c = 0; c < 4; c++) {
          const [sx, sy] = CORNERS[c];
          const wHalf = sx * width / 2, lHalf = sy * length / 2;
          pos[o + c * 3] = x + side[0] * wHalf + along[0] * lHalf;
          pos[o + c * 3 + 1] = y + side[1] * wHalf + along[1] * lHalf;
          pos[o + c * 3 + 2] = z + side[2] * wHalf + along[2] * lHalf;
          col[i * 16 + c * 4 + 3] = Math.round(clamp(alpha, 0, 1) * 255);
        }
      }
    }
    mesh.setPositions(pos);
    mesh.setColors32(col);
    mesh.update(pc.PRIMITIVE_TRIANGLES);
    entity.enabled = true;

    // 水しぶきは雨だけ。中心まわりの地面で輪が広がって消える
    if (kind !== 'rain') { splashEntity.enabled = false; return; }
    const splashCount = Math.min(MAX_SPLASH, Math.round(count / 11));
    for (let i = 0; i < MAX_SPLASH; i++) {
      const sp = splashes[i];
      const o = i * 12;
      if (i >= splashCount) {
        for (let k = 0; k < 12; k++) splash.pos[o + k] = 0;
        for (let c = 0; c < 4; c++) splash.col[i * 16 + c * 4 + 3] = 0;
        continue;
      }
      sp.age += dt;
      if (sp.age >= sp.life) {
        const a = splashRnd() * Math.PI * 2;
        const r = 1.2 + Math.sqrt(splashRnd()) * 11;
        sp.x = center[0] + Math.cos(a) * r;
        sp.z = center[2] + Math.sin(a) * r;
        sp.y = (opts.groundAt ? opts.groundAt(sp.x, sp.z) : center[1]) + 0.03;
        sp.age = splashRnd() * 0.12;
        sp.life = 0.34 + splashRnd() * 0.3;
        sp.r = 0.1 + splashRnd() * 0.1;
      }
      const t = clamp(sp.age / sp.life, 0, 1);
      const rad = sp.r * (0.25 + t * 1.15);
      const dist = Math.hypot(sp.x - camPos.x, sp.z - camPos.z);
      const alpha = 0.5 * (1 - t) * precipAlpha('rain', dist, 0.3);
      for (let c = 0; c < 4; c++) {
        const [sx, sz] = CORNERS[c];
        splash.pos[o + c * 3] = sp.x + sx * rad;
        splash.pos[o + c * 3 + 1] = sp.y;
        splash.pos[o + c * 3 + 2] = sp.z + sz * rad;
        splash.col[i * 16 + c * 4 + 3] = Math.round(clamp(alpha, 0, 1) * 255);
      }
    }
    splash.mesh.setPositions(splash.pos);
    splash.mesh.setColors32(splash.col);
    splash.mesh.update(pc.PRIMITIVE_TRIANGLES);
    splashEntity.enabled = true;
  }

  return { update, field };
}
