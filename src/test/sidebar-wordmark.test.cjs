const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const read = file => readFileSync(path.join(__dirname, '..', file), 'utf8');
const css = read('index.css');

test('logo LANDCROS memakai kotak oranye resmi dan huruf putih, tanpa sudut membulat', () => {
  const svg = read('../public/landcros-logo-v1.svg');
  assert.match(svg, /viewBox="0 0 583\.38 129\.64"/);
  assert.match(svg, /<path fill="#F60" d="M0 0H583\.38V129\.64H0Z"\/>/);
  assert.deepEqual([...svg.matchAll(/fill="([^"]+)"/g)].map(m => m[1]), ['#F60', '#FFF']);
});

for (const [component, className] of [['LoginPage', 'login-logo'], ['Sidebar', 'sidebar-wordmark']]) {
  test(component + ' menampilkan logo dengan perbandingan ukuran asli dan tanpa efek', () => {
    const tag = [...read(`components/${component}.tsx`).matchAll(/<img\b[^>]*>/g)].map(m => m[0]).find(t => t.includes(`className="${className}"`));
    assert.match(tag, /src="\/landcros-logo-v1\.svg"/);
    const ratio = Number(tag.match(/width=\{(\d+)\}/)[1]) / Number(tag.match(/height=\{(\d+)\}/)[1]);
    assert.ok(Math.abs(ratio - 583.38 / 129.64) < 0.01);
    assert.doesNotMatch(css.match(new RegExp(`\\.${className} \\{([^}]+)\\}`))[1], /radius|shadow|filter|opacity/);
  });
}

test('nama aplikasi menonjol di bawah logo halaman masuk', () => {
  const login = read('components/LoginPage.tsx');
  assert.match(login, /className="login-title">\s*Hexindo Technical Assistant\s*<\/m\.h1>/);
  assert.match(login, /<VideoDemoLink>\s*<img [^>]*alt="LANDCROS"[^>]*\/>\s*<\/VideoDemoLink>/);
  assert.doesNotMatch(login, /<VideoDemoLink\s*\/>/);
  assert.doesNotMatch(login, /PT Hexindo/);
  assert.match(css, /\.login-title \{[^}]*font: 700 /);
  assert.doesNotMatch(login + css, /login-glow/);
});
