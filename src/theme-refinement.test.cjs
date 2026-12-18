const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const read = name => readFileSync(path.join(__dirname, name), 'utf8');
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
  for (const [theme, ground] of [[dark, dark['--bg-app']], [light, light['--bg-app']]]) {
    const values = [luminance(theme['--accent-ink']), luminance(ground)].sort((a, b) => b - a);
    assert.ok((values[0] + 0.05) / (values[1] + 0.05) >= 4.5);
  }
  const solid = [luminance('#FFFFFF'), luminance(light['--accent-solid'])].sort((a, b) => b - a);
  assert.ok((solid[0] + 0.05) / (solid[1] + 0.05) >= 4.5);
  const bubble = css.match(/\.user-bubble \{([^}]+)\}/)[1];
  assert.match(bubble, /background: var\(--bg-user-bubble\)/);
  assert.match(bubble, /border-radius: 20px 20px 6px 20px/);
  assert.match(bubble, /font-size: var\(--chat-fs\)/);
  assert.match(bubble, /color: var\(--text-user-bubble\)/);
});

test('light palette unchanged and accent is the LANDCROS orange', () => {
  assert.deepEqual(Object.fromEntries(['--bg-app', '--bg-sidebar', '--bg-card', '--bg-card-hover', '--text-primary', '--text-secondary', '--text-muted', '--border-main'].map(k => [k, light[k]])), {
    '--bg-app': '#FAF9F5', '--bg-sidebar': '#F2F0EA', '--bg-card': '#FFFFFF', '--bg-card-hover': '#F1EFE9', '--text-primary': '#1A1915', '--text-secondary': '#46443E', '--text-muted': '#6F6C63', '--border-main': 'rgba(0, 0, 0, 0.06)',
  });
  for (const theme of [dark, light]) {
    assert.equal(theme['--accent-main'], '#FF6600');
    assert.equal(theme['--accent-active'], '#E55C00');
  }
});

test('landing font roles use versioned self-hosted woff2 files', () => {
  assert.match(css, /--font-sans:\s*"Hanken Grotesk", "Aptos"/);
  assert.match(css, /--font-heading:\s*var\(--font-sans\)/);
  assert.match(css, /--font-mono:\s*"Geist Mono"/);
  assert.doesNotMatch(css, /Plus Jakarta Sans|DM Sans|Space Grotesk|Source Serif 4/);
  assert.doesNotMatch(css, /fonts\.googleapis|fonts\.gstatic|font-family: 'Inter'/);
  for (const font of ['hanken-grotesk-latin', 'hanken-grotesk-latin-ext', 'geist-mono']) {
    const file = `/fonts/${font}-v1.woff2`;
    assert.ok(css.includes(file));
    assert.equal(readFileSync(path.join(__dirname, '../public', file)).subarray(0, 4).toString(), 'wOF2');
  }
  assert.match(read('../index.html'), /preload[^>]+hanken-grotesk-latin-v1\.woff2/);
  assert.match(read('../index.html'), /preload[^>]+geist-mono-v1\.woff2/);
  assert.match(read('lib/tableImage.ts'), /const SANS = '"Hanken Grotesk"/);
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
  assert.match(hook, /dark: '#0B0B0D', light: '#FAF9F5'/);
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

test('first paint uses stored theme or local time even when storage is blocked', () => {
  const { runInNewContext } = require('node:vm');
  const init = read('../public/theme-init.js');
  for (const [hour, stored, expected] of [[7, 'dark', 'dark'], [22, 'light', 'light'], [6, null, 'light'], [17, null, 'dark'], [12, 'blocked', 'light']]) {
    const root = { style: {}, classList: new Set() };
    const meta = {};
    const head = [];
    runInNewContext(init, {
      Date: class { getHours() { return hour; } },
      localStorage: { getItem() { if (stored === 'blocked') throw Error(); return stored; } },
      document: {
        documentElement: root,
        querySelector: () => ({ setAttribute(k, v) { meta[k] = v; } }),
        createElement: () => ({ setAttribute() {} }),
        head: { appendChild: el => head.push(el) },
      },
    });
    assert.ok(root.classList.has(expected + '-theme'));
    assert.equal(root.style.colorScheme, expected);
    assert.equal(meta.content, expected === 'light' ? '#FAF9F5' : '#0B0B0D');
    assert.ok(head[0].href.includes(expected));
  }
});
