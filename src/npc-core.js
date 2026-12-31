// NPCシステム純粋ロジック (npc1)。
// 仕様: 人数medium(近距離20〜40人目標)・見た目real・交流full。
// 6分類・生活AI(時間帯)・会話/仕事/買い物/雇用の生成をここに置き、
// 描画・配置は npc.js が担う。テスト可能にするため副作用なし。

export const NPC_CATEGORIES = [
  { id: 'citizen', label: '一般市民' },
  { id: 'staff', label: '店舗スタッフ' },
  { id: 'worker', label: '仕事関係者' },
  { id: 'company', label: '会社関係者' },
  { id: 'tourist', label: '観光客' },
  { id: 'special', label: '特殊NPC' },
];
export const categoryLabel = (id) =>
  NPC_CATEGORIES.find((c) => c.id === id)?.label || '一般市民';

// 施設カテゴリ → NPC分類・役割。実在施設データ(facility.js)のcatに合わせる。
const FACILITY_ROLES = {
  convenience_store: ['staff', 'コンビニ店員'],
  supermarket: ['staff', 'スーパーの店員'],
  drugstore: ['staff', 'ドラッグストア店員'],
  restaurant_chain: ['staff', '飲食店スタッフ'],
  retail_store: ['staff', '小売店スタッフ'],
  shopping_center: ['staff', 'ショッピングセンター案内'],
  electronics_store: ['staff', '家電量販店スタッフ'],
  station: ['worker', '駅員'],
  hospital: ['worker', '病院スタッフ'],
  clinic: ['worker', 'クリニック受付'],
  bank: ['company', '銀行員'],
  post_office: ['worker', '郵便局員'],
  hotel: ['staff', 'ホテルスタッフ'],
  office: ['company', '会社員'],
  factory: ['worker', '工場勤務'],
  warehouse: ['worker', '倉庫作業員'],
  parking: ['worker', '駐車場管理人'],
  elementary_school: ['citizen', '保護者'],
  junior_high_school: ['citizen', '保護者'],
  high_school: ['citizen', '高校生'],
  university: ['citizen', '大学生'],
  nursery: ['citizen', '保育士'],
  kindergarten: ['citizen', '幼稚園教諭'],
  certified_childcare: ['citizen', '保育士'],
  public_facility: ['company', '公共施設職員'],
  school_unknown: ['citizen', '学校関係者'],
};
export function roleForFacility(cat) {
  const r = FACILITY_ROLES[cat];
  return r ? { category: r[0], role: r[1] } : { category: 'citizen', role: '近所の人' };
}

// 時間帯 → 活動量と主な居場所。hour 0-23。
export function activityForHour(hour) {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 5 && h < 7) return { density: 0.35, label: '早朝', focus: ['station', 'convenience_store'] };
  if (h >= 7 && h < 9) return { density: 1.0, label: '朝の通勤・通学', focus: ['station', 'school', 'office'] };
  if (h >= 9 && h < 12) return { density: 0.8, label: '午前', focus: ['supermarket', 'hospital', 'bank', 'office'] };
  if (h >= 12 && h < 14) return { density: 0.9, label: '昼', focus: ['restaurant_chain', 'convenience_store', 'station'] };
  if (h >= 14 && h < 17) return { density: 0.85, label: '午後', focus: ['shopping_center', 'tourist', 'school'] };
  if (h >= 17 && h < 20) return { density: 1.0, label: '夕方の帰宅', focus: ['station', 'supermarket', 'restaurant_chain'] };
  if (h >= 20 && h < 23) return { density: 0.55, label: '夜', focus: ['convenience_store', 'restaurant_chain', 'station'] };
  return { density: 0.18, label: '深夜', focus: ['convenience_store'] };
}

// 目標人数 (medium: 20〜40)。画質と時間帯で調整。
export function targetCount(hour, quality = 'lite') {
  const base = quality === 'high' ? 36 : quality === 'mid' ? 30 : 24;
  return Math.max(4, Math.round(base * activityForHour(hour).density));
}

// 距離別LOD: near=詳細アニメ / mid=間引き / far=非表示・休止
export function lodForDistance(d) {
  if (d <= 35) return 'near';
  if (d <= 75) return 'mid';
  return 'far';
}

