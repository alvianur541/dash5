const { test } = require('node:test');
const assert = require('node:assert/strict');
const esbuild = require('esbuild');
const Module = require('node:module');
const output = esbuild.buildSync({ entryPoints: ['src/lib/liveAudio.ts'], bundle: true, platform: 'node', format: 'cjs', write: false }).outputFiles[0].text;
const mod = new Module('live-audio'); mod._compile(output, 'live-audio');
const { pcm16, createMonoResampler } = mod.exports;
const resampleMono = (channels, rate) => createMonoResampler(rate)(channels);
test('streamed callback resampling preserves sample clock and chunk boundaries', () => {
 for (const rate of [44100, 48000]) {
  const input = Float32Array.from({length: 2048 * 100}, (_, i) => Math.sin(i / 37));
  const push = createMonoResampler(rate);
  const chunks = [];
  for (let i = 0; i < input.length; i += 2048) chunks.push(...push([input.subarray(i, i + 2048)]));
  assert.equal(chunks.length, Math.floor(input.length * 16000 / rate));
  assert.deepEqual(new Float32Array(chunks), resampleMono([input], rate));
 }
});
test('direct live socket uses only configured HTTPS backend path without URL credentials', () => {
 assert.equal(mod.exports.liveSocketUrl('https://app.dash5.id/', 'https://backend.run.app'), 'wss://backend.run.app/v1/live');
 assert.equal(mod.exports.liveSocketUrl('http://localhost:3000/'), 'ws://localhost:3000/api/v1/live');
 assert.throws(() => mod.exports.liveSocketUrl('https://app.dash5.id/', 'http://backend.run.app'));
 assert.throws(() => mod.exports.liveSocketUrl('https://app.dash5.id/', 'https://backend.run.app/?token=bad'));
});
test('echo gate blocks mic while AI audio plays and for a short tail after', () => {
  const g = mod.exports.createEchoGate(400);
  assert.equal(g.open(1000), true);
  g.speakingUntil(2000);
  assert.equal(g.open(1500), false);
  assert.equal(g.open(2300), false);
  assert.equal(g.open(2401), true);
  g.speakingUntil(5000); g.cut(3000);
  assert.equal(g.open(3001), true);
});
test('barge-in: sustained speech over the echo threshold cuts in, short noise and quiet echo do not', () => {
  const { createBargeIn, rms, BARGE_IN } = mod.exports;
  const feedRun = (levels, step = 43) => { const b = createBargeIn(); let t = 1000; return levels.map(l => b.feed(l, t += step)); };
  assert.ok(!feedRun(Array(20).fill(0.02)).some(Boolean), 'gema pelan yang lolos AEC tidak memotong');
  assert.ok(!feedRun([0.2, 0.2, 0.2, 0.01, 0.01, 0.01, 0.01, 0.2, 0.2]).some(Boolean), 'bunyi pendek (ketukan, klakson) tidak memotong');
  const talk = feedRun(Array(12).fill(0.12));
  assert.ok(talk.some(Boolean) && talk.findIndex(Boolean) * 43 >= BARGE_IN.holdMs - 43, 'bicara ±0,3 dtk memotong');
  assert.ok(feedRun([0.12, 0.12, 0.12, 0.03, 0.12, 0.12, 0.12, 0.12, 0.12]).some(Boolean), 'jeda antarsuku kata tidak mereset');
  assert.equal(rms(new Float32Array([0.5, -0.5])), 0.5);
  assert.equal(rms(new Float32Array(0)), 0);
});
test('Live bar has no manual "Sela" button; the hook cuts in from the microphone', () => {
  const fs = require('node:fs');
  const bar = fs.readFileSync('src/components/LiveVoice.tsx', 'utf8');
  assert.doesNotMatch(bar, /Sela jawaban|live-cut|onInterrupt/);
  assert.match(bar, /Bicara saja untuk menyela/);
  const hook = fs.readFileSync('src/hooks/useLiveVoice.ts', 'utf8');
  assert.match(hook, /barge\.feed\(rms\(chunk\), now\)/);
  assert.match(hook, /if \(playing\.size\) interruptRef\.current\(\); else gate\.cut\(now\)/);
  assert.match(hook, /pending\.push\(\.\.\.preroll\.splice\(0\)\)/);
});
test('resamples stereo 48k to mono 16k and clamps little-endian PCM', () => {
 const a = new Float32Array(1920).fill(1); const b = new Float32Array(1920).fill(-1);
 assert.equal(resampleMono([a, b], 48000).length, 640);
 assert.ok(resampleMono([a, b], 48000).every(x => x === 0));
 assert.deepEqual([...pcm16(new Float32Array([-2, 0, 2]))], [0, 128, 0, 0, 255, 127]);
});

test('Live playback goes through a boost and a limiter before the speaker', () => {
  const chain = [];
  const node = name => ({ name, gain: { value: 0 }, threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 }, attack: { value: 0 }, release: { value: 0 },
    connect(next) { chain.push(`${name}->${next.name}`); return next; } });
  const ctx = { destination: node('speaker'), createGain: () => node('boost'), createDynamicsCompressor: () => node('limit') };
  const out = mod.exports.louderOutput(ctx);
  assert.equal(out.name, 'boost');
  assert.deepEqual(chain, ['boost->limit', 'limit->speaker']);
  assert.ok(out.gain.value > 1);
});

test('jawaban suara panjang yang datang cepat tidak memutus Live', () => {
  const hook = require('node:fs').readFileSync(require('node:path').join(__dirname, '../hooks/useLiveVoice.ts'), 'utf8');
  assert.ok(Number(/MAX_AUDIO_QUEUE_SEC = (\d+)/.exec(hook)?.[1]) >= 120);
  assert.match(hook, /type: 'stop', reason/);
});
