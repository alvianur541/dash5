const { suite, mockDeps, runWithDeps, USAGE, tetapTeknis, tebakNeed, adaAnalisaKerusakan, catatanAnalisaTambahan, catatanAnalisaUtama, catatanProsedur, catatanPenjelasan, CATATAN_ANALISA_LAPORAN, generateResponseStream, SYSTEM_PROMPT, petikPetunjuk, rapikanFormat, rapikanEjaan, resolveKerusakan } = require('../helpers.cjs');

const CARRIER = [
  { role: 'user', content: 'List kan harga komponen yg rusak ini' },
  { role: 'assistant', content: 'Komponen yang pecah pada foto adalah carrier planetary swing device `2052853`.' },
];
const FOTO = { mimeType: 'image/jpeg', data: '/9j/AAAA' };
const BARIS = { id: 1917, content: 'Section: SECTION 3 COMPONENT OPERATION - Group 2 Swing Device\nSecond stage sun gear rotates shaft through second stage planetary gears and second stage carrier.', metadata: { Model: 'ZX138MF-5G', Kategori: 'OPERATIONAL PRINCIPLE' }, similarity: 0.8 };

function db() {
  const q = new Proxy({}, { get: (_x, k) => k === 'then' ? ok => Promise.resolve({ data: [BARIS], error: null }).then(ok) : () => q });
  return { from: () => q, rpc: () => q };
}

async function tanya(input, history, intent, foto, tabel, model = 'ZX138MF-5G', score = 0.8) {
  const kirim = [];
  const panggil = [];
  const { d } = mockDeps([], {
    supabase: db(),
    fotoLalu: foto,
    audience: 'technician',
    embed: async () => [0.1],
    rerank: async (_q, docs) => ({ results: docs.map((_x, index) => ({ index, score })), source: 'google' }),
    generate: async body => {
      panggil.push(body);
      const cariTabel = /^Match a technician's complaint/.test(body.systemInstruction?.parts?.[0]?.text ?? '');
      return { candidates: [{ content: { parts: [{ text: cariTabel && tabel ? tabel : JSON.stringify(intent) }] } }] };
    },
    stream: async (body, _m, onChunk) => { kirim.push(body); onChunk({ text: 'Dugaan terkuat beban kejut.', usageMetadata: USAGE, live: true, finishReason: 'STOP' }); },
  });
  const teks = await runWithDeps(d, () => generateResponseStream(model, 'Uji', history, input, () => {}));
  return { teks, meta: d.meta, system: kirim[0]?.systemInstruction?.parts[0].text ?? '', isi: kirim[0]?.contents.at(-1).parts ?? [], panggil };
}

