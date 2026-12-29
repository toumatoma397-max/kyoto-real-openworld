// 表現: 手続きテクスチャ / 空の環境光 / 影 / 速度感。排気は exhaust.js（前作移植）。重いものは「標準」のみ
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
  const walls = ['#c9c2b4', '#a9aaa8', '#b89f8a', '#e3e0d8', '#8a6f5c'].map((c) => mat(facade(c), { gloss: 0.42, glossMap: gloss }));
  const roof = mat(null, { diffuse: new pc.Color(0.24, 0.26, 0.29), gloss: 0.45 });
  // 屋根色のバリエーション（瓦の濃灰・茶・青灰。推定の外観）
  const roofs = [roof,
    mat(null, { diffuse: new pc.Color(0.38, 0.27, 0.20), gloss: 0.35 }),
    mat(null, { diffuse: new pc.Color(0.30, 0.36, 0.42), gloss: 0.5 })];
  [...walls, ...roofs].forEach((m) => m.update());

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
  let envIntensity = 0.55;
  const setEnv = (hq) => {
    try {
      if (!envs.has(hq)) envs.set(hq, hq ? makeEnv(1024, 512, true) : makeEnv(256, 128, false));
      app.scene.envAtlas = envs.get(hq);
      if ('skyboxIntensity' in app.scene) app.scene.skyboxIntensity = envIntensity; // 環境光の白飛び抑制
    } catch (err) { window.__showError?.(`環境光の生成失敗: ${err.message}`); }
  };
  // 時間帯で環境反射を弱める（夜に昼の空が映って白くならないように）
  const setEnvIntensity = (v) => {
    envIntensity = v;
    if ('skyboxIntensity' in app.scene) app.scene.skyboxIntensity = v;
  };
  setEnv(false);

  sun.light.shadowType = pc.SHADOW_PCF5_32F;
  sun.light.shadowDistance = 60; sun.light.shadowBias = 0.25; sun.light.normalOffsetBias = 0.08;
  sun.light.color = new pc.Color(1, 0.94, 0.84);

  let high = false;
  return {
    walls, roof, roofs, setEnv, setEnvIntensity,
    setQuality(v, roadMat) {
      high = v;
      roadMat.normalMap = v ? normal : null; roadMat.bumpiness = 0.5; roadMat.update();
      app.graphicsDevice.canvas.style.filter = v ? 'saturate(1.05) contrast(1.01)' : '';
    },
    update(dt, speed) {
      // FOV・疾走感は speedfx.js が担当（ここでは触らない）
    },
  };
}
