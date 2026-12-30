// 元3Dモデルのライト面そのものを光らせる（lampface1、透摩指摘
// 「もとある3dモデルのところにあるライトを光らすことはむりなん？」対応）。
// 追加レンズを浮かせるのではなく、車体メッシュからテクスチャ色で
// ヘッドライト（明るい無彩色）・テールランプ（赤）の面だけを抽出し、
// 同じ形状・同じUVの発光面を法線方向へ数mmだけ浮かせて重ねる。
// 抽出条件は実アセット（light/mid/full全版）で面数・重心を実測して決めた。
// 位置範囲はドアハンドル・銀トリム等の誤抽出を避けるための車種別ゲート。

export const GTR_LAMP_CRITERIA = {
  // ヘッドライト＋デイライト: 前部・左右端寄り・明るい無彩色
  head: { bright: 0.8, sat: 0.12, zMax: -1.3, yMin: 0.3, yMax: 0.98, absXMin: 0.4 },
  // 丸型4灯テール: 後端の赤
  tail: { red: 0.25, zMin: 1.9 },
};
export const BIKE_LAMP_CRITERIA = {
  // 左右2灯: 前カウル内・明るい無彩色（ミラーはy>0.92で除外）
  head: { bright: 0.6, sat: 0.09, zMax: -0.55, yMin: 0.58, yMax: 0.92, absXMax: 0.23 },
  // テールランプ: テール後端の赤
  tail: { red: 0.28, zMin: 0.6, yMin: 0.85 },
};

// 面の重心位置と重心UVのテクスチャ色から head/tail/null を判定（純粋関数）
export function classifyLampFace(cent, rgb, criteria) {
  const [x, y, z] = cent;
  const bright = Math.max(rgb[0], rgb[1], rgb[2]);
  const sat = bright - Math.min(rgb[0], rgb[1], rgb[2]);
  const red = rgb[0] - Math.max(rgb[1], rgb[2]);
  const h = criteria.head, t = criteria.tail;
  if (bright > h.bright && sat < h.sat && z < h.zMax && y > h.yMin && y < h.yMax
    && (h.absXMin === undefined || Math.abs(x) > h.absXMin)
    && (h.absXMax === undefined || Math.abs(x) < h.absXMax)) return 'head';
  if (red > t.red && z > t.zMin && (t.yMin === undefined || y > t.yMin)) return 'tail';
  return null;
}

// part {positions,normals,uvs,indices} と画像ピクセル {data,width,height}
// （RGBA、行優先、UVのvは画像上端=0）からライト面を抽出する。
// 戻り値 {head, tail} 各 {positions,normals,uvs,indices,count,centroid}。
// 頂点は法線方向へ offsetM だけ浮かせ、元面とのチカチカを避ける。
export function extractLampFaces(part, image, criteria, offsetM = 0.004) {
  const { positions, normals, uvs, indices } = part;
  const { data, width, height } = image;
  const buckets = { head: [], tail: [] };
  for (let t = 0; t < indices.length; t += 3) {
    const vs = [indices[t], indices[t + 1], indices[t + 2]];
    const cent = [0, 0, 0], cuv = [0, 0];
    for (const v of vs) {
      cent[0] += positions[v * 3] / 3; cent[1] += positions[v * 3 + 1] / 3;
      cent[2] += positions[v * 3 + 2] / 3;
      cuv[0] += uvs[v * 2] / 3; cuv[1] += uvs[v * 2 + 1] / 3;
    }
    const px = Math.min(width - 1, Math.max(0, Math.round(cuv[0] * (width - 1))));
    const py = Math.min(height - 1, Math.max(0, Math.round(cuv[1] * (height - 1))));
    const o = (py * width + px) * 4;
    const kind = classifyLampFace(cent,
      [data[o] / 255, data[o + 1] / 255, data[o + 2] / 255], criteria);
    if (kind) buckets[kind].push(vs);
  }
  const build = (tris) => {
    const pos = new Float32Array(tris.length * 9);
    const nrm = new Float32Array(tris.length * 9);
    const uv = new Float32Array(tris.length * 6);
    const idx = new Uint32Array(tris.length * 3);
    const centroid = [0, 0, 0];
    tris.forEach((vs, ti) => {
      vs.forEach((v, k) => {
        const n = ti * 3 + k;
        for (let a = 0; a < 3; a++) {
          pos[n * 3 + a] = positions[v * 3 + a] + normals[v * 3 + a] * offsetM;
          nrm[n * 3 + a] = normals[v * 3 + a];
          centroid[a] += positions[v * 3 + a] / (tris.length * 3);
        }
        uv[n * 2] = uvs[v * 2]; uv[n * 2 + 1] = uvs[v * 2 + 1];
        idx[n] = n;
      });
    });
    return { positions: pos, normals: nrm, uvs: uv, indices: idx, count: tris.length, centroid };
  };
  return { head: build(buckets.head), tail: build(buckets.tail) };
}

// ブラウザ用: 読み込み済みImageからピクセルを取り出す
export function imagePixels(img) {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth || img.width;
  c.height = img.naturalHeight || img.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, c.width, c.height);
  return { data: d.data, width: c.width, height: c.height };
}

// 発光面エンティティを作る。textureは車体と同じもの（emissiveMapで元の
// ライトの色・模様のまま光る）。level制御は呼び出し側がmat.emissiveを写す。
export function makeLampFace(pc, app, face, texture) {
  if (!face.count) return null;
  const mesh = new pc.Mesh(app.graphicsDevice);
  mesh.setPositions(face.positions);
  mesh.setNormals(face.normals);
  mesh.setUvs(0, face.uvs);
  mesh.setIndices(face.indices);
  mesh.update();
  const mat = Object.assign(new pc.StandardMaterial(), {
    useLighting: false, diffuse: new pc.Color(0, 0, 0),
    emissive: new pc.Color(0, 0, 0), emissiveMap: texture,
    cull: pc.CULLFACE_NONE, depthBias: -2, slopeDepthBias: -2,
  });
  mat.update();
  const e = new pc.Entity('lamp-face');
  e.addComponent('render', {
    meshInstances: [new pc.MeshInstance(mesh, mat)],
    castShadows: false, receiveShadows: false,
  });
  e.enabled = false; // 消灯時は描かない（昼は元の見た目そのまま）
  return { entity: e, mat };
}
