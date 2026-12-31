// ゲーム状態の窓口 (Phase 1)。プレイヤーデータ・経済・所有・統計・
// セーブを束ね、main.js / catalog.js はここ経由で触る。
// 物理・操作・カメラには関与しない。
import { GAME_CONFIG } from '../config/game-config.js?v=phase7';
import { createSaveManager } from './save-manager.js?v=phase7';
import { recordDriving } from './player-data.js?v=phase7';
import { earnMoney, spendMoney } from '../economy/money-manager.js?v=phase3';
import { addOwnedVehicle, removeOwnedVehicle, findOwnedByModel,
  isModelOwned, ownedCount } from '../vehicles/vehicle-ownership.js?v=phase3';
import { priceOf, sellPriceOf } from '../economy/vehicle-prices.js?v=phase3';
import { planCustomChange, planCustomReset, normalizeCustom }
  from '../custom/custom-catalog.js?v=phase4';
import { discoverSpot, toggleSpotFavorite, spotsInRange,
  discoveredCount, explorationRate, regionProgress, spotListView,
  spotMarkers, HINT_MODES } from '../explore/exploration.js?v=phase6';
import { SPOTS } from '../explore/spots.js?v=phase6';
import { claimExplorationRewards, TOURS, tourProgress }
  from '../economy/rewards.js?v=phase7';
import { challengeById, startRun, updateRun, finishChallenge,
  challengeView } from '../economy/challenges.js?v=phase7';

export const formatMoney = (yen) => `¥${Math.round(yen).toLocaleString('ja-JP')}`;

