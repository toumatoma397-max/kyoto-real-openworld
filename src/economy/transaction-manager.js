// 取引履歴と二重決済防止 (Phase 1)。
// 取引ID (transactionId) が同じ取引は1回だけ適用する冪等性を持つ。
// 履歴はプレイヤーデータ内に保持し、セーブ/ロードをまたいでも効く。
import { GAME_CONFIG } from '../config/game-config.js?v=phase3';

let seq = 0;
export function newTransactionId(now = Date.now()) {
  seq = (seq + 1) % 100000;
  return `tx-${now.toString(36)}-${seq.toString(36)}`;
}

export const hasTransaction = (player, transactionId) =>
  !!transactionId && player.transactions.some((t) => t.id === transactionId);

// 履歴へ記録する。上限を超えた古い取引は落とす
// (落とした取引IDの再送は防げなくなるが、直近の二重決済防止には十分)。
export function recordTransaction(player, tx) {
  player.transactions.push(tx);
  const limit = GAME_CONFIG.transactionHistoryLimit;
  if (player.transactions.length > limit)
    player.transactions.splice(0, player.transactions.length - limit);
  return tx;
}
