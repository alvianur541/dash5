const { test } = require('node:test');
const assert = require('node:assert/strict');
const { build } = require('esbuild');
const vm = require('node:vm');
const path = require('node:path');

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  const store = {
    getItem: k => (values.has(k) ? values.get(k) : null),
    setItem: (k, v) => { values.set(k, String(v)); Object.defineProperty(store, k, { enumerable: true, configurable: true, value: String(v) }); },
    removeItem: k => { values.delete(k); delete store[k]; },
  };
  for (const [k, v] of values) Object.defineProperty(store, k, { enumerable: true, configurable: true, value: v });
  return { store, values };
}

async function load(env, origin, initial) {
  const compiled = await build({
    entryPoints: [path.join(__dirname, 'supabase.ts')], bundle: true, write: false, platform: 'node', format: 'cjs',
    define: { 'import.meta.env': JSON.stringify(env) }, logLevel: 'silent',
  });
  const { store, values } = memoryStorage(initial);
  const context = {
    module: { exports: {} }, require, console, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval,
    Headers, Request, Response, fetch, AbortController, TextEncoder, TextDecoder, Promise, WebSocket,
    localStorage: store, window: { location: { origin } },
  };
  context.globalThis = context;
  context.self = context;
  vm.runInNewContext(compiled.outputFiles[0].text, context);
  return { api: context.module.exports, values };
}

test('URL relatif /supabase memakai domain halaman sendiri (tanpa CORS)', async () => {
  const { api } = await load({}, 'https://app.dash5.id');
  assert.equal(api.resolveSupabaseUrl('/supabase', 'https://app.dash5.id'), 'https://app.dash5.id/supabase');
  assert.equal(api.resolveSupabaseUrl('/supabase/', 'https://dash5.my.id'), 'https://dash5.my.id/supabase');
  assert.equal(api.resolveSupabaseUrl('https://x.supabase.co', 'https://app.dash5.id'), 'https://x.supabase.co');
  assert.equal(api.resolveSupabaseUrl(undefined, 'https://app.dash5.id'), undefined);
});

test('alamat /supabase di setelan build dialihkan ke jalur Google, alamat lain tetap', async () => {
  const { api } = await load({}, 'https://app.dash5.id');
  assert.equal(api.alamatData('/supabase'), '/api/google');
  assert.equal(api.alamatData('/supabase/'), '/api/google');
  assert.equal(api.alamatData('https://apps.contoh.co.id/supabase'), 'https://apps.contoh.co.id/supabase');
  assert.equal(api.alamatData(undefined), undefined);
});

test('login lama tetap berlaku saat alamat Supabase pindah domain', async () => {
  const { values } = await load(
    { VITE_SUPABASE_URL: 'https://app.dash5.id/supabase', VITE_SUPABASE_ANON_KEY: 'anon' },
    'https://app.dash5.id',
    { 'sb-dash5-auth-token': '{"access_token":"lama"}', 'dash-theme': 'dark' },
  );
  assert.equal(values.get('sb-app-auth-token'), '{"access_token":"lama"}');
  assert.equal(values.has('sb-dash5-auth-token'), false);
  assert.equal(values.get('dash-theme'), 'dark');
});

test('token yang sudah ada tidak ditimpa', async () => {
  const { values } = await load(
    { VITE_SUPABASE_URL: 'https://app.dash5.id/supabase', VITE_SUPABASE_ANON_KEY: 'anon' },
    'https://app.dash5.id',
    { 'sb-app-auth-token': 'baru', 'sb-dash5-auth-token': 'lama' },
  );
  assert.equal(values.get('sb-app-auth-token'), 'baru');
  assert.equal(values.get('sb-dash5-auth-token'), 'lama');
});

test('jalur Google memakai kunci login sendiri dan tidak mengambil login Supabase', async () => {
  const { api, values } = await load(
    { VITE_SUPABASE_URL: '/api/google', VITE_SUPABASE_ANON_KEY: 'anon' },
    'https://app.dash5.id',
    { 'sb-app-auth-token': 'supabase' },
  );
  assert.equal(api.kunciSesi('https://app.dash5.id/api/google'), 'sb-app-google-auth-token');
  assert.equal(api.kunciSesi('https://app.dash5.id/supabase'), 'sb-app-auth-token');
  assert.equal(api.kunciSesi(undefined), undefined);
  assert.equal(values.has('sb-app-google-auth-token'), false);
  assert.equal(values.get('sb-app-auth-token'), 'supabase');
});

test('kembali ke Supabase tidak mengambil login Google', async () => {
  const { values } = await load(
    { VITE_SUPABASE_URL: 'https://app.dash5.id/supabase', VITE_SUPABASE_ANON_KEY: 'anon' },
    'https://app.dash5.id',
    { 'sb-app-google-auth-token': 'google' },
  );
  assert.equal(values.has('sb-app-auth-token'), false);
  assert.equal(values.get('sb-app-google-auth-token'), 'google');
});