export async function createGameState(opts = {}) {
  const saveManager = opts.saveManager || createSaveManager(opts.backend);
  const { player, created, recovered } = await saveManager.load();
  let dirty = false;
  let saving = null;

  async function saveNow() {
    if (saving) return saving;
    dirty = false;
    saving = saveManager.save(player).catch(() => { dirty = true; })
      .finally(() => { saving = null; });
    return saving;
  }
  // 自動保存 (ブラウザのみ)。手動保存は saveNow()。
  let timer = null;
  if (typeof setInterval !== 'undefined' && opts.autosave !== false) {
    timer = setInterval(() => { if (dirty) saveNow(); },
      GAME_CONFIG.autosaveIntervalSec * 1000);
    timer?.unref?.(); // Nodeテストでプロセスを止めない
  }

  return {
    player,
    created, // 初回起動で初期データを作ったか
    recovered, // 破損から復旧したか
    backendName: saveManager.backendName,
    get money() { return player.money; },
    get ownedCount() { return ownedCount(player); },
    isOwned: (modelId) => isModelOwned(player, modelId),
    // Phase 2ガレージ: 所有車両レコード一覧 (未所有は含まれない)
    ownedVehicles: () => player.vehicles.filter((v) => v.owned),
    // お気に入り切替 (セーブ連携)。戻り値: 切替後の状態 / null
    toggleFavorite(uid) {
      const v = player.vehicles.find((x) => x.uid === uid && x.owned);
      if (!v) return null;
      v.favorite = v.favorite !== true;
      dirty = true;
      return v.favorite;
    },
    // 現在車両を所有レコード単位で合わせる (ガレージ乗り換え用)
    setCurrentVehicle(uid) {
      const v = player.vehicles.find((x) => x.uid === uid && x.owned);
      if (!v) return false;
      player.currentVehicleUid = v.uid;
      dirty = true;
      return true;
    },
    // 現在車両 (所有レコード)。未所有車両へ切り替えても所有は増えない。
    get currentVehicle() {
      return player.vehicles.find((v) => v.uid === player.currentVehicleUid) || null;
    },
    // 所有車両の車種へ切り替えた時に現在車両を合わせる (所有時のみ)。
    noteCurrentModel(modelId) {
      const v = player.vehicles.find((x) => x.modelId === modelId && x.owned);
      if (v && v.uid !== player.currentVehicleUid) {
        player.currentVehicleUid = v.uid;
        dirty = true;
      }
    },
    earn(amount, o) {
      const r = earnMoney(player, amount, o);
      if (r.ok) dirty = true;
      return r;
    },
    spend(amount, o) {
      const r = spendMoney(player, amount, o);
      if (r.ok) dirty = true;
      return r;
    },
    // 車両購入の土台 (Phase 2販売店が使う)。支払いと所有登録を一体で行い、
    // どちらか失敗したら巻き戻す。取引IDで二重購入を防ぐ。
    buyVehicle(modelId, price, o = {}) {
      if (isModelOwned(player, modelId)) return { ok: false, reason: 'already-owned' };
      const paid = spendMoney(player, price, { ...o, reason: o.reason || `buy:${modelId}` });
      if (!paid.ok) return paid;
      const added = addOwnedVehicle(player, modelId, o);
      if (!added.ok) { // 返金して巻き戻す
        earnMoney(player, price, { reason: `refund:${modelId}` });
        return added;
      }
      dirty = true;
      return { ok: true, vehicle: added.vehicle, balance: player.money };
    },
    // Phase 3販売店: 価格表の価格で購入する (buyVehicle経由。
    // 残高不足・所有済み・ガレージ満杯は失敗し、支払いは返金される)。
    buyPricedVehicle(modelId, o = {}) {
      return this.buyVehicle(modelId, priceOf(modelId), o);
    },
    priceOf,
    sellPriceOf,
    // Phase 3売却: 購入価格の60%目安。最後の1台は売却不可。
    // 現在車両の売却は残りの所有車両へ現在車両を移して安全に処理する。
    sellVehicle(modelId, o = {}) {
      const owned = findOwnedByModel(player, modelId);
      if (!owned) return { ok: false, reason: 'not-owned' };
      if (ownedCount(player) <= 1)
        return { ok: false, reason: 'last-vehicle' };
      const price = sellPriceOf(modelId);
      const removed = removeOwnedVehicle(player, owned.uid);
      if (!removed.ok) return removed;
      const paid = earnMoney(player, price,
        { ...o, reason: o.reason || `sell:${modelId}` });
      if (!paid.ok) { // 入金失敗時は所有を戻す
        player.vehicles.push(owned);
        player.garages[0]?.vehicleUids.push(owned.uid);
        return paid;
      }
      dirty = true;
      return { ok: true, vehicle: owned, price, balance: player.money };
    },
    // Phase 4カスタマイズ: 所有車両個体ごとに保存。費用は所持金から
    // 支払い、残高不足は拒否 (カスタムも残高も変えない)。
    // 取引履歴へ記録する。未所有・不正値は拒否。
    customOf(uid) {
      const v = player.vehicles.find((x) => x.uid === uid && x.owned);
      return v ? normalizeCustom(v.custom) : null;
    },
    customOfModel(modelId) {
      const v = findOwnedByModel(player, modelId);
      return v ? normalizeCustom(v.custom) : null;
    },
    applyCustom(uid, patch, o = {}) {
      const v = player.vehicles.find((x) => x.uid === uid && x.owned);
      if (!v) return { ok: false, reason: 'not-owned' };
      const kind = v.category === 'MOTORCYCLE' ? 'bike' : 'car';
      const plan = planCustomChange(v.custom, patch, kind);
      if (!plan.ok) return plan;
      if (plan.cost === 0) return { ok: false, reason: 'no-change' };
      const paid = spendMoney(player, plan.cost,
        { ...o, reason: o.reason || `custom:${v.modelId}` });
      if (!paid.ok) return paid;
      v.custom = plan.custom;
      // ボディ色は所有レコードの color 欄にも写す (Phase 1の塗装欄)
      v.color = plan.custom.bodyColor;
      dirty = true;
      return { ok: true, vehicle: v, custom: plan.custom,
        cost: plan.cost, balance: player.money };
    },
    // 純正復元 (有料。既に純正なら費用なしで変更なし)
    resetCustom(uid, o = {}) {
      const v = player.vehicles.find((x) => x.uid === uid && x.owned);
      if (!v) return { ok: false, reason: 'not-owned' };
      const kind = v.category === 'MOTORCYCLE' ? 'bike' : 'car';
      const plan = planCustomReset(v.custom, kind);
      if (plan.cost === 0) return { ok: false, reason: 'no-change' };
      const paid = spendMoney(player, plan.cost,
        { ...o, reason: o.reason || `custom-reset:${v.modelId}` });
      if (!paid.ok) return paid;
      v.custom = plan.custom;
      v.color = null;
      dirty = true;
      return { ok: true, vehicle: v, custom: plan.custom,
        cost: plan.cost, balance: player.money };
    },
    // Phase 6 京都探索 + Phase 7 報酬: 現在位置の発見判定。
    // 新たに発見したスポットと、支払った報酬 (発見+巡り) を返す。
    checkDiscovery(x, z, now = Date.now()) {
      const found = [];
      for (const { spot } of spotsInRange(player.exploration, x, z)) {
        const s = discoverSpot(player.exploration, spot.id, now);
        if (s) found.push(s);
      }
      const rewards = claimExplorationRewards(player, now);
      if (found.length || rewards.total > 0) dirty = true;
      return { found, rewards };
    },
    // Phase 7: 未受取報酬の受取 (Phase 6発見分の遡及・巡り制覇分)。
    // 起動時に main が1回呼ぶ。
    claimRewards(now = Date.now()) {
      const rewards = claimExplorationRewards(player, now);
      if (rewards.total > 0) dirty = true;
      return rewards;
    },
    explorationView(x = 0, z = 0) {
      const ex = player.exploration;
      return {
        found: discoveredCount(ex), total: SPOTS.length,
        rate: explorationRate(ex), hintMode: ex.hintMode,
        regions: Object.fromEntries(['kameoka', 'kyoto', 'nantan', 'kyotanba']
          .map((r) => [r, regionProgress(ex, r)])),
        spots: spotListView(ex, x, z),
        wallet: formatMoney(player.money),
      };
    },
    spotMarkers: () => spotMarkers(player.exploration),
    toggleSpotFavorite(id) {
      const r = toggleSpotFavorite(player.exploration, id);
      if (r !== null) dirty = true;
      return r;
    },
    setHintMode(mode) {
      if (!HINT_MODES.includes(mode)) return false;
      player.exploration.hintMode = mode;
      dirty = true;
      return true;
    },
    // Phase 7 チャレンジ: 開始・計測更新・ゴール確定。
    // ラン状態はセーブしない (中断したら最初から)。
    _challengeRun: null,
    startChallenge(id, x, z, nowMs = Date.now()) {
      const challenge = challengeById(id);
      if (!challenge) return { ok: false, reason: 'unknown-challenge' };
      const r = startRun(challenge, x, z, nowMs);
      if (r.ok) this._challengeRun = r.run;
      return r;
    },
    cancelChallenge() {
      const had = !!this._challengeRun;
      this._challengeRun = null;
      return had;
    },
    get activeChallengeRun() { return this._challengeRun; },
    updateChallenge(x, z, nowMs = Date.now()) {
      if (!this._challengeRun) return null;
      const r = updateRun(this._challengeRun, x, z, nowMs);
      if (r.state === 'finished') {
        this._challengeRun = null;
        const result = finishChallenge(player, r.challenge, r.timeSec, nowMs);
        if (result.ok) dirty = true;
        return { ...r, result };
      }
      if (r.state === 'cancelled') this._challengeRun = null;
      return r;
    },
    economyView(x = 0, z = 0, nowMs = Date.now()) {
      const run = this._challengeRun;
      const active = run ? challengeById(run.challengeId) : null;
      return {
        money: player.money,
        driveRewardPerKm: GAME_CONFIG.driveRewardPerKm,
        driveRewardKm: player.driveRewardKm || 0,
        totalDistanceM: player.stats.totalDistanceM,
        tours: TOURS.map((t) => ({ id: t.id, name: t.name,
          reward: t.reward, ...tourProgress(player, t) })),
        challenges: challengeView(player, x, z),
        activeChallenge: active ? {
          id: active.id, name: active.name,
          elapsedSec: (nowMs - run.startedAtMs) / 1000,
          goalDist: Math.hypot(active.to.x - x, active.to.z - z),
        } : null,
        transactions: [...player.transactions].reverse().slice(0, 50),
      };
    },
    recordDriving(sample) {
      recordDriving(player, sample);
      dirty = true;
      // Phase 3収入手段 (簡易版): 走行1kmごとに報酬。受取済みkmを
      // セーブに持ち、取引IDもkm範囲で決定的にして二重取得を防ぐ。
      const km = Math.floor(player.stats.totalDistanceM / 1000);
      const claimed = player.driveRewardKm || 0;
      if (km > claimed) {
        const amount = (km - claimed) * GAME_CONFIG.driveRewardPerKm;
        const r = earnMoney(player, amount, {
          reason: `drive-reward:${claimed + 1}-${km}km`,
          transactionId: `drive-reward:${claimed + 1}-${km}`,
        });
        if (r.ok || r.reason === 'duplicate') player.driveRewardKm = km;
      }
    },
    saveNow,
    get dirty() { return dirty; },
    dispose() { if (timer) clearInterval(timer); },
  };
}
