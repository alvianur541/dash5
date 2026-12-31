const { PROJECT_ID } = require('../config');
const { getAccessToken } = require('../upstream');
const { fungsiAkun } = require('./database');
const { pengguna, periksaToken } = require('./kunci');

const KUNCI = process.env.GOOGLE_IDENTITY_KEY || '';
const LAYANAN = 'https://identitytoolkit.googleapis.com/v1';
const AKUN_SERVER = process.env.GOOGLE_SERVER_ACCOUNT || '';
const AUDIENS_TOKEN_KHUSUS = 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit';
const JENDELA_MS = 5 * 60_000;
const MAKS_PER_AKUN = 10;
const MAKS_PER_ALAMAT = 120;
const SANDI_MIN = 10;
const BATAS_JABATAN_MS = 2_500;

const hitungan = new Map();

function melebihi(kunci, maks) {
  const kini = Date.now();
  let h = hitungan.get(kunci);
  if (!h || kini >= h.sampai) { h = { n: 0, sampai: kini + JENDELA_MS }; hitungan.set(kunci, h); }
  if (hitungan.size > 5_000) for (const [k, v] of hitungan) if (kini >= v.sampai) hitungan.delete(k);
  return ++h.n > maks;
}

const alamatPemanggil = req => String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim();
const tolak = (res, status, kode, pesan) => res.status(status).json({ code: status, error_code: kode, msg: pesan });

async function panggil(alamat, isi, kepala = {}) {
  const r = await fetch(alamat, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...kepala },
    body: JSON.stringify(isi), signal: AbortSignal.timeout(8_000),
  });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data, sebab: String(data?.error?.message || '').split(' ')[0] };
}

const kelola = async (jalur, isi) => panggil(`${LAYANAN}/projects/${PROJECT_ID}/accounts${jalur}`, isi, { Authorization: `Bearer ${await getAccessToken()}` });

function jawabGagal(res, hasil, asal) {
  const { status, sebab } = hasil;
  if (status === 429 || /^(TOO_MANY_ATTEMPTS_TRY_LATER|QUOTA_EXCEEDED|RESOURCE_EXHAUSTED)/.test(sebab)) return tolak(res, 429, 'over_request_rate_limit', 'Too many requests');
  if (sebab === 'USER_DISABLED') return tolak(res, 400, 'user_banned', 'User is banned');
  if (/^(INVALID_LOGIN_CREDENTIALS|EMAIL_NOT_FOUND|INVALID_PASSWORD|INVALID_EMAIL|MISSING_PASSWORD)$/.test(sebab)) return tolak(res, 400, 'invalid_credentials', 'Invalid login credentials');
  if (/^(TOKEN_EXPIRED|USER_NOT_FOUND|INVALID_REFRESH_TOKEN|MISSING_REFRESH_TOKEN|INVALID_GRANT_TYPE)$/.test(sebab)) return tolak(res, 400, 'refresh_token_not_found', 'Invalid Refresh Token');
  console.error('[google] %s gagal: HTTP %d %s', asal, status, sebab);
  return tolak(res, 503, 'unexpected_failure', 'Layanan login sedang gangguan');
}

async function profil(klaim) {
  let pewaktu;
  try {
    const jabatan = await Promise.race([
      fungsiAkun('akun_google_jabatan', { p_user_id: klaim.sub }),
      new Promise((_, gagal) => { pewaktu = setTimeout(() => gagal(new Error('batas waktu')), BATAS_JABATAN_MS); }),
    ]);
    return pengguna({ ...klaim, jabatan });
  } catch (err) {
    console.error('[google] jabatan tidak terbaca: %s', err?.message);
    return pengguna(klaim);
  } finally {
    clearTimeout(pewaktu);
  }
}

const bacaPengguna = async (req, res) => res.json(await profil(req.klaim));

