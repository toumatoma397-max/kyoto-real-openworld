// カスタマイズUI (Phase 4)。カタログ/マイガレージから開く下部シート。
// 所有車両だけが対象 (未所有はカタログ側でボタンを出さない)。
// 選択肢タップでプレビュー (カタログ表示中) へ仮反映し、
// 「確定」で支払いと保存を行う。価格はゲーム内推定価格。
import {
  fieldsForKind, planCustomChange, planCustomReset, customSummary,
  normalizeCustom,
} from './custom-catalog.js?v=phase4';

const yen = (n) => `¥${Math.round(n).toLocaleString('ja-JP')}`;

export function createCustomUI({ getState, onApply, onReset, onPreview }) {
  const el = document.createElement('div');
  el.id = 'customPanel';
  el.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:33;display:none;'
    + 'flex-direction:column;max-height:68dvh;background:rgba(8,12,20,.96);'
    + 'color:#fff;font-family:sans-serif;border-radius:18px 18px 0 0;'
    + 'box-shadow:0 -6px 24px #000a;user-select:none;-webkit-user-select:none';
  const btnCss = 'border:0;border-radius:999px;background:#fff2;color:#fff;'
    + 'padding:8px 14px;font-size:14px;font-weight:700;min-height:40px';
  el.innerHTML = `
    <div style="display:flex;gap:8px;align-items:center;
      padding:12px 14px 4px">
      <div data-role="title" style="font-size:18px;font-weight:800"></div>
      <div data-role="wallet" style="font-size:13px;color:#fffc"></div>
      <div style="flex:1"></div>
      <button data-act="close" style="${btnCss}">閉じる</button>
    </div>
    <div data-role="summary" style="padding:0 14px 6px;font-size:12px;color:#9db8d8"></div>
    <div data-role="list" style="flex:1;overflow-y:auto;padding:4px 14px;min-height:0"></div>
    <div data-role="confirm" style="display:none;gap:8px;align-items:center;
      padding:8px 14px;background:rgba(200,16,46,.18)"></div>
    <div style="display:flex;gap:8px;align-items:center;
      padding:8px 14px calc(env(safe-area-inset-bottom) + 10px)">
      <button data-act="reset" style="${btnCss}"></button>
      <div data-role="msg" style="flex:1;font-size:13px;font-weight:700;color:#ffd75e"></div>
    </div>`;
  document.body.appendChild(el);
  const q = (s) => el.querySelector(s);
  const listEl = q('[data-role="list"]');
  const confirmEl = q('[data-role="confirm"]');
  const msgEl = q('[data-role="msg"]');
  let openState = false;
  let target = null; // {uid, modelId, kind, label}
  let pending = null; // {fieldId, value, cost, label}
  let confirmReset = false;
  let message = '';

  const REASONS = {
    'insufficient-funds': '残高不足でカスタムできません',
    'not-owned': '所有していない車両です',
    'invalid-value': 'その選択はできません',
    'not-for-kind': 'この車両には付けられません',
    'no-change': '変更がありません',
    'duplicate': '処理済みです',
  };

  function refresh() {
    if (!target) return;
    const state = getState(target.uid);
    q('[data-role="title"]').textContent = `カスタム: ${target.label}`;
    q('[data-role="wallet"]').textContent = state
      ? `所持金 ${yen(state.money)}` : '';
    q('[data-role="summary"]').textContent = state
      ? `現在: ${customSummary(state.custom)}（価格は推定・内装色は対象外）` : '';
    msgEl.textContent = message;
    const resetPlan = state ? planCustomReset(state.custom, target.kind) : null;
    const resetBtn = q('[data-act="reset"]');
    resetBtn.textContent = !resetPlan || resetPlan.cost === 0
      ? '純正です'
      : confirmReset ? `本当に純正へ戻す？ ${yen(resetPlan.cost)}`
        : `純正へ戻す ${yen(resetPlan.cost)}`;
    resetBtn.style.opacity = resetPlan && resetPlan.cost > 0 ? '1' : '0.45';
    // 確定バー
    if (pending) {
      confirmEl.style.display = 'flex';
      confirmEl.innerHTML = '';
      const text = document.createElement('div');
      text.style.cssText = 'flex:1;font-size:14px;font-weight:700';
      text.textContent = `${pending.label} ${yen(pending.cost)}（推定）`;
      const ok = document.createElement('button');
      ok.style.cssText = btnCss + ';background:#c8102e;padding:10px 22px';
      ok.textContent = '確定する';
      ok.addEventListener('click', applyPending);
      const cancel = document.createElement('button');
      cancel.style.cssText = btnCss;
      cancel.textContent = 'やめる';
      cancel.addEventListener('click', () => {
        pending = null; message = '';
        onPreview?.(null, target);
        refresh();
      });
      confirmEl.append(text, ok, cancel);
    } else {
      confirmEl.style.display = 'none';
      confirmEl.innerHTML = '';
    }
    listEl.innerHTML = '';
    if (!state) return;
    const cur = normalizeCustom(state.custom);
    for (const field of fieldsForKind(target.kind)) {
      const row = document.createElement('div');
      row.style.cssText = 'margin:0 0 10px';
      const head = document.createElement('div');
      head.style.cssText = 'font-size:14px;font-weight:800;margin:0 0 5px';
      head.textContent = field.label;
      row.appendChild(head);
      const chips = document.createElement('div');
      chips.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap';
      for (const opt of field.values) {
        const isCur = cur[field.id] === opt.value;
        const isPending = pending?.fieldId === field.id
          && pending?.value === opt.value;
        const b = document.createElement('button');
        b.style.cssText = btnCss + ';font-size:13px;padding:7px 12px;min-height:38px;'
          + (isCur ? 'background:#c8102e' : isPending ? 'background:#2e7dc8' : '');
        const price = target.kind === 'bike' && opt.bikePrice !== undefined
          ? opt.bikePrice : opt.price;
        b.textContent = (opt.rgb ? '● ' : '') + opt.label
          + (isCur ? '（現在）' : ` ${yen(price)}`);
        if (opt.rgb)
          b.style.boxShadow = `inset 0 0 0 2px rgb(${opt.rgb.map(
            (v) => Math.round(Math.min(1, v) * 255)).join(',')})`;
        b.addEventListener('click', () => {
          if (isCur) return;
          const plan = planCustomChange(cur, { [field.id]: opt.value }, target.kind);
          if (!plan.ok) { message = REASONS[plan.reason] || '変更できません'; refresh(); return; }
          pending = { fieldId: field.id, value: opt.value,
            cost: plan.cost, label: `${field.label}: ${opt.label}` };
          confirmReset = false;
          message = state.money < plan.cost ? '残高不足です' : 'プレビュー中（確定で支払い）';
          onPreview?.(plan.custom, target);
          refresh();
        });
        chips.appendChild(b);
      }
      row.appendChild(chips);
      listEl.appendChild(row);
    }
  }

  function applyPending() {
    if (!pending || !target) return;
    const r = onApply(target.uid, { [pending.fieldId]: pending.value });
    if (r?.ok) {
      message = `カスタムしました（${yen(r.cost)}）`;
      pending = null;
      onPreview?.(null, target);
    } else {
      message = REASONS[r?.reason] || '処理できませんでした';
    }
    refresh();
  }

  el.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') close();
    else if (act === 'reset') {
      const state = getState(target.uid);
      const plan = state ? planCustomReset(state.custom, target.kind) : null;
      if (!plan || plan.cost === 0) return;
      if (!confirmReset) {
        confirmReset = true;
        message = 'もう一度タップで純正復元を確定します（有料）';
        refresh();
        return;
      }
      confirmReset = false;
      const r = onReset(target.uid);
      message = r?.ok ? `純正へ戻しました（${yen(r.cost)}）`
        : (REASONS[r?.reason] || '処理できませんでした');
      pending = null;
      onPreview?.(null, target);
      refresh();
    }
  });
  // シート上のタッチをゲーム操作へ渡さない
  for (const ev of ['touchstart', 'touchmove', 'wheel'])
    el.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });

  function open(next) {
    target = next;
    pending = null; confirmReset = false; message = '';
    openState = true;
    el.style.display = 'flex';
    refresh();
  }
  function close() {
    openState = false;
    el.style.display = 'none';
    if (pending) onPreview?.(null, target);
    pending = null;
  }
  return { open, close, refresh, get isOpen() { return openState; } };
}
