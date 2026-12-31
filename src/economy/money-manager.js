// 経済システム (Phase 1)。所持金の加算・減算をここだけに集約する。
// 不正金額 (負・0・NaN・非有限・非数値) は拒否し、残高不足の減算も
// 拒否する。取引ID指定時は二重決済を防ぐ (transaction-manager.js)。
// 現実課金はなし。稼ぎ方 (探索・活動) と使い道 (購入・修理) は
// Phase 2以降で接続する。
import { hasTransaction, newTransactionId, recordTransaction }
  from './transaction-manager.js?v=phase2';

// 金額として妥当か (正の有限数。円単位で整数化する)。
export function isValidAmount(amount) {
  return typeof amount === 'number' && Number.isFinite(amount) && amount > 0;
}
const normalize = (amount) => Math.round(amount);

function apply(player, delta, opts = {}) {
  const amount = Math.abs(delta);
  if (!isValidAmount(amount)) return { ok: false, reason: 'invalid-amount' };
  const id = opts.transactionId || newTransactionId(opts.now);
  if (hasTransaction(player, id))
    return { ok: false, reason: 'duplicate', balance: player.money };
  const value = normalize(amount);
  if (value <= 0) return { ok: false, reason: 'invalid-amount' };
  if (delta < 0 && player.money < value)
    return { ok: false, reason: 'insufficient-funds', balance: player.money };
  player.money += delta < 0 ? -value : value;
  const tx = recordTransaction(player, {
    id,
    type: delta < 0 ? 'spend' : 'earn',
    amount: value,
    balanceAfter: player.money,
    reason: opts.reason || '',
    at: opts.now ?? Date.now(),
  });
  return { ok: true, balance: player.money, transaction: tx };
}

// 取得・加算 (探索報酬など)。
export const earnMoney = (player, amount, opts) =>
  isValidAmount(amount) ? apply(player, amount, opts)
    : { ok: false, reason: 'invalid-amount' };
// 減算 (購入・修理など)。残高不足は拒否して残高を変えない。
export const spendMoney = (player, amount, opts) =>
  isValidAmount(amount) ? apply(player, -amount, opts)
    : { ok: false, reason: 'invalid-amount' };
export const canAfford = (player, amount) =>
  isValidAmount(amount) && player.money >= normalize(amount);
