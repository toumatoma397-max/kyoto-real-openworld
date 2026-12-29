import { riderGeometry, riderPose, RIDER_HIP, RIDER_NECK } from '../src/rider.js';
import { bikeGeometry, riderPose as bikeRiderPose } from '../src/bike.js';
import assert from 'node:assert';

// 分離前基準値（docs/RIDER_BASELINE_CHECKLIST_2026-12-29.md）と一致すること
const geo = riderGeometry();
const expect = { riderLower: [1292, 3], riderUpper: [3176, 3], riderHead: [468, 4] };
let tris = 0, draws = 0;
for (const [name, [t, d]] of Object.entries(expect)) {
  const mats = Object.entries(geo[name]);
  assert.equal(mats.length, d, `${name} draws`);
  assert.equal(mats.reduce((a, [, m]) => a + m.indices.length / 3, 0), t, `${name} tris`);
  tris += t; draws += d;
}
assert.equal(tris, 4936, 'rider tris');
assert.equal(draws, 10, 'rider draws');
assert.deepEqual(RIDER_HIP, [0, 0.88, 0.34]);
assert.deepEqual(RIDER_NECK, [0, 1.31, -0.07]);
// 頭頂1.619m・接続点（グローブ/ブーツ中心付近に頂点があること）
let top = -1e9;
for (const m of Object.values(geo.riderHead))
  for (let i = 1; i < m.positions.length; i += 3) top = Math.max(top, m.positions[i]);
assert(Math.abs(top - 1.619) < 0.01, `head top ${top}`);
// 姿勢代表値（チェックリスト表）
const near = (a, b) => Math.abs(a - b) < 0.05;
const cases = [
  [[0, 0, 30], [0, 0, 0, 0, 0, 9]],
  [[0, 0, 60], [0, 0, -1.4, 0, 0, 8]],
  [[0, 0, 100], [0, 0, -4.2, 0, 0, 6]],
  [[35, 10, 60], [5.6, -0.08, -1.4, -18.2, 22.3, 8]],
  [[-35, -10, 60], [-5.6, 0.08, -1.4, 18.2, -22.3, 8]],
  [[42, 15, 100], [6.72, -0.09, -4.2, -21.8, 29.5, 6]],
];
for (const [input, [ur, usx, up, hr, hy, hp]] of cases) {
  const p = riderPose(...input);
  assert(near(p.upperRoll, ur) && near(p.upperShiftX, usx) && near(p.upperPitch, up)
    && near(p.headRoll, hr) && near(p.headYaw, hy) && near(p.headPitch, hp),
    `pose ${input} ${JSON.stringify(p)}`);
}
// bike.js 経由の互換APIが同じ形状・姿勢を返すこと
const bike = bikeGeometry();
for (const name of Object.keys(expect))
  assert.equal(JSON.stringify(bike[name]), JSON.stringify(geo[name]), `${name} identical via bike`);
assert.deepEqual(bikeRiderPose(35, 10, 60), riderPose(35, 10, 60));
console.log(`rider.test PASS (tris ${tris}, draws ${draws}, headTop ${top.toFixed(3)})`);

