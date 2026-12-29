// 前作 ninja250r.exhaust.js（排気の白い水蒸気・粒子1メッシュ描画1回）を移植し、
// 実車らしく「常時白煙」にはしない。白く見える主因は排ガス中の水蒸気が
// 冷えたマフラー／外気で凝結することなので、冷間始動直後と寒く湿った条件で濃く、
// エンジンと排気系が温まるにつれてほぼ見えなくなる。温まっても急なアクセルや
// 寒い雨・雪のアイドリングでは、短く薄いふわりだけ残す。
// getState: { v(m/s), gas, weather?, hour?, night? }。回転数はギア比から推定。外部素材なし。
import { clamp } from './util.js?v=util1';
  const MAX = 40;                      // 粒子の上限
  const TIP = [0.20, 0.52, 0.82]; // マフラー出口(車体座標。Meshy版・従来版の中間)
  const GEAR_KMH = [0, 38, 62, 88, 116, 140, 175];
  const mix = (a, b, t) => a + (b - a) * t;

  // 時間帯・天候から「凝結しやすさ」を 0..1 で概算する（見た目用・推定）。
  // 実気温や湿度の計測値ではない。昼の晴れは薄く、夜・雨・雪は濃い。
  export function condensationFor({ weather = 'clear', hour = 12 } = {}) {
    const h = ((Number.isFinite(hour) ? hour : 12) % 24 + 24) % 24;
    // 12月頃の京都を想定した概算気温。昼でも真夏のようには薄くしすぎない。
    let temp = h < 5 ? 5 : h < 8 ? 7 : h < 11 ? 11 : h < 16 ? 14 : h < 19 ? 11 : 7;
    let humidity = 0.45;
    if (weather === 'cloudy') { temp -= 2; humidity = 0.62; }
    if (weather === 'rain') { temp = Math.min(temp - 3, 9); humidity = 0.95; }
    if (weather === 'snow') { temp = Math.min(temp - 6, 2); humidity = 0.90; }
    const cold = clamp((17 - temp) / 17, 0, 1);
    return clamp(0.10 + cold * 0.62 + humidity * 0.34, 0.12, 1);
  }

  // 暖機と見え方の純粋モデル。描画から分けてテストできるようにする。
  // warmth: 0=冷間始動直後、1=十分に温まった状態。
  export function createExhaustModel(initialWarmth = 0) {
    let warmth = clamp(initialWarmth, 0, 1);
    let load = 0;          // アクセル／回転による排気流量のなめらかな値
    let puff = 0;          // 急なアクセルで一瞬だけ増える分
    let phase = 0;         // 低回転の排気パルス
    let wasGas = false;
    let elapsed = 0;

    return {
      get warmth() { return warmth; },
      get load() { return load; },
      reset(nextWarmth = 0) {
        warmth = clamp(nextWarmth, 0, 1);
        load = 0; puff = 0; phase = 0; wasGas = false; elapsed = 0;
      },
      step(dt, { gas = false, rev = 0, kmh = 0, weather = 'clear', hour = 12 } = {}) {
        const stepDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
        const r = clamp(rev, 0, 1);
        const speedKmh = Math.abs(kmh || 0);
        elapsed += stepDt;

        // 排気流量: アイドリングでもゼロではないが、アクセルと回転で増える。
        // アクセルオフのエンジンブレーキ中は流量が落ちる。
        const flowTarget = gas ? 0.48 + 0.52 * r : (speedKmh > 3 ? 0.16 + 0.20 * r : 0.24);
        const flowRate = gas ? 7 : 4;
        load += (flowTarget - load) * Math.min(stepDt * flowRate, 1);

        // 暖機: 負荷をかけて走るほど速く、アイドリングだけではゆっくり。
        // 目安は通常走行で約2〜3分、アイドリングで約5分前後かけてほぼ消える。
        const heatRate = gas
          ? 0.0075 + 0.0105 * r + 0.0025 * clamp(speedKmh / 80, 0, 1)
          : (speedKmh > 3 ? 0.0075 + 0.0035 * r : 0.0048);
        warmth += (1 - warmth) * (1 - Math.exp(-heatRate * stepDt));
        warmth = clamp(warmth, 0, 1);

        // 急に開けた瞬間だけ、冷間時は濃く、温まっていても薄く一吹きする。
        if (gas && !wasGas) puff = Math.max(puff, 0.55 + 0.45 * r);
        wasGas = !!gas;
        puff *= Math.exp(-stepDt * 3.2);

        // 低回転では排気の脈動が見え、高回転では連続流に近づく。
        const pulseHz = mix(6.5, 17, r);
        phase = (phase + stepDt * pulseHz) % 1;
        const pulse = mix(0.72 + 0.48 * Math.pow(0.5 + 0.5 * Math.sin(phase * Math.PI * 2), 2), 1, r);

        const condensation = condensationFor({ weather, hour });
        const cold = Math.pow(1 - warmth, 1.35);
        // 温まった後の床: 昼の晴れではほぼゼロ、寒湿時と急アクセルだけ薄く残る。
        const warmFloor = 0.008
          + Math.max(0, condensation - 0.62) * 0.10 * (gas ? 0.45 : 1)
          + puff * 0.055;
        const visibility = clamp(condensation * cold + warmFloor, 0, 1);

        // 粒子数も濃さも visibility で落とす。温まると発生自体がほぼ止まる。
        const emission = clamp(0.010 + Math.pow(visibility, 1.1) * 0.990, 0, 1);
        const rate = mix(9, 34, load) * emission * pulse;
        const alpha = (0.020 + 0.190 * visibility) * (0.72 + 0.38 * load) * (0.90 + 0.25 * puff);
        const life = mix(0.34, 1.18, visibility) * mix(0.82, 1.08, load);
        const size0 = mix(0.045, 0.085, visibility);
        const size1 = mix(0.11, 0.34, visibility) * mix(0.82, 1.12, load);
        const jet = mix(0.34, 1.55, load) * (1 + puff * 0.22);

        return {
          elapsed, warmth, load, puff, pulse, condensation, visibility,
          rate, alpha, life, size0, size1, jet,
        };
      },
    };
  }

  export function createExhaust(pc, app, bodyEntity, camera, getState) {
    const maxDistance = 25, brightness = 0.52, wind = [0.25, 0.05, 0.1];
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const g = canvas.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 31);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.45, 'rgba(255,255,255,0.55)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const texture = new pc.Texture(app.graphicsDevice, { width: 64, height: 64 });
    texture.setSource(canvas);

    const material = new pc.StandardMaterial();
    material.useLighting = false;
    material.diffuse = new pc.Color(0, 0, 0);
    material.emissive = new pc.Color(brightness, brightness * 1.02, brightness * 1.06);
    material.opacityMap = texture;
    material.opacityMapChannel = 'a';
    material.opacityVertexColor = true;
    material.opacityVertexColorChannel = 'a';
    material.blendType = pc.BLEND_NORMAL;
    material.depthWrite = false;
    material.cull = pc.CULLFACE_NONE;
    material.update();

    const pos = new Float32Array(MAX * 12), col = new Uint8Array(MAX * 16).fill(255), uv = [], idx = [];
    for (let i = 0; i < MAX; i++) {
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
      for (let k = 0; k < 4; k++) col[i * 16 + k * 4 + 3] = 0;
    }
    const mesh = new pc.Mesh(app.graphicsDevice);
    mesh.setPositions(pos);
    mesh.setColors32(col);
    mesh.setUvs(0, uv);
    mesh.setIndices(idx);
    mesh.update(pc.PRIMITIVE_TRIANGLES);
    const instance = new pc.MeshInstance(mesh, material);
    instance.cull = false;
    instance.renderOrder = 12; // 接地影(10/11)より後に描く
    const entity = new pc.Entity('Ninja250R_Exhaust'); // ワールド原点に置き、頂点はワールド座標
    entity.addComponent('render', { meshInstances: [instance], castShadows: false, receiveShadows: false });
    entity.enabled = false;
    app.root.addChild(entity);

    const parts = Array.from({ length: MAX }, () => ({ age: 1, life: 0, p: [0, 0, 0], v: [0, 0, 0] }));
    const tip = new pc.Vec3(), back = new pc.Vec3(), last = new pc.Vec3();
    const model = createExhaustModel(0); // 起動直後は冷間始動として扱う
    let exhaustState = null;
    let hasLast = false, carry = 0, next = 0, frame = 1 / 60, level = 0, hold = 0, alive = 0;

    const clear = () => { parts.forEach(p => { p.age = 1; p.life = 0; }); };

    const update = frameDt => {
      const dt = Math.min(frameDt, 0.05);
      if (!(dt > 0)) return;
      const s = getState() || {};
      // 夜や雨では水蒸気自体が発光しないよう明るさを落とす（白飛び・発光感の防止）。
      const night = clamp(s.night || 0, 0, 1);
      const weatherDim = s.weather === 'rain' || s.weather === 'snow' ? 0.82 : s.weather === 'cloudy' ? 0.92 : 1;
      const wantedBrightness = typeof s.brightness === 'number'
        ? s.brightness
        : brightness * weatherDim * mix(1, 0.58, night);
      if (Math.abs(wantedBrightness - material.emissive.r) > 0.01) {
        material.emissive.set(wantedBrightness, wantedBrightness * 1.02, wantedBrightness * 1.06);
        material.update();
      }
      const cam = camera;

      // 画質: 指定がなければフレーム時間で自動。下げるのは早く、戻すのは5秒安定してから
      frame += (Math.min(frameDt, 0.2) - frame) * 0.03;
      const wanted = frame > 1 / 22 ? 2 : frame > 1 / 32 ? 1 : 0;
      if (wanted > level) { level = wanted; hold = 0; }
      else if (wanted < level) { hold += dt; if (hold > 5) { level--; hold = 0; } } else hold = 0;
      const quality = Math.max(level, s.quality || 0);

      const world = bodyEntity.getWorldTransform();
      world.transformPoint(tip.set(...TIP), tip);
      world.transformVector(back.set(0, 0.12, 1), back).normalize();
      const near = cam.getPosition().distance(tip) < maxDistance;
      let vx = 0, vy = 0, vz = 0;
      if (hasLast) { vx = (tip.x - last.x) / dt; vy = (tip.y - last.y) / dt; vz = (tip.z - last.z) / dt; }
      const speed = Math.hypot(vx, vy, vz);
      const jumped = speed > 70; // リスポーンなどの瞬間移動
      if (quality >= 2 || !near || jumped) clear();

      const kmh = Math.abs(s.v || 0) * 3.6;
      let rev; // 0=アイドル 1=高回転
      if (typeof s.rpm === 'number') rev = clamp((s.rpm - 1500) / 10000, 0, 1);
      else {
        let gear = 1;
        while (gear < 6 && kmh >= GEAR_KMH[gear]) gear++;
        rev = kmh < 2 ? 0 : clamp(kmh / GEAR_KMH[gear], 0, 1);
      }
      exhaustState = model.step(dt, {
        gas: !!s.gas,
        rev,
        kmh,
        weather: s.weather || 'clear',
        hour: typeof s.hour === 'number' ? s.hour : 12,
      });

      if (quality < 2 && near && !jumped) {
        const cap = quality === 1 ? MAX / 2 : MAX;
        const rate = exhaustState.rate * (quality === 1 ? 0.5 : 1);
        carry += rate * dt;
        const n = Math.floor(carry);
        carry -= n;
        // 進行方向の速度を引き継ぎ、車体との相対速度を抑えて尾が途切れないようにする
        const rel = Math.min(speed, 1.4 + speed * 0.06);
        const inherit = speed > 0.1 ? 1 - rel / speed : 0;
        const jet = exhaustState.jet;
        for (let i = 0; i < n; i++) {
          const p = parts[next];
          next = (next + 1) % cap;
          const f = (i + 1) / n; // このフレーム内の移動区間に均等に置く
          p.p[0] = hasLast ? mix(last.x, tip.x, f) : tip.x;
          p.p[1] = hasLast ? mix(last.y, tip.y, f) : tip.y;
          p.p[2] = hasLast ? mix(last.z, tip.z, f) : tip.z;
          p.v[0] = vx * inherit + back.x * jet + (Math.random() - 0.5) * 0.12;
          p.v[1] = vy * inherit + back.y * jet + (Math.random() - 0.5) * 0.10;
          p.v[2] = vz * inherit + back.z * jet + (Math.random() - 0.5) * 0.12;
          p.age = 0;
          p.life = exhaustState.life * (0.85 + Math.random() * 0.3);
          p.size0 = exhaustState.size0 * (0.9 + Math.random() * 0.2);
          p.size1 = exhaustState.size1 * (0.8 + Math.random() * 0.4);
          p.alpha = exhaustState.alpha * (0.82 + Math.random() * 0.36);
        }
        for (let i = cap; i < MAX; i++) parts[i].life = 0;
      }
      last.copy(tip);
      hasLast = true;

      const m = cam.getWorldTransform().data; // カメラの右(0..2)と上(4..6)
      const drag = Math.exp(-dt * 0.15);
      alive = 0;
      for (let i = 0; i < MAX; i++) {
        const p = parts[i];
        let size = 0, alpha = 0;
        if (p.age < p.life) {
          p.age += dt;
          const t = clamp(p.age / p.life, 0, 1);
          for (let k = 0; k < 3; k++) {
            p.v[k] = p.v[k] * drag + wind[k] * (1 - drag);
            p.p[k] += p.v[k] * dt;
          }
          p.p[1] += 0.12 * dt; // 温かい水蒸気は少し上る
          size = mix(p.size0, p.size1, Math.sqrt(t));
          alpha = p.alpha * Math.min(t * 8, 1) * (1 - t) * (1 - t * 0.3);
          // カメラ直前で白い雲が画面を覆わないよう、近すぎる粒子は消す
          const camDist = Math.hypot(p.p[0] - cam.getPosition().x, p.p[1] - cam.getPosition().y, p.p[2] - cam.getPosition().z);
          alpha *= clamp((camDist - 1.4) / 2.4, 0, 1);
          if (t < 1) alive++;
        }
        const h = size / 2;
        for (let c = 0; c < 4; c++) {
          const sx = c === 1 || c === 2 ? h : -h, sy = c > 1 ? h : -h, o = i * 12 + c * 3;
          pos[o] = p.p[0] + m[0] * sx + m[4] * sy;
          pos[o + 1] = p.p[1] + m[1] * sx + m[5] * sy;
          pos[o + 2] = p.p[2] + m[2] * sx + m[6] * sy;
          col[i * 16 + c * 4 + 3] = Math.round(clamp(alpha, 0, 1) * 255);
        }
      }
      entity.enabled = alive > 0;
      if (alive) {
        mesh.setPositions(pos);
        mesh.setColors32(col);
        mesh.update(pc.PRIMITIVE_TRIANGLES);
      }
    };
    app.on('update', update);

    return {
      get stats() {
        return {
          alive,
          quality: level,
          load: exhaustState?.load ?? 0,
          warmth: exhaustState?.warmth ?? model.warmth,
          visibility: exhaustState?.visibility ?? 0,
          rate: exhaustState?.rate ?? 0,
        };
      },
      destroy() {
        app.off('update', update);
        entity.destroy();
        mesh.destroy();
        material.destroy();
        texture.destroy();
      },
    };
  }