// 決定論的RNG (同じ場所では同じ顔ぶれになる)
export function rngFrom(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
export const seedFor = (x, z, salt = 0) =>
  (Math.round(x * 10) * 73856093) ^ (Math.round(z * 10) * 19349663) ^ (salt * 83492791);

const FAMILY = ['佐藤', '鈴木', '高橋', '田中', '伊藤', '渡辺', '山本', '中村', '小林', '加藤',
  '吉田', '山田', '佐々木', '山口', '松本', '井上', '木村', '林', '清水', '森'];
const GIVEN = ['健', '翔', '大輔', '拓也', '直樹', '和也', '美咲', '葵', '結衣', '陽菜',
  'さくら', '凛', '蓮', '悠真', '颯太', '真央', '千尋', '恵', '隆', '京子'];
export function nameFor(seed) {
  const r = rngFrom(seed);
  return FAMILY[Math.floor(r() * FAMILY.length)] + ' '
    + GIVEN[Math.floor(r() * GIVEN.length)];
}

const LINES = {
  citizen: ['いい天気ですね。散歩にはちょうどいいです。',
    'この辺りは静かで住みやすいんですよ。',
    '駅前の道、朝は人が多いんです。'],
  staff: ['いらっしゃいませ。何かお探しですか？',
    '今日はお客さんが多くて忙しいです。',
    'おすすめは入口近くの棚にありますよ。'],
  worker: ['仕事の合間に少し休憩しています。',
    '今日も安全第一でいきましょう。',
    '人手が足りなくて困っているんです。'],
  company: ['取引先との打ち合わせが終わったところです。',
    'この地域でも事業を広げていきたいですね。',
    '良い人材を探しているんですよ。'],
  tourist: ['京都は見どころが多くて回りきれません。',
    'おすすめの名所はありますか？',
    '写真をたくさん撮りました。'],
  special: ['あなた、なかなか走りますね。',
    'この街の隅々まで知っているつもりです。',
    '面白い仕事を持っていますよ。'],
};
export function dialogueFor(npc, hour) {
  const lines = LINES[npc.category] || LINES.citizen;
  const act = activityForHour(hour);
  const pick = lines[Math.abs(npc.seed) % lines.length];
  return `${pick}（${act.label}）`;
}

// 仕事の生成: 目的地施設への配達/送迎/調査。報酬は距離比例。
export function jobFor(npc, dest) {
  const dist = Math.hypot(dest.x - npc.x, dest.z - npc.z);
  const kinds = {
    staff: '商品の配達', worker: '資材の運搬', company: '書類の配送',
    citizen: 'おつかい', tourist: '名所までの案内', special: '特別な依頼',
  };
  const reward = Math.round((8000 + dist * 55) / 100) * 100;
  return {
    id: `npc-job:${npc.seed}:${Math.round(dest.x)},${Math.round(dest.z)}`,
    title: kinds[npc.category] || '依頼',
    destName: dest.name, destX: dest.x, destZ: dest.z,
    dist: Math.round(dist), reward,
  };
}

// 買い物/相談メニュー (分類で変わる)
export function shopFor(npc) {
  switch (npc.category) {
    case 'staff': return [
      { id: 'buy-drink', label: '飲み物を買う（¥150）', price: 150 },
      { id: 'buy-food', label: '軽食を買う（¥600）', price: 600 },
      { id: 'buy-goods', label: '日用品を買う（¥2,400）', price: 2400 }];
    case 'worker': return [
      { id: 'repair', label: '車両の点検・修理を頼む（¥18,000）', price: 18000 },
      { id: 'consult-car', label: '車両購入の相談をする', price: 0 }];
    case 'company': return [
      { id: 'contract', label: '会社契約を結ぶ（¥300,000）', price: 300000 },
      { id: 'consult-car', label: '車両購入の相談をする', price: 0 }];
    default: return [{ id: 'consult-car', label: '車両購入の相談をする', price: 0 }];
  }
}
export const HIRE_COST = 120000;      // 雇用契約金
export const HIRE_INCOME = 9000;      // 雇用1人あたりの定期収入
export const HIRE_INTERVAL_SEC = 300; // 定期収入の間隔

// 歩行ステップ (純関数): 目標へ向き直りながら進む。heading 0=北(-Z), 左回り+。
export function stepToward(npc, dt) {
  const dx = npc.tx - npc.x, dz = npc.tz - npc.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.6) return { arrived: true, speed: 0 };
  const targetHeading = Math.atan2(-dx, -dz) * 180 / Math.PI;
  let diff = ((targetHeading - npc.heading) % 360 + 540) % 360 - 180;
  const turn = Math.max(-160 * dt, Math.min(160 * dt, diff));
  npc.heading += turn;
  const speed = npc.speed * (Math.abs(diff) > 70 ? 0.25 : 1);
  const rad = npc.heading * Math.PI / 180;
  npc.x += -Math.sin(rad) * speed * dt;
  npc.z += -Math.cos(rad) * speed * dt;
  return { arrived: false, speed };
}
