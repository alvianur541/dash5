const { suite, mockDeps, runWithDeps, USAGE, luruskanArah, bacaanSetia, buangKodeKarangan, namaManual, pesanTerbawa, perluDibaca, denganMaksud, sejenisGejala, generateResponseStream } = require('../helpers.cjs');

const BARIS = { id: 1, content: 'Section: SECTION 1 GENERAL - Starter Motor\nWhen the key switch is turned to START, current flows to the S terminal and the pinion gear engages the ring gear.', metadata: { Model: 'ZX200-5G', Kategori: 'WORKSHOP MANUAL' }, similarity: 0.8 };
const PART = { id: 2, content: 'Section: STARTER\n00 | 1811003413 | STARTER;ENGINE | qty:1', metadata: { Model: 'ZX200-5G', Kategori: 'PARTS CATALOG' }, similarity: 0.8 };

function db(catat) {
  const q = new Proxy({}, { get: (_x, k) => k === 'then' ? ok => Promise.resolve({ data: [BARIS, PART], error: null }).then(ok) : () => q });
  return { from: () => q, rpc: (nama, arg) => { catat.push([nama, arg]); return q; } };
}

async function tanya(input, history, bacaan, opsi = {}) {
  const kirim = [];
  const cari = [];
  let baca = 0;
  const { d } = mockDeps([], {
    supabase: db(cari),
    audience: 'technician',
    embed: async teks => { cari.push(['embed', teks]); return [0.1]; },
    rerank: async (_q, docs) => ({ results: docs.map((_x, index) => ({ index, score: 0.8 })), source: 'google' }),
    generate: async body => {
      const sistem = body.systemInstruction?.parts?.[0]?.text ?? '';
      if (!sistem.startsWith('You read a technician')) return { candidates: [{ content: { parts: [{ text: '{}' }] } }] };
      baca++;
      const isi = Array.isArray(bacaan) ? bacaan[Math.min(baca, bacaan.length) - 1] : bacaan;
      return { candidates: [{ content: { parts: [{ text: JSON.stringify(isi) }] } }] };
    },
    stream: async (body, _m, onChunk) => { kirim.push(body); onChunk({ text: 'Jawaban uji.', usageMetadata: USAGE, live: true, finishReason: 'STOP' }); },
    ...opsi,
  });
  const teks = await runWithDeps(d, () => generateResponseStream(opsi.model ?? 'ZX200-5G', 'Uji', history, input, () => {}));
  return { teks, meta: d.meta, baca, cari, isi: (kirim[0]?.contents.at(-1).parts ?? []).map(p => p.text ?? '').join('\n') };
}

const niat = (searchType, need, question, optimizedQuery, lain = {}) => ({ searchType, need, question, optimizedQuery, asks: [], repeat: false, ...lain });
const OBROLAN = [
  { role: 'user', content: 'harga boom cylinder' },
  { role: 'assistant', content: '| `4707195` | Boom Cylinder | Rp 60.000.000 |' },
];

