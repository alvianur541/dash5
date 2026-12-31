const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const ts = require('typescript');
const { createClient } = require('@supabase/supabase-js');

const mod = { exports: {} };
new Function('module', 'exports', ts.transpileModule(readFileSync(join(__dirname, 'authFetch.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText)(mod, mod.exports);
const { buatAuthFetch } = mod.exports;

const DASAR = 'https://x.supabase.co';
const penuh = () => new Response(JSON.stringify({ code: 'over_request_rate_limit', msg: 'Request rate limit reached' }), { status: 429 });
const token = sisa => `${btoa('{"alg":"HS256","typ":"JWT"}')}.${btoa(JSON.stringify({ sub: 'u', exp: Math.floor(Date.now() / 1000) + sisa }))}.x`.replace(/=/g, '');
const sesi = sisa => ({ access_token: token(sisa), refresh_token: 'r', token_type: 'bearer', expires_in: sisa, expires_at: Math.floor(Date.now() / 1000) + sisa, user: { id: 'u', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' } });

function klien(ambil, simpanan = new Map()) {
  const storage = { getItem: k => simpanan.get(k) ?? null, setItem: (k, v) => simpanan.set(k, v), removeItem: k => simpanan.delete(k) };
  return createClient(DASAR, 'anon', { auth: { storage, storageKey: 'kunci', autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: buatAuthFetch(ambil, [1, 1]) } });
}

test('login yang ditolak karena penuh dicoba lagi sampai masuk', async () => {
  let n = 0;
  const { data, error } = await klien(async () => (++n < 3 ? penuh() : Response.json(sesi(3600)))).auth.signInWithPassword({ email: 'a@b.c', password: 'x' });
  assert.equal(error, null);
  assert.equal(data.user.id, 'u');
  assert.equal(n, 3);
});

test('login yang tetap penuh berhenti sesudah dua kali mencoba lagi', async () => {
  let n = 0;
  const { error } = await klien(async () => { n++; return penuh(); }).auth.signInWithPassword({ email: 'a@b.c', password: 'x' });
  assert.match(error.message, /rate limit/i);
  assert.equal(n, 3);
});

test('sandi salah tidak diulang', async () => {
  let n = 0;
  await klien(async () => { n++; return Response.json({ code: 'invalid_credentials', msg: 'Invalid login credentials' }, { status: 400 }); }).auth.signInWithPassword({ email: 'a@b.c', password: 'x' });
  assert.equal(n, 1);
});

test('perpanjangan sesi yang ditolak karena penuh tidak mengeluarkan pengguna', { timeout: 60_000 }, async () => {
  const simpanan = new Map([['kunci', JSON.stringify(sesi(-60))]]);
  let n = 0;
  const { data } = await klien(async () => (++n < 3 ? penuh() : Response.json(sesi(3600))), simpanan).auth.getSession();
  assert.ok(simpanan.has('kunci'));
  assert.equal(data.session?.user.id, 'u');
});

test('permintaan selain token diteruskan apa adanya', async () => {
  const res = await buatAuthFetch(async () => penuh(), [1])(`${DASAR}/rest/v1/chat_sessions`);
  assert.equal(res.status, 429);
});