async function kirimSesi(res, idToken, refreshToken) {
  const klaim = await periksaToken(idToken);
  if (!klaim) {
    console.error('[google] login berhasil tetapi akunnya tanpa hak akses');
    return tolak(res, 400, 'invalid_credentials', 'Invalid login credentials');
  }
  return res.json({
    access_token: idToken, token_type: 'bearer', refresh_token: refreshToken,
    expires_in: Math.max(0, klaim.exp - Math.floor(Date.now() / 1000)), expires_at: klaim.exp, user: await profil(klaim),
  });
}

async function masuk(req, res) {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || !password || email.length > 254 || password.length > 256) return tolak(res, 400, 'invalid_credentials', 'Invalid login credentials');
  const alamat = alamatPemanggil(req);
  if (melebihi(`alamat:${alamat}`, MAKS_PER_ALAMAT) || melebihi(`akun:${email}:${alamat}`, MAKS_PER_AKUN)) return tolak(res, 429, 'over_request_rate_limit', 'Too many requests');
  const hasil = await panggil(`${LAYANAN}/accounts:signInWithPassword?key=${KUNCI}`, { email, password, returnSecureToken: true });
  if (!hasil.ok) return jawabGagal(res, hasil, 'login');
  return kirimSesi(res, hasil.data.idToken, hasil.data.refreshToken);
}

async function perpanjang(req, res) {
  const lama = req.body?.refresh_token;
  if (typeof lama !== 'string' || !lama || lama.length > 4096) return tolak(res, 400, 'refresh_token_not_found', 'Invalid Refresh Token');
  const hasil = await panggil(`https://securetoken.googleapis.com/v1/token?key=${KUNCI}`, { grant_type: 'refresh_token', refresh_token: lama });
  if (hasil.sebab === 'USER_DISABLED') return tolak(res, 400, 'refresh_token_not_found', 'Invalid Refresh Token');
  if (!hasil.ok) return jawabGagal(res, hasil, 'perpanjang sesi');
  return kirimSesi(res, hasil.data.id_token, hasil.data.refresh_token);
}

async function gantiSandi(req, res) {
  const { klaim } = req;
  const { password, ...lain } = req.body || {};
  if (typeof password !== 'string' || Object.keys(lain).some(k => !/^(code_challenge|code_challenge_method)$/.test(k))) return tolak(res, 422, 'validation_failed', 'Hanya password yang bisa diganti');
  if (password.length < SANDI_MIN || password.length > 256) return tolak(res, 422, 'weak_password', `Password should be at least ${SANDI_MIN} characters`);
  if (melebihi(`sandi:${klaim.sub}`, MAKS_PER_AKUN)) return tolak(res, 429, 'over_request_rate_limit', 'Too many requests');
  const hasil = await kelola(':update', { localId: klaim.sub, password });
  if (!hasil.ok) return jawabGagal(res, hasil, 'ganti sandi');
  return bacaPengguna(req, res);
}

async function masukSebagai(res, uid) {
  const kini = Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({ iss: AKUN_SERVER, sub: AKUN_SERVER, aud: AUDIENS_TOKEN_KHUSUS, uid, iat: kini, exp: kini + 600 });
  const tanda = await panggil(`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${AKUN_SERVER}:signJwt`, { payload }, { Authorization: `Bearer ${await getAccessToken()}` });
  if (!tanda.ok) return jawabGagal(res, tanda, 'tanda tangan sesi');
  const hasil = await panggil(`${LAYANAN}/accounts:signInWithCustomToken?key=${KUNCI}`, { token: tanda.data.signedJwt, returnSecureToken: true });
  if (!hasil.ok) return jawabGagal(res, hasil, 'login Gmail');
  return kirimSesi(res, hasil.data.idToken, hasil.data.refreshToken);
}

module.exports = { alamatPemanggil, bacaPengguna, gantiSandi, jawabGagal, kelola, masuk, masukSebagai, melebihi, perpanjang, tolak };