// ---- ② 体格・色・保存 ----
import {
  normalizeRiderConfig, loadRiderStore, saveRiderStore, randomRiderConfig,
  DEFAULT_RIDER_CONFIG, RIDER_BODY_RANGES,
} from '../src/rider.js';
// 範囲外・壊れた色・長すぎる名前を直す。欠けた項目は既定値（将来項目追加でも旧保存が読める）
const fixed = normalizeRiderConfig({
  name: '  あいうえおかきくけこさしすせそたちつてと  ',
  body: { height: 99, build: 0.1, shoulder: 'x' },
  colors: { suit: '#FF0000', helmet: 'red' },
});
assert.equal(fixed.body.height, RIDER_BODY_RANGES.height[1]);
assert.equal(fixed.body.build, RIDER_BODY_RANGES.build[0]);
assert.equal(fixed.body.shoulder, 1);
assert.equal(fixed.body.hips, 1);
assert.equal(fixed.colors.suit, '#ff0000');
assert.equal(fixed.colors.helmet, DEFAULT_RIDER_CONFIG.colors.helmet);
assert.equal(fixed.name.length, 16);
assert.deepEqual(normalizeRiderConfig(null), normalizeRiderConfig(DEFAULT_RIDER_CONFIG));
assert.equal(normalizeRiderConfig({ height: 1.05 }).body.height, 1.05); // 旧・平坦形
// 保存: 現在＋プリセット6枠の往復、壊れた保存は既定値
const mem = new Map();
const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
const store = loadRiderStore(storage);
assert.equal(store.presets.length, 6);
store.current = fixed;
store.presets[2] = { body: { height: 0.9 }, colors: { suit: '#123456' } };
saveRiderStore(storage, store);
const loaded = loadRiderStore(storage);
assert.equal(loaded.current.colors.suit, '#ff0000');
assert.equal(loaded.presets[2].body.height, 0.9);
assert.equal(loaded.presets[2].colors.suit, '#123456');
assert.equal(loaded.presets[0], null);
mem.set('kr-rider-v1', '{broken');
assert.deepEqual(loadRiderStore(storage).current, normalizeRiderConfig(DEFAULT_RIDER_CONFIG));
// ランダムは範囲内・色形式が正しい
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let i = 0; i < 50; i++) {
  const c = randomRiderConfig(rnd);
  for (const [k, [lo, hi]] of Object.entries(RIDER_BODY_RANGES))
    assert(c.body[k] >= lo && c.body[k] <= hi, `random ${k}`);
  for (const v of Object.values(c.colors)) assert(/^#[0-9a-f]{6}$/.test(v));
}
// 極端な体格でも三角形数は不変、手足の接続点（ブーツ/グローブ中心付近の頂点）は固定
const bbox = (group) => {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const m of Object.values(group))
    for (let i = 0; i < m.positions.length; i++)
      { lo[i % 3] = Math.min(lo[i % 3], m.positions[i]); hi[i % 3] = Math.max(hi[i % 3], m.positions[i]); }
  return { lo, hi };
};
for (const body of [
  { height: 0.88, build: 0.78, shoulder: 0.82, hips: 0.82 },
  { height: 1.12, build: 1.32, shoulder: 1.22, hips: 1.22 },
]) {
  const g = riderGeometry({ body });
  let t = 0;
  for (const n of Object.keys(expect)) for (const m of Object.values(g[n])) t += m.indices.length / 3;
  assert.equal(t, 4936, 'extreme tris');
  // ブーツ下端・前後端は既定と同じ（ステップ接続がずれない）
  const bootBox = (geo) => {
    const m = geo.riderLower.boot, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < m.positions.length; i++)
      { lo[i % 3] = Math.min(lo[i % 3], m.positions[i]); hi[i % 3] = Math.max(hi[i % 3], m.positions[i]); }
    return { lo, hi };
  };
  assert.deepEqual(bootBox(g), bootBox(geo), 'boot fixed');
}
// 身長で頭頂が上がり、体格で上半身が広がる
const tall = bbox(riderGeometry({ body: { height: 1.12 } }).riderHead);
const short = bbox(riderGeometry({ body: { height: 0.88 } }).riderHead);
assert(tall.hi[1] > short.hi[1] + 0.1, `height top ${short.hi[1]} -> ${tall.hi[1]}`);
const chestWidth = (body) => { // 肩より上（固定の手・前腕を除く）で胴・肩の幅を測る
  const m = riderGeometry({ body }).riderUpper.suit;
  let lo = 1e9, hi = -1e9;
  for (let i = 0; i < m.positions.length; i += 3)
    if (m.positions[i + 1] > 1.1) { lo = Math.min(lo, m.positions[i]); hi = Math.max(hi, m.positions[i]); }
  return hi - lo;
};
assert(chestWidth({ build: 1.32, shoulder: 1.22 }) > chestWidth({ build: 0.78, shoulder: 0.82 }) + 0.05, 'build width');
console.log('rider customize PASS (body/colors/store/presets)');

