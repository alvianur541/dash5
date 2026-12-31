const express = require('express');
const { nyalakan, teruskan } = require('./database');
const { ambilGambar } = require('./gambar');
const { daftarAkun, daftarGmail, masukGmail, putuskan, setelan, wajibPengelola } = require('./gmail');
const { bacaPengguna, gantiSandi, masuk, perpanjang, tolak } = require('./identitas');
const { periksaToken } = require('./kunci');

const METODE_DATA = new Set(['GET', 'HEAD', 'POST', 'PATCH', 'DELETE']);
const BATAS_ISI = '12mb';

const aman = kerja => async (req, res, next) => {
  try { await kerja(req, res, next); } catch (err) {
    if (res.headersSent || res.destroyed) return res.destroy();
    console.error('[google] %s %s gagal: %s', req.method, req.path, err?.cause?.message || err?.message);
    res.status(503).json({ message: 'Layanan sedang gangguan' });
  }
};

const kenali = aman(async (req, _res, next) => {
  const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(req.headers.authorization || '')?.[1];
  req.klaim = token && token.length <= 4096 ? await periksaToken(token) : null;
  next();
});

const wajibMasuk = (req, res, next) => (req.klaim ? next() : tolak(res, 401, 'bad_jwt', 'invalid JWT'));

function pasangGoogle(app, nyala = nyalakan) {
  const rute = express.Router();
  const json = express.json({ limit: '16kb' });

  rute.post('/auth/v1/token', json, aman((req, res) => {
    if (req.query.grant_type === 'password') return masuk(req, res);
    if (req.query.grant_type === 'refresh_token') return perpanjang(req, res);
    if (req.query.grant_type === 'id_token') return masukGmail(req, res);
    return tolak(res, 400, 'validation_failed', 'grant_type tidak dikenal');
  }));
  rute.get('/auth/v1/settings', setelan);
  rute.post('/auth/v1/daftar', json, aman(daftarGmail));
  rute.get('/kelola/akun', kenali, wajibPengelola, aman(daftarAkun));
  rute.post('/kelola/akun', kenali, wajibPengelola, json, aman(putuskan));
  rute.get('/auth/v1/user', kenali, wajibMasuk, aman(bacaPengguna));
  rute.put('/auth/v1/user', kenali, wajibMasuk, json, aman(gantiSandi));
  rute.post('/auth/v1/logout', (_req, res) => res.sendStatus(204));
  rute.get(/^\/storage\/v1\/object\//, kenali, aman((req, res) => {
    req.url = req.url.slice('/storage/v1/object'.length);
    return ambilGambar(req, res);
  }));
  rute.use('/rest/v1', (req, res, next) => (METODE_DATA.has(req.method) ? next() : res.sendStatus(405)),
    kenali, express.raw({ type: () => true, limit: BATAS_ISI }), aman(teruskan));
  rute.use((_req, res) => res.sendStatus(404));

  app.use('/google', rute);
  nyala();
}

module.exports = { pasangGoogle };
