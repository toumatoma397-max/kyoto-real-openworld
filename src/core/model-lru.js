// 車両モデル LRU 破棄 (vehicles43 で導入、Phase 8 で純粋ロジック化)。
// 43台を順に乗り換え/近づくと生成済みモデルが無制限にGPUメモリへ
// 残るため、保持上限を超えた古いモデルから破棄する。
// 現在乗車中・表示中のキーは protectedKeys で必ず守る。
// 破棄待ちは最大3件で、読み込み中モデルが後から部品を足す場合に
// 備えて遅延破棄する (実体の破棄は呼び出し側の dispose 関数)。
export const MODEL_LRU_CAPS = { car: 4, kmbBike: 2, garage: 6 };
export const PENDING_DISPOSE_CAP = 3;
export const DISPOSE_DELAY_MS = 6000;

// Map の挿入順=古い順として扱う。使うたびに末尾へ回す。
export function lruTouch(map, key) {
  const v = map.get(key);
  if (v !== undefined) { map.delete(key); map.set(key, v); }
  return v;
}

// 上限を超えた分を古い順に取り除き、取り除いた値を返す。
// protectedKeys は上限超過でも残す (その分だけ上限を超え得る)。
export function lruEvict(map, cap, protectedKeys = new Set()) {
  const evicted = [];
  for (const key of [...map.keys()]) {
    if (map.size <= cap) break;
    if (protectedKeys.has(key)) continue;
    evicted.push(map.get(key));
    map.delete(key);
  }
  return evicted;
}

// 遅延破棄キュー。待ちが上限を超えたら古いものから即破棄する。
export function createDisposeQueue({ dispose, delayMs = DISPOSE_DELAY_MS,
  cap = PENDING_DISPOSE_CAP, schedule = (fn, ms) => setTimeout(fn, ms) }) {
  const pending = [];
  return {
    queue(entity) {
      if (!entity) return;
      entity.enabled = false;
      pending.push(entity);
      schedule(() => {
        const i = pending.indexOf(entity);
        if (i < 0) return; // 上限超過で即破棄済み (二重破棄しない)
        pending.splice(i, 1);
        dispose(entity);
      }, delayMs);
      while (pending.length > cap) dispose(pending.shift());
    },
    get pendingCount() { return pending.length; },
  };
}

// 汎用キャッシュ上限 (全体マップ/ミニマップの区画キャッシュ用)。
// 古い順に落として上限以下にする。落とした件数を返す。
export function capCache(map, cap) {
  let dropped = 0;
  for (const key of [...map.keys()]) {
    if (map.size <= cap) break;
    map.delete(key);
    dropped++;
  }
  return dropped;
}
