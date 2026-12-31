const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { getAccessToken } = require('../upstream');
const { bolehGambar } = require('./database');

const EMBER = process.env.GOOGLE_BUCKET || '';
const JALUR_RE = /^\/(?:authenticated\/)?manual-figures\/([a-z0-9-]+\/[a-z0-9-]+\/[a-z0-9_.-]+\.webp)$/;

const gagal = (res, status, pesan) => res.status(status).json({ statusCode: String(status), error: pesan, message: pesan });

async function ambilGambar(req, res) {
  const jalur = JALUR_RE.exec(req.path)?.[1];
  if (!jalur || jalur.includes('..')) return gagal(res, 404, 'Object not found');
  if (!req.klaim) return gagal(res, 401, 'Unauthorized');
  if (!await bolehGambar(req.klaim, jalur)) return gagal(res, 404, 'Object not found');
  const putus = new AbortController();
  res.on('close', () => { if (!res.writableFinished) putus.abort(); });
  const r = await fetch(`https://storage.googleapis.com/storage/v1/b/${EMBER}/o/${encodeURIComponent(jalur)}?alt=media`, {
    headers: { Authorization: `Bearer ${await getAccessToken()}` },
    signal: AbortSignal.any([putus.signal, AbortSignal.timeout(20_000)]),
  });
  if (!r.ok) {
    if (r.status !== 404) console.error('[google] gambar gagal: HTTP %d', r.status);
    return gagal(res, r.status === 404 ? 404 : 503, r.status === 404 ? 'Object not found' : 'Gambar sedang tidak bisa diambil');
  }
  res.setHeader('Content-Type', 'image/webp');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  const panjang = r.headers.get('content-length');
  if (panjang) res.setHeader('Content-Length', panjang);
  return pipeline(Readable.fromWeb(r.body), res);
}

module.exports = { ambilGambar };
