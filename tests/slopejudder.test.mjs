import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildWorld } from '../src/world.js';
import { createPhysics } from '../src/physics.js';

// 2026-12-30 実機「坂道カックンカクッくんやで」の回帰テスト。
// 原因: roadAt が描画三角形の候補とカーブ継ぎ目用カプセル候補を同列に
// 「最も高い面」で選んでいたため、隣区間のカプセル候補（次頂点の高さで
// 一定）が勝ち、坂道の路面判定が2.5mごとの階段（段差約0.13m）になっていた。
// バイクは毎段で発射判定→滞空→着地を繰り返した（勾配約6〜9%の坂を
// 12m/sで巡航: 滞空197〜252フレーム/約550、接地遷移64〜138回）。
// 修正後: 滞空0〜5フレーム、遷移0〜4回、vy変化RMS 0.43〜0.68→0.06〜0.08。
const tiles = fs.readdirSync('data/tiles')
  .filter((f) => f.endsWith('.json')).sort()
  .map((f) => JSON.parse(fs.readFileSync(path.join('data/tiles', f), 'utf8')));
const world = buildWorld(tiles);

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log(`PASS: ${name}`); };

function geom(l) {
  const cum = [0];
  for (let k = 1; k < l.p.length; k++)
    cum.push(cum[k - 1] + Math.hypot(l.p[k][0] - l.p[k - 1][0], l.p[k][1] - l.p[k - 1][1]));
  const at = (s) => {
    s = Math.max(0, Math.min(cum.at(-1), s));
    let k = 1; while (k < cum.length - 1 && cum[k] < s) k++;
    const t = (s - cum[k - 1]) / Math.max(1e-6, cum[k] - cum[k - 1]);
    return { x: l.p[k - 1][0] + (l.p[k][0] - l.p[k - 1][0]) * t,
             z: l.p[k - 1][1] + (l.p[k][1] - l.p[k - 1][1]) * t,
             y: l.y[k - 1] + (l.y[k] - l.y[k - 1]) * t };
  };
  return { cum, at };
}

// 道路中心線に沿って巡航し、滞空・遷移・vyのギザギザを測る
function cruise(id, a, b, vTarget = 12) {
  const l = world.lines.find((x) => x.id === id);
  const g = geom(l), dir = Math.sign(b - a);
  const p0 = g.at(a), pa = g.at(a + dir * 10);
  const dx = pa.x - p0.x, dz = pa.z - p0.z, len = Math.hypot(dx, dz);
  const p = createPhysics();
  p.reset(p0.x, p0.z, world.surfaceAt(p0.x, p0.z, p0.y + 0.08).y,
    Math.atan2(-dx / len, -dz / len) * 180 / Math.PI);
  p.state.vx = dx / len * vTarget; p.state.vz = dz / len * vTarget; p.state.speed = vTarget;
  let s = a; const rows = [];
  for (let i = 0; i < 60 * 20; i++) {
    let best = s, bd = 1e9;
    for (let ds = -3; ds <= 6; ds += 0.5) {
      const q = g.at(s + dir * ds);
      const d = Math.hypot(q.x - p.state.x, q.z - p.state.z);
      if (d < bd) { bd = d; best = s + dir * ds; }
    }
    s = best;
    const tgt = g.at(s + dir * 8);
    let err = Math.atan2(-(tgt.x - p.state.x), -(tgt.z - p.state.z)) * 180 / Math.PI - p.state.heading;
    while (err > 180) err -= 360; while (err < -180) err += 360;
    const r = p.update(1 / 60,
      { gas: p.state.speed < vTarget, brake: p.state.speed > vTarget + 2.5,
        steer: Math.max(-1, Math.min(1, err / 18)) },
      { ground: (x, z, ref) => world.surfaceAt(x, z, ref) });
    rows.push({ vy: p.state.vy, grade: p.state.grade, air: r.airborne, land: r.landing });
    if ((dir > 0 && s >= b) || (dir < 0 && s <= b)) break;
  }
  let rms = 0, trans = 0;
  for (let i = 1; i < rows.length; i++) {
    rms += (rows[i].vy - rows[i - 1].vy) ** 2;
    if (rows[i].air !== rows[i - 1].air) trans++;
  }
  return { frames: rows.length, air: rows.filter((r) => r.air).length, trans,
           land: rows.filter((r) => r.land).length,
           rmsDvy: Math.sqrt(rms / Math.max(1, rows.length - 1)) };
}

