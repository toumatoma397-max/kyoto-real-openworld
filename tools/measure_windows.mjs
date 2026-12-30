// 亀岡駅窓・京都駅窓の三角形数/描画回数を測る（性能予算の記録用）
import fs from 'node:fs';
import path from 'node:path';
import { buildWorld } from '../src/world.js';
import { buildBuildings } from '../src/buildings.js';
import { buildRoadside, createRoadsideLoader } from '../src/roadside.js';
import { buildSangaStadium } from '../src/sanga-stadium.js';
import { createCityLoader } from '../src/city.js';

const fetchJson = async (url) =>
  JSON.parse(fs.readFileSync(path.resolve(url.replace('./', '').split('?')[0]), 'utf8'));
const city = createCityLoader(fetchJson);
await city.init();
const rsLoader = createRoadsideLoader(fetchJson);
const count = (chunks) => {
  let tris = 0, draws = 0;
  for (const c of chunks.values()) for (const m of Object.values(c)) {
    const t = m.indices.length / 3;
    tris += t;
    if (t > 0) draws++;
  }
  return { tris, draws };
};
for (const [name, cx, cz] of [['亀岡駅', 0, 0], ['京都駅', 32, 7]]) {
  const world = buildWorld(await city.getWindow(cx, cz), { cx, cz });
  const w = count(world.chunks);
  const b = buildBuildings(world, 500);
  const bc = count(b.chunks);
  const rs = buildRoadside(world, await rsLoader.getWindow(cx, cz));
  const sanga = buildSangaStadium(world);
  console.log(name, 'world', w, 'buildings', bc, 'roadside', rs.stats.tris, rs.stats.draws,
    'sanga', sanga ? sanga.tris : 0,
    'total tris', w.tris + bc.tris + rs.stats.tris + (sanga ? sanga.tris : 0),
    'total draws', w.draws + bc.draws + rs.stats.draws + (sanga ? 7 : 0));
  console.log('  buildings stats', b.stats);
  console.log('  roadside stats', rs.stats);
}
