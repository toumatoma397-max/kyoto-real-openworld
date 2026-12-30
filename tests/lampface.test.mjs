// lampface1: 元モデルのライト面抽出（GT-R・ニンジャ共通）
import { classifyLampFace, extractLampFaces, GTR_LAMP_CRITERIA, BIKE_LAMP_CRITERIA } from '../src/lamps.js';
import assert from 'node:assert';

// GT-R: ヘッドライト面（実測重心付近の明るい無彩色・前部左右端）
assert.equal(classifyLampFace([0.88, 0.65, -1.77], [0.99, 0.99, 1.0], GTR_LAMP_CRITERIA), 'head');
assert.equal(classifyLampFace([-0.68, 0.41, -2.12], [0.9, 0.9, 0.92], GTR_LAMP_CRITERIA), 'head'); // デイライト
// ドアハンドルの銀（中部）は拾わない
assert.equal(classifyLampFace([0.9, 0.85, 0.3], [0.95, 0.95, 0.95], GTR_LAMP_CRITERIA), null);
// 黒いボディは拾わない
assert.equal(classifyLampFace([0.7, 0.7, -1.9], [0.05, 0.05, 0.06], GTR_LAMP_CRITERIA), null);
// テール丸型4灯（後端の赤）
assert.equal(classifyLampFace([0.51, 0.86, 2.17], [0.99, 0.52, 0.48], GTR_LAMP_CRITERIA), 'tail');
assert.equal(classifyLampFace([-0.64, 0.84, 2.12], [0.97, 0.15, 0.16], GTR_LAMP_CRITERIA), 'tail');
// 前部の赤（無い想定）はテールにしない
assert.equal(classifyLampFace([0.5, 0.8, -2.0], [0.9, 0.1, 0.1], GTR_LAMP_CRITERIA), null);

// ニンジャ: 左右2灯（前カウル内・明るい無彩色）
assert.equal(classifyLampFace([0.1, 0.74, -0.72], [0.77, 0.78, 0.78], BIKE_LAMP_CRITERIA), 'head');
assert.equal(classifyLampFace([-0.12, 0.75, -0.74], [0.75, 0.75, 0.75], BIKE_LAMP_CRITERIA), 'head');
// ミラー（y>0.92）は拾わない
assert.equal(classifyLampFace([0.13, 0.97, -0.58], [0.75, 0.75, 0.77], BIKE_LAMP_CRITERIA), null);
// 緑のアクセント（彩度高）は拾わない
assert.equal(classifyLampFace([0.1, 0.74, -0.72], [0.2, 0.9, 0.3], BIKE_LAMP_CRITERIA), null);
// テールランプ（後端の赤）
assert.equal(classifyLampFace([0.08, 0.97, 0.79], [0.71, 0.22, 0.21], BIKE_LAMP_CRITERIA), 'tail');
// マフラー銀（低位置）は拾わない
assert.equal(classifyLampFace([0.2, 0.45, 0.84], [0.8, 0.8, 0.8], BIKE_LAMP_CRITERIA), null);

// 抽出: 合成メッシュ（head面1・tail面1・黒面1）+ 合成テクスチャ
const part = {
  positions: new Float32Array([
    0.8, 0.6, -1.8, 0.9, 0.6, -1.8, 0.85, 0.7, -1.8, // head
    0.5, 0.85, 2.17, 0.6, 0.85, 2.17, 0.55, 0.95, 2.17, // tail
    0, 0.5, 0, 0.1, 0.5, 0, 0.05, 0.6, 0, // body
  ]),
  normals: new Float32Array([0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
  uvs: new Float32Array([0, 0, 0.1, 0, 0.05, 0.1, 0.9, 0.9, 1, 0.9, 0.95, 1, 0.5, 0.5, 0.6, 0.5, 0.55, 0.6]),
  indices: new Uint32Array([0, 1, 2, 3, 4, 5, 6, 7, 8]),
};
const img = { data: new Uint8ClampedArray(4 * 4 * 4), width: 4, height: 4 };
const setPx = (x, y, r, g, b) => { const o = (y * 4 + x) * 4; img.data.set([r, g, b, 255], o); };
setPx(0, 0, 255, 255, 255); // head UV重心付近
setPx(3, 3, 240, 40, 40); // tail UV重心付近
const faces = extractLampFaces(part, img, GTR_LAMP_CRITERIA, 0.004);
assert.equal(faces.head.count, 1, 'head 1 face');
assert.equal(faces.tail.count, 1, 'tail 1 face');
assert(Math.abs(faces.head.centroid[2] + 1.8) < 0.01, 'head centroid z');
assert(Math.abs(faces.tail.centroid[2] - 2.17) < 0.01, 'tail centroid z');
// 法線方向へ4mm浮く（チカチカ対策）
assert(Math.abs(faces.head.positions[2] - (-1.804)) < 1e-6, 'head offset along normal');
assert(Math.abs(faces.tail.positions[2] - 2.174) < 1e-6, 'tail offset along normal');
assert.equal(faces.head.indices.length, 3);
console.log('lampface ok');
