// 降車・徒歩・走行。乗車中のライダー（rider.js）とは別に、
// 立った姿の同じ人物（体格・顔・髪・服装・色を共有）を歩かせる。
// 降りている間ヘルメットはバイク側に掛ける（bike.js のメット掛け）ため、
// 徒歩の人物は素頭＋髪で描く。前方は -Z、原点は足元。
import { createGeometryKit, geometryNormals } from './geometry.js?v=rider4';
import { normalizeRiderConfig, riderMaterials, applyRiderColors, DEFAULT_RIDER_CONFIG } from './rider.js?v=walk1';

export const WALK_RADIUS = 0.32;   // 人の衝突半径(m)。バイク(0.5)より小さいので狭い所も通れる
export const WALK_SPEED = 1.6;     // 歩く速さ m/s（約5.8km/h）
export const RUN_SPEED = 5.2;      // 走る速さ m/s（約18.7km/h）
export const BACK_SPEED = 0.9;     // 後ろ歩き m/s
export const MOUNT_RANGE = 2.2;    // バイクに乗れる距離(m)
export const STICK_DEADZONE = 0.18; // スティックの遊び（これ以下は止まる）
export const STICK_RUN_AT = 0.75;   // 遊びを除いた倒し具合がこれ以上でダッシュ域

// 画面上のスティック入力（x: 右が正、y: 下が正、半径1で正規化済み）を
// 遊びを除いて 0〜1 の倒し具合に直す。方向はそのまま保つ。
export function stickVector(x = 0, y = 0) {
  const raw = Math.hypot(x, y);
  if (!(raw > STICK_DEADZONE)) return { x: 0, y: 0, magnitude: 0, running: false };
  const magnitude = Math.min(1, (Math.min(raw, 1) - STICK_DEADZONE) / (1 - STICK_DEADZONE));
  const scale = magnitude / raw;
  return { x: x * scale, y: y * scale, magnitude, running: magnitude >= STICK_RUN_AT };
}

export function createWalkState(headingDeg = 0) {
  return { headingDeg, speed: 0, phase: 0 };
}

// 純粋な徒歩移動。スティック（input.stick）があれば倒した方向へ進み、
// 軽く倒すと歩き、大きく倒す（STICK_RUN_AT以上）とダッシュになる。
// スティックの上はカメラの前方（input.camHeadingDeg、省略時は今の向き）。
// スティックが無ければ従来通り左右で向きを変え、前へ歩く／走る、後ろへ下がる。
// 返り値の dx,dz はこのフレームの移動量(m)。衝突は呼び出し側（world.resolveMove）。
export function updateWalk(state, input = {}, dt = 1 / 60) {
  const step = Math.max(0, Math.min(dt, 0.05));
  const stick = input.stick ? stickVector(input.stick.x, input.stick.y) : null;
  let running, target, moveDir = null;
  if (stick) {
    running = stick.running;
    // 倒し具合に比例して速くなる。ダッシュ域の境目で歩行速度、最大で走行速度
    target = stick.magnitude <= STICK_RUN_AT
      ? WALK_SPEED * stick.magnitude / STICK_RUN_AT
      : WALK_SPEED + (RUN_SPEED - WALK_SPEED) * (stick.magnitude - STICK_RUN_AT) / (1 - STICK_RUN_AT);
    if (stick.magnitude > 0) {
      // 画面の上＝カメラ前方、右＝カメラ右へ。人物はその方向を向く
      const cam = (input.camHeadingDeg ?? state.headingDeg) * Math.PI / 180;
      const fx = -Math.sin(cam), fz = -Math.cos(cam);   // カメラ前方
      const rx = Math.cos(cam), rz = -Math.sin(cam);    // カメラ右
      const mx = fx * -stick.y + rx * stick.x;
      const mz = fz * -stick.y + rz * stick.x;
      const len = Math.hypot(mx, mz) || 1;
      moveDir = { x: mx / len, z: mz / len };
      const wantDeg = Math.atan2(-moveDir.x, -moveDir.z) * 180 / Math.PI;
      let diff = ((wantDeg - state.headingDeg + 540) % 360) - 180; // 最短回転
      const maxTurn = (running ? 420 : 600) * step; // 向き直りは速く、ダッシュ中は少し鈍く
      state.headingDeg += Math.max(-maxTurn, Math.min(maxTurn, diff));
    }
  } else {
    const turn = (input.left ? 1 : 0) - (input.right ? 1 : 0);
    running = !!(input.run && input.gas);
    target = input.gas ? (running ? RUN_SPEED : WALK_SPEED)
      : input.brake ? -BACK_SPEED : 0;
    // 向き: 止まっていても振り向ける。走っている時は少し鈍くする
    const turnRate = running ? 95 : 150; // 度/秒
    state.headingDeg += turn * turnRate * step;
  }
  // 立ち上がり・止まりは滑らかに（走り出しは少し速く）
  const accel = target === 0 ? 6 : running ? 5 : 4;
  const dv = target - state.speed;
  state.speed += Math.max(-accel * step, Math.min(accel * step, dv));
  if (Math.abs(state.speed) < 0.02 && target === 0) state.speed = 0;
  const rad = state.headingDeg * Math.PI / 180;
  const dist = state.speed * step;
  // 歩幅に合わせて脚の位相を進める（速いほど歩幅も広い）
  const stride = 0.62 + Math.min(1, Math.abs(state.speed) / RUN_SPEED) * 0.55;
  if (Math.abs(state.speed) > 0.03) state.phase += Math.abs(dist) / stride * Math.PI;
  return {
    // スティック時は倒した方向へそのまま進む（向き直りの間も画面通りに動く）
    dx: moveDir ? moveDir.x * dist : -Math.sin(rad) * dist,
    dz: moveDir ? moveDir.z * dist : -Math.cos(rad) * dist,
    speed: state.speed,
    headingDeg: state.headingDeg,
    phase: state.phase,
    running,
    moving: Math.abs(state.speed) > 0.05,
    stickMagnitude: stick ? stick.magnitude : 0,
  };
}

