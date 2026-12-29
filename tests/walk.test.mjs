// 降車・徒歩・走行・メット掛けの検証
import assert from 'node:assert';
import { createWalkState, updateWalk, walkerGeometry, walkerTriangles,
  WALK_SPEED, RUN_SPEED, BACK_SPEED, WALK_RADIUS, MOUNT_RANGE } from '../src/walk.js';
import { hungHelmetGeometry } from '../src/bike.js';
import { DEFAULT_RIDER_CONFIG, normalizeRiderConfig } from '../src/rider.js';

const run = (input, seconds = 2, heading = 0) => {
  const st = createWalkState(heading);
  let x = 0, z = 0, last;
  for (let t = 0; t < seconds; t += 1 / 60) {
    last = updateWalk(st, input, 1 / 60);
    x += last.dx; z += last.dz;
  }
  return { st, x, z, last };
};

// 歩く: 前へ（北=-Z）約1.6m/sまで上がる
{
  const { z, last } = run({ gas: true });
  assert.ok(Math.abs(last.speed - WALK_SPEED) < 0.01, `walk speed ${last.speed}`);
  assert.ok(z < -2.6 && z > -3.4, `walk dist ${z}`);
  assert.ok(!last.running && last.moving);
}
// 走る: 約5.2m/s、歩くよりずっと進む
{
  const walk = run({ gas: true });
  const sprint = run({ gas: true, run: true });
  assert.ok(Math.abs(sprint.last.speed - RUN_SPEED) < 0.01, `run speed ${sprint.last.speed}`);
  assert.ok(sprint.last.running);
  assert.ok(-sprint.z > -walk.z * 2.5, `run dist ${sprint.z} vs walk ${walk.z}`);
  assert.ok(sprint.st.phase > walk.st.phase, '脚の位相も速く進む');
}
// 後ろ歩き・停止
{
  const { z, last } = run({ brake: true });
  assert.ok(Math.abs(last.speed + BACK_SPEED) < 0.01);
  assert.ok(z > 1.2, `back dist ${z}`);
  const st = createWalkState(0); st.speed = RUN_SPEED;
  let last2;
  for (let t = 0; t < 2; t += 1 / 60) last2 = updateWalk(st, {}, 1 / 60);
  assert.equal(last2.speed, 0);
  assert.ok(!last2.moving);
}
// 向き: 左で左（西=-X）へ、右で右へ。止まっていても振り向ける
{
  const left = run({ left: true }, 0.6);
  assert.ok(left.st.headingDeg > 80 && left.st.headingDeg < 100, `left heading ${left.st.headingDeg}`);
  const west = run({ gas: true }, 2, 90);
  assert.ok(west.x < -2.6 && Math.abs(west.z) < 0.01, `west ${west.x},${west.z}`);
  const right = run({ right: true }, 0.6);
  assert.ok(right.st.headingDeg < -80, `right heading ${right.st.headingDeg}`);
}
// 半径・乗車範囲の前提
assert.ok(WALK_RADIUS < 0.5 && MOUNT_RANGE > 1.5);

// 徒歩の人物: 既定（フルフェイスをバイクに掛ける）では頭にヘルメット素材が無く、顔と髪が出る
{
  const geo = walkerGeometry(DEFAULT_RIDER_CONFIG, { helmetOnBike: true });
  assert.ok(!geo.head.helmet, 'メットは頭にない');
  assert.ok(geo.head.skin && geo.head.eye, '顔が見える');
  const tris = walkerTriangles(geo);
  assert.ok(tris > 1500 && tris < 9000, `walker tris ${tris}`);
  assert.ok(geo.pivots.headTop > 1.6 && geo.pivots.headTop < 1.85, `headTop ${geo.pivots.headTop}`);
  // 靴の底が地面（y=0）に来る: 膝支点+脛の最下点
  const shin = geo.limbs.L.shin;
  let minY = Infinity;
  for (const d of Object.values(shin))
    for (let i = 1; i < d.positions.length; i += 3) minY = Math.min(minY, d.positions[i]);
  assert.ok(Math.abs((geo.pivots.hipY + geo.pivots.knee[1] + minY)) < 0.02,
    `sole y ${geo.pivots.hipY + geo.pivots.knee[1] + minY}`);
}
// 私服＋短髪でも作れる。髪はメットを掛けている間見える
{
  const cfg = normalizeRiderConfig({
    head: { helmet: 'full', hair: 'short', face: 'standard' },
    outfit: { top: 'hoodie', bottom: 'denim', gloves: 'short', boots: 'sneakers', gear: 'backpack' },
  });
  const geo = walkerGeometry(cfg, { helmetOnBike: true });
  assert.ok(geo.head.hair, '短髪が見える');
  assert.ok(geo.torso.suitAccent, 'リュックがある');
  assert.ok(geo.limbs.L.thigh.pants, 'ジーンズはパンツ素材');
}
// メット掛け: 種類ごとに形があり、なしでは空。色素材はヘルメット/シールド
{
  for (const helmet of ['full', 'open', 'half']) {
    const g = hungHelmetGeometry(normalizeRiderConfig({ head: { helmet } }));
    assert.ok(g.helmet, `${helmet} hung helmet`);
    const tris = Object.values(g).reduce((n, d) => n + d.indices.length / 3, 0);
    assert.ok(tris > 100 && tris < 1500, `${helmet} tris ${tris}`);
  }
  assert.deepEqual(hungHelmetGeometry(normalizeRiderConfig({ head: { helmet: 'none' } })), {});
}
console.log('walk ok');
