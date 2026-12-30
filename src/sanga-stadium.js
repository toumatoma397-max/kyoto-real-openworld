// サンガスタジアム by KYOCERA 外観（仮置き）。
// ChatGPT仕様（外観のみ・楕円・紫シート・照明4基・屋根リング・入口4か所・
// 「SANGA STADIUM」文字）をもとに Muse が自前実装。ChatGPT版コードは
// 取得できなかったため（requests/chatgpt_night_2026-12-30.md）、届けば差し替え判断。
// 位置・外形はOSM relation/10147979 の実footprint（158.6m×188.4m、
// 中心(231.6,-98.6)）に合わせ、ChatGPT提示寸法204m×149mは使っていない。
// 高さ・色・細部は推定。シンボル建築の精密化は本来Claude担当。
export const SANGA_ID = 'relation/10147979';
const mesh = () => ({ positions: [], normals: [], uvs: [], indices: [] });

export function buildSangaStadium(world) {
  const b = world.buildings.find((x) => String(x.id) === SANGA_ID);
  if (!b) return null;
  const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  const rx = (b.maxX - b.minX) / 2, rz = (b.maxZ - b.minZ) / 2;
  const gy = world.tri(cx, cz);
  const rot = 0.062; // ピッチ長軸の傾き（内周リングから）
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const SEG = 56;
  // 角丸長方形（superellipse）でfootprintに寄せる
  const ring = (scale, y) => Array.from({ length: SEG }, (_, i) => {
    const a = i / SEG * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a), e = 0.62;
    const lx = Math.sign(c) * Math.abs(c) ** e * rx * scale;
    const lz = Math.sign(s) * Math.abs(s) ** e * rz * scale;
    return [cx + lx * cos - lz * sin, gy + y, cz + lx * sin + lz * cos];
  });
  const kinds = { sangaWall: mesh(), sangaGlass: mesh(), sangaRoof: mesh(),
    sangaPurple: mesh(), sangaPitch: mesh(), sangaSteel: mesh() };
  const band = (m, r0, r1, flip = false) => {
    for (let i = 0; i < SEG; i++) {
      const j = (i + 1) % SEG;
      const a = r0[i], b2 = r0[j], c = r1[j], d = r1[i];
      const ux = b2[0] - a[0], uz = b2[2] - a[2];
      const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
      let nx = uz * vy, ny = uz * vx - ux * vz, nz = -ux * vy;
      // 外向き（中心から離れる向き）にそろえる
      const mx = (a[0] + c[0]) / 2 - cx, mz = (a[2] + c[2]) / 2 - cz;
      if ((nx * mx + nz * mz > 0) === flip) { nx = -nx; ny = -ny; nz = -nz; }
      const nl = Math.hypot(nx, ny, nz) || 1;
      const q = m.positions.length / 3;
      for (const p of [a, b2, c, d]) {
        m.positions.push(...p);
        m.normals.push(nx / nl, ny / nl, nz / nl);
        m.uvs.push(p[0] / 8, p[1] / 8);
      }
      if (flip) m.indices.push(q, q + 2, q + 1, q, q + 3, q + 2);
      else m.indices.push(q, q + 1, q + 2, q, q + 2, q + 3);
    }
  };
  // 外壁: コンクリート下部 / ガラス帯 / 上部パネル
  band(kinds.sangaWall, ring(1.0, -0.3), ring(1.0, 5.5));
  band(kinds.sangaGlass, ring(1.005, 5.5), ring(1.005, 10.5));
  band(kinds.sangaWall, ring(1.0, 10.5), ring(0.99, 16.5));
  // 屋根リング: 外周から内側へ緩く上がる
  band(kinds.sangaRoof, ring(1.03, 16.5), ring(0.66, 21.5));
  band(kinds.sangaRoof, ring(0.66, 21.5), ring(0.63, 20.6), true);
  // 観客席（紫）: 屋根内縁からピッチへ下る
  band(kinds.sangaPurple, ring(0.63, 20.6), ring(0.52, 9.0), true);
  band(kinds.sangaPurple, ring(0.52, 9.0), ring(0.47, 2.0), true);
  // ピッチ
  {
    const r = ring(0.47, 0.4);
    const q = kinds.sangaPitch.positions.length / 3;
    kinds.sangaPitch.positions.push(cx, gy + 0.4, cz);
    kinds.sangaPitch.normals.push(0, 1, 0);
    kinds.sangaPitch.uvs.push(0, 0);
    for (const p of r) {
      kinds.sangaPitch.positions.push(...p);
      kinds.sangaPitch.normals.push(0, 1, 0);
      kinds.sangaPitch.uvs.push(p[0] / 10, p[2] / 10);
    }
    for (let i = 0; i < SEG; i++) kinds.sangaPitch.indices.push(q, q + 1 + (i + 1) % SEG, q + 1 + i);
  }
  // 照明4基（四隅の屋根上）＋入口4か所（ガラス帯の下に暗い開口）
  const box = (m, px, py, pz, sx, sy, sz, yaw) => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const P = (x, y, z) => [px + x * c + z * s, py + y, pz - x * s + z * c];
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const faces = [
      [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz], [0, 0, 1]],
      [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz], [0, 0, -1]],
      [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz], [1, 0, 0]],
      [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz], [-1, 0, 0]],
      [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz], [0, 1, 0]],
    ];
    for (const [a, b2, c2, d, n] of faces) {
      const q = m.positions.length / 3;
      for (const p of [a, b2, c2, d]) {
        const w = P(...p);
        m.positions.push(...w);
        m.normals.push(n[0] * c + n[2] * s, n[1], -n[0] * s + n[2] * c);
        m.uvs.push(w[0] / 8, w[1] / 8);
      }
      m.indices.push(q, q + 1, q + 2, q, q + 2, q + 3);
    }
  };
  for (const [fx, fz] of [[-0.78, -0.78], [0.78, -0.78], [0.78, 0.78], [-0.78, 0.78]]) {
    const lx = fx * rx, lz = fz * rz;
    const px = cx + lx * cos - lz * sin, pz = cz + lx * sin + lz * cos;
    box(kinds.sangaSteel, px, gy + 23.5, pz, 7, 3.2, 0.8, Math.atan2(fx, fz));
    box(kinds.sangaSteel, px, gy + 21.2, pz, 0.6, 2.2, 0.6, 0);
  }
  for (const [fx, fz, yaw] of [[0, 1, 0], [0, -1, 0], [1, 0, Math.PI / 2], [-1, 0, Math.PI / 2]]) {
    const lx = fx * rx * 1.01, lz = fz * rz * 1.01;
    const px = cx + lx * cos - lz * sin, pz = cz + lx * sin + lz * cos;
    box(kinds.sangaGlass, px, gy + 2.6, pz, 10, 5.2, 0.6, yaw + rot);
  }
  let tris = 0;
  for (const m of Object.values(kinds)) tris += m.indices.length / 3;
  return { kinds, tris, center: [cx, cz], groundY: gy, south: [cx, gy + 13.5, cz + rz + 0.4] };
}
