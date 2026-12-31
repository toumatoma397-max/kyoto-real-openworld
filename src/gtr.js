// GT-R R35 Premium Edition (2011 DBA, 黒・純正仕様) M3駐車配置＋乗り換え運転対応。
// 透摩のMeshy生成物 (CC BY 4.0) を補正したもの。生成過程は
// tools/gtr_r35_correct.py、報告書は docs/GTR_R35_M3_REPORT_2026-12-30.md。
// 走行物理は src/car.js、乗り換え制御は main.js。ここでは車両専用Entityの
// 姿勢（位置・向き・接地傾き・前輪操舵・車輪回転）だけを受け持つ。
// バイク・地形・道路・建物・座標変換には触れない。
// 部品順 (KMB3): body, trim, steer_FL, steer_FR,
//   tire_FL, rim_FL, tire_FR, rim_FR, tire_RL, rim_RL, tire_RR, rim_RR
// 座標はゲーム座標 (前方-Z, 左-X, 接地面y=0)。車輪/操舵部品は車軸中心が原点。
import { parseMeshyBike } from './bike.js?v=garagefix1';
import { CAR_GROUND, carGroundTarget, smoothGroundPose } from './grounding.js?v=carphys2';
import { fixParts, GTR_LAYOUT } from './meshfix.js?v=gapfix2';
import { extractLampFaces, imagePixels, makeLampFace, GTR_LAMP_CRITERIA } from './lamps.js?v=lampface1';

// 亀岡駅南口ロータリー東側。バイク開始地点 (0,8) から北向きで右手に見える
export const GTR_PARK = { x: 18, z: -6, headingDeg: 0 };
// 車軸中心 (車両ローカル)。前輪操舵ピボットは車輪中心より少し内側 (キングピン寄り)
export const GTR_AXLES = {
  front: { x: 0.786, y: 0.344, z: -1.483 },
  rear: { x: 0.786, y: 0.344, z: 1.368 },
};
export const GTR_PART_COUNT = 12;
// 前照灯・テールランプ仕様（gtrlight1→lampface1）。
// 発光は追加レンズではなく元モデルのライト面そのもの（src/lamps.jsで
// テクスチャ色から抽出。実測: ヘッド重心y0.61・z-1.88、テール重心y0.87・z2.16）。
// スポット2灯の位置も実測したヘッドライト面に合わせ、各intensity1.7
// （バイク前照灯2.3/60mと同等以上）。
export const GTR_LIGHTS = {
  head: { x: 0.78, y: 0.62, z: -1.95, rangeM: 65, innerConeDeg: 10, outerConeDeg: 38,
    eulerXDeg: 87.5, intensity: 1.7 },
};

export function gtrVariant(params) {
  const v = params?.get('gtr');
  return ['mid', 'full', 'off'].includes(v) ? v : 'light';
}
// モデル差し替え用レジストリ。第二候補 Ciasny「Nissan GTR R35」(Sketchfab,
// CC BY 4.0, 2017後期型) は透摩がログインして入手し、ciasny1で統合した。
// 透摩指示「軽くせずにね」「黒で」: 減面なし原寸566,475面のまま、ボディだけ黒、
// 車輪切り分けのみ (tools/gtr_ciasny_pack.py)。ciasny2で既定化
// (透摩実機「かっけぇす」「よゆー」)。Meshyは ?gtr=meshy で切替
// (mid/fullは ?gtrmodel=meshy&gtr=mid 等)。Ciasnyは原寸のみ。
export const GTR_MODELS = {
  meshy: { label: 'Meshy生成 2011 DBA', available: true, prefix: 'gtr-r35' },
  ciasny: { label: 'Ciasny 2017後期型 (Sketchfab CC BY)', available: true, prefix: 'gtr-ciasny',
    fullOnly: true, binParts: 4, skipLiner: true, neutralMats: true,
    axles: { front: { x: 0.873, y: 0.385, z: -1.403 }, rear: { x: 0.873, y: 0.385, z: 1.461 } } },
};
export function gtrModel(params) {
  const v = params?.get('gtrmodel') || params?.get('gtr');
  return v === 'meshy' ? 'meshy' : 'ciasny';
}