test('Road surface height is continuous along a slope (no 2.5m staircase)', () => {
  // way/522921597: 勾配約6%の坂。旧判定は0.13mの段差で跳ねていた
  const l = world.lines.find((x) => x.id === 'way/522921597');
  const g = geom(l);
  let prev = null, maxStep = 0, maxDev = 0;
  for (let s = 10; s <= 30; s += 0.1) {
    const c = g.at(s);
    const surf = world.surfaceAt(c.x, c.z, c.y + 0.08);
    assert.ok(surf.onRoad, `on road at s=${s}`);
    maxDev = Math.max(maxDev, Math.abs(surf.y - (c.y + 0.08)));
    if (prev !== null) maxStep = Math.max(maxStep, Math.abs(surf.y - prev));
    prev = surf.y;
  }
  assert.ok(maxStep < 0.02, `max height step per 0.1m = ${maxStep.toFixed(3)}m (was ~0.13)`);
  assert.ok(maxDev < 0.02, `surface deviates from drawn road by ${maxDev.toFixed(3)}m`);
});

test('Cruising a real slope does not repeatedly launch and land', () => {
  for (const [id, a, b] of [
    ['way/522921597', 5, 115],   // tertiary 勾配最大約15% 登り
    ['way/522921597', 115, 5],   // 同 下り
    ['way/425557582', 5, 115],   // primary 勾配約6% 下り
    ['way/425557582', 115, 5],   // 同 登り
  ]) {
    const r = cruise(id, a, b);
    assert.ok(r.air <= 8, `${id} ${a}->${b} airborne ${r.air}/${r.frames} frames`);
    assert.ok(r.trans <= 6, `${id} ${a}->${b} ground transitions ${r.trans}`);
    assert.ok(r.land <= 1, `${id} ${a}->${b} landings ${r.land}`);
    assert.ok(r.rmsDvy < 0.12, `${id} ${a}->${b} rmsDvy ${r.rmsDvy.toFixed(3)}`);
  }
});

test('Bridge deck cruise stays grounded and smooth', () => {
  const r = cruise('way/46148499', 5, 200, 14); // サンガへ向かう橋
  assert.equal(r.air, 0);
  assert.ok(r.rmsDvy < 0.02, `bridge rmsDvy ${r.rmsDvy.toFixed(3)}`);
});

test('Faceted slope (grade steps every 2.5m) does not launch the bike', () => {
  // 2.5mごとに勾配が 5% <-> 8% と折れる坂を12m/sで登る
  const yAt = (s) => { // s = -z（北へ進む距離）
    const seg = Math.floor(s / 2.5), f = s - seg * 2.5;
    let y = 0;
    for (let i = 0; i < seg; i++) y += 2.5 * (i % 2 ? 0.08 : 0.05);
    return y + f * (seg % 2 ? 0.08 : 0.05);
  };
  const ground = (x, z) => ({ y: yAt(-z), onRoad: true, surface: 'road' });
  const p = createPhysics(); p.reset(0, -11.25, yAt(11.25), 0); // 区間中央から開始
  p.state.vz = -12; p.state.speed = 12;
  let air = 0;
  for (let i = 0; i < 60 * 6; i++)
    if (p.update(1 / 60, { gas: p.state.speed < 12, steer: 0 }, { ground }).airborne) air++;
  assert.equal(air, 0, `airborne ${air} frames on faceted slope`);
  assert.ok(p.state.y > yAt(11.25) + 3, `climbed y=${p.state.y.toFixed(2)}`);
});

test('Sharp crest still launches and step drop still lands with impact', () => {
  const crest = (x, z) => ({ y: z > -30 ? -z * 0.18 : 5.4, onRoad: true, surface: 'road' });
  const c = createPhysics(); c.reset(0, 0, 0, 0);
  c.state.vz = -20; c.state.speed = 20;
  let airborne = false;
  for (let i = 0; i < 240; i++)
    if (c.update(1 / 60, { gas: true, steer: 0 }, { ground: crest }).airborne) airborne = true;
  assert.ok(airborne, 'airborne over sharp crest');

  const drop = (x, z) => ({ y: z < -20 ? -3 : 0, onRoad: true, surface: 'road' });
  const d = createPhysics(); d.reset(0, 0, 0, 0);
  d.state.vz = -15; d.state.speed = 15;
  let landing = null;
  for (let i = 0; i < 300; i++) {
    const r = d.update(1 / 60, { gas: true, steer: 0 }, { ground: drop });
    if (r.landing) landing = r.landing;
  }
  assert.ok(landing && landing.impactSpeed > 2, `landing ${JSON.stringify(landing)}`);
  assert.ok(Math.abs(d.state.y + 3) < 0.05, `landed y=${d.state.y.toFixed(2)}`);
});

console.log(`slopejudder: ${passed} tests passed`);
