// walkstick1: 徒歩レバー（倒し量で歩く→走る）＋HUD整理（☰メニュー）の再発防止
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { stickVector, walkSpeedForStick, stepStickSpeed, turnTowardDeg }
  from '../src/walk-stick.js';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

// デッドゾーン内は無入力
assert.equal(stickVector(3, -3, 60).mag, 0);
// 上倒し=角度0、右倒し=90、左倒し=-90、下倒し=180
assert.ok(near(stickVector(0, -60, 60).angleDeg, 0));
assert.ok(near(stickVector(60, 0, 60).angleDeg, 90));
assert.ok(near(stickVector(-60, 0, 60).angleDeg, -90));
assert.ok(near(Math.abs(stickVector(0, 60, 60).angleDeg), 180));
// 全開で mag=1、ノブ座標は半径で頭打ち
const full = stickVector(200, 0, 60);
assert.ok(near(full.mag, 1) && near(full.x, 1) && near(full.y, 0));
// 倒し量→速度: 少しで歩き、半分でジョグ、全開で従来上限6.8
assert.equal(walkSpeedForStick(0), 0);
assert.ok(walkSpeedForStick(0.25) > 0.8 && walkSpeedForStick(0.25) < 1.6, 'small tilt walks');
assert.ok(walkSpeedForStick(0.5) > 2.1 && walkSpeedForStick(0.5) < 3.4, 'half tilt jogs');
assert.ok(near(walkSpeedForStick(1), 6.8));
// 加減速制限
assert.ok(stepStickSpeed(0, 6.8, 0.1) <= 0.45 + 1e-9);
assert.equal(stepStickSpeed(6.8, 0, 2), 0);
// 最短回りで向き直る
assert.equal(turnTowardDeg(350, 10, 5), 355);
assert.equal(turnTowardDeg(10, 350, 5), 5);
assert.equal(turnTowardDeg(0, 90, 200), 90);

const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
assert.ok(index.includes('id="walkStick"') && index.includes('id="walkKnob"'), 'stick DOM');
assert.ok(index.includes('id="menuBtn"'), 'menu button');
assert.ok(index.includes('#roadBtns.open{display:flex}'), 'menu panel toggle CSS');
assert.ok(index.includes('main.js?v=openworldlife1'), 'cache bust');
assert.ok(main.includes("from './walk-stick.js?v=walkstick1'"), 'stick module import');
assert.ok(main.includes('syncWalkControls()'), 'stick visibility sync');
assert.ok(!main.includes('stepWalkSpeed'), 'old button walk removed');
assert.ok(!index.includes('photoBtn'), 'photo feature stays deleted');
console.log('walkstick.test.mjs OK');
