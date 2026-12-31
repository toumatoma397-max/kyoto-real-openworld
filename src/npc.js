// NPCシステム本体 (npc1)。仕様: medium(20〜40人)/real/full交流。
// 人間モデルは既存資産のみ: Rocketbox(MIT,6.7k面)・Mint(CC0,19k面)・
// Cool Man(CC BY 4.0,16.7k面)。プール管理+距離LODで負荷を抑える。
// 配置は実在施設・駅のアンカー周辺(歩道/広場想定のリング経路)。
// 一般車両は追加しない。既存物理・操作・地形には触れない。
import {
  categoryLabel, roleForFacility, activityForHour, targetCount,
  lodForDistance, rngFrom, seedFor, nameFor, dialogueFor, jobFor,
  shopFor, stepToward, HIRE_COST, HIRE_INCOME, HIRE_INTERVAL_SEC,
} from './npc-core.js?v=npc1';

// Vinish Casual People/People/Premium (CC BY 4.0) 女性含む22体を各1体、
// 既存3種と合わせてプール36体。Premiumはテクスチャ512pxへ縮小済み。
const MODELS = [
  { id: 'man-in-hoodie', count: 1, files: ['fitting/npc-man-in-hoodie.glb.gz.b64'], idle: 'Idle', walk: 'Walk', tintMats: [] },
  { id: 'woman-in-summer-dress', count: 1, files: ['fitting/npc-woman-in-summer-dress.glb.gz.b64'], idle: 'Idle', walk: 'Walk', tintMats: [] },
  { id: 'man-in-shorts-and-cap', count: 1, files: ['fitting/npc-man-in-shorts-and-cap.glb.gz.b64'], idle: 'Idle', walk: 'Walk', tintMats: [] },
  { id: 'woman-in-denim-jacket', count: 1, files: ['fitting/npc-woman-in-denim-jacket.glb.gz.b64'], idle: 'Idle', walk: 'Walk', tintMats: [] },
  { id: 'man-in-flannel-shirt', count: 1, files: ['fitting/npc-man-in-flannel-shirt.glb.gz.b64'], idle: 'Idle', walk: 'Walk', tintMats: [] },
  { id: 'woman-in-oversized-sweater', count: 1, files: ['fitting/npc-woman-in-oversized-sweater.glb.gz.b64'], idle: 'Idle', walk: 'Walk', tintMats: [] },
  { id: 'older-man-in-cardigan', count: 1, files: ['fitting/npc-older-man-in-cardigan.glb.gz.b64'], idle: 'Idle', walk: 'Walk', tintMats: [] },
  { id: 'woman-in-puffer-jacket', count: 1, files: ['fitting/npc-woman-in-puffer-jacket.glb.gz.b64'], idle: 'Idle', walk: 'Walk', tintMats: [] },
  { id: 'man-with-backpack', count: 1, files: ['fitting/npc-man-with-backpack.glb.gz.b64'], idle: 'Idle', walk: 'Walk', tintMats: [] },
  { id: 'woman-in-dungarees', count: 1, files: ['fitting/npc-woman-in-dungarees.glb.gz.b64'], idle: 'Idle', walk: 'Walk', tintMats: [] },
  { id: 'man-in-polo-shirt', count: 1, files: ['fitting/npc-man-in-polo-shirt.glb.gz.b64'], idle: 'Idle', walk: 'Walk', tintMats: [] },
  { id: 'woman-in-tracksuit', count: 1, files: ['fitting/npc-woman-in-tracksuit.glb.gz.b64'], idle: 'Idle', walk: 'Walk', tintMats: [] },
  { id: 'casual-man', count: 1, files: ['fitting/npc-casual-man.glb.gz.b64'], idle: 'Idle', walk: 'Walk', tintMats: [] },
  { id: 'casual-woman', count: 1, files: ['fitting/npc-casual-woman.glb.gz.b64'], idle: 'Idle', walk: 'Walk', tintMats: [] },
  { id: 'business-man', count: 1, files: ['fitting/npc-business-man.glb.gz.b64'], idle: 'Idle', walk: 'Walk', tintMats: [] },
  { id: 'business-woman', count: 1, files: ['fitting/npc-business-woman.glb.gz.b64'], idle: 'Idle', walk: 'Walk', tintMats: [] },
  { id: 'construction-worker', count: 1, files: ['fitting/npc-construction-worker.glb.gz.b64'], idle: 'Idle', walk: 'Walk', tintMats: [] },
  { id: 'soldier', count: 1, files: ['fitting/npc-soldier.glb.gz.b64'], idle: 'Idle', walk: 'Walk', tintMats: [] },
  { id: 'doctor', count: 1, files: ['fitting/npc-doctor.glb.gz.b64'], idle: 'Idle', walk: 'Walk', tintMats: [] },
  { id: 'runner-woman', count: 1, files: ['fitting/npc-runner-woman.glb.gz.b64'], idle: 'Idle', walk: 'Walk', tintMats: [] },
  { id: 'man-casual', count: 1, files: ['fitting/npc-man-casual.glb.gz.b64'], idle: 'Idle', walk: 'Walk', tintMats: [] },
  { id: 'woman-casual', count: 1, files: ['fitting/npc-woman-casual.glb.gz.b64'], idle: 'Idle', walk: 'Walk', tintMats: [] },
  { id: 'rocket', count: 6, files: ['fitting/rocketbox-male-adult-10.glb.gz.b64'],
    idle: 'Idle', walk: 'Walk', tintMats: ['body'] },
  { id: 'mint', count: 4, files: ['fitting/mint-realistic-male-runfix.glb.gz.b64'],
    idle: 'idle-subtle', walk: 'walk', tintMats: [] },
  { id: 'cool', count: 4, files: ['fitting/cool-man.glb.gz.b64'],
    idle: 'Idle', walk: 'walking', tintMats: ['outfit_top', 'outfit_bottom'] },
];
// 接地オフセット: 3モデルとも原点は足裏(y≈0)。歩行アニメの沈み込みで
// 足が路面へ埋まらないよう少し持ち上げる (walkfix1)
const NPC_GROUND_OFFSET = 0.03;
const TINTS = [[1, 1, 1], [0.75, 0.85, 1.1], [1.1, 0.85, 0.75], [0.8, 1.05, 0.85],
  [1.05, 1.0, 0.7], [0.9, 0.8, 1.1], [1.1, 0.75, 0.85], [0.85, 0.95, 0.95]];
