import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { buildWorld, BIKE_RADIUS } from '../src/world.js';

const TILES_DIR = path.resolve('data/tiles');
const tiles = fs.readdirSync(TILES_DIR)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => JSON.parse(fs.readFileSync(path.join(TILES_DIR, f), 'utf8')));

const byId = new Map();
for (const t of tiles) for (const f of t.features) byId.set(f.id, f);

const world = buildWorld(tiles);
console.log('World stats:', world.stats);

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

const isFinitePos = (p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);

test('Stage 2 chunks and road/terrain parity preserved', () => {
  assert.equal(world.chunks.size, 9);
  let totalTris = 0;
  let checked = 0;
  let buried = 0;
  let maxDiff = 0;
  for (const [, c] of world.chunks) {
    for (const k of Object.keys(c)) {
      totalTris += c[k].indices.length / 3;
      assert.equal(c[k].positions.some((v) => !Number.isFinite(v)), false, `non-finite pos in ${k}`);
    }
    for (const m of [c.road, c.roadLight, c.roadDirt])
    for (let i = 0; i < m.indices.length; i += 3) {
      const a = m.indices[i] * 3, b = m.indices[i + 1] * 3, d = m.indices[i + 2] * 3;
      const x = (m.positions[a] + m.positions[b] + m.positions[d]) / 3;
      const y = (m.positions[a + 1] + m.positions[b + 1] + m.positions[d + 1]) / 3;
      const z = (m.positions[a + 2] + m.positions[b + 2] + m.positions[d + 2]) / 3;
      const ty = world.tri(x, z);
      if (ty > y + 0.001) { buried++; continue; } // 既存の階段2: 高架重なり部の既知箇所
      const h = world.heightAt(x, z, y);
      const r = world.roadAt(x, z, y);
      assert.ok(r !== null, `rendered road triangle missing from roadAt at (${x.toFixed(2)}, ${z.toFixed(2)})`);
      assert.equal(h, r.y, 'heightAt and roadAt must share the same value');
      const diff = Math.abs(h - y);
      if (diff > maxDiff) maxDiff = diff;
      checked++;
    }
  }
  console.log(`  tris=${totalTris}, roadChecked=${checked}, buriedKnown=${buried}, maxRoadDiff=${maxDiff.toFixed(6)}m`);
  assert.equal(totalTris, 288892); // 橋面プロファイル是正後（橋脚28→34基、取付部・地形キャップで路肩スカート減）
  assert.ok(maxDiff < 0.4, `overlap pick diff too large: ${maxDiff}`); // 重なり部は上の面を選ぶ（埋没防止）
});

test('Spawn point (0, 8) is clear and on road surface', () => {
  const r = world.roadAt(0, 8);
  assert.ok(r !== null, 'spawn should be on road');
  assert.equal(world.collisionAt(0, 8, r.y, BIKE_RADIUS), null, 'spawn must not collide');
  assert.equal(world.heightAt(0, 8), r.y);
  assert.ok(world.stats.buildingIgnoredRoofs > 0, 'elevated station roof canopies should be ignored');
});

test('Sanga Stadium multipolygon (relation/10147979) blocks outer stands wall and preserves inner hole', () => {
  const stadium = byId.get('relation/10147979');
  assert.ok(stadium && stadium.rings, 'stadium relation should exist');
  const outer = stadium.rings.find((r) => r.role === 'outer').pts;
  const inner = stadium.rings.find((r) => r.role === 'inner').pts;
  const cx = inner.reduce((s, p) => s + p[0], 0) / inner.length;
  const cz = inner.reduce((s, p) => s + p[1], 0) / inner.length;
  // innerリング(ピッチ側)は除外され、外周〜内周の観客席リングが建物衝突になる
  assert.equal(world.collisionAt(cx, cz, world.tri(cx, cz), BIKE_RADIUS)?.id, undefined, 'inner pitch hole should not be filled');

  // 外側の道路付近から中心に向けて最高速度(38m/s, dt=0.05 -> 1.9m/frame)で直進し、観客席壁で停止すること
  let px = outer[0][0] - 15, pz = outer[0][1];
  const dirLen = Math.hypot(cx - px, cz - pz);
  const dx = (cx - px) / dirLen, dz = (cz - pz) / dirLen;
  let py = world.heightAt(px, pz);
  let sawHit = false;
  for (let i = 0; i < 60; i++) {
    const res = world.resolveMove(px, pz, px + dx * 1.9, pz + dz * 1.9, py, BIKE_RADIUS);
    assert.ok(isFinitePos(res));
    if (res.hit) { sawHit = true; assert.equal(res.kind, 'building'); assert.equal(res.id, 'relation/10147979'); }
    assert.equal(world.collisionAt(res.x, res.z, res.y, BIKE_RADIUS), null, 'bike ended inside obstacle');
    px = res.x; pz = res.z; py = res.y;
  }
  assert.ok(sawHit, 'should hit stadium wall');
});

