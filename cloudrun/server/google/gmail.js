const crypto = require('node:crypto');
const { fungsiAkun } = require('./database');
const { alamatPemanggil, jawabGagal, kelola, masukSebagai, melebihi, tolak } = require('./identitas');
const { periksaGmail } = require('./kunci');
const { kabariDisetujui, kabariPengelola, suratNyala } = require('./surat');

const ID_KLIEN = process.env.GOOGLE_LOGIN_CLIENT_ID || '';
const MAKS_MASUK = 600;
const MAKS_DAFTAR = 10;
const MAKS_KABAR = 30;
const TOKEN_RE = /^[\w-]+\.[\w-]+\.[\w-]+$/;
const NONCE_RE = /^[\w-]{32,128}$/;
const ID_RE = /^\d{1,255}$/;
const NAMA_RE = /^[\p{L}\p{M}][\p{L}\p{M}\s.'-]{1,59}$/u;
const JABATAN = ['Teknisi', 'Section Head', 'Unit Head', 'Manager'];
const TINDAKAN = { setujui: 'disetujui', tolak: 'ditolak' };

const emailPasti = klaim => klaim.email.toLowerCase().endsWith('@gmail.com') || !!klaim.hd;

function rapikanNik(nilai) {
  const angka = /^\s*H?\s*(\d{1,7})\s*$/i.exec(String(nilai || ''))?.[1];
  return angka && Number(angka) > 0 ? `H${angka.padStart(7, '0')}` : null;
}

function idDari(sub) {
  const h = crypto.createHash('sha256').update(`dash5-gmail:${sub}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

async function kenaliGmail(req, res) {
  const { id_token: token, nonce } = req.body || {};
  if (!ID_KLIEN) { tolak(res, 404, 'provider_disabled', 'Login Google belum dibuka'); return null; }
  if (melebihi(`gmail:${alamatPemanggil(req)}`, MAKS_MASUK)) { tolak(res, 429, 'over_request_rate_limit', 'Too many requests'); return null; }
  const sah = typeof token === 'string' && token.length <= 4096 && TOKEN_RE.test(token) && typeof nonce === 'string' && NONCE_RE.test(nonce);
  const klaim = sah ? await periksaGmail(token, nonce, ID_KLIEN) : null;
  if (!klaim) tolak(res, 400, 'bad_id_token', 'Login Google tidak sah atau sudah kedaluwarsa');
  return klaim;
}

const setelan = (_req, res) => res.json({ external: { google: !!ID_KLIEN }, google_client_id: ID_KLIEN || null, kabar_email: suratNyala });

async function masukGmail(req, res) {
  const klaim = await kenaliGmail(req, res);
  if (!klaim) return undefined;
  const { status, user_id: uid } = await fungsiAkun('akun_google_masuk', { p_sub: klaim.sub, p_email: klaim.email, p_email_pasti: emailPasti(klaim) });
  if (status === 'disetujui') return masukSebagai(res, uid);
  return tolak(res, 403, `gmail_${status}`, 'Akun Google ini belum punya akses');
}

async function daftarGmail(req, res) {
  const klaim = await kenaliGmail(req, res);
  if (!klaim) return undefined;
  if (melebihi(`daftar:${klaim.sub}`, MAKS_DAFTAR)) return tolak(res, 429, 'over_request_rate_limit', 'Too many requests');
  const nama = String(req.body.nama || '').replace(/\s+/g, ' ').trim();
  const nik = rapikanNik(req.body.nik);
  const { jabatan } = req.body;
  if (!NAMA_RE.test(nama)) return tolak(res, 422, 'nama_salah', 'Nama tidak sah');
  if (!nik) return tolak(res, 422, 'nik_salah', 'NIK tidak sah');
  if (!JABATAN.includes(jabatan)) return tolak(res, 422, 'jabatan_salah', 'Jabatan tidak sah');
  const status = await fungsiAkun('akun_google_daftar', { p_sub: klaim.sub, p_email: klaim.email, p_nama: nama, p_nik: nik, p_jabatan: jabatan });
  if (status === 'penuh') return tolak(res, 503, 'antrean_penuh', 'Pendaftaran sedang penuh');
  console.info('[google] pendaftaran Gmail: %s', status);
  if (status === 'menunggu' && !melebihi(`kabar:${klaim.sub}`, 1) && !melebihi('kabar', MAKS_KABAR)) await kabariPengelola({ nama, jabatan, email: klaim.email });
  return res.json({ status });
}

const daftarAkun = async (req, res) => {
  const semua = await fungsiAkun('akun_google_daftar_semua');
  res.json(semua.filter(a => a.user_id !== req.klaim.sub).map(a => {
    const hapus_permanen = !a.user_id || a.user_id === idDari(a.id);
    return { ...a, hapus_permanen, bisa_dihapus: a.status === 'ditolak' && hapus_permanen };
  }));
};

async function siapkanAkun(akun, id) {
  const buatan = idDari(id);
  const uid = akun.user_id || buatan;
  if (!akun.user_id) {
    const baru = await kelola('', { localId: uid, email: akun.email, emailVerified: true, displayName: akun.nama });
    if (!baru.ok && baru.sebab !== 'DUPLICATE_LOCAL_ID') return { uid, hasil: baru };
  }
  const klaim = { app_metadata: { audience: 'technician' }, user_metadata: { display_name: akun.nama } };
  const hasil = await kelola(':update', { localId: uid, disableUser: false, ...(uid === buatan && { customAttributes: JSON.stringify(klaim) }) });
  return { uid, hasil };
}

async function hapusAkun(req, res, id) {
  const buatan = idDari(id);
  const login = await kelola(':delete', { localId: buatan });
  if (!login.ok && login.sebab !== 'USER_NOT_FOUND') return jawabGagal(res, login, 'hapus akun');
  const status = await fungsiAkun('akun_google_hapus', { p_sub: id, p_buatan: buatan });
  if (status !== 'dihapus') return tolak(res, 409, status, 'Akun ini tidak bisa dihapus di sini');
  console.info('[google] akun Gmail dihapus oleh %s', req.klaim.sub.slice(0, 8));
  return res.json({ status });
}

async function putuskan(req, res) {
  const { id, tindakan } = req.body || {};
  const hapus = tindakan === 'hapus';
  const status = Object.hasOwn(TINDAKAN, tindakan) ? TINDAKAN[tindakan] : null;
  if (typeof id !== 'string' || !ID_RE.test(id) || !(status || hapus)) return tolak(res, 422, 'validation_failed', 'Permintaan tidak sah');
  const akun = await fungsiAkun('akun_google_periksa', { p_sub: id });
  if (!akun) return tolak(res, 404, 'not_found', 'Pendaftaran tidak ditemukan');
  if (hapus) return akun.status === 'ditolak' ? hapusAkun(req, res, id) : tolak(res, 409, 'belum_dicabut', 'Cabut akses akun ini dulu');
  if (akun.user_id === req.klaim.sub) return tolak(res, 409, 'akun_sendiri', 'Akun sendiri tidak bisa diubah di sini');
  let uid = akun.user_id;
  if (status === 'disetujui') {
    if (akun.dipakai) return tolak(res, 409, 'nik_dipakai', 'Akun dengan NIK ini sudah terhubung ke Gmail lain');
    const siap = await siapkanAkun(akun, id);
    if (siap.hasil.sebab === 'EMAIL_EXISTS') return tolak(res, 409, 'email_dipakai', 'Email ini sudah dipakai akun lain');
    if (!siap.hasil.ok) return jawabGagal(res, siap.hasil, 'buka akun');
    uid = siap.uid;
  } else if (akun.status === 'disetujui') {
    const hasil = await kelola(':update', { localId: uid, disableUser: true, validSince: String(Math.floor(Date.now() / 1000)) });
    if (!hasil.ok) return jawabGagal(res, hasil, 'tutup akun');
  }
  try {
    await fungsiAkun('akun_google_putuskan', { p_sub: id, p_status: status, p_user_id: status === 'disetujui' || akun.status === 'disetujui' ? uid : null, p_oleh: req.klaim.sub });
  } catch (err) {
    if (err.kode === '23505') return tolak(res, 409, 'nik_dipakai', 'Akun dengan NIK ini sudah terhubung ke Gmail lain');
    throw err;
  }
  console.info('[google] akun Gmail %s oleh %s', status, req.klaim.sub.slice(0, 8));
  const surat = status === 'disetujui' && akun.status !== 'disetujui' ? await kabariDisetujui(akun) : undefined;
  return res.json({ status, surat });
}

const wajibPengelola = (req, res, next) => (req.klaim?.app_metadata?.pengelola === true ? next() : tolak(res, 403, 'not_admin', 'Khusus pengelola'));

module.exports = { daftarAkun, daftarGmail, masukGmail, putuskan, setelan, wajibPengelola };