module.exports = async function () {
  const { t, done } = suite('analisa kerusakan part & penolakan keliru');

  t(tetapTeknis('Wilerny ngga mau nyala'), 'keluhan bersalah ketik tidak ditolak');
  for (const s of ['Kibutsuji muzan', 'siapa penemu lampu', 'Abang cari kerja', 'kenapa hexindo part error kah', 'kenapa ada rujukan web'])
    t(!tetapTeknis(s), `"${s}" tetap boleh ditolak`);
  t(tebakNeed('swing lambat') === 'complaint' && tebakNeed('apa efeknya pakai oli campur') === 'analysis' && tebakNeed('berat main pump') === 'fact', 'penyortir gagal → jenis ditebak dari kalimat');

  const niat = (need, lain = {}) => ({ searchType: 'technical', optimizedQuery: 'swing reduction gear second stage carrier', need, ...lain });
  const teksDari = r => r.isi.map(p => p.text ?? '').join('\n');
  const BAGIAN = niat('damage', { component: 'second stage planetary carrier', assembly: 'swing reduction gear', photo: true });
  const a = await tanya('Kenapa bisa sampai pecah lakukan analisa yg mendalam', CARRIER, BAGIAN, FOTO);
  const teksIsi = teksDari(a);
  t(a.meta.route === 'rag_found' && /Dugaan terkuat/.test(a.teks), 'pertanyaan ZX138MF tadi siang dijawab, tidak ditolak: ' + a.meta.route);
  t(a.isi[0]?.inlineData?.data === FOTO.data && /Foto part terlampir/.test(teksIsi), 'foto sebelumnya ikut dibaca model');
  t(a.panggil.some(b => b.contents[0].parts.some(p => p.inlineData)), 'foto dipakai mengenali part');
  t(/second stage planetary carrier, di swing reduction gear/.test(teksIsi) && /Second stage sun gear/.test(teksIsi) && !/CONFIDENCE: MEDIUM/.test(teksIsi), 'part dan data manual masuk ke pertanyaan');

  const b = await tanya('Analisa', CARRIER, BAGIAN);
  t(!b.isi.some(p => p.inlineData) && /belum dilihat/.test(teksDari(b)), 'tanpa foto → diminta mencocokkan bekas patahan');
  const c = await tanya('kenapa bisa pecah', [], niat('damage'));
  t(c.meta.route === 'rag_canned' && /Bagian mana yang rusak/.test(c.teks), 'part tidak diketahui → ditanya balik');
  const e = await tanya('Wilerny ngga mau nyala', [], { searchType: 'off_topic', optimizedQuery: '' });
  t(e.meta.route !== 'rag_canned', 'penyortir salah menolak keluhan → tetap dicari: ' + e.meta.route);
  const f = await tanya('Kibutsuji muzan', [], { searchType: 'off_topic', optimizedQuery: '' });
  t(f.meta.route === 'rag_canned', 'topik di luar alat berat tetap ditolak');
  const g = await tanya('berat main pump', CARRIER, niat('fact'), FOTO);
  t(!g.isi.some(p => p.inlineData) && !/\[ANALISA/.test(teksDari(g)), 'pertanyaan fakta: tanpa foto lama, tanpa catatan analisa');

  for (const s of ['apa jadinya kalau oli swing dicampur merk lain', 'mending ganti assy atau reseal saja', 'boleh ngga unit dipakai kerja miring terus', 'is it ok to idle the engine all day']) {
    const r = await tanya(s, [], niat('analysis'));
    const isi = teksDari(r);
    t(/\[ANALISA\. /.test(isi) && /PENGETAHUANMU SENDIRI/.test(isi) && /DATA MANUAL/.test(isi) && !/CONFIDENCE: MEDIUM/.test(isi), `"${s}" → manual + pengetahuan sendiri`);
  }
  const k = teksDari(await tanya('swing lambat', [], niat('complaint'), undefined, '[1]'));
  t(/SEMUA langkah pemeriksaan.*dari nomor pertama sampai terakhir/.test(k) && !/Analisa di luar manual/i.test(k), 'keluhan cocok: langkah manual utuh tanpa lampiran dugaan');
  const k2 = teksDari(await tanya('swingnya muter sendiri', [], niat('complaint')));
  t(/tanpa perintah/.test(k2), 'gerak sendiri dibedakan dari gerak lambat');
  const travel = await tanya('travel kiri ditekan, boom ikut gerak', [], niat('complaint', { optimizedQuery: 'uncommanded boom movement during travel' }), undefined, '[]', 'ZX200-5G', 0.2);
  const instruksi = teksDari(travel);
  t(/TABEL GEJALA/.test(instruksi) && !/SEMUA langkah pemeriksaan|empat sampai enam langkah|Analisa di luar manual/i.test(instruksi), 'boom ikut gerak tanpa tabel: tidak sekaligus meminta prosedur');
  t(/hentikan operasi/i.test(travel.system) && /jangan.*mengulang gerakan/i.test(travel.system) && /hose/.test(travel.system), 'gerak tanpa perintah: utamakan aman, tanpa reka ulang atau tes hose');
  t(/CONFIDENCE: MEDIUM/.test(instruksi) && !/di kalimat PERTAMA/.test(instruksi), 'peringatan kecocokan sumber tidak menggantikan pembuka keselamatan');
  const bunyi = teksDari(await tanya('bunyi di area swing', [], niat('complaint'), undefined, '[]'));
  t(/\[TABEL GEJALA UNTUK KELUHAN INI BELUM DIPASTIKAN/.test(bunyi) && /BUKAN lambat, lemah atau tidak bergerak/.test(bunyi) && /JANGAN menyalin langkah, standar atau daftar penyebab dari tabel gejala lain/.test(bunyi), 'tabel gejala belum pasti cocok → tabel gejala lain dilarang disalin');
  t(!/TABEL GEJALA UNTUK KELUHAN/.test(teksDari(await tanya('swing lambat', [], niat('complaint'), undefined, '[1]'))), 'tabel gejala yang cocok → langkahnya dipakai utuh seperti biasa');
  t(!/TABEL GEJALA UNTUK KELUHAN/.test(teksDari(await tanya('berat main pump', [], niat('fact')))), 'pertanyaan fakta tanpa catatan tabel gejala');
  const lapor = teksDari(await tanya('pilot pressure 3,9 MPa normal', [{ role: 'user', content: 'swing lambat' }, { role: 'assistant', content: '### Kemungkinan penyebab\n- Swing motor rusak\n\n### Langkah 1. Cek pilot pressure\nUkur.' }], niat('complaint')));
  t(/laporan hasil cek\/ukur/.test(lapor) && /menguat|melemah/.test(lapor) && !/Analisa di luar manual/i.test(lapor), 'hasil ukur memperbarui dugaan tanpa lampiran');
  const jejak = await tanya('kenapa swing rem mendadak itu jelek', [{ role: 'user', content: 'halo' }], niat('analysis', { photo: false }), FOTO);
  t(!jejak.isi.some(p => p.inlineData), 'foto lama yang tidak menyangkut pertanyaan tidak ikut');
  const pakai = await tanya('menurutmu ini masih layak dipakai', CARRIER, niat('analysis', { photo: true }), FOTO);
  t(pakai.isi.some(p => p.inlineData) && /Foto terlampir/.test(teksDari(pakai)), 'foto lama yang dibahas ikut untuk semua analisa');
  t(!/ANALISA/.test(catatanAnalisaUtama(false, false).match(/dihilangkan/)?.[0] ?? '') && /belum ketemu bagiannya/.test(catatanAnalisaUtama(false, false)), 'manual kosong → tetap dianalisa, bukan ditolak');
  for (const n of [catatanAnalisaTambahan(true), catatanAnalisaTambahan(false), catatanAnalisaUtama(true, false), CATATAN_ANALISA_LAPORAN])
    t(/tanpa angka apa pun \(ukuran, torsi, tekanan/.test(n) && /hanya dari data/.test(n), 'pengetahuan sendiri tidak boleh mengisi angka, PN, arti kode');

  const petik = petikPetunjuk('### Assembly\n> **CAUTION:** Housing (24) weight: 33 kg\n**IMPORTANT: Check the direction to install thrust plate (18).** 29. Install thrust plate (18) to second stage carrier (17) with the oil groove facing to the second stage sun gear (19) side.\n**IMPORTANT:** Check the hydraulic oil level. Start the engine.\n> **NOTE:** x');
  t(petik.length === 1 && /oil groove facing/.test(petik[0]), 'petunjuk IMPORTANT soal rakit dipetik, yang bukan rakit dibuang');
  t(petikPetunjuk('tanpa petunjuk').length === 0, 'tanpa IMPORTANT → kosong');
  t(rapikanEjaan('Wilerny ngga mau nyala') === 'wiperny ngga mau nyala' && rapikanEjaan('waiper mati') === 'wiper mati' && rapikanEjaan('wheel loader wire') === 'wheel loader wire', 'salah ketik wiper dibetulkan, kata lain tetap');
  const RAKIT = { id: 1721, content: 'Section: SECTION 3 UPPERSTRUCTURE - Group 10 Swing Device\nModel: ZX138MF-5G\nKategori: WORKSHOP MANUAL\n\n**IMPORTANT: Check the direction to install thrust plate (18).** 29. Install thrust plate (18) to second stage carrier (17) with the oil groove facing to the sun gear side.', metadata: { Model: 'ZX138MF-5G', Kategori: 'WORKSHOP MANUAL' }, similarity: 0.8 };
  const q = new Proxy({}, { get: (_x, k) => k === 'then' ? ok => Promise.resolve({ data: [RAKIT], error: null }).then(ok) : () => q });
  const { d: dr } = mockDeps([], { supabase: { from: () => q, rpc: () => q }, audience: 'technician', embed: async () => [0.1],
    rerank: async (_q, docs) => ({ results: docs.map((_x, index) => ({ index, score: 0.8 })), source: 'google' }) });
  const r = await runWithDeps(dr, () => resolveKerusakan(BAGIAN, 'ZX138MF-5G', () => {}, 'id'));
  t(/Petunjuk IMPORTANT saat merakit:\n- IMPORTANT: Check the direction to install thrust plate/.test(r.content), 'petunjuk rakit ikut dikirim ke model');

  const ANALISA = [...CARRIER, { role: 'user', content: 'Kenapa bisa pecah' }, { role: 'assistant', content: 'Dugaan terkuat beban kejut.\n\n### Dugaan 1. Beban kejut\nIsi.\n\n### Dugaan 2. Serpihan terjepit\nIsi.' }];
  t(adaAnalisaKerusakan(ANALISA) && !adaAnalisaKerusakan(CARRIER), 'analisa kerusakan sebelumnya dikenali dari judul jawabannya');
  t(adaAnalisaKerusakan([...CARRIER, { role: 'assistant', content: '**Retak lelah masih mungkin.**\n\n### Dugaan kerusakan carrier\nBekasnya belum terlihat.' }]), 'judul topik kerusakan tanpa nomor tetap dikenali');
  const h = await tanya('needle bearing nya rontok pak, ring gear aman ngga ada bekas', ANALISA, { ...BAGIAN, need: 'finding' });
  const isiH = h.isi.map(x => x.text ?? '').join('');
  t(/LANJUTAN ANALISA KERUSAKAN/.test(isiH) && !/\[ANALISA KERUSAKAN\./.test(isiH) && !/laporan hasil cek\/ukur/.test(isiH), 'temuan baru ditimbang dengan catatan lanjutan');
  const h2 = teksDari(await tanya('needle bearing rontok', CARRIER, { ...BAGIAN, need: 'finding' }));
  t(!/LANJUTAN ANALISA/.test(h2), 'temuan tanpa analisa sebelumnya → diperlakukan sebagai keluhan');
  t(rapikanFormat('### Dugaan 1. X\nIsi yang jelas.\n- **Tanda di part:** kasar\n- **Cara memastikan:** lihat') === '### Dugaan 1. X\nIsi yang jelas.\n\n**Tanda di part:** kasar\n\n**Cara memastikan:** lihat', 'Tanda dan Cara jadi paragraf sendiri');

  t(rapikanFormat('Dugaan terkuat beban kejut puntir (*torsional shock load*) yang tidak wajar tanpa garis pantai (beach marks).') === 'Dugaan terkuat torsional shock load yang tidak wajar tanpa beach marks.', 'pertahankan istilah teknis English tanpa duplikasi');
  t(rapikanFormat('Rings (beach marks) on the face.') === 'Rings (beach marks) on the face.', 'jawaban Inggris tidak diubah');

  const p = SYSTEM_PROMPT('ZX200-5G', true, { parts: false, fault: true, web: false, image: true });
  t(/berlabel tebal \*\*Standar:\*\*/.test(p) && /tunjuk SATU cek/.test(p), 'fault code: hasil cek berlabel tebal, penutup menunjuk cek pertama');
  t(/jawaban asisten bukan bukti/i.test(p) && /\*\*inti singkat\*\*/.test(p), 'inti tebal, riwayat asisten bukan laporan teknisi');
  for (const n of [catatanAnalisaTambahan(true), catatanAnalisaTambahan(false), catatanAnalisaUtama(true, false), CATATAN_ANALISA_LAPORAN, catatanProsedur(true), catatanPenjelasan(false), teksIsi, isiH])
    t(!/analisa di luar manual|beyond the manual|sampai lima dugaan|Total sekitar|Tips di lapangan|### Dugaan 1/i.test(n) && /pembuka/.test(n), 'alasan masuk pembuka tanpa kuota atau bagian tambahan');
  return done();
};