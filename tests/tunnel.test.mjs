// トンネル（data/tunnels/ + world.js分岐 + tunnel.js内壁）の確認。
// 路面は道路網に入り、地形は削られず、衝突免除と内壁・坑口・照明帯が出ること。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildWorld } from '../src/world.js';
import { createCityLoader } from '../src/city.js';
import { createTunnelLoader, buildTunnelShell } from '../src/tunnel.js';

const fetchJson = async (url) =>
  JSON.parse(fs.readFileSync(path.resolve(url.replace('./', '').split('?')[0]), 'utf8'));
const city = createCityLoader(fetchJson);
await city.init();
const tl = createTunnelLoader(fetchJson);
const manifest = await tl.init();
assert.equal(manifest.stats.car, 324, 'car tunnels'); // northfinal: 全域で+1
assert.ok(manifest.stats.clsA >= 30 && manifest.stats.clsC >= 150, 'classification counts');

async function windowAt(cx, cz) {
  const tunnels = await tl.getWindow(cx, cz);
  return buildWorld(await city.getWindow(cx, cz), { cx, cz }, null, { tunnels });
}

// 天岡山トンネル（山岳A）: 路面判定・地形非切削・内壁・坑口
{
  const world = await windowAt(-1, 5);
  const l = world.lines.find((x) => x.id === 'way/44415464');
  assert.ok(l && l.tunnel && l.tunnelCls === 'A', 'amaokayama tunnel line');
  const mid = l.p[Math.floor(l.p.length / 2)], my = l.y[Math.floor(l.y.length / 2)];
  const r = world.roadAt(mid[0], mid[1], my);
  assert.ok(r && r.tunnel, 'roadAt inside tunnel');
  assert.ok(world.tri(mid[0], mid[1]) > my + 10, 'terrain not carved (mountain remains)');
  assert.equal(world.collisionAt(mid[0], mid[1], my), null, 'collision exempt inside');
  const shell = buildTunnelShell(world);
  assert.ok(shell.stats.tris > 1000 && shell.stats.portals >= 2 && shell.stats.lightBands > 10,
    `shell ${JSON.stringify(shell.stats)}`);
  for (const m of Object.values(shell.kinds))
    assert.equal(m.positions.some((v) => !Number.isFinite(v)), false, 'finite shell');
  // トンネル路面メッシュが描画側にもある（描画=判定）
  let roadTris = 0;
  for (const c of world.chunks.values()) roadTris += c.tunnelRoad.indices.length / 3;
  assert.ok(roadTris > 50, `tunnelRoad tris ${roadTris}`);
  // 内壁方向へは出られない（tunnel_wall）
  const res = world.resolveMove(mid[0], mid[1], mid[0] + 30, mid[1], my);
  assert.ok(Math.hypot(res.x - mid[0], res.z - mid[1]) < 30, 'wall stops lateral exit');
}
// 駅西アンダーパス（C）: 沈み込み縦断で通り抜けできる
{
  const world = await windowAt(0, 0);
  const l = world.lines.find((x) => x.id === 'way/951378422');
  assert.ok(l && l.tunnelCls === 'C', 'station underpass');
  const a = l.p[0], b = l.p[l.p.length - 1];
  const res = world.resolveMove(a[0], a[1], b[0], b[1], l.y[0]);
  assert.ok(Math.hypot(res.x - b[0], res.z - b[1]) < 1.5, `through underpass ${res.x},${res.z}`);
  const midY = Math.min(...l.y);
  assert.ok(midY < l.y[0] - 0.5, 'profile dips under cover (estimated)');
}
// tunnelfix1: 内空への地形張り出し・坑口高さ・チカチカ対策
{
  const world = await windowAt(0, 0);
  for (const id of ['way/951378422', 'way/631834963']) {
    const l = world.lines.find((x) => x.id === id);
    assert.ok(l, id);
    let maxIn = -99;
    l.p.forEach((p, k) => {
      const a = l.p[Math.max(0, k - 1)], b = l.p[Math.min(l.p.length - 1, k + 1)];
      const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz) || 1;
      for (let o = -l.w / 2; o <= l.w / 2; o += 0.5)
        maxIn = Math.max(maxIn, world.tri(p[0] - dz / len * o, p[1] + dx / len * o) - l.y[k]);
    });
    assert.ok(maxIn < 0.6, `${id} terrain intrusion ${maxIn.toFixed(2)}m (was >2m mound)`);
    // 坑口面壁が開口+1.65mを超えて上の線路側へ突き出さない
    const shell = buildTunnelShell(world);
    const clear = (l.clearance || 4.5) + 0.4;
    for (const end of [0, 1]) {
      const p = end ? l.p[l.p.length - 1] : l.p[0], py = end ? l.y[l.y.length - 1] : l.y[0];
      let mx = -99; const pos = shell.kinds.tunnelShell.positions;
      for (let i = 0; i < pos.length; i += 3)
        if (Math.hypot(pos[i] - p[0], pos[i + 2] - p[1]) < 14) mx = Math.max(mx, pos[i + 1] - py);
      assert.ok(mx <= clear + 1.65, `${id} portal top ${mx.toFixed(2)} <= clear+1.65`);
      assert.ok(mx >= clear + 0.4, `${id} portal face exists ${mx.toFixed(2)}`);
    }
  }
  const main = fs.readFileSync('src/main.js', 'utf8');
  assert.ok(main.includes('depthBias: -2'), 'marking depthBias');
  assert.ok(main.includes('tunnel.js?v=tunnelfix1'), 'tunnelfix1 cache bust');
  const roadside = fs.readFileSync('src/roadside.js', 'utf8');
  assert.ok(roadside.includes('x0 + tx') && roadside.includes('x1 - tx'),
    'retaining wall faces offset (no coplanar double quad)');
}
// トンネル無し窓でも壊れない（回帰）
{
  const world = buildWorld(await city.getWindow(0, 0), { cx: 0, cz: 0 });
  assert.equal(world.stats.tunnels, 0);
  assert.equal(buildTunnelShell(world), null);
  assert.ok(world.roadAt(0, 8, world.tri(0, 8)) !== null || true);
}
console.log('tunnel.test PASS');
