const { suite, mockDeps, runWithDeps, resolvePartsQuery, resetHargaWebCache, lengkapiPn, pnTanpaAkhiran, detectFaultCodeInQuery, isFaultCode, barisKitSeal, pilihKitSeal, cariKitSeal, answerGuard, kueriGejala, sejenisGejala, findSymptomSections, resetSymptomIndex, tanpaHargaDb } = require('../helpers.cjs');

const Z = 'ZX200-5G';
const dok = (id, Kategori, content) => ({ id, content, metadata: { Model: Z, Kategori } });
const OH = dok(1, 'OH PACKAGE', `Section: OH PACKAGE - Cylinder Front Attachment Reseal (Boom, Arm, Bucket) ZX200 / ZX200-5G
Model: ZX200-5G
Kategori: OH PACKAGE

Istilah terkait: paket overhaul, kit seal, seal kit, daftar part.

DAFTAR PART
   No  Part Number   Part Name          Qty
  [Boom]
    1  YA00001396    Kit;seal             2
    2  0788908       Ring Slide           4
    9  XP00000079PS  Kit seal lengkap     1

  [Bucket]
    1  YA00001392    Kit;seal             1
    2  0789211       Ring slide           2
    8  XP00000080PS  Kit seal lengkap     1`);
const BUCKET = dok(2, 'PARTS CATALOG', `Section: CYL.;BUCKET
Model: ZX200-5G
Kategori: PARTS CATALOG
     100 | YA00001392         | KIT;SEAL                            | qty:1
      37 | ZD00003202         | KIT;SEAL                            | qty:1`);
const BEARING = dok(3, 'PARTS CATALOG', `Section: SWING BEARING
Model: ZX200-5G
Kategori: PARTS CATALOG
      02 | 4640421            | BALL                                | qty:90
      05 | 4640418            | SUPPORT                             | qty:90`);
const DAFTAR = dok(4, 'PROMO Q3 FY2026', `Section: PROMO Q3 FY2026 - SWING
Model: ZX200-5G
Kategori: PROMO Q3 FY2026
  9260971HPB             | SWING CIRCLE ZX200-5G                    |    Rp 47.045.300 |  25% |    Rp 35.283.975  [Unit: ZX200-5G]`);
const SWING = dok(5, 'PARTS CATALOG', `Section: CYL.;SWING
     100 | YD00000074         | KIT;SEAL                            | qty:1`);
const MOTOR = dok(6, 'PARTS CATALOG', `Section: MOTOR;OIL (SWING)
 200 | 4631797          | KIT;SEAL | qty 1 | kode K2`);

function lingkungan(data, toko = {}, tambahan = {}) {
  const tabel = () => {
    const saring = [];
    const q = {
      select: () => q, order: () => q, limit: () => q,
      contains: (_k, v) => { saring.push(r => Object.entries(v).every(([a, b]) => r.metadata[a] === b)); return q; },
      in: (_k, v) => { saring.push(r => v.includes(r.metadata.Kategori)); return q; },
      filter: (_k, _o, v) => { const re = new RegExp(v.replaceAll('[[:blank:]]', '[ \\t]').replaceAll('[[:blank:]', '[ \\t'), 'i'); saring.push(r => re.test(r.content)); return q; },
      ilike: (_k, v) => { const isi = v.replaceAll('%', '').replaceAll('\\', '').toLowerCase(); saring.push(r => r.content.toLowerCase().includes(isi)); return q; },
      then: (ok, no) => Promise.resolve({ data: data.filter(r => saring.every(f => f(r))), error: null }).then(ok, no),
    };
    return q;
  };
  return mockDeps([[]], {
    embed: async () => new Array(3072).fill(0.01),
    rerank: async (_q, docs) => ({ results: docs.map((_d, index) => ({ index, score: 0.9 - index / 100 })), source: 'google' }),
    audience: 'technician', manual: () => data, webPrice: async pn => toko[pn] ?? [],
    supabase: { from: tabel, rpc: async (_n, p) => ({ data: data.filter(r => r.metadata.Kategori === p.filter?.Kategori).slice(0, p.match_count).map(r => ({ ...r, similarity: 0.9 })), error: null }) },
    ...tambahan,
  }).d;
}
const tanya = (data, teks, { toko, history = [], opt } = {}) => {
  resetHargaWebCache();
  return runWithDeps(lingkungan(data, toko), () => resolvePartsQuery(teks, history, Z, () => {}, opt));
};
const harga = (pn, nama, rp) => ({ pn, nama, harga: rp });

