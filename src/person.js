// 人物 Street Runner（vinish.dev、CC BY 4.0）本編統合。
// 乗車姿勢（CCDでグリップ/ステップへ手足合わせ）・徒歩アニメ・ヘルメット。
// フィッティングページは人物が+Z向き、本編バイクは-Zが前。乗車時は
// 人物ルートをY180度回してバイクbodyの子にし、目標座標はアンカー変換で合わせる。
// 接地オフセット: モデル原点は足裏(y≈0)だが、歩行/疾走アニメで腰が沈み
// 足が路面へ食い込むため、徒歩表示だけ少し持ち上げる (walkfix1)
export const PERSON_GROUND_OFFSET = 0.04;
export const PERSON = {
  tris: 57290,
  credit: '"Street Runner" by vinish.dev (CC BY 4.0)',
  files: ['fitting/street-runner.glb.gz.b64.part00', 'fitting/street-runner.glb.gz.b64.part01'],
  // フィッティング座標系（人物+Z向き）の目標点
  targets: {
    LeftHand: [0.28, 0.93, 0.44], RightHand: [-0.28, 0.93, 0.44],
    LeftFoot: [0.21, 0.42, -0.02], RightFoot: [-0.21, 0.42, -0.02],
  },
  hips: [0, 0.86, -0.14],
};

// 徒歩速度→アニメーション名（純関数）
export function walkAnimForSpeed(speed) {
  const s = Math.abs(speed);
  if (s < 0.25) return 'Idle';
  if (s < 2.1) return 'Walk';
  if (s < 4.6) return 'Jog';
  return 'Sprint';
}

// 徒歩の速度更新（純関数）。gas保持で加速して歩く→走る→全力疾走へ移る
export function stepWalkSpeed(speed, dt, { gas, brake }) {
  const MAX = 6.8, BACK = -1.4;
  let v = speed;
  if (gas) v += (v < 2 ? 3.2 : v < 4.6 ? 2.2 : 1.4) * dt;
  else if (brake) v -= 4.5 * dt;
  else v -= Math.sign(v) * Math.min(Math.abs(v), 5.5 * dt); // 離すと減速
  return Math.max(BACK, Math.min(MAX, v));
}

const BONES = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head',
  'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand',
  'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand',
  'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase',
  'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase'];

