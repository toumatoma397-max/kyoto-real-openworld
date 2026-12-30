// audiofix2: スマホで音が出ない対策の検証（透摩実機 2026-12-31）。
// - iOSサイレントスイッチ対策（audioSession.type='playback'）
// - touchend/clickでも開始、無音バッファunlock、割り込み後の復帰試行
// - スマホスピーカーで聞こえる音量（従来ゲインは小さすぎた）
// - 設定「音テスト」用の playTestTone / state
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/speedfx.js', import.meta.url), 'utf8');
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
assert.ok(src.includes("audioSession.type = 'playback'"), 'playback session missing');
assert.ok(main.includes('音テスト'), 'test button missing in settings');
assert.ok(main.includes('speedfx.js?v=audiofix2'), 'cache bust missing');

const listeners = {};
const param = () => ({ value: 0, setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
const node = () => ({ gain: param(), frequency: param(), Q: param(), pan: param(), threshold: param(), ratio: param(), type: '', buffer: null, loop: false, playbackRate: param(), connect() {}, start() {}, stop() {} });
let resumeCalls = 0, bufferStarts = 0;
class MockAC {
  constructor() { this.state = 'suspended'; this.sampleRate = 8000; this.currentTime = 0; this.destination = {}; }
  createGain() { return node(); }
  createBiquadFilter() { return node(); }
  createOscillator() { return node(); }
  createBufferSource() { const n = node(); n.start = () => { bufferStarts++; }; return n; }
  createStereoPanner() { return node(); }
  createDynamicsCompressor() { return node(); }
  createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
  resume() { resumeCalls++; this.state = 'running'; return Promise.resolve(); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }
  close() { return Promise.resolve(); }
}
const audioSession = {};
globalThis.window = {
  AudioContext: MockAC,
  navigator: { audioSession },
  addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
};
globalThis.document = { hidden: false, addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); } };

const { createEngineAudio, audioParams, rainParams } = await import('../src/speedfx.js');

// 音量: アイドルでもスマホで聞こえる水準、雨音も同様
assert.ok(audioParams(0, false).engGain >= 0.1, `idle engGain too low: ${audioParams(0, false).engGain}`);
assert.ok(audioParams(100, true).engGain > audioParams(0, false).engGain);
assert.ok(rainParams(0.75).lowGain >= 0.12, 'rain too quiet');

const audio = createEngineAudio();
assert.strictEqual(audio.state, '未開始');
assert.ok(listeners.touchend && listeners.click && listeners.pointerdown, 'unlock listeners missing');
listeners.touchend.forEach((fn) => fn()); // タップ終了でも開始できる
await new Promise((r) => setTimeout(r, 10));
assert.strictEqual(audioSession.type, 'playback', 'silent switch対策が効いていない');
assert.ok(bufferStarts > 0, 'unlock buffer not played');
assert.strictEqual(audio.state, '再生中');

// 割り込みで止まっても update が復帰を試みる
audio.update(10, true);
const before = resumeCalls;
// ctxを直接触れないので visibilitychange経由でsuspend→復帰を確認
globalThis.document.hidden = true;
listeners.visibilitychange.forEach((fn) => fn());
await new Promise((r) => setTimeout(r, 10));
globalThis.document.hidden = false;
listeners.visibilitychange.forEach((fn) => fn());
await new Promise((r) => setTimeout(r, 10));
assert.ok(resumeCalls > before, 'resume after interruption not attempted');
assert.strictEqual(audio.state, '再生中');

// テスト音: 状態を返し、例外を出さない
assert.strictEqual(audio.playTestTone(), '再生中');
assert.strictEqual(audio.toggleMute(), true);
assert.strictEqual(audio.state, 'ミュート中');
assert.strictEqual(audio.toggleMute(), false);
console.log('audiofix2 test PASS');