module.exports = async () => {
  const { t, done } = suite('Part: assembly utuh, kit seal, potongan PN');
  const asli = process.env.PROMO_UJI;
  process.env.PROMO_UJI = 'off';
  try {
    const pn = await tanya([BEARING, DAFTAR], 'Pn swing bearing', { opt: 'swing bearing part number' });
    t(pn.type === 'rag_found' && pn.content.includes('9260971HPB') && pn.content.includes('4640421'), 'PN swing bearing: assembly utuh dari daftar part + komponen katalog');
    t(!/47\.045\.300|35\.283\.975/.test(tanpaHargaDb(pn.content)), 'harga promo yang sudah habis tidak ikut');
    t(pn.evidence.some(e => e.content.includes('9260971HPB')), 'assembly utuh tercatat sebagai bukti');

    const hrg = await tanya([BEARING, DAFTAR], 'Harga swing bearing', { opt: 'swing bearing price', toko: { '9260971HPB': [harga('9260971HPB', 'SWING CIRCLE', 'Rp 47.045.300')], 9260971: [harga('9260971HPA', 'SWING CIRCLE', 'Rp 46.997.200'), harga('9260971HPB', 'SWING CIRCLE', 'Rp 47.045.300')] } });
    t(hrg.priceTable?.includes('9260971HPB') && hrg.priceTable.includes('Rp 47.045.300') && /Cek S\/N unit/.test(hrg.priceTable), 'harga swing bearing dari toko, bukan ditolak');

    t(hrg.priceTable.split('9260971HPA').length === 2, 'varian lain dari nomor dasar yang sama ikut tampil');

    const SPROKET = dok(7, 'PARTS CATALOG', `Section: TRAVEL DEVICE\nModel: ZX200-5G\nKategori: PARTS CATALOG\n      12 | 1033091            | SPROCKET                            | qty:1 | svc:K`);
    const sproket = await tanya([SPROKET], 'Klo harga sprocket', { opt: 'sprocket price', toko: { 1033091: [harga('1033091', 'SPROCKET', 'Rp 19.615.931'), harga('1033091HPB', 'SPROCKET', 'Rp 4.038.114'), harga('1033091PI', 'SPROCKET', 'Rp 9.000.000')] } });
    t(['`1033091` | SPROCKET | Rp 19.615.931', '`1033091HPB` | SPROCKET | Rp 4.038.114', '`1033091PI` | SPROCKET · Reman | Rp 9.000.000'].every(x => sproket.priceTable?.includes(x)), 'harga satu komponen menampilkan semua varian toko');

    const kosong = await tanya([BEARING], 'Pn swing bearing', { opt: 'swing bearing part number' });
    t(kosong.type === 'rag_found' && kosong.content.includes('4640421') && /tidak memuat satu PN/.test(kosong.content), 'tanpa PN utuh tetap menampilkan komponennya');
    const reman = await tanya([BEARING], 'Harga swing bearing reman', { opt: 'swing bearing reman price' });
    t(reman.type === 'rag_canned', 'reman tanpa PN tidak diganti komponen lepas');

    const toko = { YA00001392: [harga('YA00001392', 'KIT;SEAL', 'Rp 4.395.783'), harga('YA00001392PS', 'KIT;SEAL', 'Rp 4.770.926')], XP00000080PS: [harga('XP00000080PS', 'KIT;SEAL', 'Rp 5.687.033')] };
    const kit = await tanya([OH, BUCKET], 'Pn kit seal bucket', { opt: 'bucket cylinder seal kit part number', toko });
    t(['YA00001392 ', 'YA00001392PS', 'ZD00003202', 'XP00000080PS'].every(x => kit.content.split('\n\n')[0].includes(x)), 'kit seal bucket lengkap termasuk akhiran PS');
    t(!kit.content.split('\n\n')[0].includes('YA00001396') && !kit.content.includes('4.770.926'), 'kit boom tidak ikut, harga hanya bila diminta');
    const kitHarga = await tanya([OH, BUCKET], 'Harga kit seal bucket', { opt: 'bucket cylinder seal kit price', toko });
    t(['Rp 4.395.783', 'Rp 4.770.926', 'Rp 5.687.033'].every(x => kitHarga.content.includes(x)), 'harga semua varian kit seal ikut');
    const mati = await runWithDeps(lingkungan([OH, BUCKET], {}, { webPrice: async () => { throw new Error('mati'); } }), () => { resetHargaWebCache(); return resolvePartsQuery('Pn kit seal bucket', [], Z, () => {}, 'bucket cylinder seal kit part number'); });
    t(mati.content.includes('XP00000080PS') && !/GAGAL dicek/.test(mati.content), 'toko mati tidak mengganggu daftar PN');
    resetHargaWebCache();

    const semua = barisKitSeal([OH, BUCKET, SWING, MOTOR]);
    t(!semua.some(k => k.pn === '0788908') && semua.find(k => k.pn === 'YA00001396')?.qty === '2', 'hanya baris kit seal yang diambil');
    t(pilihKitSeal(semua, 'kit seal swing motor').map(k => k.pn).join() === '4631797' && pilihKitSeal(semua, 'kit seal swing cylinder').map(k => k.pn).join() === 'YD00000074', 'swing motor dan swing cylinder tidak tertukar');
    t(!pilihKitSeal(semua, 'kit seal').length, 'tanpa nama komponen tidak menebak');
    await runWithDeps(lingkungan([OH, BUCKET]), async () => {
      t(cariKitSeal(Z, ['Klo kit seal boom', 'kit seal bucket\nLanjutan teknisi: Klo kit seal boom']).every(k => /Boom/.test(k.lokasi)), 'pertanyaan terakhir menentukan komponennya');
      t(!cariKitSeal(Z, ['harga piston bucket']).length, 'bukan kit seal tidak disentuh');
    });

    const lalu = [{ role: 'user', content: 'Klo kit seal boom' }, { role: 'assistant', content: '| `YA00001396` | Kit;seal | 2 |\n| `XP00000079PS` | Kit seal lengkap | 1 |' }];
    t(lengkapiPn('Yg 1396 ps ngga ad', lalu) === 'Yg YA00001396PS ngga ad', 'potongan PN dilengkapi dari jawaban sebelumnya');
    for (const s of ['11006-2 muncul', 'unit 2000 jam', 'kode 1396-2', 'Yg 1400 ps ada', 'tekanan 1396 kpa']) t(lengkapiPn(s, lalu) === s, `tidak diubah: ${s}`);
    t(lengkapiPn('Yg 1396 ps ngga ad', []) === 'Yg 1396 ps ngga ad', 'tanpa jawaban sebelumnya tidak menebak');
    t(pnTanpaAkhiran('YA00001396PS') === 'YA00001396' && pnTanpaAkhiran('YA00001396') === null, 'akhiran PN dilepas');
    for (const s of ['Yg 1396', 'klo 11006', 'utk 2500']) t(!isFaultCode(s) && !detectFaultCodeInQuery(`${s} ps`).isFaultCode, `bukan fault code: ${s}`);
    for (const s of ['MC 13006-2', 'E 1100', 'W1208', 'E: 1100', '11006-2', 'CA2769', 'SPN 1234', '13006']) t(isFaultCode(s), `tetap fault code: ${s}`);

    const ps = await tanya([OH, BUCKET], 'Yg YA00001396PS ngga ad', { history: lalu, toko: { YA00001396PS: [harga('YA00001396PS', 'KIT;SEAL', 'Rp 6.038.331')], YA00001396: [harga('YA00001396', 'KIT;SEAL', 'Rp 5.589.834'), harga('YA00001396PS', 'KIT;SEAL', 'Rp 6.038.331')] } });
    t(ps.type === 'rag_found' && /PN dasarnya/.test(ps.content) && ps.content.includes('Rp 6.038.331') && ps.content.includes('Rp 5.589.834'), 'PN berakhiran PS dijawab bersama PN dasarnya');

    for (const s of ['Berapa harga part number 4610138PI?', 'harga "4610138PI"', '4610138PI!']) {
      const r = await tanya([MOTOR], s, { opt: s, toko: { '4610138PI': [harga('4610138PI', 'MOTOR;OIL', 'Rp 57.796.811')] } });
      t(r.content?.includes('4610138PI') && r.content.includes('57.796.811'), `PN terbaca walau ada tanda baca: ${s}`);
    }

    const berita = 'Section: List Part Hydraulic Cylinder HENGLI\nKategori: TECHNICAL NEWS\nSeal kit (KIT;SEAL) Cylinder Boom (R): ZD00003200  (item 43)';
    const jaga = answerGuard(null, Z, 'part number kit seal boom', 'id', berita, false);
    jaga('| Part Number | Nama |');
    t(jaga('| `ZD00003200` | KIT;SEAL |').text.includes('ZD00003200') && jaga('| `ZD00009999` | KIT;SEAL |').text.includes('belum terverifikasi'), 'PN Technical News sah, PN karangan tetap ditandai');

    t(/oil consumption/.test(kueriGejala('asap biru di knalpot')) && sejenisGejala('asap biru', 'ENGINE TROUBLESHOOTING - EXCESSIVE OIL CONSUMPTION'), 'asap biru dicari di tabel konsumsi oli');
    t(!sejenisGejala('asap biru di knalpot', 'ENGINE TROUBLESHOOTING - WHITE EXHAUST SMOKE & DARK EXHAUST SMOKE') && sejenisGejala('asap putih terus', 'WHITE EXHAUST SMOKE'), 'asap biru tidak memakai tabel asap putih/hitam');
    for (const [judul, kata, keluhan] of [['FAILURE DIAGNOSIS › Quick Reference Table for Troubleshooting › Lubricant (oli bercampur solar/air, boros oli)', 'boros oli', 'mesin asap biru'], ['HARD STARTING - 1) STARTER INOPERATIVE', 'HARD STARTING', 'mesin susah hidup']]) {
      resetSymptomIndex();
      const tabel = { ...dok(9, 'ENGINE MANUAL', `Section: ${judul}\nModel: ${Z}\nKategori: ENGINE MANUAL\nisi`) };
      const hasil = await runWithDeps(lingkungan([tabel], {}, { rerank: async () => ({ results: [{ index: 0, score: 0.5 }], source: 'google' }), generate: async () => ({ candidates: [{ content: { parts: [{ text: '[1]' }] } }] }) }),
        () => findSymptomSections(Z, [keluhan], keluhan, `${keluhan} malfunction`));
      t(hasil[0]?.includes(kata), `tabel gejala mesin ikut dicari: ${judul.slice(0, 40)}`);
    }
    resetSymptomIndex();
  } finally { process.env.PROMO_UJI = asli; }
  return done();
};
