const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const net = require('node:net');
const express = require('express');
const { GoogleAuth } = require('google-auth-library');

const PROYEK = 'proyek-uji';
const TEKNISI = { localId: '11111111-1111-4111-8111-111111111111', email: 'teknisi@uji.test', sandi: 'sandi-lama-1', audience: 'technician' };
const PELANGGAN = { localId: '22222222-2222-4222-8222-222222222222', email: 'pelanggan@uji.test', sandi: 'sandi-lama-2', audience: 'customer' };
const MATI = { localId: '33333333-3333-4333-8333-333333333333', email: 'mati@uji.test', sandi: 'sandi-lama-3', audience: 'technician', disabled: true };
const TANPA_PERAN = { localId: '44444444-4444-4444-8444-444444444444', email: 'aneh@uji.test', sandi: 'sandi-lama-4' };
const AKUN = [TEKNISI, PELANGGAN, MATI, TANPA_PERAN];

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const b64 = nilai => Buffer.from(JSON.stringify(nilai)).toString('base64url');
const isiToken = token => JSON.parse(Buffer.from(token.split('.')[1], 'base64url'));
const balas = (status, isi, headers = {}) => new Response(JSON.stringify(isi), { status, headers: { 'content-type': 'application/json', ...headers } });
const tolakan = pesan => balas(400, { error: { code: 400, message: pesan } });

