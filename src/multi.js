// みんなで走る試作（multi1、透摩指示「ネットでみんな走れる試作を作って」）。
// 通信は Trystero（MIT、登録不要・公開Nostrリレーでシグナリング、
// データはWebRTCで直接P2P）。https://github.com/dmotz/trystero
// ライブラリは既定OFFのオプトインをONにした時だけCDN（バージョン固定）から
// 動的importする。OFFの間は外部接続も位置送信も一切しない。
// 送るのは位置・向き・速度・車種・ライト・任意の表示名だけ。個人情報なし。
export const MULTI = {
  appId: 'kyoto-ride.toumatoma397-max.github.io',
  defaultRoom: 'kyoto-ride-main',
  cdn: 'https://cdn.jsdelivr.net/npm/trystero@0.27.0/+esm',
  sendHz: 10,
  maxPeers: 8,        // 受信・表示する相手の上限（描画は近い順に最大4台）
  maxRender: 4,
  staleMs: 6000,      // これ以上更新が無ければ消す
  maxSpeed: 90,       // m/s。これを超える申告は異常値として棄却
  maxCoord: 60000,    // マップ範囲外の座標は棄却
};

export function sanitizeName(name) {
  return String(name ?? '').replace(/[<>&"'`]/g, '').trim().slice(0, 12);
}

// 受信状態の検証（荒らし対策: 型・範囲・異常値を棄却）
export function validateState(d) {
  if (!d || typeof d !== 'object') return null;
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const x = num(d.x), y = num(d.y), z = num(d.z), heading = num(d.heading);
  if (x === null || y === null || z === null || heading === null) return null;
  if (Math.abs(x) > MULTI.maxCoord || Math.abs(z) > MULTI.maxCoord) return null;
  if (y < -50 || y > 2000) return null;
  const speed = num(d.speed) ?? 0;
  if (Math.abs(speed) > MULTI.maxSpeed) return null;
  return {
    x, y, z, heading: ((heading % 360) + 360) % 360, speed,
    kind: d.kind === 'gtr' ? 'gtr' : d.kind === 'walk' ? 'walk' : 'bike',
    light: Math.max(0, Math.min(1, num(d.light) ?? 0)),
    brake: d.brake === true,
    name: sanitizeName(d.name),
  };
}

const angleLerp = (a, b, t) => {
  let d = ((b - a + 540) % 360) - 180;
  return a + d * t;
};

// 相手ごとの状態バッファと補間。受信は10Hz想定、表示は100ms遅らせて
// 前後2点間を補間する。欠落時は速度で最大300msだけ外挿する。
export class PeerTracker {
  constructor(maxPeers = MULTI.maxPeers) {
    this.maxPeers = maxPeers;
    this.peers = new Map(); // id -> {samples:[{t,state}], lastSeen, lastAccept}
  }
  // 戻り値: 受け付けたらtrue（上限超過・レート超過・異常値はfalse）
  receive(id, data, nowMs) {
    const state = validateState(data);
    if (!state || typeof id !== 'string' || !id) return false;
    let p = this.peers.get(id);
    if (!p) {
      if (this.peers.size >= this.maxPeers) return false;
      p = { samples: [], lastSeen: nowMs, lastAccept: -Infinity };
      this.peers.set(id, p);
    }
    if (nowMs - p.lastAccept < 50) return false; // 20Hz超は間引く
    // ワープ級の跳び（1秒で300m超）は棄却して荒らし・壊れた値を弾く
    const prev = p.samples[p.samples.length - 1];
    if (prev) {
      const dt = Math.max(0.05, (nowMs - prev.t) / 1000);
      const dist = Math.hypot(state.x - prev.state.x, state.z - prev.state.z);
      if (dist / dt > 300) return false;
    }
    p.samples.push({ t: nowMs, state });
    if (p.samples.length > 12) p.samples.shift();
    p.lastSeen = nowMs;
    p.lastAccept = nowMs;
    return true;
  }
  remove(id) { this.peers.delete(id); }
  // 表示用スナップショット [{id, state}]。古い相手は除去する
  snapshot(nowMs, delayMs = 120) {
    const out = [];
    const renderT = nowMs - delayMs;
    for (const [id, p] of this.peers) {
      if (nowMs - p.lastSeen > MULTI.staleMs) { this.peers.delete(id); continue; }
      const s = p.samples;
      if (!s.length) continue;
      let state;
      if (renderT <= s[0].t || s.length === 1) {
        state = { ...s[s.length - 1].state };
        // 外挿（最大300ms）
        const last = s[s.length - 1];
        const ahead = Math.min(0.3, Math.max(0, (renderT - last.t) / 1000));
        if (ahead > 0 && renderT > last.t) {
          const rad = state.heading * Math.PI / 180;
          state.x += -Math.sin(rad) * state.speed * ahead;
          state.z += -Math.cos(rad) * state.speed * ahead;
        }
      } else {
        let i = s.length - 1;
        while (i > 0 && s[i - 1].t > renderT) i--;
        const a = s[i - 1] || s[i], b = s[i];
        const t = b.t > a.t ? Math.max(0, Math.min(1, (renderT - a.t) / (b.t - a.t))) : 1;
        state = {
          ...b.state,
          x: a.state.x + (b.state.x - a.state.x) * t,
          y: a.state.y + (b.state.y - a.state.y) * t,
          z: a.state.z + (b.state.z - a.state.z) * t,
          heading: angleLerp(a.state.heading, b.state.heading, t),
        };
      }
      out.push({ id, state });
    }
    return out;
  }
  get size() { return this.peers.size; }
}

// 接続管理。start()で初めてCDN読み込みと入室をする。
// onStatus(text) でUIへ状態を返す。失敗してもゲームは止めない。
export function createMultiplayer({ onStatus = () => {} } = {}) {
  const tracker = new PeerTracker();
  let room = null, sendAction = null, starting = false, generation = 0;
  return {
    tracker,
    get connected() { return !!room; },
    async start({ name = '', passphrase = '' } = {}) {
      if (room || starting) return true;
      starting = true;
      const gen = ++generation;
      onStatus('接続中…');
      try {
        const { joinRoom } = await import(/* @vite-ignore */ MULTI.cdn);
        if (gen !== generation) { starting = false; return false; }
        const roomId = passphrase ? `kyoto-ride-pw-${passphrase}` : MULTI.defaultRoom;
        room = joinRoom({ appId: MULTI.appId }, roomId);
        const action = room.makeAction('state');
        sendAction = (state) => { try { action.send(state); } catch { /* 切断中は捨てる */ } };
        action.onMessage((data, { userId }) => tracker.receive(userId, data, performance.now()));
        room.onUserLeave(({ userId }) => tracker.remove(userId));
        room.onError?.((err) => onStatus(`接続エラー（${err?.code || '不明'}）`));
        onStatus(passphrase ? '合言葉部屋に接続中' : 'みんなの部屋に接続中');
        starting = false;
        return true;
      } catch (err) {
        console.warn('multiplayer start failed', err);
        room = null; sendAction = null; starting = false;
        onStatus('接続できませんでした（通信環境を確認）');
        return false;
      }
    },
    async stop() {
      generation++;
      const r = room;
      room = null; sendAction = null; starting = false;
      tracker.peers.clear();
      try { await r?.leave(); } catch { /* 既に切れている */ }
      onStatus('切断しました');
    },
    send(state) { if (sendAction) sendAction(state); },
  };
}
