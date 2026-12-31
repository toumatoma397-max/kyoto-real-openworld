// セーブ/ロード (Phase 1)。IndexedDB中心、使えない環境は
// localStorage、それも無ければメモリ (保存は効かないが起動はする)。
// 保存時は直前のデータをバックアップへ退避し、読込で壊れていたら
// 元データを破損退避キーへ移して初期データで起動する。
import { GAME_CONFIG } from '../config/game-config.js?v=phase7';
import { createInitialPlayerData } from './player-data.js?v=phase7';
import { parsePlayerData } from './data-migration.js?v=phase7';

const KEYS = {
  main: 'main', backup: 'backup', corrupt: 'corrupt',
};

// ---- バックエンド (get/set は Promise<string|null>/Promise<void>) ----
function indexedDbBackend() {
  const open = () => new Promise((resolve, reject) => {
    const req = indexedDB.open(GAME_CONFIG.saveDbName, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(GAME_CONFIG.saveStoreName);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const keyOf = (k) => (k === KEYS.main ? GAME_CONFIG.saveKey
    : k === KEYS.backup ? GAME_CONFIG.saveBackupKey : GAME_CONFIG.saveCorruptKey);
  const tx = async (mode, fn) => {
    const db = await open();
    try {
      return await new Promise((resolve, reject) => {
        const req = fn(db.transaction(GAME_CONFIG.saveStoreName, mode)
          .objectStore(GAME_CONFIG.saveStoreName));
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => reject(req.error);
      });
    } finally { db.close(); }
  };
  return {
    name: 'indexeddb',
    get: (k) => tx('readonly', (s) => s.get(keyOf(k))),
    set: (k, v) => tx('readwrite', (s) => s.put(v, keyOf(k))),
  };
}
function localStorageBackend() {
  const keyOf = (k) => (k === KEYS.main ? GAME_CONFIG.localStorageKey
    : k === KEYS.backup ? GAME_CONFIG.localStorageBackupKey
      : GAME_CONFIG.localStorageCorruptKey);
  return {
    name: 'localstorage',
    get: async (k) => localStorage.getItem(keyOf(k)),
    set: async (k, v) => { localStorage.setItem(keyOf(k), v); },
  };
}
export function memoryBackend() {
  const map = new Map();
  return {
    name: 'memory',
    get: async (k) => map.get(k) ?? null,
    set: async (k, v) => { map.set(k, v); },
    _map: map, // テスト用
  };
}
export function defaultBackend() {
  try { if (typeof indexedDB !== 'undefined') return indexedDbBackend(); } catch { /* 次へ */ }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.getItem(GAME_CONFIG.localStorageKey); // 使えるか確認
      return localStorageBackend();
    }
  } catch { /* 次へ */ }
  return memoryBackend();
}

export function createSaveManager(backend = defaultBackend()) {
  // 読込。初回は初期データを作成して保存する。
  // 戻り値 { player, created, recovered }。recovered は破損/バックアップ復旧時。
  async function load() {
    let raw = null;
    try { raw = await backend.get(KEYS.main); } catch { raw = null; }
    if (raw == null) {
      const player = createInitialPlayerData();
      await save(player).catch(() => {});
      return { player, created: true, recovered: false };
    }
    const player = parsePlayerData(raw);
    if (player) return { player, created: false, recovered: false };
    // 破損: 元データを退避し、バックアップが読めればそれで復旧する
    try { await backend.set(KEYS.corrupt, raw); } catch { /* 退避失敗でも起動優先 */ }
    let backup = null;
    try { backup = parsePlayerData(await backend.get(KEYS.backup)); } catch { backup = null; }
    const restored = backup || createInitialPlayerData();
    await save(restored).catch(() => {});
    return { player: restored, created: false, recovered: true };
  }

  // 保存。直前の保存内容をバックアップへ退避してから上書きする。
  async function save(player) {
    player.save.updatedAt = Date.now();
    player.save.saveCount = (player.save.saveCount || 0) + 1;
    const text = JSON.stringify(player);
    try {
      const prev = await backend.get(KEYS.main);
      if (prev != null && prev !== text) await backend.set(KEYS.backup, prev);
    } catch { /* バックアップ失敗でも本保存は試みる */ }
    await backend.set(KEYS.main, text);
    return true;
  }

  return { load, save, backendName: backend.name };
}
