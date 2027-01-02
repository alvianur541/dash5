const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const read = name => readFileSync(path.join(__dirname, '..', name), 'utf8');
const css = read('index.css');
const tokens = selector => Object.fromEntries([...css.match(new RegExp(`${selector} \\{([^}]+)\\}`))[1].matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
const dark = tokens(':root');
const light = tokens('\\.light-theme');
const luminance = hex => {
  const rgb = hex.slice(1).match(/../g).map(n => parseInt(n, 16) / 255).map(n => n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4);
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
};

test('neutral dark surfaces preserve readable primary, secondary and muted copy', () => {
  for (const key of ['--bg-app', '--bg-sidebar', '--bg-card', '--bg-card-hover']) {
    for (const text of ['--text-primary', '--text-secondary', '--text-muted']) {
      const ratio = (luminance(dark[text]) + 0.05) / (luminance(dark[key]) + 0.05);
      assert.ok(ratio >= 4.5, `${text} on ${key}: ${ratio.toFixed(2)}`);
    }
  }
  assert.equal(dark['--bg-app'], '#0B0B0D');
  assert.equal(dark['--border-main'], '#28282C');
});

test('user bubbles use the LANDCROS orange with white text in both themes', () => {
  for (const theme of [dark, light]) {
    assert.equal(theme['--bg-user-bubble'], '#FF6600');
    assert.equal(theme['--text-user-bubble'], '#FFFFFF');
  }
  for (const theme of [dark, light]) for (const k of ['main', 'active', 'solid', 'ink']) assert.equal(theme['--accent-' + k], '#FF6600');
  assert.doesNotMatch(css, /#(?:E55C00|C24E00|B84A00|AD4400|FF9955)/i);
  assert.match(css, /\.theme-fading \{ transition: (?:--[\w-]+ var\(--theme-fade\), )+--[\w-]+ var\(--theme-fade\) !important; \}/);
  const bubble = css.match(/\.user-bubble \{([^}]+)\}/)[1];
  assert.match(bubble, /background: var\(--bg-user-bubble\)/);
  assert.doesNotMatch(bubble, /gradient/);
  assert.match(bubble, /border-radius: var\(--r-xl\) var\(--r-xl\) var\(--r-s\) var\(--r-xl\);/);
  assert.match(bubble, /font-size: var\(--chat-fs\)/);
  assert.match(bubble, /color: var\(--text-user-bubble\)/);
});

test('light palette neutral dan accent is the LANDCROS orange', () => {
  assert.deepEqual(Object.fromEntries(['--bg-app', '--bg-sidebar', '--bg-card', '--bg-card-hover', '--text-primary', '--text-secondary', '--text-muted', '--border-main'].map(k => [k, light[k]])), {
    '--bg-app': '#FFFFFF', '--bg-sidebar': '#F5F5F5', '--bg-card': '#FFFFFF', '--bg-card-hover': '#F0F0F0', '--text-primary': '#2D2D2D', '--text-secondary': '#4A4A4A', '--text-muted': '#6A6A6A', '--border-main': 'rgba(0, 0, 0, 0.06)',
  });
  for (const theme of [dark, light]) {
    assert.equal(theme['--accent-main'], '#FF6600');
  }
});

test('landing font roles use versioned self-hosted woff2 files', () => {
  assert.match(css, /--font-sans:\s*"Google Sans Flex"/);
  assert.match(css, /--font-heading:\s*var\(--font-sans\)/);
  assert.match(css, /--font-mono:\s*"Geist Mono"/);
  assert.doesNotMatch(css, /Open Sans|Plus Jakarta Sans|Manrope|DM Sans|Space Grotesk|Source Serif 4/);
  assert.match(css, /--font-ui:\s*var\(--font-sans\)/);
  assert.match(css, /@font-face \{ font-family: 'Google Sans Flex'[^}]*google-sans-flex-latin-v1\.woff2/);
  assert.doesNotMatch(css, /fonts\.googleapis|fonts\.gstatic|font-family: 'Inter'/);
  for (const font of ['google-sans-flex-latin-v1', 'google-sans-flex-latin-ext-v1', 'geist-mono-v1']) {
    const file = `/fonts/${font}.woff2`;
    assert.ok(css.includes(file));
    const woff = readFileSync(path.join(__dirname, '..', '../public', file));
    assert.equal(woff.subarray(0, 4).toString(), 'wOF2');
    assert.ok(woff.length < (font.startsWith('google-sans-flex') ? 60000 : 25000));
  }
  assert.match(read('../index.html'), /preload[^>]+google-sans-flex-latin-v1\.woff2/);
  assert.doesNotMatch(read('../index.html'), /geist-mono/);
  assert.match(read('./lib/appUpdate.ts'), /fonts\?\.load\('500 14px "Geist Mono"'\)/);
  assert.match(read('lib/tableImage.ts'), /const SANS = '"Google Sans Flex"/);
  assert.match(read('lib/tableImage.ts'), /const MONO = '"Geist Mono"/);
});

test('sans conversation has a distinct heading hierarchy and dense mono PN tables', () => {
  assert.match(css, /\.markdown-body \{\s*font-family: var\(--font-sans\);\s*font-size: var\(--chat-fs\)/);
  assert.match(css, /\.markdown-body h2 \{ font-size: var\(--chat-h2\); \}/);
  assert.match(css, /\.markdown-body code \{\s*font-family: var\(--font-mono\)/);
  assert.match(css, /\.markdown-body table \{[^}]*width: max-content;\s*min-width: 100%/);
  assert.match(css, /\.markdown-body table code\.code-copy \{ font-size: var\(--tbl-fs\);/);
});

test('first paint is instant, manual toggle fades every color together, autofilled login fields follow the theme', () => {
  const hook = read('hooks/useTheme.ts');
  assert.match(hook, /dark: '#0B0B0D', light: '#FFFFFF'/);
  assert.match(read('../index.html'), /theme-color" content="#0B0B0D"/);
  assert.doesNotMatch(hook, /startViewTransition/);
  assert.match(hook, /useLayoutEffect\(/);
  assert.match(hook, /prefers-reduced-motion: reduce/);
  assert.match(hook, /fade\.current && !reduce \? 'theme-fading' : 'theme-switching'/);
  const fade = css.match(/\.theme-fading \{ transition: ([^}]+)\}/)[1];
  const themed = new Set();
  for (const block of [css.match(/:root \{([^}]+)\}/)[1], css.match(/\.light-theme \{([^}]+)\}/)[1]]) {
    for (const [, name] of block.matchAll(/(--[a-z0-9-]+):\s*(?:#[0-9A-Fa-f]{3,8}|rgba?\()/g)) themed.add(name);
  }
  assert.ok(themed.size >= 30, `${themed.size} token warna`);
  for (const name of themed) {
    assert.match(css, new RegExp(`@property ${name} \\{ syntax: '<color>'; inherits: true;`), name);
    assert.match(fade, new RegExp(`(^|[\\s,])${name} var\\(--theme-fade\\)`), name);
  }
  assert.match(css, /\.theme-fading \*,\s*\.theme-fading \*::placeholder,\s*\.theme-fading \*::before,\s*\.theme-fading \*::after \{\s*transition: none !important;/);
  assert.doesNotMatch(read('components/LoginPage.tsx'), /isDark \? "/);
  assert.doesNotMatch(css, /\.dark-theme \.login-glow/);
  const ms = Number(css.match(/--theme-fade: (\d+)ms/)[1]);
  assert.ok(ms >= 150 && ms <= 250, `durasi ${ms}ms`);
  assert.match(hook, /cancelAnimationFrame/);
  assert.match(css, /\.theme-switching \*::after \{\s*transition: none !important;/);
  assert.match(css, /\.login-field:is\(:autofill, :-webkit-autofill\)[^}]+var\(--text-primary\)[^}]+var\(--bg-card\)/);
  assert.match(read('components/LoginPage.tsx'), /login-field [^"\n]+outline-none"/);
});

test('first paint is dark unless the user picked a theme, even when storage is blocked', () => {
  const { runInNewContext } = require('node:vm');
  const init = read('../public/theme-init.js');
  for (const [stored, expected] of [['dark', 'dark'], ['light', 'light'], [null, 'dark'], ['blocked', 'dark']]) {
    const root = { style: {}, classList: new Set() };
    const meta = {};
    const head = [];
    runInNewContext(init, {
      localStorage: { getItem(key) { if (stored === 'blocked') throw Error(); return key === 'dash-theme-v2' ? stored : 'light'; } },
      document: {
        documentElement: root,
        querySelector: () => ({ setAttribute(k, v) { meta[k] = v; } }),
        createElement: () => ({ setAttribute() {} }),
        head: { appendChild: el => head.push(el) },
      },
    });
    assert.ok(root.classList.has(expected + '-theme'));
    assert.equal(root.style.colorScheme, expected);
    assert.equal(meta.content, expected === 'light' ? '#FFFFFF' : '#0B0B0D');
    assert.equal(head[0].href, '/landcros-logo-v1.svg');
  }
});

test('lengkungan sudut memakai token bersama', () => {
  const css = readFileSync(path.join(__dirname, '..', 'index.css'), 'utf8');
  assert.match(css, /--r-s: 8px;\s+--r-m: 12px;\s+--r-l: 16px;\s+--r-xl: 28px;\s+--r-pill: 999px;/);
  assert.deepEqual(css.match(/border(?:-[a-z]+-[a-z]+)?-radius: \d+px/g) ?? [], []);
});
