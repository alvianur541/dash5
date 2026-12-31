const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { transformSync } = require('esbuild');
const vm = require('node:vm');
const context = { module: { exports: {} } };
vm.runInNewContext(transformSync(readFileSync(path.join(__dirname, 'notice.ts'), 'utf8'), { loader: 'ts', format: 'cjs' }).code, context);
const { errorNotice, textNotice, pickNotice, NEW_SIGNUP, LOAD_FAILED, NOT_SENT_OFFLINE } = context.module.exports;

for (const [status, expected] of [[401, /sesi login/i], [413, /besar/i], [415, /format/i], [429, /permintaan/i], [500, /server sedang gangguan/i], [503, /server sedang gangguan/i]]) {
  test(`HTTP ${status} explains the actual failure, not a network outage`, () => {
    const { title } = errorNotice(new Error(`Ask error ${status}: fixture private provider detail`));
    assert.match(title, expected);
    assert.doesNotMatch(title, /sinyal|terhubung|fixture private/i);
  });
}

test('a lost connection gives the question back', () => {
  for (const err of [new Error('Failed to fetch'), new Error('Load failed'), new Error('SERVER_DIAM'), new Error('Stream terputus sebelum jawaban selesai.'), undefined]) {
    const result = errorNotice(err);
    assert.equal(result.retry, true);
    assert.equal(result.scope, 'network');
  }
});

test('notices stay one short line without buttons', () => {
  for (const msg of ['Ask error 401', 'Ask error 413', 'Ask error 415', 'Ask error 429', 'Ask error 500', 'KUOTA_PENUH', 'Waktu proses habis', 'Stream terputus', 'SERVER_DIAM', '']) {
    assert.ok(errorNotice(new Error(msg)).title.length <= 28, msg);
  }
  assert.equal(textNotice('Username atau password salah.').title, 'Username atau password salah');
  assert.doesNotMatch(readFileSync(path.join(__dirname, '../components/StatusNotice.tsx'), 'utf8'), /<button/);
});

test('only one notice is shown, and a lost signal wins over the network error it causes', () => {
  const base = { online: true, drops: 0, back: false, error: null };
  const putus = errorNotice(new Error('Failed to fetch'));
  assert.equal(pickNotice(base), null);
  assert.equal(pickNotice({ ...base, online: false, drops: 1 }).title, 'Tidak ada sinyal');
  assert.equal(pickNotice({ ...base, online: false, drops: 1, error: putus }).key, 'offline-1');
  assert.equal(pickNotice({ ...base, online: false, drops: 1, error: NOT_SENT_OFFLINE }), NOT_SENT_OFFLINE);
  assert.equal(pickNotice({ ...base, drops: 1, back: true, error: putus }), putus);
  assert.equal(pickNotice({ ...base, drops: 1, back: true }).title, 'Sinyal kembali');
  assert.equal(pickNotice({ ...base, drops: 1, back: true, error: NOT_SENT_OFFLINE }).title, 'Sinyal kembali');
  assert.equal(pickNotice({ ...base, online: false, drops: 1, error: LOAD_FAILED }), LOAD_FAILED);
});

test('pendaftar baru dikabarkan dengan satu kalimat pendek', () => {
  assert.equal(NEW_SIGNUP.title, 'Ada pendaftar baru');
  assert.ok(NEW_SIGNUP.title.length <= 28);
});