export function createGtr(pc, app, parent, opts = {}) {
  const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
  const variant = gtrVariant(params);
  const requestedModel = opts.model || gtrModel(params);
  const model = GTR_MODELS[requestedModel].available ? requestedModel : 'meshy';
  if (requestedModel !== model) {
    console.warn(`GT-R model "${requestedModel}" は未入手のため Meshy版で表示します`);
    if (typeof document !== 'undefined') {
      const note = document.createElement('div');
      note.textContent = 'GT-R第二候補(Ciasny)は未入手のためMeshy版を表示中';
      note.style.cssText = 'position:fixed;z-index:11;left:50%;transform:translateX(-50%);'
        + 'bottom:calc(env(safe-area-inset-bottom) + 18px);color:#fffc;font-size:10px;'
        + 'text-shadow:0 1px 2px #0009;pointer-events:none;white-space:nowrap';
      document.body.appendChild(note);
    }
  }
  const root = new pc.Entity('gtr-r35');
  root.setPosition(GTR_PARK.x, 0, GTR_PARK.z);
  root.setEulerAngles(0, GTR_PARK.headingDeg, 0);
  parent.addChild(root);
  // 現在の姿勢（駐車位置は乗り換えで移動する）。place() はこの姿勢へ接地させる
  const pose = { x: GTR_PARK.x, z: GTR_PARK.z, y: 0, headingDeg: GTR_PARK.headingDeg, steerDeg: 0, spinDeg: 0 };
  const steerPivots = [], spinPivots = [];
  function applySteerSpin() {
    for (const p of steerPivots) p.setLocalEulerAngles(0, pose.steerDeg, 0);
    for (const p of spinPivots) p.setLocalEulerAngles(pose.spinDeg, 0, 0);
  }
  // 接地姿勢の平滑化状態（表示側。物理側と同式 grounding.js）
  let groundPose = null, lastPoseMs = 0, lastPoseX = 0, lastPoseZ = 0;
  // 姿勢を更新する。heightAt があれば9点サンプルで接地・傾きを合わせる
  function setPose(next, heightAt, snap = false) {
    Object.assign(pose, next);
    // 加減速ピッチ・旋回ロール（物理側のオフセット。未指定なら0に戻す）
    pose.pitchOffsetDeg = next.pitchOffsetDeg ?? 0;
    pose.rollOffsetDeg = next.rollOffsetDeg ?? 0;
    pose.heaveM = next.heaveM ?? 0; // carphys2: サスペンション沈み込み
    const { x, z, headingDeg } = pose;
    if (heightAt) {
      const rad = headingDeg * Math.PI / 180;
      const fwd = [-Math.sin(rad), -Math.cos(rad)];
      const right = [Math.cos(rad), -Math.sin(rad)];
      const at = (along, side) => heightAt(x + fwd[0] * along + right[0] * side,
        z + fwd[1] * along + right[1] * side, pose.y);
      const G = CAR_GROUND;
      const heights = {
        fl: at(G.frontAxle, -G.halfTrack), fr: at(G.frontAxle, G.halfTrack),
        rl: at(-G.rearAxle, -G.halfTrack), rr: at(-G.rearAxle, G.halfTrack),
        center: heightAt(x, z, pose.y),
        noseL: at(G.noseAlong, -G.noseSide), noseR: at(G.noseAlong, G.noseSide),
        tailL: at(G.tailAlong, -G.noseSide), tailR: at(G.tailAlong, G.noseSide),
      };
      const now = typeof performance !== 'undefined' ? performance.now() : 0;
      const dt = Math.min(0.05, Math.max(0, (now - lastPoseMs) / 1000));
      const jumped = Math.hypot(x - lastPoseX, z - lastPoseZ) > 4 || now - lastPoseMs > 300;
      groundPose = smoothGroundPose(groundPose, carGroundTarget(heights), heights, dt, snap || jumped);
      lastPoseMs = now; lastPoseX = x; lastPoseZ = z;
      pose.y = groundPose.y;
      pose.pitchDeg = groundPose.pitchDeg;
      pose.rollDeg = groundPose.rollDeg;
      root.setPosition(x, pose.y + pose.heaveM, z);
      // 回転はヨー→ピッチ→ロールの車体座標系で合成する。
      // 旧 setEulerAngles(-pitch, heading, roll) は pitch 符号が逆で
      // 登り坂で鼻が斜面に刺さり、roll も heading 90°付近で効かなかった。
      // pitchOffsetDeg は加速で負（スクワット=鼻上がり）なので引く。
      const q = new pc.Quat().setFromEulerAngles(0, headingDeg, 0);
      q.mul(new pc.Quat().setFromEulerAngles(pose.pitchDeg - pose.pitchOffsetDeg, 0, 0));
      q.mul(new pc.Quat().setFromEulerAngles(0, 0, pose.rollDeg + pose.rollOffsetDeg));
      root.setRotation(q);
    } else {
      root.setPosition(x, pose.y, z);
      root.setEulerAngles(0, headingDeg, 0);
    }
    applySteerSpin();
    return pose;
  }
  // ライト（スポット2灯＋元モデルのライト面の発光）。level 0..1、brakeでテール増光。
  // 点灯条件（時間帯連動・手動）は main.js が決め、ここは写すだけ。
  // 発光面はモデル読み込み後に付くので、状態を保持して後から適用する
  const lampState = { level: 0, brake: false };
  const spots = [], lampFaces = { head: null, tail: null };
  function applyLights() {
    const { level, brake } = lampState;
    for (const spot of spots)
      spot.light.intensity = level > 0.02 ? level * GTR_LIGHTS.head.intensity : 0;
    if (lampFaces.head) {
      lampFaces.head.entity.enabled = level > 0.02;
      lampFaces.head.mat.emissive.set(level * 2.2, level * 2.1, level * 1.9);
      lampFaces.head.mat.update();
    }
    if (lampFaces.tail) {
      const tail = level * (brake ? 3.2 : 1.5);
      lampFaces.tail.entity.enabled = level > 0.02;
      lampFaces.tail.mat.emissive.set(tail, tail, tail); // 赤はemissiveMap側の色
      lampFaces.tail.mat.update();
    }
  }
  let setLights = (level, brake = false) => {
    lampState.level = Math.max(0, Math.min(1, level));
    lampState.brake = !!brake;
    applyLights();
  };
  const api = {
    entity: root, variant, model, requestedModel, pose, setPose,
    place(heightAt) { if (heightAt) setPose({}, heightAt, true); },
    setLights: (level, brake) => setLights(level, brake),
    get lightLevel() { return lampState.level; },
  };
  if (variant === 'off' || typeof fetch === 'undefined') return api;
  for (const side of [-1, 1]) {
    const spot = new pc.Entity('gtr-headlight');
    spot.addComponent('light', {
      type: 'spot', color: new pc.Color(1, 0.94, 0.80), intensity: 0,
      range: GTR_LIGHTS.head.rangeM, innerConeAngle: GTR_LIGHTS.head.innerConeDeg,
      outerConeAngle: GTR_LIGHTS.head.outerConeDeg, castShadows: false,
    });
    spot.setLocalPosition(side * GTR_LIGHTS.head.x, GTR_LIGHTS.head.y, GTR_LIGHTS.head.z);
    spot.setLocalEulerAngles(GTR_LIGHTS.head.eulerXDeg, 0, 0); // -Y光軸を前方・2.5°下向き
    root.addChild(spot);
    spots.push(spot);
  }

  pose.steerDeg = Math.max(-35, Math.min(35, Number(params?.get('gtrsteer')) || 0));
  pose.spinDeg = Number(params?.get('gtrspin')) || 0;

  // 接地影 (実影が無い画質でも浮いて見えないように)
  const shadowMat = new pc.StandardMaterial();
  shadowMat.diffuse = new pc.Color(0, 0, 0);
  shadowMat.opacity = 0.32;
  shadowMat.blendType = pc.BLEND_NORMAL;
  shadowMat.depthWrite = false;
  shadowMat.update();
  const shadow = new pc.Entity('gtr-contact-shadow');
  shadow.addComponent('render', { type: 'plane', material: shadowMat, castShadows: false });
  shadow.setLocalScale(2.15, 1, 4.95);
  shadow.setLocalPosition(0, 0.02, 0);
  root.addChild(shadow);

  // 既定は軽量版(29,998面)。?gtr=mid は約10万面、?gtr=full は原寸142,446面。
  // Ciasny版は減面なし原寸566,475面のみ (fullOnly)。アセットはbase64テキスト。
  const spec = GTR_MODELS[model];
  const prefix = spec.prefix;
  const loadVariant = spec.fullOnly ? 'full' : variant;
  const binUrls = loadVariant === 'full'
    ? Array.from({ length: spec.binParts || 2 },
        (_, i) => new URL(`../assets/${prefix}-full.bin.gz.b64.part0${i}?v=ciasny2`, import.meta.url))
    : [new URL(`../assets/${prefix}-${loadVariant}.bin.gz.b64?v=ciasny2`, import.meta.url)];
  const texUrl = new URL(`../assets/${prefix}-tex-${loadVariant}.jpg.b64?v=ciasny2`, import.meta.url);
  const fetchB64 = (urls) => Promise.all([].concat(urls).map((url) => fetch(url).then((r) => {
    if (!r.ok) throw new Error(`asset ${r.status}`);
    return r.text();
  }))).then((parts) => parts.join('')).then((t) => {
    const bin = atob(t.replace(/\s/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  });

  Promise.all([
    fetchB64(binUrls).then(async (b) => {
      const stream = new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Response(stream).arrayBuffer();
    }),
    fetchB64(texUrl).then((bytes) => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
    })),
  ]).then(([buffer, img]) => {
    if (!root.parent) return; // 破棄済みプレビューへ部品を足さない (garagefix1)
    // Ciasny版のタイヤは元から閉じた形状なので裏打ち芯 (meshfix) は入れない
    const { parts } = spec.skipLiner
      ? { parts: parseMeshyBike(buffer) }
      : fixParts(parseMeshyBike(buffer), GTR_LAYOUT);
    if (parts.length !== GTR_PART_COUNT) throw new Error(`gtr parts ${parts.length}`);
    const texture = new pc.Texture(app.graphicsDevice, {
      format: pc.PIXELFORMAT_SRGBA8, mipmaps: true, anisotropy: 4, flipY: false,
    });
    texture.setSource(img);
    const mkMat = (opts) => {
      const m = Object.assign(new pc.StandardMaterial(), {
        useMetalness: true, diffuseMap: texture, cull: pc.CULLFACE_NONE, twoSidedLighting: true, ...opts, // 裏面も描く（車体に隠れた面の透け防止）
      });
      m.update();
      return m;
    };
    // 黒メタリック塗装は反射を抑えて真っ黒に潰れないように。タイヤは艶なし黒ゴム (透けない)
    // Ciasny版は素材色をテクスチャ側に持つので diffuse で暗くしない
    const nd = spec.neutralMats ? 1 : null;
    const bodyMat = mkMat({ diffuse: new pc.Color(nd ?? 0.98, nd ?? 0.98, nd ?? 0.98), metalness: 0.08, gloss: 0.58 });
    bodyMat.envMapIntensity = 0.4; bodyMat.update();
    const trimMat = mkMat({ diffuse: new pc.Color(nd ?? 0.30, nd ?? 0.30, nd ?? 0.33), metalness: 0.3, gloss: 0.5 });
    const rimMat = mkMat({ diffuse: new pc.Color(nd ?? 0.20, nd ?? 0.21, nd ?? 0.26), metalness: 0.65, gloss: 0.62 });
    rimMat.envMapIntensity = 0.5; rimMat.update();
    const tireMat = mkMat({ diffuseMap: null, diffuse: new pc.Color(0.09, 0.09, 0.095), metalness: 0, gloss: 0.22 });
    tireMat.envMapIntensity = 0.1; tireMat.update();
    const makeEnt = (part, material) => {
      const mesh = new pc.Mesh(app.graphicsDevice);
      mesh.setPositions(part.positions);
      mesh.setNormals(part.normals);
      mesh.setUvs(0, part.uvs);
      mesh.setIndices(part.indices);
      mesh.update();
      const e = new pc.Entity();
      e.addComponent('render', {
        meshInstances: [new pc.MeshInstance(mesh, material)],
        castShadows: true, receiveShadows: true,
      });
      return e;
    };
    root.addChild(makeEnt(parts[0], bodyMat));   // body
    // 元モデルのライト面を抽出して発光面として重ねる（追加レンズは置かない）
    try {
      const faces = extractLampFaces(parts[0], imagePixels(img), GTR_LAMP_CRITERIA);
      lampFaces.head = makeLampFace(pc, app, faces.head, texture);
      lampFaces.tail = makeLampFace(pc, app, faces.tail, texture);
      if (lampFaces.head) root.addChild(lampFaces.head.entity);
      if (lampFaces.tail) root.addChild(lampFaces.tail.entity);
      applyLights();
    } catch (err) { console.warn('GT-R lamp face extraction failed', err); }
    root.addChild(makeEnt(parts[1], trimMat));   // trim (銀帯を暗く)
    // 前輪: 操舵ピボット -> アーチ内塊 + スピン(タイヤ/リム)
    const frontSides = [[-1, 2, 4, 5], [1, 3, 6, 7]]; // [左右符号, steer, tire, rim]
    for (const [side, steerIdx, tireIdx, rimIdx] of frontSides) {
      const pivot = new pc.Entity(side < 0 ? 'gtrSteerFL' : 'gtrSteerFR');
      const axF = spec.axles?.front || GTR_AXLES.front;
      pivot.setLocalPosition(side * axF.x, axF.y, axF.z);
      pivot.setLocalEulerAngles(0, pose.steerDeg, 0);
      steerPivots.push(pivot);
      root.addChild(pivot);
      pivot.addChild(makeEnt(parts[steerIdx], rimMat));
      const spin = new pc.Entity(side < 0 ? 'gtrSpinFL' : 'gtrSpinFR');
      spin.setLocalEulerAngles(pose.spinDeg, 0, 0);
      spinPivots.push(spin);
      pivot.addChild(spin);
      spin.addChild(makeEnt(parts[tireIdx], tireMat));
      spin.addChild(makeEnt(parts[rimIdx], rimMat));
    }
    // 後輪: スピンのみ
    const rearSides = [[-1, 8, 9], [1, 10, 11]];
    for (const [side, tireIdx, rimIdx] of rearSides) {
      const spin = new pc.Entity(side < 0 ? 'gtrSpinRL' : 'gtrSpinRR');
      const axR = spec.axles?.rear || GTR_AXLES.rear;
      spin.setLocalPosition(side * axR.x, axR.y, axR.z);
      spin.setLocalEulerAngles(pose.spinDeg, 0, 0);
      spinPivots.push(spin);
      root.addChild(spin);
      spin.addChild(makeEnt(parts[tireIdx], tireMat));
      spin.addChild(makeEnt(parts[rimIdx], rimMat));
    }
  }).catch((err) => {
    console.warn('GT-R load failed, parking spot left empty', err);
  });

  return api;
}
