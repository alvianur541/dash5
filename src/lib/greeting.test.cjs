const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { transformSync } = require('esbuild');

const load = () => {
  const module = { exports: {} };
  vm.runInNewContext(transformSync(readFileSync(path.join(__dirname, 'greeting.ts'), 'utf8'), { loader: 'ts', format: 'cjs' }).code,
    { module, exports: module.exports, Intl, Number, Date });
  return module.exports;
};
const wib = (h, m = 0) => new Date(Date.UTC(2026, 10, 23, h - 7, m));

test('salam mengikuti jam WIB, bukan zona waktu perangkat', () => {
  const { getGreeting } = load();
  assert.equal(getGreeting({ name: 'Hasanuddin', date: wib(6) }), 'Selamat pagi, Hasanuddin');
  assert.equal(getGreeting({ name: 'Hasanuddin', date: wib(12, 30) }), 'Selamat siang, Hasanuddin');
  assert.equal(getGreeting({ name: 'Hasanuddin', date: wib(16) }), 'Selamat sore, Hasanuddin');
  assert.equal(getGreeting({ name: 'Hasanuddin', date: wib(21, 59) }), 'Selamat malam, Hasanuddin');
  assert.equal(getGreeting({ name: 'Hasanuddin', date: wib(2) }), 'Selamat malam, Hasanuddin');
  assert.equal(getGreeting({ name: '', date: wib(9) }), 'Selamat pagi');
});

test('sambutan tanpa "mau cek apa" dan memberi petunjuk isi pertanyaan', () => {
  const { getGreeting, WELCOME_HINT } = load();
  assert.doesNotMatch(getGreeting({ name: 'X', date: wib(9) }), /cek apa/i);
  assert.match(WELCOME_HINT, /fault code/);
  assert.match(WELCOME_HINT, /foto/);
});

test('chip contoh pertanyaan sudah dihapus dari sambutan', () => {
  const src = readFileSync(path.join(__dirname, '../components/MessageInput.tsx'), 'utf8');
  const css = readFileSync(path.join(__dirname, '../index.css'), 'utf8');
  assert.doesNotMatch(src, /starter|STARTERS_BY_MODEL/i);
  assert.doesNotMatch(css, /welcome-starters/);
});

test('#root ikut warna tema supaya bilah status iPhone berganti saat tema diganti', () => {
  const css = readFileSync(path.join(__dirname, '../index.css'), 'utf8');
  const root = css.match(/#root \{([^}]+)\}/)[1];
  assert.match(root, /position: fixed/);
  assert.match(root, /background-color: var\(--bg-app\)/);
});
