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

test('sapaan Welcome back mengikuti nama pengguna', () => {
  const { getGreeting } = load();
  assert.equal(getGreeting({ name: 'Alvianur' }), 'Welcome back, Alvianur');
  assert.equal(getGreeting({ name: 'Faiz' }), 'Welcome back, Faiz');
});

test('bilah atas hanya berisi menu, nama unit dan chat baru', () => {
  const app = read('../App.tsx');
  const bar = app.slice(app.indexOf('shrink-0 topbar-native'), app.indexOf('topbar-spacer'));
  assert.deepEqual([...bar.matchAll(/className="(topbar-[a-z]+)"/g)].map(m => m[1]), ['topbar-hamburger', 'topbar-center', 'topbar-newchat']);
  assert.doesNotMatch(bar, /UnitIcon|handleRefresh|toggleTheme/);
  assert.match(read('../index.css'), /html\[data-keyboard\] \.message-input-bar \{ padding-bottom: 10px;/);
});

test('sapaan tampil sebagai teks tanpa lencana chat dan tanpa tombol foto', () => {
  const app = read('../App.tsx');
  assert.match(app, /'--len': greeting\.length/);
  assert.match(app, /\{greeting\}<\/h1>/);
  assert.doesNotMatch(app, /MessageCircleMore|welcome-chat-icon|welcome-chip|Foto monitor|atau kirim|dash:pick-photo/);
  assert.doesNotMatch(read('../index.css'), /welcome-chip|welcome-chat-icon|welcome-photo-action/);
});

test('subjudul hanya menyebut tiga topik dan kamera tetap tersedia di kotak ketik', () => {
  const app = read('../App.tsx');
  assert.match(app, /Tanya <em>fault code<\/em>, <em>part number<\/em>, atau <em>spesifikasi teknis<\/em>\./);
  const input = read('../components/MessageInput.tsx');
  assert.doesNotMatch(input, /dash:pick-photo/);
  assert.match(input, /fileInputRef\.current\?\.click\(\)/);
  assert.match(input, /title="Lampirkan gambar"/);
});

test('baris model unit di sambutan dihapus, model unit tampil di kotak ketik', () => {
  assert.doesNotMatch(read('../App.tsx'), /welcome-unit/);
  assert.doesNotMatch(read('../index.css'), /welcome-unit/);
  const input = read('../components/MessageInput.tsx');
  assert.doesNotMatch(input, /Tulis pertanyaan tentang unit…/);
  assert.match(input, /`Tanya tentang \$\{selectedModel\}…`/);
});

test('pintasan hanya di app.dash5.id saat kolom kosong, tanpa chip contoh per model', () => {
  const input = read('../components/MessageInput.tsx');
  assert.match(read('fieldUI.ts'), /window\.location\.hostname === 'app\.dash5\.id'/);
  assert.match(input, /fieldUI && welcome && !input && !pendingImage/);
  assert.match(input, /setInput\(draft\)/);
  assert.doesNotMatch(input, /STARTERS_BY_MODEL/);
  assert.doesNotMatch(read('../index.css'), /welcome-starters/);
});

test('tepi atas HP seperti sebelum 23 Nov: topbar fixed + spacer, #root tidak fixed', () => {
  const css = read('../index.css');
  assert.match(css, /@media \(max-width: 767px\) \{\s*:root \{ --topbar-h: 57px; \}\s*\.topbar-native \{ position: fixed; top: 0; left: 0; right: 0; z-index: 30; \}\s*\.topbar-spacer \{ height: var\(--topbar-h\); flex-shrink: 0; \}/);
  assert.match(css, /display-mode: standalone\) and \(max-width: 767px\) \{\s*:root \{ --topbar-h: calc\(max\(10px, env\(safe-area-inset-top\)\) \+ 51px\); \}/);
  const root = css.match(/#root \{([^}]+)\}/)[1];
  assert.doesNotMatch(root, /position: fixed/);
  assert.match(read('../App.tsx'), /isSidebarCollapsed && <div className="topbar-spacer" aria-hidden="true" \/>/);
  const vp = read('viewport.ts');
  assert.match(vp, /window\.scrollTo\(0, 0\)/);
  assert.doesNotMatch(vp, /--app-top/);
});

test('sapaan tetap terbaca untuk nama panjang dan layar kecil', () => {
  const css = read('../index.css');
  assert.match(css, /\.welcome-header \.unit-icon \{ width: min\(70cqw, 58cqh, 360px\)/);
  assert.match(css, /\.welcome-header h1 \{[^}]*clamp\(18px, 5\.9cqi, 22px\)[^}]*var\(--len, 24\)[^}]*36px\)\/1\.25 var\(--font-heading\)/);
  assert.match(css, /\.welcome-subtitle em \{[^}]*color: var\(--accent-ink\)/);
  assert.ok(read('../components/MessageInput.tsx').includes('Tanyakan tentang unit ${selectedModel}'));
});