// 立った姿の形状。部位ごとに分けて脚・腕を振れるようにする。
// helmetOnBike=true の時はヘルメットを描かず、顔と髪を見せる（メットはバイクに掛けてある）。
export function walkerGeometry(cfgInput = DEFAULT_RIDER_CONFIG, { helmetOnBike = true } = {}) {
  const cfg = normalizeRiderConfig(cfgInput);
  const { height: h, build: b, shoulder: sh, hips } = cfg.body;
  const { top: topType, bottom: bottomType, gloves: gloveType, boots: bootType, gear: gearType } = cfg.outfit;
  const { helmet: helmetType, hair: hairType, face: faceType } = cfg.head;
  const parts = [];
  const { tube, ball, boxX } = createGeometryKit(parts);
  const thick = 0.72 + 0.28 * b;
  const hipY = 0.92 * h, shoulderY = 1.42 * h, neckY = 1.5 * h;
  const headC = [0, 1.62 * h, 0];
  const headR = 0.135 * (0.93 + 0.07 * h) * (0.97 + 0.03 * b);
  const bottomMat = bottomType === 'racing' ? 'suit' : 'pants';

  // 胴（腰〜肩）＋装備。原点は足元
  const torso = {};
  ball(torso, bottomMat, [0, hipY + 0.02, 0], 0.16, [(0.62 + 0.38 * hips) * 1.05, 0.72, 0.78]); // 腰
  const loose = ['hoodie', 'tee', 'sweat', 'longcoat'].includes(topType) ? 1.08 : 1;
  ball(torso, 'suit', [0, (hipY + shoulderY) / 2 + 0.03, 0], 0.19,
    [(0.6 + 0.4 * b) * (0.72 + 0.28 * sh) * loose, 1.55 * h, 0.72 * loose]); // 胴
  if (topType === 'hoodie') ball(torso, 'suit', [0, shoulderY + 0.02, 0.13], 0.1, [1.1, 0.8, 0.8]); // フード
  if (topType === 'longcoat') { // 膝上まで落ちる裾と襟・ベルト
    ball(torso, 'suit', [0, hipY - 0.12, 0.03], 0.2, [(0.62 + 0.38 * b) * (0.72 + 0.28 * sh), 1.5 * h, 0.8]);
    boxX(torso, 'suit', [0, shoulderY + 0.04, 0.02], 0.26, 0.07, 0.16, 0);
    boxX(torso, 'suitAccent', [0, hipY + 0.12, 0], 0.34, 0.04, 0.26, 0);
  }
  if (topType === 'sweat') boxX(torso, 'suitAccent', [0, hipY + 0.08, 0], 0.32, 0.06, 0.24, 0); // 裾リブ
  if (topType === 'vest') ball(torso, 'suitAccent', [0, (hipY + shoulderY) / 2 + 0.04, 0], 0.195,
    [(0.62 + 0.38 * b) * (0.72 + 0.28 * sh), 1.35 * h, 0.76]);
  if (topType === 'jacket') boxX(torso, 'suitAccent', [0, hipY + 0.1, 0], 0.32, 0.05, 0.24, 0); // 裾
  if (gearType === 'backpack') {
    boxX(torso, 'suitAccent', [0, shoulderY - 0.14, 0.2], 0.3, 0.42, 0.16, 0);
    boxX(torso, 'suit', [0, shoulderY + 0.02, 0.19], 0.24, 0.08, 0.15, 0);
  } else if (gearType === 'waist') {
    boxX(torso, 'suitAccent', [0, hipY + 0.06, 0.16], 0.26, 0.12, 0.1, 0);
  } else if (gearType === 'protector') {
    boxX(torso, 'suitAccent', [0, shoulderY - 0.12, 0.15], 0.27, 0.4, 0.05, 0);
  }
  tube(torso, 'skin', [[0, neckY - 0.06, 0], [0, headC[1] - headR * 0.7, 0]], 0.05 * thick); // 首

  // 頭。メットをバイクに掛けている間は顔・髪が見える
  const head = {};
  const wearHelmet = !helmetOnBike && helmetType !== 'none';
  if (wearHelmet && helmetType === 'full') {
    ball(head, 'helmet', headC, headR * 1.08, [0.92, 1.04, 1.14]);
    tube(head, 'helmet', [[0, headC[1] - 0.09, -0.07], [0, headC[1] - 0.11, -0.15]], 0.075, 0.06);
    boxX(head, 'visor', [0, headC[1] + 0.025, -0.135], 0.2, 0.085, 0.05, -0.32);
  } else {
    const faceScale = { standard: [0.86, 1.02, 0.92], round: [0.98, 0.94, 0.9], slim: [0.74, 1.08, 0.88] }[faceType];
    const faceR = headR * 0.9;
    ball(head, 'skin', headC, faceR, faceScale);
    const eyeY = headC[1] + 0.02, eyeZ = -faceR * faceScale[2] * 0.94;
    for (const k of [-1, 1]) {
      ball(head, 'eye', [k * 0.045 * faceScale[0] / 0.86, eyeY, eyeZ], 0.011, [1, 1.35, 0.5]);
      ball(head, 'skin', [k * faceR * faceScale[0] * 0.98, headC[1] - 0.01, 0.01], 0.026, [0.45, 0.8, 0.65]);
    }
    ball(head, 'skin', [0, headC[1] - 0.025, -faceR * faceScale[2] * 0.98], 0.016, [0.7, 1, 0.7]);
    boxX(head, 'eye', [0, headC[1] - 0.062, -faceR * faceScale[2] * 0.9], 0.034, 0.009, 0.014, 0.2);
    if (wearHelmet && helmetType === 'open') {
      ball(head, 'helmet', [0, headC[1] + 0.02, 0.03], headR * 1.1, [0.95, 1.02, 1.1]);
      boxX(head, 'visor', [0, headC[1] + 0.065, -0.14], 0.19, 0.07, 0.04, -0.25);
    } else if (wearHelmet && helmetType === 'half') {
      ball(head, 'helmet', [0, headC[1] + 0.075, 0.01], headR * 1.08, [0.97, 0.72, 1.12]);
    } else if (helmetType === 'beanie') { // ビーニーは降りても被ったまま
      ball(head, 'suitAccent', [0, headC[1] + 0.055, 0.015], headR * 1.02, [0.98, 0.78, 1.06]);
      ball(head, 'suitAccent', [0, headC[1] + 0.02, 0.01], headR * 1.04, [1.0, 0.3, 1.08]);
    } else if (!wearHelmet && helmetType === 'none') {
      boxX(head, 'visor', [0, eyeY, eyeZ - 0.008], 0.155, 0.036, 0.02, -0.08); // サングラス
    }
    // 髪（メットを掛けている時は短髪・モヒカンも見える）
    if (hairType !== 'none' && !(wearHelmet && hairType !== 'long' && hairType !== 'ponytail' && hairType !== 'bun')) {
      if (hairType !== 'mohawk')
        ball(head, 'hair', [0, headC[1] + 0.035, 0.028], headR * 0.98, [0.95, 1.0, 1.05]);
      if (hairType === 'long')
        tube(head, 'hair', [[0, headC[1] + 0.05, 0.1], [0, shoulderY - 0.28, 0.17]], 0.105, 0.085);
      else if (hairType === 'ponytail')
        tube(head, 'hair', [[0, headC[1] + 0.09, 0.11], [0, shoulderY - 0.12, 0.19]], 0.045, 0.026);
      else if (hairType === 'bun')
        ball(head, 'hair', [0, headC[1] + 0.115, 0.11], 0.06);
      else if (hairType === 'mohawk')
        boxX(head, 'hair', [0, headC[1] + 0.155, 0.01], 0.026, 0.11, 0.26, 0.15);
    }
  }

  // 腕（肩支点＋肘支点）と脚（股支点＋膝支点）。座標は各支点からの相対
  const limbs = {};
  for (const [name, k] of [['L', -1], ['R', 1]]) {
    const upperArm = {}, foreArm = {}, thigh = {}, shin = {};
    const armMat = topType === 'tee' ? 'skin' : 'suit';
    if (topType === 'tee') tube(upperArm, 'suit', [[0, 0, 0], [k * 0.02, -0.13 * h, 0]], 0.068 * thick, 0.06 * thick);
    tube(upperArm, armMat, [[0, topType === 'tee' ? -0.1 * h : 0, 0], [k * 0.03, -0.28 * h, 0.01]], 0.058 * thick, 0.05 * thick);
    ball(upperArm, armMat, [k * 0.03, -0.28 * h, 0.01], 0.052 * thick); // 肘
    tube(foreArm, armMat, [[0, 0, 0], [k * 0.01, -0.26 * h, -0.01]], 0.048 * thick, 0.04 * thick);
    const gloveMat = gloveType === 'mesh' ? 'suitAccent' : 'boot';
    ball(foreArm, gloveMat, [k * 0.01, -0.3 * h, -0.01], gloveType === 'short' ? 0.045 : 0.05, [0.85, 1.2, 0.95]); // 手
    const legW = bottomType === 'wide' ? 1.35 : 1;
    tube(thigh, bottomMat, [[0, 0, 0], [0, -0.44 * h, -0.01]], 0.085 * thick * legW, 0.066 * thick * legW);
    if (bottomType === 'cargo') boxX(thigh, 'suitAccent', [k * 0.09, -0.2 * h, 0], 0.035, 0.14, 0.15, 0);
    if (bottomType === 'shorts') {
      ball(thigh, 'skin', [0, -0.44 * h, -0.01], 0.064 * thick);
      tube(shin, 'skin', [[0, 0, 0], [0, -0.4 * h, 0.01]], 0.054 * thick, 0.042 * thick);
    } else {
      ball(thigh, bottomMat, [0, -0.44 * h, -0.01], 0.07 * thick * legW); // 膝
      tube(shin, bottomMat, [[0, 0, 0], [0, -0.4 * h, 0.01]], 0.06 * thick * legW, 0.046 * thick * legW);
    }
    if (gearType === 'protector') boxX(shin, 'suitAccent', [0, -0.04, -0.07], 0.11, 0.12, 0.04, 0);
    // 靴（底面が地面 y=0 に来るよう、膝支点から -0.48h が足首）
    const ankleY = -0.48 * h;
    if (bootType === 'sneakers') {
      boxX(shin, 'boot', [0, ankleY + 0.018, -0.04], 0.095, 0.036, 0.27, 0);
      boxX(shin, 'suitAccent', [0, ankleY + 0.055, -0.035], 0.088, 0.045, 0.25, 0);
    } else if (bootType === 'loafers') {
      boxX(shin, 'boot', [0, ankleY + 0.014, -0.04], 0.09, 0.028, 0.27, 0);
      boxX(shin, 'boot', [0, ankleY + 0.048, -0.035], 0.085, 0.042, 0.25, 0);
      boxX(shin, 'suitAccent', [0, ankleY + 0.072, -0.09], 0.088, 0.014, 0.05, 0);
    } else if (bootType === 'touring') {
      boxX(shin, 'boot', [0, ankleY + 0.09, -0.03], 0.095, 0.18, 0.27, 0);
    } else {
      boxX(shin, 'boot', [0, ankleY + 0.055, -0.04], 0.09, 0.11, 0.27, 0);
    }
    limbs[name] = { upperArm, foreArm, thigh, shin };
  }
  return {
    torso, head, limbs, parts, config: cfg,
    pivots: {
      hipY, shoulderY,
      shoulderX: 0.23 * (0.55 + 0.45 * sh) * (0.7 + 0.3 * b),
      hipX: 0.11 * (0.65 + 0.35 * hips),
      elbow: (k) => [k * 0.03, -0.28 * h, 0.01],
      knee: [0, -0.44 * h, -0.01],
      headTop: headC[1] + headR * 1.04,
    },
  };
}

