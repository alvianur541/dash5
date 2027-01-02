const { lengkapiRiwayatFoto, catatKasus, blokKasus, resolveQuestion, selectFigures, pilihGambarKatalog, catatanKatalog, suite } = require('../helpers.cjs');

const M = (role, content) => ({ id: String(Math.random()), role, content, timestamp: 0 });

module.exports = async function () {
  const { t, done } = suite('Konteks foto & gambar susulan tidak ngawur');

  const hist = [
    M('user', 'FUNGSI COUNTERBALANCE VALVE'),
    M('assistant', 'Counterbalance valve pada travel motor ZX200-5G memegang peranan krusial untuk kestabilan unit.'),
    M('user', ''),
    M('assistant', 'Keempat fault code ini mengindikasikan gangguan komunikasi CAN bus antara Monitor Controller dan ECF. ## Kode 13007-02 (13007-2) ...'),
  ];
  const isi = lengkapiRiwayatFoto(hist);
  t(/^\[Foto dari teknisi\] kode 13007-02\. Dibaca AI: Keempat fault code/.test(isi[2].content) && isi[0] === hist[0], 'pesan foto kosong diisi bacaan AI sesudahnya, kode ditulis persis dan tidak kembar, pesan lain tak disentuh', isi[2].content);
  const raw = 'coba kirim gambar diagram dan connectrorny mna mna yg dicek';
  t(/COUNTERBALANCE/.test(resolveQuestion(raw, hist, 'ZX200-5G').text), 'sebelum: susulan sesudah foto tersambung ke pertanyaan counterbalance (kasus 18 Nov)');
  const sesudah = resolveQuestion(raw, isi, 'ZX200-5G').text;
  t(/CAN bus/.test(sesudah) && !/COUNTERBALANCE/.test(sesudah), 'sesudah: susulan tersambung ke topik foto (CAN bus / fault code)', sesudah.slice(0, 120));
  const sapa = lengkapiRiwayatFoto([M('user', 'travel kiri lemah'), M('user', ''), M('assistant', 'Malam, Budi! Selang ini bocor dan seal-nya sudah rusak. Ganti dulu.')]);
  t(/Dibaca AI: Selang ini bocor/.test(sapa[1].content), 'salam pembuka AI tidak dipakai sebagai isi foto', sapa[1].content);
  t(!catatKasus(sapa, 'terus gimana').fakta.length && !/bocor/.test(blokKasus(sapa, 'terus gimana')), 'tebakan AI dari foto tidak dicatat sebagai laporan teknisi', catatKasus(sapa, 'terus gimana').fakta.join(' | '));
  const kodeFoto = lengkapiRiwayatFoto([M('user', ''), M('assistant', 'Monitor menampilkan `E: 1100` dan 00436-04. Mesin rusak.')]);
  t(!catatKasus(kodeFoto, 'lanjut').fakta.length && kodeFoto[0].content.includes('00436-04'), 'kode AI tetap konteks foto, bukan laporan teknisi');
  t(lengkapiRiwayatFoto([M('user', ''), M('user', 'halo')])[0].content === '', 'foto tanpa jawaban AI sesudahnya → dibiarkan');

  const fig = (title, kategori = 'WORKSHOP MANUAL') => ({ id: title, kind: 'component', title, fig_code: null, doc_name: 'WM', kategori, page_num: 1, storage_path: `${title}.webp`,
    part_numbers: [], keywords: ['#workshop'], caption: '', width: 1, height: 1, focus: null, pn_hit: false, lex_rank: 0.5, trgm_sim: 0, cos_sim: null });
  const kosong = { show: 'explicit', purpose: 'bongkar', component: '', system: '', partNumbers: [], optional: false, fullSheet: false };
  const r = selectFigures(kosong, [fig('Disassembly of Pump Device'), fig('Disassembly of Solenoid Valve (Pump Device)')], 'ZX200-5G');
  t(!r.figures.length && r.reason === 'no_match', 'susulan tanpa nama komponen ("ngga ada gambarnya nih") → tidak menebak gambar Workshop acak (dulu: Disassembly of Pump Device untuk bucket cylinder)');
  const spek = selectFigures({ ...kosong, purpose: 'spesifikasi', component: 'cab glass' }, [fig('Procedure to Install Cab Glass — langkah 3: Apply Primer'), fig('Dimensions of Cab Glass')], 'ZX200-5G');
  t(spek.figures[0]?.title === 'Dimensions of Cab Glass', 'tanya dimensi/ukuran → gambar "Dimensions of …" didahulukan', spek.figures.map(f => f.title).join(' | '));

  const peta = [{ section: 'CYL.;BOOM (L)', pns: ['4372036', '4285624'], figures: [{ ...fig('CYL.;BOOM (L) — gambar urai 1/2 (hal. 065A)', 'PARTS CATALOG'), kind: 'exploded', part_numbers: ['4372036'] }] }];
  t(pilihGambarKatalog(peta, 'Struktur pengunci sama dengan section CYL.;BOOM (L) item 20 set screw.').length === 0, 'menyebut nama section tanpa mengutip PN-nya → gambar katalog tidak dikirim');
  t(!/CYL|BOOM/.test(catatanKatalog(peta)) && /HANYA untuk section/.test(catatanKatalog(peta)) && /JANGAN menyebut gambar section\/komponen lain sebagai pengganti/.test(catatanKatalog(peta)),
    'catatan ke model tidak mendaftar nama section (dulu model mengklaim "gambar CYL.;BOOM (L) terlampir" untuk pertanyaan bucket)');

  return done();
};