const LS_KEY = 'kr-npc-state-v1';

async function loadGlb(pc, app, model) {
  const parts = await Promise.all(model.files.map((f) =>
    fetch(f + '?v=walkfix1').then((r) => { if (!r.ok) throw new Error(f); return r.text(); })));
  const bin = atob(parts.join('').replace(/\s/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const buf = await new Response(new Blob([bytes]).stream()
    .pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: 'model/gltf-binary' }));
  const asset = new pc.Asset('npc-' + model.id, 'container',
    { url, filename: model.id + '.glb' });
  await new Promise((res, rej) => {
    asset.once('load', res); asset.once('error', rej);
    app.assets.add(asset); app.assets.load(asset);
  });
  return asset;
}

export function createNpcSystem(pc, app, cb) {
  const npcs = [];
  let loaded = false, frame = 0, incomeTimer = 0, talkTarget = null;
  let state = { hired: 0, jobsDone: 0, affinity: {}, activeJob: null };
  try { Object.assign(state, JSON.parse(localStorage.getItem(LS_KEY) || '{}')); } catch { /* 初期値 */ }
  const save = () => { try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch { /* 保存不可でも続行 */ } };

  // ---- UI: 話すボタン + 会話パネル ----
  const talkBtn = document.createElement('button');
  talkBtn.textContent = '話す';
  talkBtn.style.cssText = 'position:fixed;z-index:26;right:calc(env(safe-area-inset-right) + 18px);'
    + 'bottom:calc(env(safe-area-inset-bottom) + 150px);background:rgba(20,90,160,.92);color:#fff;'
    + 'border:0;border-radius:999px;padding:9px 18px;font-size:14px;font-weight:700;display:none';
  document.body.appendChild(talkBtn);
  const panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;z-index:40;left:50%;transform:translateX(-50%);'
    + 'bottom:calc(env(safe-area-inset-bottom) + 12px);width:min(380px,92vw);'
    + 'max-height:46dvh;overflow-y:auto;-webkit-overflow-scrolling:touch;'
    + 'background:rgba(12,16,24,.94);color:#fff;border-radius:14px;padding:10px 12px;display:none;'
    + 'box-shadow:0 8px 32px #000a;font-size:13px;line-height:1.45';
  document.body.appendChild(panel);
  const btnCss = 'display:block;width:100%;text-align:left;margin-top:6px;padding:8px 11px;'
    + 'border:0;border-radius:9px;background:#26334a;color:#fff;font-size:13px';
  let panelNpc = null, panelHour = 12, panelAnchors = [];

  function closePanel() { panel.style.display = 'none'; panelNpc = null; }
  function openPanel(npc, hour, anchors) {
    panelNpc = npc; panelHour = hour; panelAnchors = anchors;
    npc.state = 'talk'; npc.wait = 0;
    renderPanel(dialogueFor(npc, hour));
  }
  function renderPanel(text) {
    const npc = panelNpc;
    if (!npc) return;
    const aff = state.affinity[npc.seed] || 0;
    panel.innerHTML = '';
    const head = document.createElement('div');
    head.innerHTML = `<b>${npc.name}</b>（${npc.role}・${categoryLabel(npc.category)}）`
      + (aff ? `　親密度 ${aff}` : '')
      + (npc.facilityName ? `<br><span style="opacity:.75">${npc.facilityName}</span>` : '');
    const body = document.createElement('div');
    body.style.marginTop = '6px'; body.textContent = text;
    panel.append(head, body);
    const add = (label, fn) => {
      const b = document.createElement('button');
      b.style.cssText = btnCss; b.textContent = label;
      b.addEventListener('click', fn); panel.appendChild(b);
    };
    add('会話する', () => {
      state.affinity[npc.seed] = (state.affinity[npc.seed] || 0) + 1; save();
      renderPanel(dialogueFor(npc, panelHour));
    });
    if (state.activeJob) {
      add(`仕事中: ${state.activeJob.title} → ${state.activeJob.destName}`, () => closePanel());
    } else {
      add('仕事を聞く（受注）', () => {
        const dests = panelAnchors.filter((a) =>
          Math.hypot(a.x - npc.x, a.z - npc.z) > 120);
        if (!dests.length) { renderPanel('今は頼める仕事がありません。'); return; }
        const dest = dests[Math.abs(npc.seed) % dests.length];
        const job = jobFor(npc, dest);
        renderPanel(`${job.title}をお願いできますか？ ${job.destName}まで約${job.dist}m、報酬 ¥${job.reward.toLocaleString()} です。`);
        panel.querySelectorAll('button').forEach((b) => b.remove());
        add('受注する', () => {
          state.activeJob = job; save();
          cb.setDestination?.({ x: job.destX, z: job.destZ, label: job.destName });
          cb.toast?.(`仕事を受注: ${job.title} → ${job.destName}`);
          closePanel();
        });
        add('やめておく', () => renderPanel(dialogueFor(npc, panelHour)));
      });
    }
    for (const item of shopFor(npc)) {
      add(item.label, () => {
        if (item.id === 'consult-car') { closePanel(); cb.openCatalog?.(); return; }
        const r = cb.spend?.(item.price, { reason: 'npc:' + item.id });
        if (r?.ok) {
          state.affinity[npc.seed] = (state.affinity[npc.seed] || 0) + 1; save();
          cb.refresh?.();
          renderPanel(item.id === 'repair'
            ? '点検と修理が終わりました。調子は良好です。'
            : item.id === 'contract' ? '契約ありがとうございます。今後ともよろしくお願いします。'
            : 'ありがとうございました。');
        } else renderPanel('所持金が足りないようです。');
      });
    }
    if (npc.category === 'worker' || npc.category === 'company' || npc.category === 'staff') {
      add(`雇用する（契約金 ¥${HIRE_COST.toLocaleString()}）`, () => {
        const r = cb.spend?.(HIRE_COST, { reason: 'npc:hire' });
        if (r?.ok) {
          state.hired += 1; save(); cb.refresh?.();
          renderPanel(`雇用ありがとうございます。（従業員 ${state.hired}人）定期収入が入るようになります。`);
        } else renderPanel('契約金が足りないようです。');
      });
    }
    add('閉じる', closePanel);
    panel.style.display = 'block';
  }
  talkBtn.addEventListener('click', () => {
    if (talkTarget) openPanel(talkTarget, lastHour, lastAnchors);
  });

  // ---- モデル読み込みとプール生成 ----
  async function load() {
    await Promise.all(MODELS.map(async (model) => {
      try {
        const asset = await loadGlb(pc, app, model);
        for (let i = 0; i < model.count; i++) {
          const root = asset.resource.instantiateRenderEntity();
          root.name = 'npc-' + model.id + '-' + i;
          root.addComponent('anim', { activate: true });
          asset.resource.animations.forEach((a) => {
            const tr = a.resource || a;
            root.anim.assignAnimation(tr.name, tr);
          });
          // 服装の色違い (素材複製。肌・顔は触らない)
          const tint = TINTS[(npcs.length) % TINTS.length];
          root.findComponents('render').forEach((r) => {
            r.meshInstances.forEach((mi) => {
              const name = (mi.material?.name || '').toLowerCase();
              if (model.tintMats.some((t) => name.includes(t))) {
                const m = mi.material.clone();
                if (m.diffuse) m.diffuse.set(
                  Math.min(1, m.diffuse.r * tint[0]),
                  Math.min(1, m.diffuse.g * tint[1]),
                  Math.min(1, m.diffuse.b * tint[2]));
                m.update(); mi.material = m;
              }
              mi.castShadow = false;
            });
          });
          // ホルダーで包む: Rocketboxはルート(Bip01)自体にy=0.895の
          // オフセットがあり、rootへ直接setPositionすると上書きされて
          // 腰まで地面に埋まる。位置はホルダー、モデル原点は保持する。
          const holder = new pc.Entity('npc-holder-' + model.id + '-' + i);
          holder.addChild(root);
          holder.enabled = false;
          app.root.addChild(holder);
          npcs.push({
            root: holder, animRoot: root, model, seed: 0, name: '', category: 'citizen', role: '',
            facilityName: '', x: 0, z: 0, y: 0, heading: 0, tx: 0, tz: 0,
            speed: 1.25, state: 'idle', wait: 0, anchor: null, anim: '',
            ringA: 0, ringR: 10, active: false,
          });
        }
      } catch (e) { console.error('npc model load failed', model.id, e); }
      loaded = npcs.length > 0;
    }));
    loaded = npcs.length > 0;
  }
  load();

  let lastHour = 12, lastAnchors = [];
  function assign(npc, anchor, hour, index) {
    const seed = seedFor(anchor.x, anchor.z, index + 1);
    const r = rngFrom(seed);
    npc.seed = seed; npc.anchor = anchor;
    npc.facilityName = anchor.name || '';
    if (anchor.kind === 'station' && index === 0) {
      npc.category = 'special'; npc.role = '街の案内人';
    } else if ((anchor.cat === 'station' || anchor.cat === 'hotel'
      || anchor.cat === 'public_facility') && r() < 0.45) {
      npc.category = 'tourist'; npc.role = '観光客';
    } else {
      const role = roleForFacility(anchor.cat);
      npc.category = role.category; npc.role = role.role;
    }
    npc.name = nameFor(seed);
    npc.ringR = npc.category === 'staff' ? 4 + r() * 4 : 7 + r() * 11;
    npc.ringA = r() * Math.PI * 2;
    npc.x = anchor.x + Math.cos(npc.ringA) * npc.ringR;
    npc.z = anchor.z + Math.sin(npc.ringA) * npc.ringR;
    npc.speed = 0.95 + r() * 0.55;
    npc.state = 'idle'; npc.wait = r() * 4;
    npc.active = true;
    pickWaypoint(npc, r);
  }
  function pickWaypoint(npc, r = Math.random) {
    // アンカー周辺のリング上を歩く (歩道・広場想定)。たまに反対側へ横断。
    const cross = r() < 0.18;
    npc.ringA += cross ? Math.PI + (r() - 0.5) * 0.6 : (r() - 0.5) * 1.7;
    npc.tx = npc.anchor.x + Math.cos(npc.ringA) * npc.ringR;
    npc.tz = npc.anchor.z + Math.sin(npc.ringA) * npc.ringR;
    npc.state = cross ? 'crossWait' : 'walk';
    npc.wait = cross ? 0.8 + r() : 0;
  }

  function update(dt, ctx) {
    if (!loaded || !ctx.world) return;
    frame++;
    lastHour = ctx.hour ?? 12;
    lastAnchors = ctx.anchors || [];
    const target = Math.min(npcs.length, targetCount(lastHour, ctx.quality));
    const anchors = lastAnchors
      .map((a) => ({ ...a, d: Math.hypot(a.x - ctx.x, a.z - ctx.z) }))
      .filter((a) => a.d < 160)
      .sort((a, b) => a.d - b.d);
    // 雇用収入
    if (state.hired > 0) {
      incomeTimer += dt;
      if (incomeTimer >= HIRE_INTERVAL_SEC) {
        incomeTimer = 0;
        const amount = state.hired * HIRE_INCOME;
        if (cb.earn?.(amount, { reason: 'npc:hire-income' })?.ok) {
          cb.toast?.(`従業員収入 +¥${amount.toLocaleString()}`);
          cb.refresh?.();
        }
      }
    }
    // 仕事の到着判定
    if (state.activeJob) {
      const j = state.activeJob;
      if (Math.hypot(j.destX - ctx.x, j.destZ - ctx.z) < 14) {
        state.activeJob = null; state.jobsDone += 1; save();
        if (cb.earn?.(j.reward, { reason: 'npc:job' })?.ok) {
          cb.toast?.(`仕事完了: ${j.title} 報酬 +¥${j.reward.toLocaleString()}`);
          cb.refresh?.();
        }
      }
    }
    let nearest = null, nearestD = 3.6;
    npcs.forEach((npc, i) => {
      const wantActive = i < target && anchors.length > 0;
      if (!wantActive) { npc.active = false; npc.root.enabled = false; return; }
      const anchorD = npc.anchor
        ? Math.hypot(npc.anchor.x - ctx.x, npc.anchor.z - ctx.z) : 999;
      if (!npc.active || anchorD > 170) {
        // プレイヤーから40〜160mのアンカーへ (目の前で湧かない)
        const cand = anchors.filter((a) => a.d > 35) ;
        const pick = (cand.length ? cand : anchors)[i % (cand.length || anchors.length)];
        if (pick) assign(npc, pick, lastHour, i);
      }
      if (!npc.active) return;
      const d = Math.hypot(npc.x - ctx.x, npc.z - ctx.z);
      const lod = lodForDistance(d);
      npc.root.enabled = lod !== 'far';
      if (lod === 'far') return;
      // 行動
      let speed = 0;
      if (npc.state === 'talk') {
        if (!panelNpc) { npc.state = 'idle'; npc.wait = 1; }
        npc.heading = Math.atan2(-(ctx.x - npc.x), -(ctx.z - npc.z)) * 180 / Math.PI;
      } else if (npc.wait > 0) {
        npc.wait -= dt;
        if (npc.wait <= 0 && npc.state === 'crossWait') npc.state = 'walk';
        else if (npc.wait <= 0 && npc.state === 'idle') pickWaypoint(npc);
      } else {
        const px = npc.x, pz = npc.z;
        const res = stepToward(npc, dt);
        speed = res.speed;
        const col = ctx.world.resolveMove(px, pz, npc.x, npc.z, npc.y, 0.35);
        if (col.hit) { npc.x = col.x; npc.z = col.z; npc.state = 'idle'; npc.wait = 0.6; }
        if (res.arrived) { npc.state = 'idle'; npc.wait = 1.5 + Math.random() * 5; }
      }
      npc.y = ctx.world.heightAt(npc.x, npc.z, npc.y || ctx.y);
      npc.root.setPosition(npc.x, npc.y + NPC_GROUND_OFFSET, npc.z);
      npc.root.setEulerAngles(0, npc.heading + 180, 0); // モデル+Z向き
      const anim = speed > 0.15 ? npc.model.walk : npc.model.idle;
      if (npc.anim !== anim) {
        npc.anim = anim;
        npc.animRoot.anim?.baseLayer.transition(anim, 0.25);
      }
      // 中距離はアニメ更新を間引く (LOD)
      if (npc.animRoot.anim) npc.animRoot.anim.enabled = lod === 'near' || frame % 3 === 0;
      if (ctx.walkMode && d < nearestD) { nearest = npc; nearestD = d; }
    });
    talkTarget = nearest;
    talkBtn.style.display = nearest && !panelNpc ? 'block' : 'none';
    if (nearest) talkBtn.textContent = `${nearest.name}と話す`;
  }

  return {
    update,
    get loaded() { return loaded; },
    get activeCount() { return npcs.filter((n) => n.active && n.root.enabled).length; },
    get state() { return state; },
    closePanel,
    get panelOpen() { return !!panelNpc; },
  };
}