function tokenId(akun, ubah = {}, kepala = {}) {
  const kini = Math.floor(Date.now() / 1000);
  const badan = `${b64({ alg: 'RS256', kid: 'k1', typ: 'JWT', ...kepala })}.${b64({
    iss: `https://securetoken.google.com/${PROYEK}`, aud: PROYEK, sub: akun.localId, email: akun.email, auth_time: kini, iat: kini, exp: kini + 3600,
    ...(akun.audience ? { app_metadata: { audience: akun.audience } } : {}), user_metadata: { display_name: 'Uji' }, ...ubah,
  })}`;
  return `${badan}.${crypto.sign('RSA-SHA256', Buffer.from(badan), privateKey).toString('base64url')}`;
}

const KLIEN = 'klien-uji.apps.googleusercontent.com';
const GMAIL = new Map();
const NONCE = 'n'.repeat(43);
function tokenGmail(orang, ubah = {}) {
  const kini = Math.floor(Date.now() / 1000);
  const badan = `${b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' })}.${b64({
    iss: 'https://accounts.google.com', aud: KLIEN, sub: orang.sub, email: orang.email, email_verified: true, iat: kini, exp: kini + 3600,
    nonce: crypto.createHash('sha256').update(NONCE).digest('hex'), ...ubah,
  })}`;
  return `${badan}.${crypto.sign('RSA-SHA256', Buffer.from(badan), privateKey).toString('base64url')}`;
}
const FUNGSI_AKUN = {
  akun_google_masuk: q => GMAIL.get(q.p_sub) || { status: 'baru' },
  akun_google_jabatan: q => { if (jabatanMati) throw new Error('mati'); return [...GMAIL.values()].find(a => a.user_id === q.p_user_id && a.status === 'disetujui')?.jabatan ?? null; },
  akun_google_daftar: q => { GMAIL.set(q.p_sub, { status: 'menunggu', email: q.p_email, nama: q.p_nama, nik: q.p_nik, jabatan: q.p_jabatan, user_id: null }); return 'menunggu'; },
  akun_google_daftar_semua: () => [...GMAIL].map(([id, a]) => ({ id, ...a })),
  akun_google_periksa: q => GMAIL.get(q.p_sub) || null,
  akun_google_hapus: q => {
    const a = GMAIL.get(q.p_sub);
    if (a.user_id && a.user_id !== q.p_buatan) return 'akun_lama';
    GMAIL.delete(q.p_sub);
    return 'dihapus';
  },
  akun_google_putuskan: q => { Object.assign(GMAIL.get(q.p_sub), { status: q.p_status, user_id: q.p_user_id || GMAIL.get(q.p_sub).user_id }); return q.p_status; },
};

const perpanjangan = new Map();
const keluar = [];
const kueri = [];
const fetchAsli = globalThis.fetch;
const tokenAsli = GoogleAuth.prototype.getClient;
const SURAT = [];
let alamat, server, database, databaseSiap, pos, posNyala = true, jabatanMati = false, bolehHapus = true, gambarBoleh = [{ id: 1 }];

async function fetchTiruan(url, opsi = {}) {
  const tujuan = String(url);
  if (tujuan.startsWith('http://127.0.0.1')) return fetchAsli(url, opsi);
  keluar.push(tujuan);
  const isi = opsi.body ? JSON.parse(opsi.body) : {};
  if (tujuan.includes('/metadata/x509/')) return balas(200, { k1: publicKey.export({ type: 'spki', format: 'pem' }) }, { 'cache-control': 'max-age=3600' });
  if (tujuan.includes(':signInWithPassword')) {
    const akun = AKUN.find(a => a.email === isi.email);
    if (!akun || akun.sandi !== isi.password) return tolakan('INVALID_LOGIN_CREDENTIALS');
    if (akun.disabled) return tolakan('USER_DISABLED');
    perpanjangan.set(`r-${akun.email}`, akun);
    return balas(200, { idToken: tokenId(akun), refreshToken: `r-${akun.email}` });
  }
  if (tujuan.includes('securetoken.googleapis.com')) {
    const akun = perpanjangan.get(isi.refresh_token);
    return akun ? balas(200, { id_token: tokenId(akun), refresh_token: isi.refresh_token }) : tolakan('INVALID_REFRESH_TOKEN');
  }
  if (tujuan.includes('/oauth2/v1/certs')) return balas(200, { k1: publicKey.export({ type: 'spki', format: 'pem' }) }, { 'cache-control': 'max-age=3600' });
  if (tujuan.includes(':signJwt')) return balas(200, { signedJwt: isi.payload });
  if (tujuan.includes(':signInWithCustomToken')) {
    const { uid, claims } = JSON.parse(isi.token);
    const akun = AKUN.find(a => a.localId === uid);
    return akun.disabled ? tolakan('USER_DISABLED') : balas(200, { idToken: tokenId(akun, claims), refreshToken: `r-${akun.email}` });
  }
  if (tujuan.endsWith(`/projects/${PROYEK}/accounts`)) {
    if (AKUN.some(a => a.localId === isi.localId)) return tolakan('DUPLICATE_LOCAL_ID');
    if (AKUN.some(a => a.email === isi.email)) return tolakan('EMAIL_EXISTS');
    AKUN.push({ localId: isi.localId, email: isi.email });
    return balas(200, {});
  }
  if (tujuan.includes('/accounts:delete')) {
    if (!bolehHapus) return balas(403, { error: { message: 'PERMISSION_DENIED' } });
    const i = AKUN.findIndex(a => a.localId === isi.localId);
    if (i < 0) return tolakan('USER_NOT_FOUND');
    AKUN.splice(i, 1);
    return balas(200, {});
  }
  if (tujuan.includes('/accounts:update')) {
    const akun = AKUN.find(a => a.localId === isi.localId);
    if (isi.password) akun.sandi = isi.password;
    if ('disableUser' in isi) akun.disabled = isi.disableUser;
    if (isi.customAttributes) Object.assign(akun, { audience: undefined, klaimDiubah: true }, JSON.parse(isi.customAttributes).app_metadata);
    return balas(200, {});
  }
  if (tujuan.includes('storage.googleapis.com')) return new Response('RIFFWEBP', { headers: { 'content-length': '8' } });
  return balas(500, {});
}

const dengar = (aplikasi, port) => new Promise((selesai, gagal) => { const s = http.createServer(aplikasi).once('error', gagal).listen(port, '127.0.0.1', () => selesai(s)); });

const posTiruan = () => net.createServer(soket => {
  let surat = null, sisa = '';
  soket.on('error', () => null).write('220 uji\r\n');
  const perintah = baris => {
    if (surat) {
      if (baris !== '.') { surat.isi += `${baris}\n`; return undefined; }
      SURAT.push(surat); surat = null;
      return '250 ok';
    }
    if (baris.startsWith('EHLO')) return '250-uji\r\n250 AUTH PLAIN';
    if (baris.startsWith('AUTH')) return posNyala ? '235 ok' : '535 ditolak';
    if (baris.startsWith('RCPT')) soket.tujuan = /<(.*)>/.exec(baris)[1];
    if (baris === 'DATA') { surat = { tujuan: soket.tujuan, isi: '' }; return '354 lanjut'; }
    return '250 ok';
  };
  soket.on('data', d => {
    const baris = (sisa + d).split('\r\n');
    sisa = baris.pop();
    for (const b of baris) { const balasan = perintah(b); if (balasan) soket.write(`${balasan}\r\n`); }
  });
});

const isiSurat = ({ isi }) => isi.replace(/=\n/g, '').replace(/(?:=[0-9A-F]{2})+/g, h => Buffer.from(h.replaceAll('=', ''), 'hex').toString());

async function dengarBerurutan(pertama, kedua) {
  for (;;) {
    const a = await dengar(pertama, 0);
    const b = await dengar(kedua, a.address().port + 1).catch(() => null);
    if (b) return [a, b];
    a.close();
  }
}

before(async () => {
  globalThis.fetch = fetchTiruan;
  GoogleAuth.prototype.getClient = async () => ({ getAccessToken: async () => ({ token: 'token-server' }) });
  [database, databaseSiap] = await dengarBerurutan((req, res) => {
    const potongan = [];
    req.on('data', d => potongan.push(d)).on('end', () => {
      kueri.push({ metode: req.method, jalur: req.url, kepala: req.headers, isi: Buffer.concat(potongan).toString() });
      res.setHeader('content-type', 'application/json');
      res.setHeader('content-range', '0-0/7');
      const fungsi = FUNGSI_AKUN[/^\/rpc\/(akun_google_\w+)$/.exec(req.url)?.[1]];
      if (fungsi) { try { return res.end(JSON.stringify(fungsi(JSON.parse(kueri.at(-1).isi)))); } catch (err) { res.statusCode = 500; return res.end(JSON.stringify({ message: err.message })); } }
      return res.end(JSON.stringify(req.url.startsWith('/manual_figures') ? gambarBoleh : [{ id: 1 }]));
    });
  }, (_req, res) => res.end());
  const port = database.address().port;
  pos = posTiruan();
  await new Promise(selesai => { pos.listen(0, '127.0.0.1', selesai); });
  Object.assign(process.env, { SURAT_SERVER: `smtp://127.0.0.1:${pos.address().port}`, SURAT_PENGIRIM: 'app@uji.test', SURAT_SANDI: 'sandi-uji', SURAT_PENGELOLA: 'boss@uji.test', SURAT_ALAMAT_APP: 'https://uji.test/' });
  Object.assign(process.env, { GOOGLE_CLOUD_PROJECT: PROYEK, GOOGLE_DB_PORT: String(port), GOOGLE_BUCKET: 'ember-uji', GOOGLE_IDENTITY_KEY: 'kunci-uji', GOOGLE_LOGIN_CLIENT_ID: KLIEN, GOOGLE_SERVER_ACCOUNT: 'server@uji.test' });
  for (const nama of Object.keys(require.cache)) if (/[\\/]server[\\/](google[\\/]|config|upstream|alamat-data)/.test(nama)) delete require.cache[nama];
  const app = express();
  require('../../server/google').pasangGoogle(app, () => {});
  server = await dengar(app, 0);
  alamat = `http://127.0.0.1:${server.address().port}/google`;
});

