// 表現: 手続きテクスチャ / 空の環境光 / 影 / 排気 / 速度感。重いものは「標準」のみ
export function createFx(pc, app, camera, sun, bikeRoot) {
  const dev = app.graphicsDevice;
  const canvas = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')); return c; };
  const tex = (c, srgb, extra = {}) => {
    const t = new pc.Texture(dev, { width: c.width, height: c.height, format: srgb ? pc.PIXELFORMAT_SRGBA8 : pc.PIXELFORMAT_RGBA8, mipmaps: true, anisotropy: 4, ...extra });
    t.setSource(c); return t;
  };
  // 1枚 = 3.2m四方。窓は補完表現（実物の窓配置ではない）
  const facade = (base) => tex(canvas(128, 128, (g) => {
    g.fillStyle = base; g.fillRect(0, 0, 128, 128);
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, 124, 128, 4);
    g.fillStyle = '#d8d8d4'; g.fillRect(27, 35, 74, 58);
    g.fillStyle = '#34475a'; g.fillRect(31, 39, 32, 50); g.fillRect(66, 39, 31, 50);
  }), true);
  const gloss = tex(canvas(128, 128, (g) => { // ガラス部分だけ光沢
    g.fillStyle = '#333'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#fff'; g.fillRect(31, 39, 32, 50); g.fillRect(66, 39, 31, 50);
  }), false);
  const normal = tex(canvas(128, 128, (g) => { // 路面の粒
    const img = g.createImageData(128, 128);
    let s = 11;
    const r = () => (s = (s * 16807) % 2147483647) / 2147483647 - 0.5;
    for (let i = 0; i < img.data.length; i += 4) img.data.set([128 + r() * 60, 128 + r() * 60, 255, 255], i);
    g.putImageData(img, 0, 0);
  }), false);
  const mat = (diffuse, extra) => Object.assign(new pc.StandardMaterial(), { useMetalness: true, metalness: 0, diffuseMap: diffuse, ...extra });
  const walls = ['#c9c2b4', '#a9aaa8', '#b89f8a'].map((c) => mat(facade(c), { gloss: 0.9, glossMap: gloss }));
  const roof = mat(null, { diffuse: new pc.Color(0.24, 0.26, 0.29), gloss: 0.45 });
  [...walls, roof].forEach((m) => m.update());

  // 空のグラデーションから環境光と反射を作る（HDRIの軽量代替。画像ファイルなし）
  // 高画質は解像度を上げ、太陽を描き足す（実景の映り込みではない）
  const envs = new Map();
  const makeEnv = (w, h, withSun) => {
    const sky = tex(canvas(w, h, (g) => {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#5f8fd0'); gr.addColorStop(0.49, '#dbe6ee'); gr.addColorStop(0.51, '#8b8a7a'); gr.addColorStop(1, '#55564a');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      if (!withSun) return;
      const x = w * 0.3, y = h * 0.22, sg = g.createRadialGradient(x, y, 0, x, y, h * 0.09);
      sg.addColorStop(0, '#ffffff'); sg.addColorStop(0.3, '#fff6dc'); sg.addColorStop(1, 'rgba(255,240,200,0)');
      g.fillStyle = sg; g.fillRect(0, 0, w, h);
    }), true, { projection: pc.TEXTUREPROJECTION_EQUIRECT });
    const src = pc.EnvLighting.generateLightingSource(sky, { size: withSun ? 256 : 128 });
    const atlas = pc.EnvLighting.generateAtlas(src);
    src.destroy(); sky.destroy();
    return atlas;
  };
  const setEnv = (hq) => {
    try {
      if (!envs.has(hq)) envs.set(hq, hq ? makeEnv(1024, 512, true) : makeEnv(256, 128, false));
      app.scene.envAtlas = envs.get(hq);
    } catch (err) { window.__showError?.(`環境光の生成失敗: ${err.message}`); }
  };
  setEnv(false);

  sun.light.shadowType = pc.SHADOW_PCF5_32F;
  sun.light.shadowDistance = 60; sun.light.shadowBias = 0.25; sun.light.normalOffsetBias = 0.08;
  sun.light.color = new pc.Color(1, 0.94, 0.84);

  const puffMat = Object.assign(new pc.StandardMaterial(), { diffuse: new pc.Color(0.7, 0.7, 0.72), opacity: 0.18, blendType: pc.BLEND_NORMAL, depthWrite: false });
  puffMat.update();
  const puffs = Array.from({ length: 8 }, (_, i) => {
    const e = new pc.Entity(); e.addComponent('render', { type: 'sphere', material: puffMat, castShadows: false });
    e.enabled = false; app.root.addChild(e); return { e, age: i / 8 };
  });
  let high = false;
  return {
    walls, roof, setEnv,
    setQuality(v, roadMat) {
      high = v;
      roadMat.normalMap = v ? normal : null; roadMat.bumpiness = 0.5; roadMat.update();
      app.graphicsDevice.canvas.style.filter = v ? 'saturate(1.12) contrast(1.05)' : '';
    },
    update(dt, speed) {
      const a = Math.min(Math.abs(speed) / 38, 1);
      camera.camera.fov = 62 + 8 * a * a; // モーションブラーの代替
      for (const p of puffs) {
        p.age += dt * 1.8;
        if (p.age >= 1) {
          p.age %= 1; p.e.enabled = high && speed > 1;
          if (p.e.enabled) p.e.setPosition(bikeRoot.getWorldTransform().transformPoint(new pc.Vec3(0.2, 0.47, 0.95)));
        }
        const s = 0.08 + p.age * 0.3; p.e.setLocalScale(s, s, s); p.e.translate(0, dt * 0.4, 0);
      }
    },
  };
}