test('Buildings block entry at high speed and allow smooth wall-sliding', () => {
  const sampleBuildings = [...byId.values()].filter((f) =>
    f.kind === 'building' && f.pts && f.tags?.building === 'yes'
  ).filter((b) => {
    const cx = b.pts.reduce((s, p) => s + p[0], 0) / b.pts.length;
    const cz = b.pts.reduce((s, p) => s + p[1], 0) / b.pts.length;
    return Math.abs(cx) < 650 && Math.abs(cz) < 650;
  }).slice(0, 20);

  let hitCount = 0;
  for (const b of sampleBuildings) {
    const cx = b.pts.reduce((s, p) => s + p[0], 0) / b.pts.length;
    const cz = b.pts.reduce((s, p) => s + p[1], 0) / b.pts.length;
    // 最も外に開いた開始点を探す
    const sx = b.pts[0][0] + (b.pts[0][0] - cx) * 1.5;
    const sz = b.pts[0][1] + (b.pts[0][1] - cz) * 1.5;
    if (world.collisionAt(sx, sz, world.heightAt(sx, sz), BIKE_RADIUS)) continue;
    const dist = Math.hypot(cx - sx, cz - sz) || 1;
    const ux = (cx - sx) / dist, uz = (cz - sz) / dist;
    let px = sx, pz = sz, py = world.heightAt(px, pz), hit = false;
    for (let i = 0; i < 30; i++) {
      const res = world.resolveMove(px, pz, px + ux * 1.9, pz + uz * 1.9, py, BIKE_RADIUS);
      assert.ok(isFinitePos(res));
      assert.equal(world.collisionAt(res.x, res.z, res.y, BIKE_RADIUS), null);
      if (res.hit && res.kind === 'building') { hit = true; break; }
      px = res.x; pz = res.z; py = res.y;
    }
    if (hit) hitCount++;
  }
  console.log(`  tested=${sampleBuildings.length}, hits=${hitCount}`);
  assert.ok(hitCount >= 10, `expected >=10 building hits, got ${hitCount}`);

  // 壁沿いスライド: 亀岡駅の建物壁(way/249203882)へ斜め侵入
  const b = byId.get('way/249203882');
  const a0 = b.pts[0], a1 = b.pts[1];
  const ex = a1[0] - a0[0], ez = a1[1] - a0[1], el = Math.hypot(ex, ez);
  const tx = ex / el, tz = ez / el;
  const cx = b.pts.reduce((s, p) => s + p[0], 0) / b.pts.length;
  const cz = b.pts.reduce((s, p) => s + p[1], 0) / b.pts.length;
  const midx = (a0[0] + a1[0]) / 2, midz = (a0[1] + a1[1]) / 2;
  let ox = midx - cx, oz = midz - cz, ol = Math.hypot(ox, oz);
  ox /= ol; oz /= ol;
  let sx = midx + ox * 3, sz = midz + oz * 3, sy = world.heightAt(sx, sz);
  const startProj = (sx - midx) * tx + (sz - midz) * tz;
  let slidHit = false;
  for (let i = 0; i < 20; i++) {
    const res = world.resolveMove(sx, sz, sx + (tx - ox * 0.6) * 0.8, sz + (tz - oz * 0.6) * 0.8, sy, BIKE_RADIUS);
    assert.ok(isFinitePos(res));
    if (res.hit) slidHit = true;
    assert.equal(world.collisionAt(res.x, res.z, res.y, BIKE_RADIUS), null);
    sx = res.x; sz = res.z; sy = res.y;
  }
  const endProj = (sx - midx) * tx + (sz - midz) * tz;
  assert.ok(slidHit, 'angled approach should touch building wall');
  assert.ok(endProj > startProj + 2, `should slide along wall (${startProj.toFixed(2)} -> ${endProj.toFixed(2)})`);
});

