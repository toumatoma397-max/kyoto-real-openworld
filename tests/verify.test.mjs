// verify1: 実機検証フェーズの回帰防止。
// 窓切替でMesh GPUバッファ/都度生成素材を解放すること、推定配置が
// 既定OFFのままであること、主要モジュールの参照が欠けていないこと。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

assert.ok(main.includes('function destroyMeshEntity'), 'mesh disposal helper');
assert.ok(main.includes('mi.mesh?.destroy()'), 'GPU buffer freed on window switch');
assert.ok(main.includes('destroyedOwn'), 'shared material double-destroy guard');
for (const list of ['roadsideEntities', 'windowEntities', 'landmarkEntities', 'crossingEntities'])
  assert.ok(main.includes(`for (const e of ${list}) destroyMeshEntity(e);`), `${list} disposed via helper`);
assert.ok(!/for \(const e of (roadside|window|landmark|crossing)Entities\) e\.destroy\(\);/.test(main),
  'no bare entity destroy left for window meshes');
assert.ok(main.includes("localStorage.getItem('kr-estimated') === 'on'"), 'estimated placement default OFF');
assert.ok(main.includes("localStorage.getItem('kr-crossing') === 'on'"), 'crossing equipment default OFF');
assert.ok(index.includes('main.js?v=treeleaf1'), 'treeleaf1 cache bust (treealt code retained)');

// import参照の欠落チェック（起動エラー防止）
for (const f of ['index.html', ...fs.readdirSync(path.join(root, 'src')).filter((x) => x.endsWith('.js')).map((x) => `src/${x}`)]) {
  const s = fs.readFileSync(path.join(root, f), 'utf8');
  for (const m of s.matchAll(/(?:from\s+|src=)['"](\.[^'"]+)['"]/g)) {
    const p = path.normalize(path.join(root, path.dirname(f), m[1].split('?')[0]));
    assert.ok(fs.existsSync(p), `${f} -> ${m[1]} exists`);
  }
}
console.log('verify.test PASS');
