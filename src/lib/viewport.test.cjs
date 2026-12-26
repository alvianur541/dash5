const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');

const { outputFiles } = buildSync({ entryPoints: [path.join(__dirname, 'viewport.ts')], bundle: true, format: 'cjs', write: false });

function layar({ touch = true } = {}) {
  const on = {};
  const listen = (type, fn) => { on[type] = fn; };
  const vv = { width: 390, height: 844, scale: 1, offsetTop: 0, addEventListener: listen };
  const win = { innerWidth: 390, innerHeight: 844, scrollY: 0, visualViewport: vv, matchMedia: () => ({ matches: touch }), addEventListener: listen, scrollTo() {} };
  const state = { keyboard: false, appH: '' };
  const doc = {
    activeElement: { matches: () => false },
    addEventListener() {},
    documentElement: {
      toggleAttribute: (_, v) => { state.keyboard = v; },
      style: { setProperty: (_, v) => { state.appH = v; } },
    },
  };
  const mod = { exports: {} };
  new Function('module', 'exports', 'window', 'document', outputFiles[0].text)(mod, mod.exports, win, doc);
  mod.exports.trackVisualViewport();
  return {
    state,
    set({ inner = win.innerHeight, height = vv.height, width = win.innerWidth, typing = false }) {
      win.innerHeight = inner; win.innerWidth = width; vv.height = height;
      doc.activeElement = { matches: () => typing };
      on.resize();
    },
  };
}

test('papan ketik dikenali saat innerHeight tetap maupun ikut mengecil', () => {
  const lama = layar();
  assert.equal(lama.state.keyboard, false);
  lama.set({ height: 500, typing: true });
  assert.equal(lama.state.keyboard, true);

  const baru = layar();
  baru.set({ inner: 500, height: 500, typing: true });
  assert.equal(baru.state.keyboard, true);
  assert.equal(baru.state.appH, '500px');
  baru.set({ inner: 844, height: 844, typing: true });
  assert.equal(baru.state.keyboard, false);
});

test('layar mengecil bukan karena papan ketik tidak dianggap papan ketik', () => {
  const hp = layar();
  hp.set({ inner: 500, height: 500 });
  assert.equal(hp.state.keyboard, false);
  hp.set({ inner: 844, height: 844 });
  hp.set({ inner: 390, height: 390, width: 844, typing: true });
  assert.equal(hp.state.keyboard, false);

  const laptop = layar({ touch: false });
  laptop.set({ inner: 500, height: 500, typing: true });
  assert.equal(laptop.state.keyboard, false);
});

test('pembungkus kotak ketik tanpa blur supaya kursor iPhone tidak tertinggal', () => {
  const css = fs.readFileSync(path.join(__dirname, '../index.css'), 'utf8');
  for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/composer|input-bar/.test(selector)) assert.doesNotMatch(body, /backdrop-filter|will-change|translateZ|translate3d/, selector.trim());
  }
  const dialog = fs.readFileSync(path.join(__dirname, '../components/ChangePasswordDialog.tsx'), 'utf8');
  assert.doesNotMatch(dialog, /backdrop-blur/);
});
