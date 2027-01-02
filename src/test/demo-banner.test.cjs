const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { transformSync } = require('esbuild');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const daftarJabatan = file => [...readFileSync(path.join(__dirname, '..', file), 'utf8').match(/const JABATAN = \[([^\]]+)\]/)[1].matchAll(/'([^']+)'/g)].map(x => x[1]);
const JABATAN = daftarJabatan('services/akun.ts');

function renderApp(hostname, user = null, dismissed = false, loading = false, gmail = null) {
  const cache = new Map();
  const hooks = {
    useNetwork: () => ({ isOnline: true }),
    useTheme: () => ({ theme: 'light', toggle() {} }),
    useChat: () => ({ messages: [], mountedRef: {}, messagesRef: {}, lastSentRef: {} }),
    useModelSwitch: () => ({}), usePocket: () => ({}),
    useSwipeSidebar: () => ({}), useAppRefresh: () => ({}),
    useInputBarHeight() {}, useBackClose() {},
    useLiveVoice: () => ({ phase: 'idle', active: false, allowed: false, start() {}, stop() {}, interrupt() {} }),
  };
  function load(file) {
    if (cache.has(file)) return cache.get(file);
    const module = { exports: {} };
    const localRequire = id => {
      if (id.endsWith('/AuthProvider')) return { useAuth: () => ({ user, loading, login() {}, authError: null, gmail }) };
      if (id.endsWith('/services/akun')) return { JABATAN, idKlienGmail: async () => null };
      if (id.includes('/hooks/')) return hooks;
      if (id === 'motion/react') return { m: new Proxy({}, { get: (_, tag) => tag }), useReducedMotion: () => false, AnimatePresence: ({ children }) => React.createElement(React.Fragment, null, children) };
      if (id.startsWith('.')) {
        const name = path.basename(id);
        if (id.includes('components/') && name !== 'LoginPage') {
          return { [name]: () => null };
        }
        const base = path.resolve(path.dirname(file), id);
        return load(require('fs').existsSync(`${base}.ts`) ? `${base}.ts` : `${base}.tsx`);
      }
      return require(id);
    };
    vm.runInNewContext(transformSync(readFileSync(file, 'utf8'), { loader: file.endsWith('tsx') ? 'tsx' : 'ts', format: 'cjs', jsx: 'automatic' }).code,
      { module, exports: module.exports, require: localRequire, window: { location: { hostname } }, sessionStorage: { getItem() { throw Error('must not read legacy storage'); }, setItem() { throw Error('must not persist'); } } });
    cache.set(file, module.exports);
    return module.exports;
  }
  return renderToStaticMarkup(React.createElement(load(path.join(__dirname, '..', 'App.tsx')).default));
}

test('login has no demo request banner on any hostname', () => {
  for (const host of ['app.dash5.id', 'dash5.my.id', 'localhost', 'dash5.id']) {
    const html = renderApp(host);
    assert.match(html, /type="submit"/);
    assert.doesNotMatch(html, /Request demo access|demo-banner|mailto:alvianur@dash5.id|h000|dash5.internal|Demo Account/i);
  }
});

test('login identifier shows ID and keeps username autofill', () => {
  const html = renderApp('app.dash5.id');
  const input = html.match(/<input\b[^>]*autocomplete="username"[^>]*>/i)?.[0] ?? '';
  assert.match(input, /\bid="login-id"/);
  assert.match(html, /<input id="login-id"[^>]*placeholder=" "[^>]*>\s*<label for="login-id" class="login-float-label">ID<\/label>/);
  assert.match(html, /<input id="login-password"[^>]*placeholder=" "[^>]*>\s*<label for="login-password" class="login-float-label">Password<\/label>/);
  assert.doesNotMatch(html, /ID pengguna|Kata sandi/);
  assert.match(html, /<input id="login-password"[^>]*autocomplete="current-password"/i);
});

test('Gmail signup replaces the password form and asks only for name, NIK and position', () => {
  const tanda = { token: 't', nonce: 'n', email: 'baru@gmail.com', nama: 'Budi Santoso' };
  const daftar = renderApp('dash5.my.id', null, false, false, { tahap: 'daftar', tanda });
  assert.match(daftar, /Daftar akun baru/);
  assert.match(daftar, /baru@gmail\.com/);
  assert.match(daftar, /id="daftar-nama"[^>]*value="Budi Santoso"/);
  assert.match(daftar, /id="daftar-nik"/);
  const pilihan = daftar.match(/<select id="daftar-jabatan"[\s\S]*?<\/select>/)?.[0] ?? '';
  assert.deepEqual([...pilihan.matchAll(/<option value="([^"]+)"/g)].map(x => x[1]), JABATAN);
  assert.deepEqual(daftarJabatan('../cloudrun/server/google/gmail.js'), JABATAN);
  assert.doesNotMatch(daftar, /type="password"/);
  const menunggu = renderApp('dash5.my.id', null, false, false, { tahap: 'menunggu', tanda });
  assert.match(menunggu, /Menunggu persetujuan/);
  assert.doesNotMatch(menunggu, /<input|Cek persetujuan/);
  const ditolak = renderApp('dash5.my.id', null, false, false, { tahap: 'ditolak', tanda });
  assert.match(ditolak, /Akses belum diberikan/);
  assert.doesNotMatch(ditolak, /<input/);
});

test('banner component and styles are gone', () => {
  assert.equal(require('node:fs').existsSync(path.join(__dirname, '..', 'components/DemoBanner.tsx')), false);
  assert.doesNotMatch(readFileSync(path.join(__dirname, '..', 'index.css'), 'utf8'), /demo-banner/);
});

test('login labels sit inside the field and disappear once something is typed or autofilled', () => {
  const css = readFileSync(path.join(__dirname, '..', 'index.css'), 'utf8');
  assert.match(css, /\.login-input:is\(:not\(:placeholder-shown\), :autofill, :-webkit-autofill\) \+ \.login-float-label \{\s*opacity: 0;/);
  assert.doesNotMatch(css, /\.login-float-label[^}]*scale\(/);
});
