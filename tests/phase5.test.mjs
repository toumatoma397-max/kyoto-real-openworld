// phase5: プレイヤー行動 (施設情報・駐車/ガレージ導線・目的地統合・
// フォトモード)
import assert from 'node:assert';
import fs from 'node:fs';
import {
  FACILITY_LABELS, facilityLabel, bearingLabel,
  nearestFacilities, nearestFacilityText,
} from '../src/player/facility-info.js';
import {
  photoCameraPose, clampPhotoDist, clampPhotoPitch,
} from '../src/player/photo-mode.js';
import { FACILITY_CATS } from '../src/facility.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const main = read('../src/main.js');
const index = read('../index.html');

// 施設種別ラベルは既存カテゴリ全件をカバーする
for (const cat of FACILITY_CATS)
  assert.ok(FACILITY_LABELS[cat], `label ${cat}`);
assert.equal(facilityLabel('convenience_store'), 'コンビニ');
assert.equal(facilityLabel('unknown-cat'), '施設');

// 方角: 北向き (heading 0) で北は前方、東は右側、南は後方
assert.equal(bearingLabel(0, -100, 0), '前方');
assert.equal(bearingLabel(100, 0, 0), '右側');
assert.equal(bearingLabel(-100, 0, 0), '左側');
assert.equal(bearingLabel(0, 100, 0), '後方');
assert.equal(bearingLabel(0, -100, 180), '後方');

// 近くの施設: 距離順・範囲外除外・名前なしは種別名・重複除去
{
  const data = {
    points: [
      { cat: 'convenience_store', x: 30, z: 0, name: 'テストコンビニ' },
      { cat: 'bank', x: 500, z: 0, name: '遠い銀行' },
      { cat: 'parking', x: 0, z: -80, name: '' },
      { cat: 'convenience_store', x: 32, z: 2, name: 'テストコンビニ' },
    ],
    areas: [
      { cat: 'high_school', name: 'テスト高校', cx: 0, cz: 120, ring: [] },
    ],
  };
  const near = nearestFacilities(data, 0, 0, { maxDist: 400, headingDeg: 0 });
  assert.equal(near.length, 3, 'dedupe + range');
  assert.equal(near[0].name, 'テストコンビニ');
  assert.equal(near[0].label, 'コンビニ');
  assert.equal(near[1].name, '駐車場', 'unnamed uses category label');
  assert.equal(near[1].bearing, '前方');
  assert.equal(near[2].name, 'テスト高校');
  assert.equal(nearestFacilities(null, 0, 0).length, 0);
  const text = nearestFacilityText(data, 0, 0, 0);
  assert.ok(text.includes('テストコンビニ') && text.includes('30m'));
  assert.equal(nearestFacilityText(data, 5000, 5000, 0), '');
}

// フォトカメラ: 距離・ピッチの制限、注視点は対象
{
  const pose = photoCameraPose({ x: 10, y: 5, z: 20 }, 0, 14, 9);
  assert.ok(Math.abs(Math.hypot(pose.pos[0] - 10, pose.pos[2] - 20)
    - 9 * Math.cos(14 * Math.PI / 180)) < 0.01);
  assert.deepEqual(pose.look, [10, 6, 20]);
  assert.equal(photoCameraPose({ x: 0, y: 0, z: 0 }, 0, 90, 500).dist, 60);
  assert.equal(clampPhotoDist(1), 2);
  assert.equal(clampPhotoPitch(90), 70);
  assert.equal(clampPhotoPitch(-30), -10);
}

// main統合: 施設HUD・行動パネル・フォトモード・目的地統合・版数
assert.ok(index.includes('main.js?v=phase5'), 'cache bust phase5');
assert.ok(index.includes('id="actionBtn"'), 'action button');
assert.ok(index.includes('id="photoBtn"'), 'photo button');
assert.ok(main.includes("from './player/facility-info.js?v=phase5'"));
assert.ok(main.includes("from './player/action-panel.js?v=phase5'"));
assert.ok(main.includes("from './player/photo-mode.js?v=phase5'"));
assert.ok(main.includes('lastFacilityData = data'), 'facility data kept');
assert.ok(main.includes('updateFacilityHud'), 'facility HUD');
assert.ok(main.includes('onFacilityDestination'), 'facility destination');
assert.ok(main.includes('onGarageDestination'), 'garage destination');
assert.ok(main.includes('onParkedDestination'), 'parked destination');
assert.ok(main.includes('photoMode.isOpen'), 'photo pause in loop');
assert.ok(main.includes('photoSavedPresets'), 'photo restores presets');
assert.ok(main.includes('canvas.toDataURL'), 'photo capture');
// 既存の降車・徒歩・乗車・ガレージ導線は維持
assert.ok(main.includes('function dismountBike'));
assert.ok(main.includes('function alightCar'));
assert.ok(main.includes('function warpToGarage'));
assert.ok(main.includes('function boardFromGarage'));

console.log('phase5.test.mjs OK');
