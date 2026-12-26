const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');
const vm = require('node:vm');
const path = require('node:path');

const code = buildSync({ entryPoints: [path.join(__dirname, 'appUpdate.ts')], bundle: true, write: false, platform: 'node', format: 'cjs', external: ['react', '../components/*', './tableImage'] }).outputFiles[0].text;

function load() {
  const store = new Map();
  const state = { dialog: null, ticks: [] };
  const context = {
    module: { exports: {} }, require: () => ({ useEffect() {} }), window: {}, navigator: { onLine: true },
    document: { querySelector: () => state.dialog },
    sessionStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    setInterval: fn => { state.ticks.push(fn); return state.ticks.length; }, clearInterval: () => { state.ticks = []; },
  };
  vm.runInNewContext(code, context);
  return { ...context.module.exports, state, navigator: context.navigator };
}

test('versi baru menunggu sampai percakapan, ketikan, dan dialog selesai', () => {
  const app = load();
  let reloads = 0;
  app.setBusy('chat', true);
  app.setBusy('composer', true);
  app.reloadWhenIdle(() => { reloads++; });
  app.reloadWhenIdle(() => { reloads++; });
  assert.equal(app.state.ticks.length, 1);
  app.state.ticks[0]();
  app.setBusy('chat', false);
  app.state.ticks[0]();
  app.setBusy('composer', false);
  app.state.dialog = {};
  app.state.ticks[0]();
  app.state.dialog = null;
  app.navigator.onLine = false;
  app.state.ticks[0]();
  assert.equal(reloads, 0);
  app.navigator.onLine = true;
  app.state.ticks[0]();
  assert.equal(reloads, 1);
  assert.equal(app.state.ticks.length, 0);
});

test('berkas aplikasi gagal dimuat dikenali di Chrome, Safari, Firefox dan hanya memuat ulang sekali', () => {
  const app = load();
  for (const m of ['Failed to fetch dynamically imported module: https://x/a.js', 'Importing a module script failed.', 'error loading dynamically imported module', "'text/html' is not a valid JavaScript MIME type."]) {
    assert.equal(app.isChunkError(new TypeError(m)), true, m);
  }
  assert.equal(app.isChunkError(new TypeError("Cannot read properties of null (reading 'match')")), false);
  assert.equal(app.isChunkError(undefined), false);
  assert.equal(app.claimChunkReload(1_000_000), true);
  assert.equal(app.claimChunkReload(1_010_000), false);
  assert.equal(app.claimChunkReload(1_000_000 + 6 * 60_000), true);
});
