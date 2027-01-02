const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { transformSync } = require('esbuild');

const read = rel => readFileSync(path.join(__dirname, rel), 'utf8');

test('halaman depan hanya memuat satu sapaan dengan nama teknisi', () => {
  const app = read('../App.tsx');
  assert.match(app, /<h1 id="welcome-title"><span>Hai \{userName\},<\/span> <span>apa yang perlu kita cek&nbsp;\?<\/span><\/h1>/);
  assert.match(app, /renderApp\(user\.uid, \(user\.displayName \|\| ''\)\.trim\(\)\.split\(\/\\s\+\/\)\[0\] \|\| 'Operator'\)/);
  assert.doesNotMatch(app, /what should we check|Hi Hexindo|Welcome back|Apa yang kita kerjakan|welcome-subtitle/);
  assert.doesNotMatch(read('../index.css'), /welcome-subtitle|--title-max/);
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
  assert.doesNotMatch(app, /MessageCircleMore|welcome-chat-icon|welcome-chip|Foto monitor|atau kirim|dash:pick-photo/);
  assert.doesNotMatch(read('../index.css'), /welcome-chip|welcome-chat-icon|welcome-photo-action/);
});

test('kamera tetap tersedia di kotak ketik', () => {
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

test('field UI berlaku di kedua domain aplikasi saja', () => {
  const { code } = transformSync(read('../lib/fieldUI.ts'), { loader: 'ts', format: 'cjs' });
  for (const hostname of ['app.dash5.id', 'dash5.my.id', 'mc.dash5.id', 'dash5.my.id.example', 'localhost', null]) {
    const module = { exports: {} };
    vm.runInNewContext(code, { module, exports: module.exports, window: hostname ? { location: { hostname } } : undefined });
    assert.equal(module.exports.fieldUI, ['app.dash5.id', 'dash5.my.id'].includes(hostname), String(hostname));
  }
});

test('halaman depan tanpa tombol saran, latar cahaya hanya saat sambutan', () => {
  const input = read('../components/MessageInput.tsx');
  const css = read('../index.css');
  assert.doesNotMatch(input, /starters|setInput\(draft\)/i);
  assert.doesNotMatch(css, /field-starters|welcome-starters/);
  assert.match(read('../App.tsx'), /className="welcome-glow" data-on=\{\(welcome && !liveActive\) \|\| undefined\} aria-hidden="true"/);
  const gerak = css.slice(css.indexOf('@media (prefers-reduced-motion: no-preference) {\n  .welcome-header'.replace(/\n/g, css.includes('\r\n') ? '\r\n' : '\n')));
  assert.match(gerak.slice(0, 500), /ember-breathe/);
});

test('tepi atas HP seperti sebelum 23 Nov: topbar fixed + spacer, #root tidak fixed', () => {
  const css = read('../index.css');
  assert.match(css, /@media \(max-width: 767px\) \{\s*:root \{ --topbar-h: 57px; \}\s*\.topbar-native \{ position: fixed; top: 0; left: 0; right: 0; z-index: 30; \}\s*\.topbar-spacer \{ height: var\(--topbar-h\); flex-shrink: 0; \}/);
  assert.match(css, /display-mode: standalone\) and \(max-width: 767px\) \{\s*:root \{ --topbar-h: calc\(max\(10px, env\(safe-area-inset-top\)\) \+ 51px\); \}/);
  const root = css.match(/#root \{([^}]+)\}/)[1];
  assert.doesNotMatch(root, /position: fixed/);
  assert.match(read('../App.tsx'), /isSidebarCollapsed && <div className="topbar-spacer" aria-hidden="true" \/>/);
  const vp = read('../lib/viewport.ts');
  assert.match(vp, /window\.scrollTo\(0, 0\)/);
  assert.doesNotMatch(vp, /--app-top/);
});

test('ukuran sapaan mengikuti lebar gambar, satu baris di desktop dan layar pendek', () => {
  const css = read('../index.css');
  assert.match(css, /\.welcome-header \.unit-icon \{ width: var\(--photo\)/);
  assert.match(css, /\.welcome-header h1 \{[^}]*clamp\(20px, var\(--photo\) \* \.078, 29px\)/);
  assert.match(css, /@media \(min-width: 768px\) \{\s*\.welcome-header h1 \{[^}]*\}\s*\.welcome-header h1 span \{ display: inline; \}/);
  assert.match(css, /max-height: 340px\) \{[^@]*\.welcome-header h1 span \{ display: inline; \}/);
  assert.doesNotMatch(css, /& \.welcome-header/);
  assert.ok(read('../components/MessageInput.tsx').includes('Tanyakan tentang unit ${selectedModel}'));
});