module.exports = async function () {
  const { t, done } = suite('baca pertanyaan sebelum memilih jalur');

  t(bacaanSetia('tekanan 32,5 mpa', 'tekanan main relief terukur 32.5 MPa', []), 'angka sama dengan pemisah berbeda tetap setia');
  for (const [asli, bacaan] of [['travel kiri tidak bergerak', 'travel motor kanan tidak bergerak'], ['unit ngga bisa maju', 'unit tidak bisa mundur'],
    ['boom ngga mau naik', 'boom tidak mau turun'], ['swing tidak bisa berputar', 'swing motor berputar'], ['ac ngga nyala', 'cara menyalakan AC']])
    t(!bacaanSetia(asli, bacaan, []), `makna terbalik ditolak: ${asli} → ${bacaan}`);
  for (const [asli, bacaan] of [['travel kiri ngga jalan', 'travel motor kiri tidak bergerak'], ['ac ga nyala', 'AC mati'], ['kiri normal, kanan gimana', 'bagaimana cara cek sisi kanan'],
    ['swing ga gerak knp', 'penyebab swing tidak bergerak'], ['rpm turun saat travel', 'putaran engine turun saat travel']])
    t(bacaanSetia(asli, bacaan, []), `makna sama diterima: ${asli} → ${bacaan}`);
  t(luruskanArah('travel kiri lemah', 'right travel motor weak') === 'left travel motor weak' && luruskanArah('travel lemah', 'right travel motor weak') === 'right travel motor weak'
    && luruskanArah('beda kiri dan kanan', 'right travel motor') === 'right travel motor', 'arah di kata pencarian mengikuti pesan teknisi');
  t(!bacaanSetia('tekanan 32 mpa', 'tekanan main relief rendah', []), 'angka hilang → bacaan ditolak');
  t(!bacaanSetia('tekanan rendah', 'tekanan 28 MPa rendah', []), 'angka karangan → bacaan ditolak');
  t(bacaanSetia('yang 2 itu', 'harga cylinder nomor 2 4707195', OBROLAN), 'angka dari percakapan boleh dipakai');
  t(bacaanSetia('bagian2nya apa saja', 'apa saja bagian swing motor', []), 'angka 2 penanda jamak bukan data');

  t(!bacaanSetia('Cek harga swing device assy', 'apakah serpihan pecahan merusak ring gear', []), 'permintaan jelas tidak boleh diganti dengan pertanyaan AI');
  t(!bacaanSetia('cek harga gasket cylinder head', 'gasket cylinder head bocor', []), 'minta harga harus tetap minta harga');
  t(bacaanSetia('bunyi bunityi aneh saat swing', 'bunyi-bunyi aneh saat swing', []) && bacaanSetia('Wilerny ngga mau nyala', 'wiper tidak mau menyala', []), 'ejaan yang dirapikan tetap setia');
  t(bacaanSetia('klo arm', 'berapa harga arm cylinder', OBROLAN), 'pesan pendek boleh dilengkapi dari percakapan');

  t(!pesanTerbawa('Kamu pakai model ai apa', 'bagaimana bentuk differential reducing valve') && !pesanTerbawa('cek dimensi unitnya', 'berapa liter oli yang tertampung saat tes'), 'bacaan yang tidak menyisakan satu pun kata pesan ditolak');
  t(pesanTerbawa('maksudnya gimana itu', 'bagaimana cara kerja make-up valve') && pesanTerbawa('Terus pengecekannya gimana perbaikannya', 'bagaimana cara memeriksa dan memperbaiki shut off motor'), 'pesan tanpa isi sendiri atau yang hanya dirapikan tetap diterima');
  {
    const obrolan = [{ role: 'user', content: 'cara pengecekan travel motor drain' }, { role: 'assistant', content: 'Berapa liter oli yang tertampung saat kamu tes?' }];
    const r = await tanya('cek dimensi unitnya', obrolan, [niat('technical', 'result', 'berapa liter oli yang tertampung saat tes', 'travel motor drain'), niat('technical', 'fact', 'cek dimensi unitnya', 'machine specifications')]);
    t(r.baca === 2 && !r.isi.includes('liter oli yang tertampung. ') && r.meta.niat === 'technical/fact', 'pertanyaan penutup AI terbaca sebagai pesan teknisi → dibaca ulang tanpa giliran AI');
  }

  const S1 = 'Section: TROUBLESHOOTING S-1 - Swing is slow or unmoving.';
  t(!sejenisGejala('bunyi aneh saat swing', S1) && !sejenisGejala('swing motor bocor', S1), 'bunyi atau bocor tidak memakai tabel gerak lambat');
  t(sejenisGejala('swing lambat dan bunyi', S1) && sejenisGejala('Unit tidak bisa swing', S1), 'keluhan gerak tetap memakai tabelnya');
  t(sejenisGejala('engine cepat panas', 'Section: TROUBLESHOOTING - Engine overheats'), 'jenis gejala yang sama tetap dipakai');

  const { d } = mockDeps([]);
  const perlu = (s, h = []) => runWithDeps(d, async () => perluDibaca(s, h, 'ZX200-5G'));
  t(!await perlu('13006-2') && !await perlu('4707195') && !await perlu('service 500 jam') && !await perlu('halo'), 'kode, part number, interval, dan sapaan tidak menunggu pembacaan');
  t(await perlu('klo arm', OBROLAN) && await perlu('kenapa startermotor bisa berputar'), 'pertanyaan susulan dan kalimat bebas dibaca dulu');

  const a = await tanya('klo starter motor cara kerjanya', OBROLAN, niat('technical', 'explain', 'bagaimana cara kerja starter motor', 'starter motor operation principle'));
  t(a.baca === 1 && a.meta.niat === 'technical/explain', 'satu kali baca, niat tercatat: ' + a.meta.niat);
  t(/ANALISA: PENJELASAN/.test(a.isi) && /S terminal/.test(a.isi) && !/CONFIDENCE: MEDIUM/.test(a.isi), 'minta penjelasan → prinsip dasar + data manual');
  t(/MAKSUD PESAN[^\]]*bagaimana cara kerja starter motor/.test(a.isi), 'model tahu maksud pesan yang dipendekkan');
  t(!a.cari.some(([, x]) => /boom cylinder/i.test(JSON.stringify(x))), 'topik lama tidak ikut dicari');

  const b = await tanya('maksudnya knp bisa muter', [...OBROLAN, { role: 'user', content: 'klo starter motor cara kerjanya' }, { role: 'assistant', content: 'Belum tercantum.' }],
    niat('technical', 'explain', 'kenapa starter motor bisa berputar', 'starter motor operation principle', { repeat: true }));
  t(/PERTANYAAN INI DIULANG/.test(b.isi) && /ANALISA: PENJELASAN/.test(b.isi), 'pertanyaan diulang → sudut jawaban baru');

  const c = await tanya('cara copotnya', [{ role: 'user', content: 'starter motor lemah' }, { role: 'assistant', content: 'Cek battery dulu.' }],
    niat('technical', 'procedure', 'bagaimana cara melepas starter motor', 'starter motor removal'));
  t(/ANALISA: PEKERJAAN/.test(c.isi) && !/SEMUA LANGKAH CEK/.test(c.isi.split('[DATA')[0]), 'minta cara kerja bengkel → catatan pekerjaan, bukan catatan keluhan');

  const e = await tanya('udah bagus semua', [{ role: 'user', content: 'starter motor lemah' }, { role: 'assistant', content: 'Cek battery dulu. Hasilnya?' }],
    niat('technical', 'result', 'battery sudah bagus, starter motor tetap lemah', 'starter motor weak cranking'));
  t(/laporan hasil cek\/ukur dari teknisi/.test(e.isi), 'laporan hasil dikenali dari makna, tanpa kata kunci');

  const f = await tanya('klo starter', OBROLAN, niat('parts', 'fact', 'berapa harga starter motor', 'starter motor price'));
  t(f.baca === 1 && f.meta.niat === 'parts/fact' && /katalog/.test(f.teks) && !/ANALISA/.test(f.isi), 'susulan harga → jalur part dengan satu kali baca');

  const g = await tanya('torsi roda sama brt starter', [], niat('technical', 'fact', 'berapa torsi baut roda dan berat starter motor', 'wheel bolt torque', { asks: ['wheel bolt torque', 'starter motor weight'] }));
  t(/PERTANYAAN MULTI-ASPEK/.test(g.isi), 'dua permintaan terpisah dicari sendiri-sendiri');

  const h = await tanya('tekanan 32 mpa itu gmna', OBROLAN, niat('technical', 'result', 'tekanan 28 MPa rendah', 'main relief pressure'));
  t(!h.meta.niat && !/MAKSUD PESAN/.test(h.isi), 'bacaan mengubah angka → dibuang, jalur lama dipakai');

  t(denganMaksud('Harga pompa?', { question: 'harga pompa' }) === 'Harga pompa?', 'pesan yang sudah jelas dikirim apa adanya');
  const obrolanPn = 'harga `4610138` berapa';
  const kosong = buangKodeKarangan('Susunannya:\n- **Drive plate** `37430-61380`\n- Turbine wheel\nHubungi Sampit 27 Desember 2026 untuk ZX200-5G.', obrolanPn, 'id');
  t(!kosong.includes('61380') && kosong.includes('Turbine wheel') && kosong.includes('2026'), 'obrolan tanpa data: baris berisi PN yang tidak pernah disebut dibuang', kosong);
  t(buangKodeKarangan('PN `4610138` tadi untuk swing motor.', obrolanPn, 'id') === 'PN `4610138` tadi untuk swing motor.', 'PN yang ada di percakapan tetap');
  for (const [model, teks, benar] of [
    ['ZX200-5G', 'Cara cek motor gas', 'Cara cek EC motor'], ['ZX138MF-5G', 'throttle motor inspection', 'EC motor inspection'],
    ['ZX65USB-5A', 'rotary joint leak', 'center joint leak'], ['ZX200-5G', 'slewing motor weak', 'swing motor weak'], ['ZX200-5G', 'main pump weak', 'main pump weak'],
    ['ZW140', 'boom cylinder drift', 'lift arm cylinder drift'], ['KCM 60ZV', 'lift arm cylinder drift', 'boom cylinder drift'], ['KCM 60ZV', 'lift cylinder', 'boom cylinder'],
    ['ZX200-5G', 'jalur EC motor ke ECU', 'jalur EC motor ke ECF'], ['ZW140', 'engine control unit connector', 'ECM connector'], ['ZX48U-5A', 'pin ECU', 'pin ECU'],
    ['KCM 60ZV', 'ignition switch', 'starter switch'], ['ZW140', 'starter switch', 'key switch'],
  ]) t(namaManual(teks, model) === benar, `${model}: ${teks} → ${benar}`, namaManual(teks, model));
  return done();
};
