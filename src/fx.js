// 表現: 手続きテクスチャ / 空の環境光 / 影 / 速度感。排気は exhaust.js（前作移植）。重いものは「標準」のみ
// 窓明かりの点灯パターン（4x4セル、決定的シード。点灯率約4割・明るさ/色温度にばらつき）
export function litWindowPattern(style) {
  let seed = 5000 + style * 271; // 点灯率が全スタイルで3〜5割に収まるシード
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: 16 }, () => ({
    lit: rnd() < 0.42,
    brightness: 0.45 + rnd() * 0.55,
    warm: rnd() > 0.35,
  }));
}
export function createFx(pc, app, camera, sun, bikeRoot) {
  const dev = app.graphicsDevice;
  const canvas = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')); return c; };
  const tex = (c, srgb, extra = {}) => {
    const t = new pc.Texture(dev, { width: c.width, height: c.height, format: srgb ? pc.PIXELFORMAT_SRGBA8 : pc.PIXELFORMAT_RGBA8, mipmaps: true, anisotropy: 4, ...extra });
    t.setSource(c); return t;
  };
  // 1枚 = 3.2m四方（1スパン×1階）。窓は補完表現（実物の窓配置ではない）。
  // 街リアル化第1段階: 256px化し、壁の目地・窓枠の凹み・ガラスの反射・
  // カーテン・窓台の影を描き、5種で窓の形を変える（面数は増えない）
  const shade = (hex, f) => {
    const n = parseInt(hex.slice(1), 16);
    const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * f))));
    return `rgb(${c[0]},${c[1]},${c[2]})`;
  };
  const facade = (base, style) => tex(canvas(256, 256, (g) => {
    g.fillStyle = base; g.fillRect(0, 0, 256, 256);
    let seed = 1000 + style * 777;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 2600; i++) { // 壁の粒・汚れ
      g.fillStyle = `rgba(${rnd() > 0.5 ? '255,255,255' : '0,0,0'},${0.03 + rnd() * 0.05})`;
      g.fillRect(rnd() * 256, rnd() * 256, 2, 2);
    }
    // 表面ディテール（Module12）: スタイル別に目地・タイル割り・継ぎ目
    if (style === 0) { // 金属パネル: 縦継ぎ目
      g.fillStyle = 'rgba(0,0,0,0.20)';
      for (let x = 0; x < 256; x += 42) g.fillRect(x, 0, 2, 256);
      g.fillStyle = 'rgba(255,255,255,0.10)';
      for (let x = 2; x < 256; x += 42) g.fillRect(x, 0, 1, 256);
    } else if (style === 1) { // タイル割り（集合住宅）
      g.fillStyle = 'rgba(0,0,0,0.13)';
      for (let x = 0; x < 256; x += 32) g.fillRect(x, 0, 1, 256);
      for (let y = 0; y < 256; y += 16) g.fillRect(0, y, 256, 1);
    } else if (style === 2) { // サイディング横張り（住宅）
      for (let y = 0; y < 256; y += 21) {
        g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, y + 18, 256, 3);
        g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(0, y, 256, 2);
      }
    } else if (style === 3) { // コンクリートパネル目地（オフィス系）
      g.fillStyle = 'rgba(0,0,0,0.22)';
      for (let x = 0; x < 256; x += 85) g.fillRect(x, 0, 3, 256);
      g.fillRect(0, 128, 256, 3);
    } else { // 漆喰・木質: 細い縦目地
      g.fillStyle = 'rgba(0,0,0,0.10)';
      for (let x = 0; x < 256; x += 18) g.fillRect(x, 0, 1, 256);
    }
    g.fillStyle = 'rgba(0,0,0,0.16)'; // パネル目地
    g.fillRect(0, 0, 256, 3); g.fillRect(0, 0, 3, 256);
    g.fillStyle = 'rgba(255,255,255,0.10)';
    g.fillRect(0, 3, 256, 2); g.fillRect(3, 0, 2, 256);
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(0, 246, 256, 10); // 階のスラブ影
    const win = (x, y, w, h, curtain) => {
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x - 4, y - 4, w + 8, h + 8); // 凹み
      g.fillStyle = '#e8e8e4'; g.fillRect(x, y, w, h); // 枠
      const gr = g.createLinearGradient(x, y, x + w, y + h);
      gr.addColorStop(0, '#7d97ad'); gr.addColorStop(0.45, '#3d556b'); gr.addColorStop(1, '#24384a');
      g.fillStyle = gr; g.fillRect(x + 5, y + 5, w - 10, h - 10);
      g.fillStyle = 'rgba(255,255,255,0.20)'; // 空の映り込み
      g.beginPath(); g.moveTo(x + 5, y + h - 5); g.lineTo(x + w * 0.55, y + 5);
      g.lineTo(x + w * 0.8, y + 5); g.lineTo(x + w * 0.3, y + h - 5); g.fill();
      if (curtain) { g.fillStyle = 'rgba(232,226,210,0.85)'; g.fillRect(x + 5, y + 5, (w - 10) * 0.42, h - 10); }
      g.fillStyle = '#dcdcd8'; g.fillRect(x + w / 2 - 2, y + 5, 4, h - 10); // 縦框
      g.fillRect(x + 5, y + h * 0.32, w - 10, 3); // 横框
      g.fillStyle = shade(base, 0.82); g.fillRect(x - 6, y + h + 4, w + 12, 7); // 窓台
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x - 6, y + h + 11, w + 12, 4);
    };
    if (style === 0) win(48, 62, 160, 128, false);            // ワイド窓
    else if (style === 1) { win(34, 54, 82, 142, true); win(140, 54, 82, 142, false); } // 2連
    else if (style === 2) win(78, 48, 100, 152, true);        // 縦長
    else if (style === 3) { win(22, 70, 212, 104, false); }   // 帯窓（オフィス風）
    else { win(58, 78, 140, 104, true); }                     // 小窓＋カーテン
  }), true);
  // 4x4アトラス（1セル=1スパン×1階）。emissiveMapTiling 0.25で使い、
  // 建物ごとのUV整数オフセットでセルの並びがずれる（全窓均一点灯の格子対策）
  const litWin = (style) => tex(canvas(1024, 1024, (g) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 1024);
    const rects = [[48, 62, 160, 128], [34, 54, 82, 142], [78, 48, 100, 152], [22, 70, 212, 104], [58, 78, 140, 104]];
    const [x, y, w, h] = rects[style];
    litWindowPattern(style).forEach((cell, i) => {
      if (!cell.lit) return;
      const ox = (i % 4) * 256, oy = Math.floor(i / 4) * 256;
      const base = cell.warm ? [255, 180, 94] : [207, 228, 255];
      const c = base.map((v) => Math.round(v * cell.brightness));
      g.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
      g.fillRect(ox + x + 5, oy + y + 5, w - 10, h - 10);
      if (style === 1) { g.fillStyle = '#000'; g.fillRect(ox + 120, oy + 40, 16, 170); }
    });
  }), true);
  const gloss = tex(canvas(256, 256, (g) => { // ガラス部分だけ光沢（窓位置は概略）
    g.fillStyle = '#2e2e2e'; g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#ffffff'; g.fillRect(40, 50, 176, 150);
  }), false);
  // 店構えガラス（1階帯用、横框の繰り返し）
  const storeTex = tex(canvas(256, 128, (g) => {
    const gr = g.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, '#5d7688'); gr.addColorStop(0.5, '#2e4254'); gr.addColorStop(1, '#1d2c3a');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 128);
    g.fillStyle = 'rgba(255,255,255,0.16)';
    g.beginPath(); g.moveTo(0, 128); g.lineTo(90, 0); g.lineTo(150, 0); g.lineTo(60, 128); g.fill();
    g.fillStyle = '#cfd2d4';
    for (let x = 0; x <= 256; x += 64) g.fillRect(x - 3, 0, 6, 128);
    g.fillRect(0, 0, 256, 8); g.fillRect(0, 118, 256, 10);
  }), true);
  // 屋根瓦（横桟の繰り返し）
  const roofTex = (base) => tex(canvas(128, 128, (g) => {
    g.fillStyle = base; g.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 16) {
      g.fillStyle = 'rgba(255,255,255,0.13)'; g.fillRect(0, y, 128, 3);
      g.fillStyle = 'rgba(0,0,0,0.30)'; g.fillRect(0, y + 12, 128, 4);
    }
    for (let x = 0; x < 128; x += 21) { g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x, 0, 2, 128); }
  }), true);
  const normal = tex(canvas(128, 128, (g) => { // 路面の粒
    const img = g.createImageData(128, 128);
    let s = 11;
    const r = () => (s = (s * 16807) % 2147483647) / 2147483647 - 0.5;
    for (let i = 0; i < img.data.length; i += 4) img.data.set([128 + r() * 60, 128 + r() * 60, 255, 255], i);
    g.putImageData(img, 0, 0);
  }), false);
  const mat = (diffuse, extra) => Object.assign(new pc.StandardMaterial(), { useMetalness: true, metalness: 0, diffuseMap: diffuse, ...extra });
  const walls = ['#c9c2b4', '#a9aaa8', '#b89f8a', '#e3e0d8', '#8a6f5c'].map((c, i) => {
    const m = mat(facade(c, i), { gloss: 0.42, glossMap: gloss, emissiveMap: litWin(i), emissive: new pc.Color(0, 0, 0) });
    m.emissiveMapTiling.set(0.25, 0.25); // 4x4窓明かりアトラス
    return m;
  });
  const roof = mat(null, { diffuse: new pc.Color(0.24, 0.26, 0.29), gloss: 0.45 });
  // 屋根色のバリエーション（瓦の濃灰・茶・青灰。推定の外観）
  const roofs = [mat(roofTex('#3d4249'), { gloss: 0.45 }),
    mat(roofTex('#5d4433'), { gloss: 0.35 }),
    mat(roofTex('#46525e'), { gloss: 0.5 })];
  // 建物細部: コンクリート（パラペット・バルコニー・庇・屋上設備）と暗部（店構え・巾木・玄関）
  const detail = mat(null, { diffuse: new pc.Color(0.72, 0.71, 0.68), gloss: 0.25 });
  const detailDark = mat(storeTex, { gloss: 0.8, metalness: 0.1 });
  [...walls, ...roofs, detail, detailDark].forEach((m) => m.update());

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
  // 影が青いピクセル帯にならないよう、範囲を絞って解像度密度を上げ、
  // バイアス過大による影のずれ・欠けを抑える(解像度は画質側で設定)
  sun.light.shadowDistance = 32; sun.light.shadowBias = 0.12; sun.light.normalOffsetBias = 0.03;
  sun.light.color = new pc.Color(1, 0.94, 0.84);

  let high = false;
  return {
    walls, roof, roofs, detail, detailDark, setEnv, setEnvIntensity,
    setNight(v) { // 窓明かり（夜のみ）
      for (const m of walls) { m.emissive.set(v * 0.72, v * 0.72, v * 0.72); m.update(); }
    },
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
