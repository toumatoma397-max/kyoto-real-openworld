// 降車・徒歩・走行・メット掛けの検証
import assert from 'node:assert';
import { createWalkState, updateWalk, walkerGeometry, walkerTriangles, stickVector,
  WALK_SPEED, RUN_SPEED, BACK_SPEED, WALK_RADIUS, MOUNT_RANGE,
  STICK_DEADZONE, STICK_RUN_AT } from '../src/walk.js';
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
// スティック: 遊びの中は止まり、軽く倒すと歩き、大きく倒すとダッシュ
{
  assert.equal(stickVector(0, -STICK_DEADZONE).magnitude, 0, '遊びの中は0');
  assert.ok(!stickVector(0, -0.5).running, '半分は歩き');
  assert.ok(stickVector(0, -1).running, '最大はダッシュ');
  assert.equal(stickVector(0, -1).magnitude, 1);
  assert.ok(stickVector(3, -4).magnitude <= 1, '半径外でも1まで');
  // 軽く上へ: 歩行速度未満で北（-Z）へ
  const slow = run({ stick: { x: 0, y: -0.5 }, camHeadingDeg: 0 });
  assert.ok(slow.last.speed > 0.4 && slow.last.speed < WALK_SPEED, `slow ${slow.last.speed}`);
  assert.ok(slow.z < -0.8 && Math.abs(slow.x) < 0.01 && !slow.last.running);
  // 大きく上へ: ダッシュ速度まで上がる
  const dash = run({ stick: { x: 0, y: -1 }, camHeadingDeg: 0 });
  assert.ok(Math.abs(dash.last.speed - RUN_SPEED) < 0.01, `dash ${dash.last.speed}`);
  assert.ok(dash.last.running && -dash.z > -slow.z * 3, `dash dist ${dash.z} vs ${slow.z}`);
  // 境目ちょうどは歩行速度
  const edgeY = -(STICK_DEADZONE + STICK_RUN_AT * (1 - STICK_DEADZONE));
  const edge = run({ stick: { x: 0, y: edgeY }, camHeadingDeg: 0 });
  assert.ok(Math.abs(edge.last.speed - WALK_SPEED) < 0.05, `edge ${edge.last.speed}`);
  // 右へ倒すと画面右（カメラが北向きなら東=+X）へ進み、向きも右へ回る
  const right = run({ stick: { x: 1, y: 0 }, camHeadingDeg: 0 });
  assert.ok(right.x > 5 && Math.abs(right.z) < 0.01, `right ${right.x},${right.z}`);
  assert.ok(Math.abs(((right.st.headingDeg + 540) % 360) - 180 + 90) < 1, `right heading ${right.st.headingDeg}`);
  // カメラが西向き（heading 90）なら、スティック上は西（-X）へ
  const west = run({ stick: { x: 0, y: -1 }, camHeadingDeg: 90 });
  assert.ok(west.x < -5 && Math.abs(west.z) < 0.01, `west ${west.x},${west.z}`);
  // 下へ倒すと手前（南=+Z）へ向き直って進む
  const back = run({ stick: { x: 0, y: -0.5 }, camHeadingDeg: 0 }, 0.1);
  const st = back.st; let z = back.z, last;
  for (let t = 0; t < 2; t += 1 / 60) { last = updateWalk(st, { stick: { x: 0, y: 0.5 }, camHeadingDeg: 0 }, 1 / 60); z += last.dz; }
  assert.ok(z > 0.5, `toward camera ${z}`);
  // 指を離す（入力なし）と止まる
  const st2 = createWalkState(0); st2.speed = RUN_SPEED;
  let last2;
  for (let t = 0; t < 2; t += 1 / 60) last2 = updateWalk(st2, {}, 1 / 60);
  assert.equal(last2.speed, 0);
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