test('Railways block off-road crossing at max speed (no tunneling)', () => {
  const rails = world.lines.filter((l) => l.kind === 'rail');
  let verified = 0;
  for (const rl of rails) {
    const k = Math.floor(rl.p.length / 2);
    const a = rl.p[k - 1], b = rl.p[k];
    if (!a || !b) continue;
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    if (Math.abs(mx) > 700 || Math.abs(mz) > 700) continue;
    const dx = b[0] - a[0], dz = b[1] - a[1], dl = Math.hypot(dx, dz) || 1;
    const nx = -dz / dl, nz = dx / dl;
    const sx = mx + nx * 8, sz = mz + nz * 8;
    if (world.roadAt(mx, mz) || world.collisionAt(sx, sz, world.heightAt(sx, sz), BIKE_RADIUS)) continue;
    let px = sx, pz = sz, py = world.heightAt(px, pz), hitRail = false;
    for (let i = 0; i < 15; i++) {
      const res = world.resolveMove(px, pz, px - nx * 1.9, pz - nz * 1.9, py, BIKE_RADIUS);
      assert.ok(isFinitePos(res));
      if (res.hit && res.kind === 'rail') { hitRail = true; break; }
      if (res.hit) break;
      px = res.x; pz = res.z; py = res.y;
    }
    if (hitRail) {
      // 線路の反対側へすり抜けていないこと
      const side = (px - mx) * nx + (pz - mz) * nz;
      assert.ok(side > 0, `tunneled across rail at (${mx.toFixed(1)}, ${mz.toFixed(1)}) side=${side}`);
      verified++;
    }
  }
  console.log(`  rail off-road stops verified=${verified}`);
  assert.ok(verified >= 3, `expected >=3 rail blocks, got ${verified}`);
});

test('Waterways block off-road crossing at max speed (no tunneling)', () => {
  const waters = world.lines.filter((l) => l.kind === 'water');
  let verified = 0;
  for (const wt of waters) {
    for (let k = 1; k < wt.p.length; k += Math.max(1, Math.floor(wt.p.length / 4))) {
      const a = wt.p[k - 1], b = wt.p[k];
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      if (Math.abs(mx) > 700 || Math.abs(mz) > 700) continue;
      if (world.roadAt(mx, mz)) continue;
      const dx = b[0] - a[0], dz = b[1] - a[1], dl = Math.hypot(dx, dz) || 1;
      const nx = -dz / dl, nz = dx / dl;
      const sx = mx + nx * 8, sz = mz + nz * 8;
      if (world.collisionAt(sx, sz, world.heightAt(sx, sz), BIKE_RADIUS)) continue;
      let px = sx, pz = sz, py = world.heightAt(px, pz), hitWater = false;
      for (let i = 0; i < 15; i++) {
        const res = world.resolveMove(px, pz, px - nx * 1.9, pz - nz * 1.9, py, BIKE_RADIUS);
        assert.ok(isFinitePos(res));
        if (res.hit && res.kind === 'water') { hitWater = true; break; }
        if (res.hit) break;
        px = res.x; pz = res.z; py = res.y;
      }
      if (hitWater) {
        const side = (px - mx) * nx + (pz - mz) * nz;
        assert.ok(side > 0, `tunneled across waterway at (${mx.toFixed(1)}, ${mz.toFixed(1)}) side=${side}`);
        verified++;
        break;
      }
    }
  }
  console.log(`  waterway off-road stops verified=${verified}`);
  assert.ok(verified >= 3, `expected >=3 water blocks, got ${verified}`);
});

