const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { transformSync } = require('esbuild');

const read = rel => readFileSync(path.join(__dirname, rel), 'utf8');
const load = () => {
  const module = { exports: {} };
  vm.runInNewContext(transformSync(read('greeting.ts'), { loader: 'ts', format: 'cjs' }).code, { module, exports: module.exports });
  return module.exports;
};

test('sapaan kembali ke narasi 20 Nov', () => {
  assert.equal(load().getGreeting({ name: 'Hasanuddin' }), 'Halo Hasanuddin, mau cek apa?');
});

test('subjudul 20 Nov: fault code, part number, spesifikasi teknis + tombol Foto monitor yang membuka pemilih foto', () => {
  const app = read('../App.tsx');
  assert.match(app, /className="welcome-subtitle"/);
  assert.match(app, /Tanya <em>fault code<\/em>, <em>part number<\/em>, <em>spesifikasi teknis<\/em>, atau kirim/);
  assert.match(app, /new Event\('dash:pick-photo'\)/);
  assert.doesNotMatch(app, /welcome-hint|WELCOME_HINT/);
  assert.match(read('../components/MessageInput.tsx'), /addEventListener\('dash:pick-photo'/);
});

test('baris model unit di sambutan dihapus, model unit tampil di kotak ketik', () => {
  assert.doesNotMatch(read('../App.tsx'), /welcome-unit/);
  assert.doesNotMatch(read('../index.css'), /welcome-unit/);
  const input = read('../components/MessageInput.tsx');
  assert.doesNotMatch(input, /Tulis pertanyaan tentang unit…/);
  assert.match(input, /`Tanyakan tentang unit \$\{selectedModel\}…`/);
});

test('chip contoh pertanyaan sudah dihapus dari sambutan', () => {
  assert.doesNotMatch(read('../components/MessageInput.tsx'), /starter|STARTERS_BY_MODEL/i);
  assert.doesNotMatch(read('../index.css'), /welcome-starters/);
});

test('#root ikut warna tema supaya bilah status iPhone berganti saat tema diganti', () => {
  const root = read('../index.css').match(/#root \{([^}]+)\}/)[1];
  assert.match(root, /position: fixed/);
  assert.match(root, /background-color: var\(--bg-app\)/);
});