export function walkerTriangles(geo) {
  const count = (g) => Object.values(g).reduce((n, d) => n + d.indices.length / 3, 0);
  let total = count(geo.torso) + count(geo.head);
  for (const limb of Object.values(geo.limbs))
    for (const g of Object.values(limb)) total += count(g);
  return total;
}

// 徒歩の人物エンティティ。root は足元原点・向きは呼び出し側が付ける。
export function createWalker(pc, app, cfgInput = DEFAULT_RIDER_CONFIG) {
  let cfg = normalizeRiderConfig(cfgInput);
  const std = (r, g, b, metalness, gloss, glow) => {
    const m = Object.assign(new pc.StandardMaterial(), { useMetalness: true, diffuse: new pc.Color(r, g, b), metalness, gloss });
    if (glow) m.emissive = new pc.Color(...glow);
    m.update(); return m;
  };
  const mats = riderMaterials(std, cfg);
  const root = new pc.Entity('walker');
  const body = new pc.Entity('walkerBody'); // 上下動・前傾用
  root.addChild(body);
  let joints = null;
  const attach = (group, to) => {
    const list = Object.entries(group).map(([k, d]) => {
      const mesh = new pc.Mesh(app.graphicsDevice);
      mesh.setPositions(d.positions);
      mesh.setNormals(geometryNormals(d));
      mesh.setIndices(d.indices);
      mesh.update();
      return new pc.MeshInstance(mesh, mats[k]);
    });
    const e = new pc.Entity();
    e.addComponent('render', { meshInstances: list, castShadows: true, receiveShadows: true });
    to.addChild(e);
    return e;
  };
  function build() {
    for (const child of [...body.children]) child.destroy();
    const geo = walkerGeometry(cfg, { helmetOnBike: true });
    const p = geo.pivots;
    attach(geo.torso, body);
    attach(geo.head, body);
    joints = {};
    for (const [name, k] of [['L', -1], ['R', 1]]) {
      const limb = geo.limbs[name];
      const shoulder = new pc.Entity(`shoulder${name}`);
      shoulder.setLocalPosition(k * p.shoulderX, p.shoulderY, 0);
      body.addChild(shoulder);
      attach(limb.upperArm, shoulder);
      const elbow = new pc.Entity(`elbow${name}`);
      elbow.setLocalPosition(...p.elbow(k));
      shoulder.addChild(elbow);
      attach(limb.foreArm, elbow);
      const hip = new pc.Entity(`hip${name}`);
      hip.setLocalPosition(k * p.hipX, p.hipY, 0);
      body.addChild(hip);
      attach(limb.thigh, hip);
      const knee = new pc.Entity(`knee${name}`);
      knee.setLocalPosition(...p.knee);
      hip.addChild(knee);
      attach(limb.shin, knee);
      joints[name] = { shoulder, elbow, hip, knee };
    }
  }
  build();
  root.enabled = false;
  app.root.addChild(root);
  return {
    root,
    setVisible(v) { root.enabled = !!v; },
    setConfig(cfgInput2) {
      const next = normalizeRiderConfig(cfgInput2);
      applyRiderColors(mats, next);
      const shapeChanged = JSON.stringify([next.body, next.head, next.outfit])
        !== JSON.stringify([cfg.body, cfg.head, cfg.outfit]);
      cfg = next;
      if (shapeChanged) build();
    },
    // 歩行アニメーション。phase は updateWalk の位相、speed は m/s
    animate(phase, speed) {
      if (!joints) return;
      const ratio = Math.min(1, Math.abs(speed) / RUN_SPEED);
      const amp = Math.min(1, Math.abs(speed) / WALK_SPEED) * (0.5 + ratio * 0.55); // 脚の振り(rad)
      const s = Math.sin(phase), c = Math.cos(phase);
      const deg = 180 / Math.PI;
      for (const [name, sign] of [['L', 1], ['R', -1]]) {
        const j = joints[name];
        const swing = s * sign;
        j.hip.setLocalEulerAngles(-swing * amp * deg, 0, 0);
        // 膝は脚が後ろから前へ戻る時に曲がる
        const kneeBend = Math.max(0, -c * sign) * (0.25 + ratio * 0.95) * Math.min(1, Math.abs(speed) / WALK_SPEED);
        j.knee.setLocalEulerAngles(kneeBend * deg, 0, 0);
        j.shoulder.setLocalEulerAngles(swing * amp * 0.72 * deg, 0, sign * -4);
        j.elbow.setLocalEulerAngles((-0.25 - ratio * 0.85 - Math.max(0, swing) * 0.3) * deg
          * Math.min(1, Math.abs(speed) / WALK_SPEED + 0.25), 0, 0);
      }
      // 上下動と走行時の前傾
      const bob = Math.abs(c) * (0.015 + ratio * 0.05) * Math.min(1, Math.abs(speed) / WALK_SPEED);
      body.setLocalPosition(0, bob, 0);
      body.setLocalEulerAngles(-ratio * 9, s * amp * 4, 0);
    },
  };
}