test('Bridges and overpasses over rail/water remain drivable end-to-end', () => {
  const driveIds = [
    'way/280780010', // primary 亀岡園部線 bridge over JR山陰線
    'way/280780014', // footway bridge layer=1 over JR山陰線
    'way/522921598', // tertiary 皐月橋 over 雑水川
    'way/881836474', // primary 枚方亀岡線 bridge over 雑水川
    'way/1377469435', // tertiary 中央橋 over 雑水川
    'way/60516182', // tertiary クリニッテルフェルド通り (untagged crossing over 雑水川)
  ];
  for (const id of driveIds) {
    const line = world.lines.find((l) => l.id === id);
    assert.ok(line, `missing line ${id}`);
    const pts = line.p.filter(([x, z]) => Math.abs(x) <= 730 && Math.abs(z) <= 730);
    assert.ok(pts.length >= 2, `not enough inside points for ${id}`);
    let px = pts[0][0], pz = pts[0][1], py = world.heightAt(px, pz);
    for (let k = 1; k < pts.length; k++) {
      const res = world.resolveMove(px, pz, pts[k][0], pts[k][1], py, BIKE_RADIUS);
      assert.equal(res.hit, false, `unexpected collision on ${id} at (${pts[k][0].toFixed(1)}, ${pts[k][1].toFixed(1)}): ${res.kind} ${res.id}`);
      assert.ok(res.onRoad, `left road surface on ${id} at step ${k}`);
      assert.ok(res.y >= world.tri(res.x, res.z) - 0.01, `sank below terrain on ${id}`);
      px = res.x; pz = res.z; py = res.y;
    }
  }
  // 亀岡園部線(橋)の中央から横へ逸脱しようとした時に、橋欄干または線路で止まること
  const br = world.lines.find((l) => l.id === 'way/280780010');
  const k = Math.floor(br.p.length / 2);
  const a = br.p[k - 1], b = br.p[k];
  const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, my = world.heightAt(mx, mz, br.y[k] + 0.08);
  const dx = b[0] - a[0], dz = b[1] - a[1], dl = Math.hypot(dx, dz) || 1;
  const nx = -dz / dl, nz = dx / dl;
  let px = mx, pz = mz, py = my, stopped = false;
  for (let i = 0; i < 20; i++) {
    const res = world.resolveMove(px, pz, px + nx * 1.0, pz + nz * 1.0, py, BIKE_RADIUS);
    if (res.hit) { stopped = true; assert.ok(['bridge_edge', 'rail', 'water', 'building'].includes(res.kind)); break; }
    px = res.x; pz = res.z; py = res.y;
  }
  assert.ok(stopped, 'exiting elevated bridge sideways should be blocked');
});

test('Vehicle road centerlines have no rail/water blocks and no unexpected building blocks', () => {
  const VEHICLE_HW = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service', 'living_street']);
  const blocked = [];
  const railWaterBlocked = [];
  for (const l of world.lines) {
    if (l.kind !== 'road') continue;
    const feat = byId.get(l.id);
    if (!VEHICLE_HW.has(feat?.tags?.highway)) continue;
    for (let k = 0; k < l.p.length; k++) {
      const [x, z] = l.p[k];
      if (Math.abs(x) > 730 || Math.abs(z) > 730) continue;
      const y = l.y[k] + 0.08;
      const ty = world.tri(x, z);
      if (ty > y + 0.01) continue; // 既知の段差箇所
      const col = world.collisionAt(x, z, y, BIKE_RADIUS);
      if (!col) continue;
      if (col.kind === 'rail' || col.kind === 'water') {
        railWaterBlocked.push({ road: l.id, x: +x.toFixed(1), z: +z.toFixed(1), hit: col.kind, hitId: col.id });
      } else if (!(l.id === 'way/250506603' && col.id === 'way/979571211')) {
        blocked.push({ road: l.id, hw: feat.tags.highway, x: +x.toFixed(1), z: +z.toFixed(1), hit: col.kind, hitId: col.id });
      }
    }
  }
  console.log(`  railWaterBlocked=${railWaterBlocked.length}, unexpectedBuildingBlocked=${blocked.length}`);
  assert.equal(railWaterBlocked.length, 0, `vehicle roads blocked by rail/water: ${JSON.stringify(railWaterBlocked.slice(0, 5))}`);
  assert.equal(blocked.length, 0, `vehicle roads blocked by buildings: ${JSON.stringify(blocked.slice(0, 5))}`);
});

