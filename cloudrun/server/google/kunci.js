const crypto = require('node:crypto');
const { OAuth2Client } = require('google-auth-library');
const { PROJECT_ID } = require('../config');

const PENERBIT = `https://securetoken.google.com/${PROJECT_ID}`;
const PENERBIT_GMAIL = ['https://accounts.google.com', 'accounts.google.com'];
const AUDIENS = new Set(['technician', 'customer']);
const UMUR_TOKEN_DB_DETIK = 300;
const JEDA_AMBIL_MS = 30_000;

const rahasia = crypto.randomBytes(48).toString('base64url');
const pemeriksa = new OAuth2Client();
const b64 = nilai => Buffer.from(JSON.stringify(nilai)).toString('base64url');

function buatSertifikat(alamat) {
  let simpanan = { isi: {}, sampai: 0, diambil: 0 };
  let sedangAmbil = null;
  const unduh = async () => {
    const r = await fetch(alamat, { signal: AbortSignal.timeout(5_000) });
    if (!r.ok) throw new Error(`sertifikat ${r.status}`);
    const umur = Number(/max-age=(\d+)/.exec(r.headers.get('cache-control') || '')?.[1]) || 3600;
    simpanan = { isi: await r.json(), sampai: Date.now() + umur * 1000, diambil: Date.now() };
  };
  return async kid => {
    const segar = Date.now() < simpanan.sampai;
    if (segar && (simpanan.isi[kid] || Date.now() - simpanan.diambil < JEDA_AMBIL_MS)) return simpanan.isi;
    sedangAmbil ||= unduh().finally(() => { sedangAmbil = null; });
    try { await sedangAmbil; } catch (err) { if (!simpanan.isi[kid]) throw err; }
    return simpanan.isi;
  };
}

const sertifikatSesi = buatSertifikat('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
const sertifikatGmail = buatSertifikat('https://www.googleapis.com/oauth2/v1/certs');

function bacaBagian(token, bagian) {
  try { return JSON.parse(Buffer.from(String(token).split('.')[bagian], 'base64url').toString()) || {}; } catch { return {}; }
}

const tokenGoogle = token => bacaBagian(token, 1).iss === PENERBIT;

async function bacaKlaim(token, ambilSertifikat, audiens, penerbit) {
  const { kid, alg } = bacaBagian(token, 0);
  if (alg !== 'RS256' || typeof kid !== 'string') return null;
  const isi = await ambilSertifikat(kid);
  if (!isi[kid]) return null;
  try {
    return (await pemeriksa.verifySignedJwtWithCertsAsync(token, isi, audiens, penerbit)).getPayload() || null;
  } catch { return null; }
}

async function periksaToken(token) {
  const klaim = await bacaKlaim(token, sertifikatSesi, PROJECT_ID, [PENERBIT]);
  return klaim?.sub && klaim.email && AUDIENS.has(klaim.app_metadata?.audience) ? klaim : null;
}

async function periksaGmail(token, nonce, idKlien) {
  const klaim = await bacaKlaim(token, sertifikatGmail, idKlien, PENERBIT_GMAIL);
  if (!klaim?.sub || !klaim.email || klaim.email_verified !== true) return null;
  const sidik = crypto.createHash('sha256').update(nonce).digest('hex');
  return klaim.nonce === sidik ? klaim : null;
}

function tandaDb(isi, sampai = Infinity) {
  const exp = Math.min(sampai, Math.floor(Date.now() / 1000) + UMUR_TOKEN_DB_DETIK);
  const badan = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ ...isi, exp })}`;
  return `${badan}.${crypto.createHmac('sha256', rahasia).update(badan).digest('base64url')}`;
}

const tokenDb = klaim => (klaim
  ? tandaDb({ role: 'authenticated', sub: klaim.sub, email: klaim.email, app_metadata: klaim.app_metadata }, klaim.exp)
  : tandaDb({ role: 'anon' }));
const tokenPengelola = () => tandaDb({ role: 'pengelola_akun' });

const pengguna = klaim => ({
  id: klaim.sub, aud: 'authenticated', role: 'authenticated', email: klaim.email,
  app_metadata: klaim.app_metadata, user_metadata: { ...klaim.user_metadata, ...(klaim.jabatan && { jabatan: klaim.jabatan }) },
  created_at: new Date((klaim.auth_time || klaim.iat) * 1000).toISOString(),
});

module.exports = { pengguna, periksaGmail, periksaToken, rahasia, tokenDb, tokenGoogle, tokenPengelola };
