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
  mqttCdn: 'https://cdn.jsdelivr.net/npm/mqtt@5.10.4/+esm',
  // WebRTCがNAT/回線で確立できない場合の保険。登録・APIキー不要の公開
  // MQTTブローカーへ位置だけを流す（入の時だけ）。先に繋がった1台を使う。
  mqttBrokers: [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://test.mosquitto.org:8081/mqtt',
  ],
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
    sid: typeof d._sid === 'string' ? d._sid.slice(0, 32) : '',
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
// multifix1: Trystero(Nostr+WebRTC)単独では回線/NATで相手が見えない報告が
// あったため、公開MQTTブローカー経由の位置同期を並行させる二重化にした。
// どちらか片方が繋がれば相手が見える。重複受信はセッションIDで同一人物に
// まとめ、PeerTrackerのレート制限で間引く。OFFの間は一切接続・送信しない。
export function roomIdFor(passphrase) {
  return passphrase ? `kyoto-ride-pw-${passphrase}` : MULTI.defaultRoom;
}
export async function topicForRoom(roomId) {
  const text = `${MULTI.appId}/${roomId}`;
  try {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    return `kyoto-ride/v1/${hex.slice(0, 40)}`;
  } catch {
    let h = 2166136261;
    for (const ch of text) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    return `kyoto-ride/v1/${(h >>> 0).toString(16)}`;
  }
}
export function createMultiplayer({ onStatus = () => {} } = {}) {
  const tracker = new PeerTracker();
  const sessionId = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  let room = null, sendAction = null, mqttClient = null, mqttTopic = '';
  let starting = false, generation = 0, joinedUsers = new Set();
  let state = 'off', lastError = '', startedAt = 0, roomLabel = '';
  const statusText = () => {
    const peers = Math.max(tracker.size, joinedUsers.size);
    if (state === 'off') return '切断中';
    if (state === 'starting') return '接続中…（相手を探しています）';
    if (state === 'failed') return `接続できませんでした${lastError ? `（${lastError}）` : ''}。入を切り替えて再試行`;
    if (peers > 0) return `${roomLabel}・相手${peers}人`;
    const waited = Math.round((performance.now() - startedAt) / 1000);
    return waited >= 12
      ? `${roomLabel}・相手待ち（${waited}秒）。相手も入＋同じ合言葉か確認`
      : `${roomLabel}・相手を探しています…`;
  };
  const emit = () => onStatus(statusText());
  const receive = (data, fallbackId) => {
    const id = (data && typeof data._sid === 'string' && data._sid) || fallbackId;
    if (!id || id === sessionId) return;
    if (tracker.receive(id, data, performance.now())) emit();
  };
  async function startTrystero(roomId, gen) {
    const { joinRoom } = await import(/* @vite-ignore */ MULTI.cdn);
    if (gen !== generation) return false;
    room = joinRoom({ appId: MULTI.appId }, roomId);
    const action = room.makeAction('state');
    sendAction = (st) => { try { action.send(st)?.catch?.(() => {}); } catch { /* 切断中は捨てる */ } };
    action.onMessage((data, meta) => receive(data, meta?.userId));
    room.onUserJoin?.(({ userId }) => { joinedUsers.add(userId); emit(); });
    room.onUserLeave?.(({ userId }) => { joinedUsers.delete(userId); tracker.remove(userId); emit(); });
    room.onError?.((err) => { lastError = err?.code || 'relay-failed'; emit(); });
    return true;
  }
  async function startMqtt(roomId, gen) {
    const mod = await import(/* @vite-ignore */ MULTI.mqttCdn);
    const connect = mod.connect || mod.default?.connect || mod.default;
    if (typeof connect !== 'function') throw new Error('mqtt-load-failed');
    mqttTopic = await topicForRoom(roomId);
    const clients = [];
    const attempts = MULTI.mqttBrokers.map((url) => new Promise((resolve, reject) => {
      const client = connect(url, {
        clientId: `kyoto-ride-${sessionId}-${Math.random().toString(36).slice(2, 6)}`,
        clean: true, connectTimeout: 7000, reconnectPeriod: 3000, keepalive: 30,
      });
      clients.push(client);
      const timer = setTimeout(() => { try { client.end(true); } catch {} reject(new Error('mqtt-timeout')); }, 8000);
      client.once('connect', () => { clearTimeout(timer); resolve(client); });
      client.once('error', (err) => { clearTimeout(timer); try { client.end(true); } catch {} reject(err); });
    }));
    const client = await Promise.any(attempts);
    for (const c of clients) if (c !== client) { try { c.end(true); } catch {} }
    if (gen !== generation) { try { client.end(true); } catch {} return false; }
    mqttClient = client;
    client.subscribe(mqttTopic, { qos: 0 });
    client.on('message', (topic, payload) => {
      if (topic !== mqttTopic) return;
      try { receive(JSON.parse(payload.toString()), ''); } catch { /* 壊れた値は捨てる */ }
    });
    client.on('error', (err) => { lastError = 'mqtt-' + (err?.message || 'error').slice(0, 40); emit(); });
    client.on('offline', () => { lastError = 'mqtt-offline'; emit(); });
    return true;
  }
  return {
    tracker,
    get connected() { return state === 'on'; },
    statusText,
    async start({ name = '', passphrase = '' } = {}) {
      if (state === 'on' || starting) return true;
      starting = true; state = 'starting'; lastError = ''; startedAt = performance.now();
      roomLabel = passphrase ? '合言葉部屋' : 'みんなの部屋';
      const gen = ++generation;
      emit();
      const roomId = roomIdFor(passphrase);
      const results = await Promise.allSettled([startTrystero(roomId, gen), startMqtt(roomId, gen)]);
      starting = false;
      if (gen !== generation) return false;
      const ok = results.some((r) => r.status === 'fulfilled' && r.value);
      if (!ok) {
        state = 'failed';
        lastError = results.map((r) => r.status === 'rejected' ? (r.reason?.message || 'error') : '').filter(Boolean).join('/').slice(0, 60);
        emit();
        return false;
      }
      state = 'on';
      emit();
      return true;
    },
    async stop() {
      generation++;
      const r = room, m = mqttClient;
      room = null; sendAction = null; mqttClient = null; starting = false;
      state = 'off'; joinedUsers.clear(); tracker.peers.clear();
      try { m?.end(true); } catch { /* 既に切れている */ }
      try { await r?.leave(); } catch { /* 既に切れている */ }
      emit();
    },
    send(st) {
      if (state !== 'on') return;
      const payload = { ...st, _sid: sessionId };
      if (sendAction) sendAction(payload);
      if (mqttClient?.connected) {
        try { mqttClient.publish(mqttTopic, JSON.stringify(payload), { qos: 0 }); } catch { /* 切断中は捨てる */ }
      }
    },
  };
}