// ---- ③ 顔・髪・ヘルメット ----
import { RIDER_HEAD_OPTIONS } from '../src/rider.js';
// 不正な選択は既定値へ、旧保存（headなし）は既定値で補う
assert.deepEqual(normalizeRiderConfig({ head: { helmet: 'x', hair: 3 } }).head,
  { helmet: 'full', hair: 'none', face: 'standard' });
assert.deepEqual(normalizeRiderConfig({ body: { height: 1.1 } }).head, DEFAULT_RIDER_CONFIG.head);
assert.equal(normalizeRiderConfig({ colors: { skin: '#ABCDEF', hair: 'red' } }).colors.skin, '#abcdef');
assert.equal(normalizeRiderConfig({}).colors.hair, DEFAULT_RIDER_CONFIG.colors.hair);
// 全組合せで予算内（暫定目標9,000三角形・14描画回数）。不要パーツは作らない
const riderTotals = (g) => {
  let t = 0, d = 0;
  for (const n of Object.keys(expect)) for (const m of Object.values(g[n])) { t += m.indices.length / 3; d++; }
  return [t, d];
};
let maxTris = 0, maxDraws = 0;
for (const helmet of RIDER_HEAD_OPTIONS.helmet)
  for (const hair of RIDER_HEAD_OPTIONS.hair)
    for (const face of RIDER_HEAD_OPTIONS.face) {
      const g = riderGeometry({ head: { helmet, hair, face } });
      const [t, d] = riderTotals(g);
      maxTris = Math.max(maxTris, t); maxDraws = Math.max(maxDraws, d);
      assert(t <= 9000 && d <= 14, `budget ${helmet}/${hair}/${face} ${t}tris ${d}draws`);
      const headMats = Object.keys(g.riderHead);
      if (helmet === 'full') assert(!headMats.includes('skin') && !headMats.includes('eye'), 'full hides face');
      else assert(headMats.includes('skin') && headMats.includes('eye'), `${helmet} shows face`);
      if (helmet === 'none') assert(!headMats.includes('helmet'), 'no helmet geometry');
      const hairDrawn = hair !== 'none' && (helmet !== 'full' || ['long', 'ponytail', 'bun'].includes(hair));
      assert.equal(headMats.includes('hair'), hairDrawn, `hair drawn ${helmet}/${hair}`);
    }
// 極端体格＋ロングでも予算内、接続点（ブーツ）は不変
const gLong = riderGeometry({ body: { height: 1.12, build: 1.32, shoulder: 1.22, hips: 1.22 }, head: { helmet: 'open', hair: 'long', face: 'round' } });
assert(riderTotals(gLong)[0] <= 9000, 'extreme long budget');
// ランダムの顔・髪・ヘルメット・肌髪色が有効
for (let i = 0; i < 50; i++) {
  const c = randomRiderConfig(rnd);
  for (const [k, options] of Object.entries(RIDER_HEAD_OPTIONS)) assert(options.includes(c.head[k]), `random head ${k}`);
}
console.log(`rider head PASS (max ${maxTris} tris, ${maxDraws} draws)`);

// ---- ④ 服装・装備（普通服含む） ----
import { RIDER_OUTFIT_OPTIONS } from '../src/rider.js';
// 不正な選択は既定値へ、旧保存（outfitなし）は既定値で補う
assert.deepEqual(normalizeRiderConfig({ outfit: { top: 'x', bottom: 3 } }).outfit,
  { top: 'racing', bottom: 'racing', gloves: 'racing', boots: 'racing', gear: 'none' });
assert.deepEqual(normalizeRiderConfig({ head: { helmet: 'open' } }).outfit, DEFAULT_RIDER_CONFIG.outfit);
assert.equal(normalizeRiderConfig({ colors: { pants: '#ABCDEF' } }).colors.pants, '#abcdef');
assert.equal(normalizeRiderConfig({}).colors.pants, DEFAULT_RIDER_CONFIG.colors.pants);
// 普通服: Tシャツは素肌の腕、短パンは素肌の脚、ジーンズはパンツ素材、スニーカーはライン色
const casual = riderGeometry({ outfit: { top: 'tee', bottom: 'shorts', gloves: 'short', boots: 'sneakers', gear: 'backpack' },
  head: { helmet: 'none', hair: 'short', face: 'standard' } });
