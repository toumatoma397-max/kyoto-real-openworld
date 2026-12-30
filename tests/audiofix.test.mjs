// audiofix1: iOS SafariでAudioContext開始がrejectしても
// 赤いエラーバナー（unhandledrejection）を出さず、無音で続行して
// 次のタップで再試行できることの検証（透摩実機 2026-12-30）。
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/speedfx.js', import.meta.url), 'utf8');
const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
// 裸の resume/suspend（Promiseを握らない呼び出し）が残っていない
for (const line of src.split('\n')) {
  if (/ctx\?\.(resume|suspend)\?\.\(\)/.test(line)) {
    assert.ok(line.includes('swallowAudioPromise'), `bare audio promise call: ${line.trim()}`);
  }
}
assert.ok(src.includes('swallowAudioPromise'), 'swallow helper missing');
// 二重対策: バナー側でも音声開始失敗は表示しない
assert.ok(index.includes('Failed to start the audio device'), 'banner filter missing');

// --- AudioContextモック: resumeが最初はreject、次は成功する ---
let resumeCalls = 0;
const listeners = {};
const param = () => ({ value: 0, setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
const node = () => ({ gain: param(), frequency: param(), Q: param(), pan: param(), type: '', buffer: null, loop: false, playbackRate: param(), connect() {}, start() {}, stop() {} });
class MockAC {
  constructor() { this.state = 'suspended'; this.sampleRate = 8000; this.currentTime = 0; this.destination = {}; }
  createGain() { return node(); }
  createBiquadFilter() { return node(); }
  createOscillator() { return node(); }
  createBufferSource() { return node(); }
  createStereoPanner() { return node(); }
  createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
  resume() {
    resumeCalls++;
    if (resumeCalls === 1) return Promise.reject(new Error('Failed to start the audio device'));
    this.state = 'running';
    return Promise.resolve();
  }
  suspend() { return Promise.reject(new Error('Failed to start the audio device')); }
  close() { return Promise.resolve(); }
}
globalThis.window = {
  AudioContext: MockAC,
  addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
};
globalThis.document = { hidden: false, addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); } };

let unhandled = null;
process.on('unhandledRejection', (e) => { unhandled = e; });

const { createEngineAudio, swallowAudioPromise } = await import('../src/speedfx.js');

// swallowAudioPromise 単体: rejectしても外へ出ない
swallowAudioPromise(Promise.reject(new Error('Failed to start the audio device')));
swallowAudioPromise(undefined);
swallowAudioPromise(null);

const audio = createEngineAudio();
const tap = () => listeners.pointerdown.forEach((fn) => fn());
tap(); // 1回目: resume reject → 無音で続行（例外なし）
await new Promise((r) => setTimeout(r, 10));
assert.strictEqual(resumeCalls, 1);
audio.update(10, true); // 止まっていても落ちない
assert.strictEqual(audio.playLanding(3), false);
tap(); // 2回目: 次のタップで再試行 → running
await new Promise((r) => setTimeout(r, 10));
assert.strictEqual(resumeCalls, 2, 'retry on next tap');
audio.update(10, true);
audio.setRain(0.75); audio.setAmbientEnabled(false); audio.setAmbientEnabled(true);
assert.strictEqual(audio.toggleMute(), true);
assert.strictEqual(audio.toggleMute(), false); // ミュート解除でも落ちない
// visibilitychange: suspend rejectも握る
globalThis.document.hidden = true;
listeners.visibilitychange.forEach((fn) => fn());
globalThis.document.hidden = false;
listeners.visibilitychange.forEach((fn) => fn());
await new Promise((r) => setTimeout(r, 10));

assert.strictEqual(unhandled, null, `unhandled rejection leaked: ${unhandled}`);
console.log('audiofix test PASS');