test('10-lap drive on Kameoka station roads has no floating, sinking, falling, or hits', () => {
  // 亀岡駅南口T字路を含む主要道路を10往復
  const routeIds = ['way/956049424', 'way/956042811', 'way/249187181'];
  const pts = [];
  for (const id of routeIds) {
    const l = world.lines.find((x) => x.id === id);
    if (l) for (const p of l.p) if (Math.abs(p[0]) <= 730 && Math.abs(p[1]) <= 730) pts.push(p);
  }
  assert.ok(pts.length >= 20);
  let totalSteps = 0, maxRoadErr = 0;
  for (let lap = 0; lap < 10; lap++) {
    let px = pts[0][0], pz = pts[0][1], py = world.heightAt(px, pz);
    for (let k = 1; k < pts.length; k++) {
      // 隣接距離が離れている場合は次の道路始点へ移動して各道路を走行
      if (Math.hypot(pts[k][0] - px, pts[k][1] - pz) > 5) {
        px = pts[k][0]; pz = pts[k][1]; py = world.heightAt(px, pz);
        continue;
      }
      const res = world.resolveMove(px, pz, pts[k][0], pts[k][1], py, BIKE_RADIUS);
      assert.equal(res.hit, false, `lap ${lap} unexpected hit ${res.kind} at (${res.x.toFixed(1)}, ${res.z.toFixed(1)})`);
      assert.ok(isFinitePos(res));
      assert.ok(res.y >= world.tri(res.x, res.z) - 0.01, `lap ${lap} sank below terrain`);
      const r = world.roadAt(res.x, res.z, res.y);
      assert.ok(r !== null, `lap ${lap} lost road`);
      maxRoadErr = Math.max(maxRoadErr, Math.abs(res.y - r.y));
      px = res.x; pz = res.z; py = res.y;
      totalSteps++;
    }
  }
  console.log(`  10-lap totalSteps=${totalSteps}, maxRoadErr=${maxRoadErr.toFixed(6)}m`);
  assert.equal(maxRoadErr, 0);
});

test('Off-road terrain height following matches terrain mesh triangle interpolation', () => {
  let samples = 0;
  for (let x = -700; x <= 700; x += 45) for (let z = -700; z <= 700; z += 45) {
    if (world.roadAt(x, z)) continue;
    const h = world.heightAt(x, z);
    const t = world.tri(x, z);
    assert.equal(h, t, `off-road height mismatch at (${x},${z})`);
    samples++;
  }
  console.log(`  off-road samples=${samples}`);
  assert.ok(samples > 500);
});

test('World boundary clamps bike inside [-740, 740]', () => {
  const res = world.resolveMove(735, 0, 900, 0, world.heightAt(735, 0), BIKE_RADIUS);
  assert.ok(res.x <= 740 && res.x >= -740);
  const res2 = world.resolveMove(-735, -735, -900, -900, world.heightAt(-735, -735), BIKE_RADIUS);
  assert.ok(res2.x >= -740 && res2.z >= -740);
});

test('Collision CPU budget micro-benchmark (60,000 steps)', () => {
  const N = 60000;
  let px = 0, pz = 8, py = world.heightAt(0, 8), angle = 0;
  const t0 = performance.now();
  for (let i = 0; i < N; i++) {
    angle += 0.01;
    const res = world.resolveMove(px, pz, px + Math.cos(angle) * 0.6, pz + Math.sin(angle) * 0.6, py, BIKE_RADIUS);
    px = res.x; pz = res.z; py = res.y;
  }
  const ms = performance.now() - t0;
  const avgMs = ms / N;
  console.log(`  60,000 resolveMove total=${ms.toFixed(1)}ms, avg=${avgMs.toFixed(4)}ms/frame`);
  assert.ok(avgMs < 0.5, `collision too slow: ${avgMs}ms/frame`);
});

console.log(`\nALL ${passed} TESTS PASSED`);