export function createPerson(pc, app) {
  let root = null, bones = {}, helmet = null, state = '', mode = 'ride';
  let helmetOn = true, loaded = false, failed = false;
  const anchor = new pc.Entity('personAnchor'); // 乗車時: bike bodyの子・Y180度

  async function load() {
    try {
      const parts = await Promise.all(PERSON.files.map((f) =>
        fetch(f + '?v=person1').then((r) => { if (!r.ok) throw new Error(f + ' ' + r.status); return r.text(); })));
      const bin = atob(parts.join('').replace(/\s/g, ''));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const buf = await new Response(new Blob([bytes]).stream()
        .pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      const url = URL.createObjectURL(new Blob([buf], { type: 'model/gltf-binary' }));
      const asset = new pc.Asset('street-runner', 'container', { url, filename: 'street-runner.glb' });
      await new Promise((res, rej) => {
        asset.once('load', res); asset.once('error', rej);
        app.assets.add(asset); app.assets.load(asset);
      });
      root = asset.resource.instantiateRenderEntity();
      root.name = 'person';
      root.addComponent('anim', { activate: true });
      asset.resource.animations.forEach((a) => {
        const tr = a.resource || a;
        root.anim.assignAnimation(tr.name, tr);
      });
      const arm = root.findByName('Armature') || root;
      BONES.forEach((n) => { bones[n] = arm.findByName(n); });
      // ヘルメット（頭ボーン追従。形状は簡易）
      helmet = new pc.Entity('helmet');
      const hm = new pc.StandardMaterial();
      hm.diffuse = new pc.Color(0.05, 0.05, 0.06); hm.gloss = 0.85; hm.metalness = 0.1; hm.update();
      const shell = new pc.Entity();
      shell.addComponent('render', { type: 'sphere' }); shell.render.material = hm;
      shell.setLocalScale(0.27, 0.30, 0.32); shell.setLocalPosition(0, 0.10, -0.01);
      helmet.addChild(shell);
      const vm = new pc.StandardMaterial();
      vm.diffuse = new pc.Color(0.10, 0.16, 0.22); vm.gloss = 0.95; vm.update();
      const visor = new pc.Entity();
      visor.addComponent('render', { type: 'box' }); visor.render.material = vm;
      visor.setLocalScale(0.23, 0.09, 0.06); visor.setLocalPosition(0, 0.11, 0.15);
      helmet.addChild(visor);
      if (bones.Head) bones.Head.addChild(helmet);
      helmet.enabled = helmetOn;
      loaded = true;
      applyMode();
    } catch (e) {
      failed = true;
      console.error('person load failed', e);
    }
  }

  function applyMode() {
    if (!root) return;
    if (mode === 'ride') {
      anchor.addChild(root);
      root.setLocalPosition(0, 0, 0);
      root.setLocalEulerAngles(0, 0, 0);
      root.enabled = true;
      if (root.anim) root.anim.enabled = false; // 乗車姿勢はCCDで毎フレーム
    } else if (mode === 'walk') {
      app.root.addChild(root);
      root.enabled = true;
      if (root.anim) root.anim.enabled = true;
      state = '';
    } else { // hidden（GT-R運転中。ガラス不透明のため車内人物は出さない）
      root.enabled = false;
    }
  }

  const _v1 = new pc.Vec3(), _v2 = new pc.Vec3(), _v3 = new pc.Vec3();
  const _q1 = new pc.Quat(), _q2 = new pc.Quat(), _t = new pc.Vec3();
  function aimBone(bone, end, target) {
    if (!bone || !end) return;
    const bp = bone.getPosition(), ep = end.getPosition();
    _v1.copy(ep).sub(bp).normalize(); _v2.copy(target).sub(bp).normalize();
    const d = Math.min(1, Math.max(-1, _v1.dot(_v2)));
    if (d > 0.9995) return;
    _v3.cross(_v1, _v2);
    if (_v3.lengthSq() < 1e-8) return;
    _v3.normalize();
    _q1.setFromAxisAngle(_v3, Math.acos(d) * 180 / Math.PI);
    _q2.copy(bone.getRotation());
    bone.setRotation(_q1.mul(_q2));
  }

  function poseRide() {
    if (!root || !bones.Hips) return;
    const B = bones;
    B.Hips.setLocalPosition(...PERSON.hips);
    B.Hips.setLocalEulerAngles(8, 0, 0);
    B.Spine?.setLocalEulerAngles(8, 0, 0);
    B.Spine1?.setLocalEulerAngles(8, 0, 0);
    B.Spine2?.setLocalEulerAngles(8, 0, 0);
    B.Neck?.setLocalEulerAngles(-16, 0, 0);
    B.Head?.setLocalEulerAngles(-8, 0, 0);
    for (const s of ['Left', 'Right']) {
      const x = s === 'Left' ? 1 : -1;
      B[s + 'Arm']?.setLocalEulerAngles(-25, 0, -52 * x);
      B[s + 'ForeArm']?.setLocalEulerAngles(0, -22 * x, 0);
      B[s + 'UpLeg']?.setLocalEulerAngles(-52, 0, 4 * x);
      B[s + 'Leg']?.setLocalEulerAngles(58, 0, 0);
      B[s + 'Foot']?.setLocalEulerAngles(-6, 0, 0);
    }
    // 目標点をアンカー（Y180度回転済み）の世界座標へ変換
    const m = anchor.getWorldTransform();
    const targets = {};
    for (const [k, v] of Object.entries(PERSON.targets)) {
      _t.set(v[0], v[1], v[2]);
      targets[k] = m.transformPoint(_t, new pc.Vec3());
    }
    for (let i = 0; i < 10; i++) {
      for (const s of ['Left', 'Right']) {
        aimBone(B[s + 'ForeArm'], B[s + 'Hand'], targets[s + 'Hand']);
        aimBone(B[s + 'Arm'], B[s + 'Hand'], targets[s + 'Hand']);
        aimBone(B[s + 'Leg'], B[s + 'Foot'], targets[s + 'Foot']);
        aimBone(B[s + 'UpLeg'], B[s + 'Foot'], targets[s + 'Foot']);
      }
    }
  }

  return {
    anchor,
    get loaded() { return loaded; },
    get failed() { return failed; },
    get mode() { return mode; },
    load,
    setMode(next) { mode = next; applyMode(); },
    setHelmet(on) { helmetOn = on; if (helmet) helmet.enabled = on; },
    get helmetOn() { return helmetOn; },
    // 徒歩時: 位置・向き・アニメ更新
    updateWalk(x, y, z, headingDeg, speed) {
      if (!root || mode !== 'walk') return;
      root.enabled = true;
      root.setPosition(x, y + PERSON_GROUND_OFFSET, z);
      // 人物モデルは+Z向き。heading 0=北(-Z)なので180度足す
      root.setEulerAngles(0, headingDeg + 180, 0);
      const name = walkAnimForSpeed(speed);
      if (state !== name && root.anim) {
        root.anim.baseLayer.transition(name, 0.25);
        state = name;
      }
    },
    update() { if (mode === 'ride') poseRide(); },
  };
}