after(() => {
  globalThis.fetch = fetchAsli;
  GoogleAuth.prototype.getClient = tokenAsli;
  for (const s of [server, database, databaseSiap]) { s.closeAllConnections(); s.close(); }
  pos.close();
});

async function minta(jalur, { token, isi, metode = isi ? 'POST' : 'GET', kepala = {} } = {}) {
  const r = await fetchAsli(alamat + jalur, {
    method: metode, body: isi && JSON.stringify(isi),
    headers: { ...(isi ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...kepala },
  });
  const teks = await r.text();
  let data = teks;
  try { data = JSON.parse(teks); } catch { data = teks; }
  return { status: r.status, data, kepala: r.headers };
}

const masuk = akun => minta('/auth/v1/token?grant_type=password', { isi: { email: akun.email, password: akun.sandi } });

test('login membalas sesi berbentuk Supabase dengan ID akun yang sama', async () => {
  const { status, data } = await masuk(TEKNISI);
  assert.equal(status, 200);
  assert.equal(data.user.id, TEKNISI.localId);
  assert.equal(data.user.app_metadata.audience, 'technician');
  assert.equal(data.user.user_metadata.display_name, 'Uji');
  assert.ok(data.access_token && data.refresh_token && data.expires_in > 3500);
});

test('sandi salah, akun mati, dan akun tanpa peran ditolak', async () => {
  assert.equal((await masuk({ ...TEKNISI, sandi: 'salah' })).data.error_code, 'invalid_credentials');
  assert.equal((await masuk(MATI)).data.error_code, 'user_banned');
  assert.equal((await masuk(TANPA_PERAN)).status, 400);
});

test('sesi diperpanjang, dan tanda perpanjangan dari Supabase lama ditolak sebagai sesi habis', async () => {
  const { data } = await masuk(TEKNISI);
  assert.equal((await minta('/auth/v1/token?grant_type=refresh_token', { isi: { refresh_token: data.refresh_token } })).status, 200);
  const lama = await minta('/auth/v1/token?grant_type=refresh_token', { isi: { refresh_token: 'abcdefghijkl' } });
  assert.equal(lama.status, 400);
  assert.equal(lama.data.error_code, 'refresh_token_not_found');
});

test('token palsu tidak pernah sampai ke database', async () => {
  const sah = tokenId(TEKNISI);
  const [h, p, s] = sah.split('.');
  const palsu = [
    `${h}.${b64({ ...isiToken(sah), sub: PELANGGAN.localId })}.${s}`,
    `${b64({ alg: 'none', kid: 'k1' })}.${p}.x`,
    `${b64({ alg: 'HS256', kid: 'k1' })}.${p}.${crypto.createHmac('sha256', publicKey.export({ type: 'spki', format: 'pem' })).update('x').digest('base64url')}`,
    tokenId(TEKNISI, { iss: 'https://securetoken.google.com/proyek-lain', aud: 'proyek-lain' }),
    tokenId(TEKNISI, { iat: 1000, exp: 2000 }),
    tokenId(TEKNISI, {}, { kid: 'k2' }),
    tokenId(TANPA_PERAN),
  ];
  const sebelum = kueri.length;
  for (const token of palsu) assert.equal((await minta('/rest/v1/chat_sessions?select=id', { token })).status, 401);
  assert.equal(kueri.length, sebelum);
});

test('database menerima tanda pendek berisi identitas pemanggil, bukan token Google', async () => {
  const token = tokenId(TEKNISI);
  const { status, data, kepala } = await minta('/rest/v1/chat_sessions?select=id', { token, kepala: { prefer: 'count=exact', 'accept-profile': 'auth', 'x-lain': '1' } });
  assert.equal(status, 200);
  assert.deepEqual(data, [{ id: 1 }]);
  assert.equal(kepala.get('content-range'), '0-0/7');
  const k = kueri.at(-1);
  const isi = isiToken(k.kepala.authorization.slice(7));
  assert.notEqual(k.kepala.authorization, `Bearer ${token}`);
  assert.equal(isi.role, 'authenticated');
  assert.equal(isi.sub, TEKNISI.localId);
  assert.equal(isi.email, TEKNISI.email);
  assert.deepEqual(isi.app_metadata, { audience: 'technician' });
  assert.ok(isi.exp - Date.now() / 1000 <= 300);
  assert.equal(k.kepala.prefer, 'count=exact');
  assert.equal(k.kepala['accept-profile'], undefined);
  assert.equal(k.kepala['x-lain'], undefined);
});

test('tanpa login hanya pencarian akun dari NIK yang terbuka', async () => {
  assert.equal((await minta('/rest/v1/rpc/resolve_auth_email', { isi: { p_nik: 'H1' } })).status, 200);
  assert.equal(isiToken(kueri.at(-1).kepala.authorization.slice(7)).role, 'anon');
  assert.equal((await minta('/rest/v1/rpc/is_customer', { isi: {} })).status, 401);
  assert.equal((await minta('/rest/v1/documents?select=id')).status, 401);
  assert.equal((await minta('/rest/v1/chat_sessions', { token: tokenId(TEKNISI), metode: 'PUT', isi: {} })).status, 405);
  assert.equal((await minta('/auth/v1/admin/users')).status, 404);
});

test('gambar hanya untuk yang berhak, dan jalur di luar folder manual ditolak', async () => {
  const jalur = '/storage/v1/object/manual-figures/zx200-5g/workshop/p1.webp';
  const g = await minta(jalur, { token: tokenId(TEKNISI) });
  assert.equal(g.status, 200);
  assert.equal(g.kepala.get('content-type'), 'image/webp');
  assert.match(keluar.at(-1), /\/b\/ember-uji\/o\/zx200-5g%2Fworkshop%2Fp1\.webp\?alt=media$/);
  assert.equal((await minta(jalur)).status, 401);
  gambarBoleh = [];
  assert.equal((await minta(jalur, { token: tokenId(PELANGGAN) })).status, 404);
  gambarBoleh = [{ id: 1 }];
  assert.equal((await minta(jalur, { token: tokenId(PELANGGAN) })).status, 200);
  for (const buruk of ['/storage/v1/object/lain/a/b/c.webp', '/storage/v1/object/manual-figures/a/b/..%2fc.webp', '/storage/v1/object/manual-figures/a/../../c.webp']) {
    assert.equal((await minta(buruk, { token: tokenId(TEKNISI) })).status, 404);
  }
});

test('ganti sandi hanya untuk akun sendiri, minimal 10 huruf, dan tidak bisa mengubah peran', async () => {
  const token = tokenId(TEKNISI);
  const ganti = isi => minta('/auth/v1/user', { token, metode: 'PUT', isi });
  assert.equal((await ganti({ password: 'pendek' })).data.error_code, 'weak_password');
  assert.equal((await ganti({ password: 'cukup-panjang-1', data: { role: 'admin' } })).status, 422);
  assert.equal((await ganti({ password: 'cukup-panjang-1' })).status, 200);
  assert.equal(TEKNISI.sandi, 'cukup-panjang-1');
  assert.equal((await minta('/auth/v1/user', { metode: 'PUT', isi: { password: 'cukup-panjang-2' } })).status, 401);
});

test('tebak sandi beruntun ditahan', async () => {
  const hasil = [];
  for (let i = 0; i < 12; i++) hasil.push((await masuk({ email: 'tebak@uji.test', sandi: 'x' })).status);
  assert.deepEqual(hasil.slice(-2), [429, 429]);
  assert.equal(hasil.filter(s => s === 429).length, 2);
});

const BARU = { sub: '101', email: 'baru@gmail.com' };
const lewatGmail = (orang, ubah, isi = {}) => minta('/auth/v1/token?grant_type=id_token', { isi: { provider: 'google', id_token: tokenGmail(orang, ubah), nonce: NONCE, ...isi } });
const daftar = (orang, nama, nik, jabatan = 'Teknisi') => minta('/auth/v1/daftar', { isi: { id_token: tokenGmail(orang), nonce: NONCE, nama, nik, jabatan } });
const pengelola = () => tokenId(TEKNISI, { app_metadata: { audience: 'technician', pengelola: true } });
const putus = (id, tindakan, token = pengelola()) => minta('/kelola/akun', { token, isi: { id, tindakan } });

test('alamat setelan memberi tahu app bahwa login Gmail terbuka', async () => {
  assert.deepEqual((await minta('/auth/v1/settings')).data, { external: { google: true }, google_client_id: KLIEN, kabar_email: true });
});

test('Gmail baru: daftar, menunggu, disetujui, masuk, lalu dicabut', async () => {
  assert.equal((await lewatGmail(BARU)).data.error_code, 'gmail_baru');
  assert.equal((await daftar(BARU, 'A', '1846')).data.error_code, 'nama_salah');
  assert.equal((await daftar(BARU, 'Budi Santoso', 'abc')).data.error_code, 'nik_salah');
  for (const salah of ['', 'Direktur', null, ['Manager']]) assert.equal((await daftar(BARU, 'Budi Santoso', '1901', salah)).data.error_code, 'jabatan_salah');
  assert.deepEqual((await daftar(BARU, '  Budi   Santoso ', '1901', 'Section Head')).data, { status: 'menunggu' });
  assert.equal(GMAIL.get(BARU.sub).nik, 'H0001901');
  assert.equal(GMAIL.get(BARU.sub).nama, 'Budi Santoso');
  assert.equal(GMAIL.get(BARU.sub).jabatan, 'Section Head');
  assert.equal(isiToken(kueri.at(-1).kepala.authorization.slice(7)).role, 'pengelola_akun');
  assert.equal((await lewatGmail(BARU)).data.error_code, 'gmail_menunggu');
  assert.equal((await putus(BARU.sub, 'setujui')).status, 200);
  const sesi = await lewatGmail(BARU);
  assert.equal(sesi.status, 200);
  assert.equal(sesi.data.user.email, BARU.email);
  assert.equal(sesi.data.user.app_metadata.audience, 'technician');
  assert.equal(sesi.data.user.app_metadata.pengelola, undefined);
  assert.equal(sesi.data.user.user_metadata.jabatan, 'Section Head');
  assert.equal((await putus(BARU.sub, 'tolak')).status, 200);
  assert.equal(AKUN.find(a => a.email === BARU.email).disabled, true);
  assert.equal((await lewatGmail(BARU)).data.error_code, 'gmail_ditolak');
  assert.equal((await putus(BARU.sub, 'setujui')).status, 200);
  assert.equal((await lewatGmail(BARU)).status, 200);
});

test('persetujuan hanya bisa dilakukan pengelola, dan tidak bisa menyentuh akunnya sendiri', async () => {
  const lain = { sub: '102', email: 'lain@gmail.com' };
  await daftar(lain, 'Orang Lain', '1902');
  const teknisi = tokenId(TEKNISI);
  assert.equal((await putus(lain.sub, 'setujui', teknisi)).status, 403);
  assert.equal((await minta('/kelola/akun', { token: teknisi })).status, 403);
  assert.equal((await minta('/kelola/akun')).status, 403);
  assert.equal((await minta('/kelola/akun', { token: pengelola() })).data.length, 2);
  assert.equal((await putus(lain.sub, 'musnahkan')).status, 422);
  assert.equal((await putus(lain.sub, 'hapus')).data.error_code, 'belum_dicabut');
  assert.equal((await putus(lain.sub, 'hapus', teknisi)).status, 403);
  assert.equal((await putus('999', 'setujui')).status, 404);
  GMAIL.get(lain.sub).user_id = TEKNISI.localId;
  assert.equal((await putus(lain.sub, 'setujui')).data.error_code, 'akun_sendiri');
  assert.equal(GMAIL.get(lain.sub).status, 'menunggu');
});

test('NIK milik akun lama: Gmail dihubungkan ke akun itu, tidak membuat akun baru', async () => {
  const lama = { localId: '55555555-5555-4555-8555-555555555555', email: 'h0001903@uji.test', audience: 'technician' };
  AKUN.push(lama);
  const orang = { sub: '103', email: 'pribadi@gmail.com' };
  await daftar(orang, 'Teknisi Lama', 'H0001903');
  GMAIL.get(orang.sub).user_id = lama.localId;
  const jumlah = AKUN.length;
  GMAIL.get(orang.sub).dipakai = true;
  assert.equal((await putus(orang.sub, 'setujui')).data.error_code, 'nik_dipakai');
  GMAIL.get(orang.sub).dipakai = false;
  assert.equal((await putus(orang.sub, 'setujui')).status, 200);
  assert.equal(AKUN.length, jumlah);
  assert.equal(lama.klaimDiubah, undefined);
  assert.equal((await lewatGmail(orang)).data.user.id, lama.localId);
});

test('akun yang aksesnya dicabut bisa dihapus lalu mendaftar dari awal; akun lama tidak ikut terhapus', async () => {
  const orang = { sub: '110', email: 'hapus@gmail.com' };
  await daftar(orang, 'Akan Dihapus', '1910');
  const baris = async sub => (await minta('/kelola/akun', { token: pengelola() })).data.find(a => a.id === sub);
  await putus(orang.sub, 'setujui');
  assert.equal((await putus(orang.sub, 'hapus')).data.error_code, 'belum_dicabut');
  assert.equal((await baris(orang.sub)).bisa_dihapus, false);
  assert.equal((await baris(orang.sub)).hapus_permanen, true);
  await putus(orang.sub, 'tolak');
  assert.equal((await baris(orang.sub)).bisa_dihapus, true);
  bolehHapus = false;
  assert.equal((await putus(orang.sub, 'hapus')).status, 503);
  assert.ok(GMAIL.has(orang.sub));
  bolehHapus = true;
  assert.deepEqual((await putus(orang.sub, 'hapus')).data, { status: 'dihapus' });
  assert.equal(AKUN.some(a => a.email === orang.email), false);
  assert.equal((await lewatGmail(orang)).data.error_code, 'gmail_baru');
  assert.equal((await daftar(orang, 'Akan Dihapus', '1910')).data.status, 'menunggu');
  await putus(orang.sub, 'tolak');
  assert.equal((await putus(orang.sub, 'hapus')).status, 200);

  await putus('103', 'tolak');
  assert.equal((await baris('103')).bisa_dihapus, false);
  assert.equal((await baris('103')).hapus_permanen, false);
  const jumlah = AKUN.length;
  assert.equal((await putus('103', 'hapus')).data.error_code, 'akun_lama');
  assert.equal(AKUN.length, jumlah);
  assert.ok(GMAIL.has('103'));
});

test('pendaftar baru dikabarkan ke pengelola, lalu pendaftar dikabari begitu disetujui', async () => {
  const orang = { sub: '120', email: 'kabar@gmail.com' };
  SURAT.length = 0;
  await daftar(orang, "Siti D'Uji", '1920', 'Unit Head');
  await daftar(orang, "Siti D'Uji", '1920', 'Unit Head');
  assert.deepEqual(SURAT.map(s => s.tujuan), ['boss@uji.test']);
  assert.match(isiSurat(SURAT[0]), /Siti D'Uji \(Unit Head\) mendaftar dengan kabar@gmail\.com/);
  assert.match(isiSurat(SURAT[0]), /Siti D&#39;Uji/);
  assert.match(isiSurat(SURAT[0]), /https:\/\/uji\.test\/\?akun/);
  assert.deepEqual((await putus(orang.sub, 'setujui')).data, { status: 'disetujui', surat: 'terkirim' });
  assert.deepEqual(SURAT.map(s => s.tujuan), ['boss@uji.test', orang.email]);
  assert.match(isiSurat(SURAT[1]), /pendaftaran Anda sudah disetujui/);
  assert.doesNotMatch(isiSurat(SURAT[1]), /1920/);
  assert.deepEqual((await putus(orang.sub, 'setujui')).data, { status: 'disetujui' });
  assert.deepEqual((await putus(orang.sub, 'tolak')).data, { status: 'ditolak' });
  assert.equal(SURAT.length, 2);
});

test('jabatan tetap sama lewat Gmail, ganti sandi, login sandi, dan perpanjangan sesi', async () => {
  const orang = { sub: '122', email: 'manajer@gmail.com' };
  await daftar(orang, 'Ibu Manajer', '1922', 'Manager');
  await putus(orang.sub, 'setujui');
  const jabatan = r => r.data.user_metadata?.jabatan ?? r.data.user?.user_metadata.jabatan;
  const gmail = await lewatGmail(orang);
  assert.equal(jabatan(gmail), 'Manager');
  const token = gmail.data.access_token;
  assert.equal(jabatan(await minta('/auth/v1/user', { token, metode: 'PUT', isi: { password: 'sandi-manajer-1' } })), 'Manager');
  assert.equal(jabatan(await minta('/auth/v1/user', { token })), 'Manager');
  const sandi = await masuk({ email: orang.email, sandi: 'sandi-manajer-1' });
  assert.equal(jabatan(sandi), 'Manager');
  assert.equal(jabatan(await minta('/auth/v1/token?grant_type=refresh_token', { isi: { refresh_token: sandi.data.refresh_token } })), 'Manager');
  jabatanMati = true;
  try { assert.equal((await masuk({ email: orang.email, sandi: 'sandi-manajer-1' })).status, 200); } finally { jabatanMati = false; }
});

test('email gagal terkirim tidak menggagalkan pendaftaran maupun persetujuan', async () => {
  const orang = { sub: '121', email: 'gagal@gmail.com' };
  posNyala = false;
  try {
    assert.deepEqual((await daftar(orang, 'Pos Mati', '1921')).data, { status: 'menunggu' });
    assert.deepEqual((await putus(orang.sub, 'setujui')).data, { status: 'disetujui', surat: 'gagal' });
    assert.equal((await lewatGmail(orang)).status, 200);
  } finally { posNyala = true; }
});

test('tanda Gmail palsu, untuk app lain, kedaluwarsa, atau diputar ulang ditolak', async () => {
  const sebelum = kueri.length;
  const kini = Math.floor(Date.now() / 1000);
  for (const ubah of [{ aud: 'app-lain' }, { iss: 'https://palsu.test' }, { iat: kini - 9000, exp: kini - 5400 }, { nonce: 'lain' }, { nonce: undefined }, { email_verified: false }, { email_verified: undefined }]) {
    assert.equal((await lewatGmail(BARU, ubah)).data.error_code, 'bad_id_token', JSON.stringify(ubah));
  }
  assert.equal((await lewatGmail(BARU, {}, { nonce: 'x'.repeat(43) })).status, 400);
  assert.equal((await lewatGmail(BARU, {}, { nonce: undefined })).status, 400);
  assert.equal((await lewatGmail(BARU, {}, { id_token: tokenId(TEKNISI) })).status, 400);
  assert.equal(kueri.length, sebelum);
  assert.equal((await minta('/rest/v1/chat_sessions?select=id', { token: tokenGmail(BARU) })).status, 401);
});

test('hanya email yang dijamin Google yang boleh langsung dicocokkan ke akun lama', async () => {
  const pasti = async (orang, ubah) => { await lewatGmail(orang, ubah); return JSON.parse(kueri.at(-1).isi).p_email_pasti; };
  assert.equal(await pasti({ sub: '104', email: 'a@gmail.com' }), true);
  assert.equal(await pasti({ sub: '105', email: 'a@perusahaan.test' }), false);
  assert.equal(await pasti({ sub: '106', email: 'a@perusahaan.test' }, { hd: 'perusahaan.test' }), true);
});

test('saklar mati: alamat data tetap Supabase', () => {
  const { buatAlamat } = require('../../server/alamat-data');
  const config = { SUPABASE_URL: 'https://lama.test/', SUPABASE_ANON_KEY: 'a' };
  const token = tokenId(TEKNISI);
  const mati = buatAlamat(config, {});
  assert.equal(mati.GOOGLE_AKTIF, false);
  assert.equal(mati.alamatData(token), 'https://lama.test');
  assert.equal(mati.alamatUtama(), 'https://lama.test');
  const dua = buatAlamat(config, { GOOGLE_DATA: 'on', PORT: '9000' });
  assert.equal(dua.alamatData(token), 'http://127.0.0.1:9000/google');
  assert.equal(dua.alamatData('a.b.c'), 'https://lama.test');
  assert.equal(dua.alamatUtama(), 'https://lama.test');
  assert.equal(buatAlamat(config, { GOOGLE_DATA: 'on', DATA_UTAMA: 'google' }).alamatUtama(), 'http://127.0.0.1:8080/google');
});
