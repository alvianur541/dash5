const { test } = require('node:test');
const assert = require('node:assert/strict');
const { build } = require('esbuild');
const vm = require('node:vm');
const path = require('node:path');

test('quota recovery evicts successive session bodies, not the same missing body', async () => {
  const values = new Map([
    ['dash-session-list-owner', JSON.stringify([{ id: 'newer' }, { id: 'oldest' }])],
    ['dash-session-owner-newer', 'x'.repeat(100)],
    ['dash-session-owner-oldest', 'x'.repeat(100)],
  ]);
  const storage = {};
  for (const key of values.keys()) Object.defineProperty(storage, key, { enumerable: true, configurable: true });
  Object.assign(storage, {
    getItem: key => values.get(key) ?? null,
    removeItem: key => { values.delete(key); delete storage[key]; },
    setItem: (key, value) => {
      if ([...values.keys()].some(k => /^dash-session-owner-/.test(k))) throw new DOMException('full', 'QuotaExceededError');
      values.set(key, value);
    },
  });
  const compiled = await build({ entryPoints: [path.join(__dirname, 'storage.ts')], bundle: true, write: false, platform: 'node', format: 'cjs' });
  const context = { module: { exports: {} }, console, localStorage: storage, DOMException };
  vm.runInNewContext(compiled.outputFiles[0].text, context);
  context.module.exports.replacePocket('owner', [{ id: 'saved', answer: 'fixture' }]);
  assert.equal(values.has('dash-pocket-owner'), true, 'new bookmark survives quota recovery');
  assert.equal(JSON.parse(values.get('dash-pocket-owner'))[0].id, 'saved');
  assert.equal(values.has('dash-session-owner-oldest'), false);
  assert.equal(values.has('dash-session-owner-newer'), false);
});

async function loadStorage(values, quotaFull = () => false) {
  const storage = {};
  const sync = () => { for (const k of Object.keys(storage)) if (typeof storage[k] !== 'function') delete storage[k]; for (const k of values.keys()) Object.defineProperty(storage, k, { enumerable: true, configurable: true, value: '' }); };
  Object.assign(storage, {
    getItem: key => values.get(key) ?? null,
    removeItem: key => { values.delete(key); sync(); },
    setItem: (key, value) => { if (quotaFull(key)) throw new DOMException('full', 'QuotaExceededError'); values.set(key, value); sync(); },
  });
  sync();
  const compiled = await build({ entryPoints: [path.join(__dirname, 'storage.ts')], bundle: true, write: false, platform: 'node', format: 'cjs' });
  const context = { module: { exports: {} }, console, localStorage: storage, DOMException };
  vm.runInNewContext(compiled.outputFiles[0].text, context);
  return context.module.exports;
}

test('sinkron riwayat membuang isi sesi yang sudah dihapus di perangkat lain', async () => {
  const values = new Map([
    ['dash-session-list-u1', JSON.stringify([{ id: 'hidup' }, { id: 'dihapus' }])],
    ['dash-session-u1-hidup', 'x'], ['dash-session-u1-dihapus', 'x'], ['dash-session-u1-yatim-lama', 'x'],
    ['dash-session-u1-baru', 'x'], ['dash-session-u2-lain', 'x'], ['dash-pocket-u1', '[]'],
  ]);
  const s = await loadStorage(values);
  s.replaceSessionList('u1', [{ id: 'hidup', title: 't', model: 'ZX200-5G', updatedAt: 1 }], ['baru']);
  assert.deepEqual(JSON.parse(values.get('dash-session-list-u1')).map(x => x.id), ['hidup']);
  assert.equal(values.has('dash-session-u1-hidup'), true);
  assert.equal(values.has('dash-session-u1-baru'), true, 'sesi baru yang belum ada di server tidak ikut dibuang');
  assert.equal(values.has('dash-session-u1-dihapus'), false);
  assert.equal(values.has('dash-session-u1-yatim-lama'), false, 'isi sesi yatim lama ikut dibersihkan');
  assert.equal(values.has('dash-session-u2-lain'), true, 'data akun lain tidak disentuh');
  assert.equal(values.has('dash-pocket-u1'), true);
});

