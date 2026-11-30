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

test('kata terakhir sapaan dipisah supaya lencana chat menempel di "apa?" (tidak melayang di kanan saat judul turun baris)', () => {
  const { splitLastWord } = load();
  assert.deepEqual([...splitLastWord('Halo Hasanuddin, mau cek apa?')], ['Halo Hasanuddin, mau cek ', 'apa?']);
  assert.deepEqual([...splitLastWord('Halo')], ['', 'Halo']);
});

test('subjudul 20 Nov: fault code, part number, spesifikasi teknis + tombol Foto monitor yang membuka pemilih foto', () => {
  const app = read('../App.tsx');
  assert.match(app, /className="welcome-subtitle"/);
  assert.match(app, /Tanya <em>fault code<\/em>, <em>part number<\/em>, <em>spesifikasi teknis<\/em>,/);
  assert.match(app, /className="welcome-photo-action">atau kirim/);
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

test('tepi atas HP seperti sebelum 23 Nov: topbar fixed + spacer, #root tidak fixed', () => {
  const css = read('../index.css');
  assert.match(css, /@media \(max-width: 767px\) \{\s*:root \{ --topbar-h: 57px; \}\s*\.topbar-native \{ position: fixed; top: 0; left: 0; right: 0; z-index: 30; \}\s*\.topbar-spacer \{ height: var\(--topbar-h\); flex-shrink: 0; \}/);
  assert.match(css, /display-mode: standalone\) and \(max-width: 767px\) \{\s*:root \{ --topbar-h: calc\(max\(10px, env\(safe-area-inset-top\)\) \+ 49px\); \}/);
  const root = css.match(/#root \{([^}]+)\}/)[1];
  assert.doesNotMatch(root, /position: fixed/);
  assert.match(read('../App.tsx'), /isSidebarCollapsed && <div className="topbar-spacer" aria-hidden="true" \/>/);
  const vp = read('viewport.ts');
  assert.match(vp, /window\.scrollTo\(0, 0\)/);
  assert.doesNotMatch(vp, /--app-top/);
});

test('sambutan mengikuti contoh: judul rata + lencana chat, kata kunci & tombol foto aksen', () => {
  const app = read('../App.tsx');
  const css = read('../index.css');
  assert.match(app, /className="welcome-title-tail">\{greetingTail\}<span className="welcome-chat-icon" aria-hidden="true"><MessageCircleMore/);
  assert.doesNotMatch(css, /--welcome-face|--photo-face|--photo-ink/);
  const blok = css.slice(css.indexOf('.welcome-header {'), css.indexOf('@keyframes welcome-arrive'));
  assert.doesNotMatch(blok, /background-clip: text/);
  assert.match(blok, /\.welcome-header h1 \{[^}]*display: block; white-space: nowrap;[^}]*\}/);
  assert.match(blok, /\.welcome-header h1 \{[^}]*font: 700 clamp\(14px, calc\(100cqi \/ \(var\(--len, 29\) \* \.56 \+ 2\.4\)\), 36px\)/);
  assert.match(app, /<h1 id="welcome-title" style=\{\{ '--len': greetingHead\.length \+ greetingTail\.length \}/);
  assert.match(blok, /\.welcome-title-tail \{ white-space: nowrap; \}/);
  assert.match(blok, /\.welcome-chat-icon \{[^}]*vertical-align: middle[^}]*width: 1\.3em; height: 1\.3em/);
  assert.match(blok, /\.welcome-chat-icon \{[^}]*background: color-mix\(in srgb, var\(--accent-main\) 14%, transparent\)[^}]*color: var\(--accent-main\)/);
  assert.match(blok, /\.welcome-subtitle em \{[^}]*color: var\(--accent-main\)/);
  assert.match(blok, /\.welcome-chip \{[^}]*color: var\(--accent-main\)[^}]*background: color-mix\(in srgb, var\(--accent-main\) 8%, transparent\)[^}]*border: 1px solid color-mix\(in srgb, var\(--accent-main\) 30%, transparent\)/);
  assert.match(blok, /\.welcome-chip::after \{[^}]*inset: -8px -4px/);
});