assert(Object.keys(casual.riderUpper).includes('skin'), 'tee shows arms');
assert(Object.keys(casual.riderLower).includes('skin'), 'shorts show legs');
assert(Object.keys(casual.riderLower).includes('pants'), 'shorts pants color');
assert(Object.keys(casual.riderLower).includes('suitAccent'), 'sneakers accent');
const denim = riderGeometry({ outfit: { top: 'hoodie', bottom: 'denim', gloves: 'mesh', boots: 'sneakers', gear: 'waist' } });
assert(Object.keys(denim.riderLower).includes('pants') && !Object.keys(denim.riderLower).includes('suit'),
  'denim replaces suit in lower');
// 既定は分離前と同一（上の基準値テストで固定済み）。
// 服装の増分は頭と独立なので、全服装組合せを既定の頭で測り、
// 最悪の頭（実測: 最大8,004三角形・13描画）を足しても予算内かを見る
let outfitMaxTris = 0, outfitMaxDraws = 0;
for (const top of RIDER_OUTFIT_OPTIONS.top)
  for (const bottom of RIDER_OUTFIT_OPTIONS.bottom)
    for (const gloves of RIDER_OUTFIT_OPTIONS.gloves)
      for (const boots of RIDER_OUTFIT_OPTIONS.boots)
        for (const gear of RIDER_OUTFIT_OPTIONS.gear) {
          const g = riderGeometry({ outfit: { top, bottom, gloves, boots, gear } });
          const [t, d] = riderTotals(g);
          outfitMaxTris = Math.max(outfitMaxTris, t - 4936 + 8004);
          outfitMaxDraws = Math.max(outfitMaxDraws, d - 10 + 13);
          assert(t - 4936 + 8004 <= 9000 && d - 10 + 13 <= 14,
            `outfit budget ${top}/${bottom}/${gloves}/${boots}/${gear} ${t}tris ${d}draws`);
        }
// 極端体格＋普通服＋リュックでも予算内、靴の底面（ステップ接続）は既定と同じ高さ
const gCasualExtreme = riderGeometry({ body: { height: 1.12, build: 1.32, shoulder: 1.22, hips: 1.22 },
  outfit: { top: 'tee', bottom: 'shorts', gloves: 'mesh', boots: 'sneakers', gear: 'backpack' },
  head: { helmet: 'open', hair: 'long', face: 'round' } });
assert(riderTotals(gCasualExtreme)[0] <= 9000 && riderTotals(gCasualExtreme)[1] <= 14, 'extreme casual budget');
const soleY = (g) => Math.min(...Object.values(g.riderLower).flatMap((m) =>
  m.positions.filter((_, i) => i % 3 === 1)));
assert(Math.abs(soleY(casual) - soleY(geo)) < 0.01, `sole height ${soleY(casual)} vs ${soleY(geo)}`);
// ランダムの服装・パンツ色が有効
for (let i = 0; i < 50; i++) {
  const c = randomRiderConfig(rnd);
  for (const [k, options] of Object.entries(RIDER_OUTFIT_OPTIONS)) assert(options.includes(c.outfit[k]), `random outfit ${k}`);
  assert(/^#[0-9a-f]{6}$/.test(c.colors.pants), 'random pants color');
}
// 流行私服: ロングコート＋ワイドパンツ＋ローファー＋ビーニー
const trendy = riderGeometry({ outfit: { top: 'longcoat', bottom: 'wide', gloves: 'short', boots: 'loafers', gear: 'waist' },
  head: { helmet: 'beanie', hair: 'long', face: 'standard' } });
assert(Object.keys(trendy.riderHead).includes('suitAccent') && !Object.keys(trendy.riderHead).includes('helmet'),
  'beanie is not a helmet');
assert(riderTotals(trendy)[0] <= 9000 && riderTotals(trendy)[1] <= 14, 'trendy budget');
console.log(`rider outfit PASS (max ${outfitMaxTris} tris, ${outfitMaxDraws} draws)`);
