// 前作 ninja250r.exhaust.js（排気の白い水蒸気・粒子1メッシュ描画1回）を移植。
// getState: { v(m/s), gas }。回転数はギア比から推定。外部素材なし。
import { clamp } from './util.js?v=util1';
  const MAX = 40;                      // 粒子の上限
  const TIP = [0.198, 0.46, 0.87]; // 現行バイクのマフラー出口(車体座標)
  const GEAR_KMH = [0, 38, 62, 88, 116, 140, 175];
  const mix = (a, b, t) => a + (b - a) * t;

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
    let hasLast = false, carry = 0, next = 0, load = 0, frame = 1 / 60, level = 0, hold = 0, alive = 0;

    const clear = () => { parts.forEach(p => { p.age = 1; p.life = 0; }); };

    const update = frameDt => {
      const dt = Math.min(frameDt, 0.05);
      if (!(dt > 0)) return;
      const s = getState() || {};
      if (typeof s.brightness === 'number' && Math.abs(s.brightness - material.emissive.r) > 0.01) {
        material.emissive.set(s.brightness, s.brightness * 1.02, s.brightness * 1.06);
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
      const target = s.gas ? 0.55 + 0.45 * rev : 0;
      load += (target - load) * Math.min(dt * (s.gas ? 6 : 3), 1);
      const coast = !s.gas && kmh > 3 ? 1 : 0;

      if (quality < 2 && near && !jumped) {
        const cap = quality === 1 ? MAX / 2 : MAX;
        const rate = mix(coast ? 7 : 10, 34, load) * (quality === 1 ? 0.5 : 1);
        carry += rate * dt;
        const n = Math.floor(carry);
        carry -= n;
        // 進行方向の速度を引き継ぎ、車体との相対速度を抑えて尾が途切れないようにする
        const rel = Math.min(speed, 1.4 + speed * 0.06);
        const inherit = speed > 0.1 ? 1 - rel / speed : 0;
        const jet = mix(0.45, 1.5, load);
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
          p.life = mix(0.7, 1.15, load) * (0.85 + Math.random() * 0.3);
          p.size0 = mix(0.06, 0.09, load);
          p.size1 = mix(0.14, 0.28, load) * (0.8 + Math.random() * 0.4);
          p.alpha = (coast ? 0.07 : 0.13) + 0.08 * load;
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
      get stats() { return { alive, quality: level, load }; },
      destroy() {
        app.off('update', update);
        entity.destroy();
        mesh.destroy();
        material.destroy();
        texture.destroy();
      },
    };
  }
