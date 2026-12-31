const { spawn } = require('node:child_process');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { rahasia, tokenDb, tokenPengelola } = require('./kunci');

const PORT_DB = Number(process.env.GOOGLE_DB_PORT) || 3000;
const BERKAS = process.env.POSTGREST_BIN || '/usr/local/bin/postgrest';
const ALAMAT = `http://127.0.0.1:${PORT_DB}`;
const ALAMAT_SIAP = `http://127.0.0.1:${PORT_DB + 1}/ready`;
const TUNGGU_SIAP_MS = 15_000;
const JEDA_NYALA_MAKS_MS = 30_000;
const TANPA_LOGIN = new Set(['/rpc/resolve_auth_email']);
const KEPALA_KIRIM = ['accept', 'content-type', 'prefer', 'range', 'range-unit'];
const KEPALA_BALAS = ['content-type', 'content-range', 'content-length', 'location', 'preference-applied', 'proxy-status'];

let mati = 0;
let berhenti = false;
let siap = null;

function setelan() {
  const sambungan = process.env.GOOGLE_DB_URI
    || `postgresql:///dash5?host=/cloudsql/${process.env.GOOGLE_DB_INSTANCE}&user=authenticator&application_name=dash5`;
  return {
    PATH: process.env.PATH,
    PGPASSWORD: process.env.GOOGLE_DB_PASSWORD || '',
    PGRST_DB_URI: sambungan,
    PGRST_DB_SCHEMAS: 'public',
    PGRST_DB_EXTRA_SEARCH_PATH: 'public',
    PGRST_DB_ANON_ROLE: 'anon',
    PGRST_DB_MAX_ROWS: '1000',
    PGRST_DB_POOL: process.env.GOOGLE_DB_POOL || '6',
    PGRST_DB_POOL_ACQUISITION_TIMEOUT: '10',
    PGRST_DB_POOL_MAX_IDLETIME: '300',
    PGRST_OPENAPI_MODE: 'disabled',
    PGRST_JWT_SECRET: rahasia,
    PGRST_SERVER_HOST: '127.0.0.1',
    PGRST_SERVER_PORT: String(PORT_DB),
    PGRST_ADMIN_SERVER_PORT: String(PORT_DB + 1),
    PGRST_LOG_LEVEL: 'error',
    ...(process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {}),
    ...(process.env.GOOGLE_DB_UJI === '1' ? { PGRST_DB_CHANNEL_ENABLED: 'false', PGRST_DB_PREPARED_STATEMENTS: 'false', PGRST_DB_POOL: '1' } : {}),
  };
}

function nyalakan() {
  const proses = spawn(BERKAS, [], { env: setelan(), stdio: ['ignore', 'pipe', 'pipe'] });
  const mulai = Date.now();
  const catat = potongan => { for (const baris of String(potongan).split('\n')) if (/error|fatal|failed/i.test(baris)) console.error('[google-db] %s', baris.trim().slice(0, 300)); };
  proses.stdout.on('data', catat);
  proses.stderr.on('data', catat);
  let selesai = false;
  const ulang = sebab => {
    if (selesai || berhenti) return;
    selesai = true;
    siap = null;
    mati = Date.now() - mulai > 60_000 ? 1 : mati + 1;
    const jeda = Math.min(JEDA_NYALA_MAKS_MS, 500 * 2 ** (mati - 1));
    console.error('[google-db] berhenti (%s), dinyalakan lagi %dms', sebab, jeda);
    setTimeout(nyalakan, jeda).unref();
  };
  proses.on('error', err => ulang(err.message));
  proses.on('exit', (kode, sinyal) => ulang(sinyal || kode));
  process.once('exit', () => { berhenti = true; proses.kill(); });
}

async function tungguSiap() {
  const batas = Date.now() + TUNGGU_SIAP_MS;
  while (Date.now() < batas) {
    const r = await fetch(ALAMAT_SIAP, { signal: AbortSignal.timeout(2_000) }).catch(() => null);
    if (r?.ok) return;
    await new Promise(lanjut => setTimeout(lanjut, 150));
  }
  throw new Error('database belum siap');
}

async function kirim(jalur, opsi, signal) {
  siap ||= tungguSiap().catch(err => { siap = null; throw err; });
  await siap;
  return fetch(ALAMAT + jalur, { ...opsi, signal });
}

async function teruskan(req, res) {
  const jalur = req.url.replace(/^\/+/, '/');
  const { klaim } = req;
  if (!klaim && !(req.method === 'POST' && TANPA_LOGIN.has(req.path))) return res.status(401).json({ code: 'PGRST301', message: 'JWT expired' });
  const headers = { Authorization: `Bearer ${tokenDb(klaim)}` };
  for (const nama of KEPALA_KIRIM) if (req.headers[nama]) headers[nama] = req.headers[nama];
  const putus = new AbortController();
  res.on('close', () => { if (!res.writableFinished) putus.abort(); });
  const badan = Buffer.isBuffer(req.body) && req.body.length ? req.body : undefined;
  const r = await kirim(jalur, { method: req.method, headers, body: badan }, putus.signal);
  res.status(r.status);
  for (const nama of KEPALA_BALAS) { const nilai = r.headers.get(nama); if (nilai) res.setHeader(nama, nilai); }
  if (!r.body || req.method === 'HEAD') return res.end();
  return pipeline(Readable.fromWeb(r.body), res);
}

async function bolehGambar(klaim, jalur) {
  if (klaim.app_metadata.audience === 'technician') return true;
  const r = await kirim(`/manual_figures?select=id&limit=1&storage_path=eq.${encodeURIComponent(jalur)}`, { headers: { Authorization: `Bearer ${tokenDb(klaim)}` } }, AbortSignal.timeout(5_000));
  return r.ok && (await r.json()).length > 0;
}

async function fungsiAkun(nama, isi = {}) {
  const r = await kirim(`/rpc/${nama}`, {
    method: 'POST', headers: { Authorization: `Bearer ${tokenPengelola()}`, 'Content-Type': 'application/json' }, body: JSON.stringify(isi),
  }, AbortSignal.timeout(8_000));
  if (r.ok) return r.json();
  const { code, message } = await r.json().catch(() => ({}));
  throw Object.assign(new Error(`${nama}: ${message || r.status}`), { kode: code });
}

module.exports = { bolehGambar, fungsiAkun, nyalakan, setelan, teruskan };
