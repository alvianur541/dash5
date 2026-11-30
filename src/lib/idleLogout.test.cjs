const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { transformSync } = require('esbuild');

const HOUR = 60 * 60 * 1000;

function load(store = {}) {
  const ls = { doc: {}, win: {} }, timers = [];
  let now = 10 * HOUR;
  const target = k => ({ addEventListener(e, f) { ls[k][e] = f; }, removeEventListener(e, f) { if (ls[k][e] === f) delete ls[k][e]; } });
  const document = { visibilityState: 'visible', ...target('doc') };
  const localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
  const module = { exports: {} };
  vm.runInNewContext(transformSync(readFileSync(path.join(__dirname, 'idleLogout.ts'), 'utf8'), { loader: 'ts', format: 'cjs' }).code, {
    module, exports: module.exports, document, window: target('win'), localStorage, Number, String,
    Date: { now: () => now },
    setInterval: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearInterval: id => { timers[id - 1].cleared = true; },
  });
  return { m: module.exports, ls, timers, document, store, tick: ms => { now += ms; }, now: () => now };
}

test('1 jam tanpa aktivitas → logout sekali; aktivitas menunda', () => {
  const h = load();
  let n = 0;
  const off = h.m.watchIdle(() => n++);
  assert.equal(n, 0, 'baru dibuka tidak langsung keluar');
  assert.ok(h.store['dash-last-active'], 'waktu aktif dicatat saat mulai');
  h.tick(50 * 60 * 1000); h.ls.win.pointerdown(); h.tick(50 * 60 * 1000); h.timers[0].f();
  assert.equal(n, 0, 'ketukan di menit ke-50 memperpanjang sesi');
  h.tick(11 * 60 * 1000); h.timers[0].f();
  assert.equal(n, 1, 'genap 1 jam sesudah aktivitas terakhir → logout');
  h.timers[0].f(); h.ls.win.focus();
  assert.equal(n, 1, 'tidak dipanggil berulang');
  off();
  assert.ok(h.timers[0].cleared && !h.ls.win.pointerdown && !h.ls.doc.visibilitychange, 'bersih saat dilepas');
});

test('aplikasi dibuka lagi sesudah >1 jam tertutup → langsung kedaluwarsa', () => {
  const store = {};
  const h = load(store);
  h.m.markActive(h.now() - HOUR - 1000);
  assert.equal(h.m.idleExpired(), true);
  let n = 0;
  h.m.watchIdle(() => n++);
  assert.equal(n, 1, 'pemeriksaan pertama langsung logout');
});

test('belum pernah tercatat (pengguna lama sesudah update) tidak dikeluarkan', () => {
  const h = load();
  assert.equal(h.m.idleExpired(), false);
  h.m.markActive(); h.m.clearActivity();
  assert.equal(h.store['dash-last-active'], undefined, 'logout menghapus catatan');
});

test('kembali dari latar belakang memeriksa waktu diam', () => {
  const h = load();
  let n = 0;
  h.m.watchIdle(() => n++);
  h.document.visibilityState = 'hidden'; h.tick(2 * HOUR);
  h.document.visibilityState = 'visible'; h.ls.doc.visibilitychange();
  assert.equal(n, 1);
});

test('ketukan pertama sesudah 1 jam diam tidak memperpanjang, langsung logout', () => {
  const h = load();
  let n = 0;
  h.m.watchIdle(() => n++);
  h.tick(HOUR + 1); h.ls.win.keydown();
  assert.equal(n, 1);
});
