const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { buildSync } = require('esbuild');

const { outputFiles } = buildSync({ entryPoints: [path.join(__dirname, 'messageTime.ts')], bundle: true, format: 'cjs', write: false });
const mod = { exports: {} };
new Function('module', 'exports', outputFiles[0].text)(mod, mod.exports);
const { messageTime } = mod.exports;

test('jam untuk hari ini, tanggal untuk hari lain, tahun bila beda', () => {
  const now = new Date(2026, 11, 23, 17, 0);
  assert.equal(messageTime(new Date(2026, 11, 23, 8, 5).getTime(), now), '08.05');
  assert.equal(messageTime(new Date(2026, 11, 22, 16, 13).getTime(), now), '22 Des, 16.13');
  assert.equal(messageTime(new Date(2025, 4, 1, 9, 0).getTime(), now), '1 Mei 2025, 09.00');
});

test('waktu kosong atau rusak tidak menampilkan apa pun', () => {
  assert.equal(messageTime(undefined), '');
  assert.equal(messageTime(0), '');
  assert.equal(messageTime(Number.NaN), '');
});