test('penyimpanan penuh saat sinkron riwayat tidak melempar error', async () => {
  const values = new Map([['dash-session-list-u1', JSON.stringify([{ id: 'a' }])]]);
  const s = await loadStorage(values, () => true);
  assert.doesNotThrow(() => s.replaceSessionList('u1', [], []));
});

test('logout removes synced data only and ignores stale acknowledgments', async () => {
  const values = new Map();
  const s = await loadStorage(values);
  const first = [{ role: 'user', content: 'one' }];
  s.saveSession('u1','a','ZX200-5G',first,'first');
  s.markSessionSynced('u1','a',first);
  s.saveSession('u1','b','ZX200-5G',[],'second');
  s.markSessionSynced('u1','b',first);
  s.saveSession('u2','a','ZX200-5G',first,'other');
  s.clearSyncedHistory('u1');
  assert.equal(s.loadSessionData('u1','a'),null);
  assert.ok(s.loadSessionData('u1','b'));
  assert.ok(s.loadSessionData('u2','a'));
});

test('hapus semua membersihkan juga isi sesi yatim akun itu', async () => {
  const values = new Map([
    ['dash-session-list-u1', JSON.stringify([{ id: 'a' }])], ['dash-session-u1-a', 'x'], ['dash-session-u1-yatim', 'x'], ['dash-session-u2-b', 'x'],
  ]);
  const s = await loadStorage(values);
  s.deleteAllSessionData('u1');
  assert.deepEqual([...values.keys()], ['dash-session-u2-b']);
});

test('penyimpanan penuh tidak membuang catatan hapus dan mendahulukan sesi yang sudah tersimpan di server', async () => {
  const body = synced => JSON.stringify({ id: 'x', model: 'ZX200-5G', messages: [], ...(synced ? { synced: true } : {}) });
  const values = new Map([
    ['dash-session-del-u1', '{"lama":1}'],
    ['dash-session-list-u1', JSON.stringify([{ id: 'aman', title: 'a' }, { id: 'belum', title: 'b' }])],
    ['dash-session-u1-aman', body(true)], ['dash-session-u1-belum', body(false)],
  ]);
  const s = await loadStorage(values, () => values.has('dash-session-u1-aman'));
  s.setPendingClear('u1', 5);
  assert.equal(s.pendingClearAt('u1'), 5);
  assert.equal(values.has('dash-session-u1-belum'), true);
  assert.equal(values.has('dash-session-del-u1'), true);
  const penuh = await loadStorage(values, () => true);
  assert.doesNotThrow(() => penuh.setPendingClear('u1', 9));
  assert.equal(values.has('dash-session-del-u1'), true);
});

test('data riwayat rusak dirapikan, bukan dibiarkan mematikan aplikasi', async () => {
  const baik = { id: 'a', role: 'user', content: 'halo', timestamp: 1 };
  const values = new Map([
    ['dash-session-list-u1', JSON.stringify([null, { id: 5 }, { id: 's', title: 't' }])],
    ['dash-session-u1-s', JSON.stringify({ id: 's', model: 'UNIT-LAIN', messages: [baik, null, { role: 'assistant', content: null, figures: 'x' }] })],
  ]);
  const s = await loadStorage(values);
  assert.equal(s.loadSessionList('u1').length, 1);
  const data = s.loadSessionData('u1', 's');
  assert.equal(data.model, 'ZX200-5G');
  assert.deepEqual(JSON.parse(JSON.stringify(data.messages)), [baik, { id: 'pesan-2', role: 'assistant', content: '', timestamp: 0 }]);
  assert.ok(s.loadUnsyncedSession('u1', 's'));
  s.markSessionSynced('u1', 's', data.messages);
  assert.equal(s.loadUnsyncedSession('u1', 's'), null);
});
