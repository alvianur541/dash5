const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { findSymptomSections, resetSymptomIndex, resolvePartsQuery, resolveFaultCodes, runWithDeps, mockDeps, suite } = require('../helpers.cjs');
const { butuhAuth } = require('../alamat-uji.cjs');

const KELUHAN = 'Section: TROUBLESHOOTING B - Engine Ngedrop\nModel: ZX200-5G\nKategori: TROUBLESHOOTING\nengine ngedrop saat beban.';

function db(jawab) {
  let muat = 0;
  const q = new Proxy({}, { get: (_t, k) => (k === 'then' ? f => { muat++; return Promise.resolve(jawab).then(f); } : () => q) });
  return { client: { from: () => q, rpc: () => Promise.resolve(jawab) }, muat: () => muat };
}

function auth(fetchImpl) {
  const module = { exports: {} };
  const config = { ...require('../../server/config'), SUPABASE_URL: 'https://fixture.test', SUPABASE_ANON_KEY: 'fixture', AUTH_CACHE_TTL_MS: 60000 };
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../../server/auth.js'), 'utf8'), {
    module, require: butuhAuth(config), console: { ...console, error() {}, warn() {} }, AbortSignal, Buffer, Date, fetch: fetchImpl,
  });
  return async () => {
    const req = { headers: { authorization: 'Bearer aaa.bbb.ccc' } };
    let kode = 200;
    await module.exports.verifyToken(req, { status: n => { kode = n; return { json() {} }; } }, () => {});
    return { kode, audience: req.authUser?.audience };
  };
}
const balas = (status, isi) => ({ ok: status < 400, status, json: async () => isi });

module.exports = async () => {
  const { t, done } = suite('audit 26 Des: indeks gejala bersama, gangguan bukan "tidak ada", login saat database lambat');

  const depsGejala = (client, audience) => ({
    supabase: client, audience,
    rerank: async (_q, docs) => ({ source: 'google', results: docs.map((_, index) => ({ index, score: 0.9 })) }),
    generate: async () => ({ candidates: [{ content: { parts: [{ text: '[1]' }] } }] }),
  });
  const cari = async (client, audience) => {
    const { d } = mockDeps([[]], depsGejala(client, audience));
    return d;
  };
  {
    const a = db({ data: [{ id: 1, content: KELUHAN, metadata: {} }], error: null });
    const b = db({ data: [], error: null });
    const satu = await cari(a.client, 'technician'), dua = await cari(b.client, 'technician'), pelanggan = await cari(b.client, 'customer');
    resetSymptomIndex();
    const tanya = d => runWithDeps(d, () => findSymptomSections('ZX200-5G', ['engine drops'], 'mesin ngedrop', 'mesin ngedrop'));
    const r1 = await tanya(satu), r2 = await tanya(dua);
    t(r1[0] === KELUHAN && r2[0] === KELUHAN && a.muat() === 1 && b.muat() === 0, 'keluhan kedua teknisi memakai indeks yang sudah dimuat, tanpa ke database lagi');
    t((await tanya(pelanggan)).length === 0 && b.muat() === 1, 'akun pelanggan tidak ikut memakai indeks teknisi');
  }
  {
    const rusak = db({ data: null, error: { message: 'statement timeout' } });
    const kosong = db({ data: [], error: null });
    const { d } = mockDeps([[]], { supabase: rusak.client, embed: async () => [0.1] });
    const { d: sehat } = mockDeps([[]], { supabase: kosong.client, embed: async () => [0.1] });
    const pn = d2 => runWithDeps(d2, () => resolvePartsQuery('PN 4654321 ada tidak', [], 'ZX200-5G', () => {}, '4654321'));
    const g = await pn(d), s = await pn(sehat);
    t(g.type === 'rag_canned' && g.gangguan === true && /gangguan|bermasalah|kirim ulang|coba lagi/i.test(g.text), 'database gagal → jawaban gangguan, bukan "part tidak ketemu"', g.text);
    t(!s.gangguan, 'database sehat tanpa hasil → tetap "tidak ketemu"');
    const f = await runWithDeps(d, () => resolveFaultCodes(['11200-3', '11201-4'], 'ZX200-5G', () => {}, 'id'));
    t(f.type === 'rag_canned' && f.gangguan === true, 'dua fault code saat database gagal ditandai gangguan supaya dicari ulang');
  }
  {
    const cek = auth(async () => balas(503));
    t((await cek()).kode === 503, 'Supabase Auth gangguan → 503, teknisi tidak dianggap logout');
    const tolak = auth(async () => balas(401));
    t((await tolak()).kode === 401, 'token yang benar-benar ditolak tetap 401');
  }
  {
    let user = 0, rpc = 0;
    const cek = auth(async url => {
      if (url.endsWith('/is_customer')) { rpc++; if (rpc === 1) throw new Error('timeout'); return balas(200, false); }
      user++;
      return balas(200, { id: 'u1', app_metadata: {} });
    });
    const [a, b] = await Promise.all([cek(), cek()]);
    t(a.audience === 'technician' && b.audience === 'technician' && rpc === 2, 'cek jenis akun yang lambat diulang, teknisi tidak turun jadi pelanggan');
    t(user === 1, 'dua permintaan bersamaan memakai satu pengecekan login');
    const mati = auth(async url => (url.endsWith('/is_customer') ? balas(500) : balas(200, { id: 'u1', app_metadata: {} })));
    t((await mati()).kode === 503, 'jenis akun tidak bisa dipastikan → 503, bukan mode pelanggan');
  }
  return done();
};
