const { selectFigures, sesuaikanKonteks, konteksGambar, suite } = require('./helpers.cjs');

const fig = (title, kategori, keywords = []) => ({ id: title, kind: 'component', title, fig_code: null, doc_name: 'D', kategori, page_num: 1, storage_path: `${title}.webp`,
  part_numbers: [], keywords, caption: '', width: 1, height: 1, focus: null, pn_hit: false, lex_rank: 0.4, trgm_sim: 0.7, cos_sim: null });
const EM = 'ENGINE MANUAL', MESIN = ['6bg1', 'mesin', 'engine', 'isuzu', 'mesin 6bg1'];
const KANDIDAT = [
  fig('Mesin 6BG1: Cylinder head disassembly steps', EM, [...MESIN, 'cylinder head', 'bongkar mesin']),
  fig('Mesin 6BG1: Cylinder head reassembly steps — Important Operations — langkah 6: Spring', EM, [...MESIN, 'cylinder head', 'reassembly']),
  fig('Mesin 6BG1: Compression pressure measurement — langkah 4: Crank the engine', EM, [...MESIN, 'motor starter']),
  fig('Mesin 6BG1 troubleshooting: Overheating [1/2]', EM, [...MESIN, 'troubleshooting mesin']),
  fig('Mesin 6BG1: Oil pump — Inspection Repair [1/3]', EM, [...MESIN, 'pompa hidrolik', 'main pump', 'pompa utama']),
  fig('Mesin 6BG1: Cylinder head — langkah 1: Use a straight edge and a feeler gauge to measure the four sides', EM, [...MESIN, 'cylinder head']),
  fig('Mesin 6BG1: Major parts fixing nuts and bolts — Cylinder Head and Cover', EM, [...MESIN, 'cylinder head', 'baut', 'torsi']),
  fig('Disassembly of Cylinder Head · W1-2', 'WORKSHOP MANUAL', ['cylinder head']),
  fig('Main Pump (Pump Device)', 'OPERATIONAL PRINCIPLE', ['main pump', 'pompa utama']),
  fig('PUMP DEVICE — gambar urai (hal. 001)', 'PARTS CATALOG', ['main pump', 'pompa utama']),
];
const I = (purpose, component, system = '') => ({ show: 'explicit', purpose, component, system, partNumbers: [], optional: false, fullSheet: false });
const pilih = it => selectFigures(it, KANDIDAT, 'ZX200-5G').figures.map(f => f.title);

module.exports = async function () {
  const { t, done } = suite('Gambar Engine Manual 6BG1');
  t(pilih(I('bongkar', 'cylinder head')).some(x => /^Mesin 6BG1: Cylinder head disassembly/.test(x)), 'bongkar cylinder head → langkah pembongkaran Engine Manual ikut terpilih (dulu kategori ini dihukum -3)', pilih(I('bongkar', 'cylinder head')).join(' | '));
  t(/reassembly/.test(pilih(I('rakit', 'cylinder head'))[0] ?? ''), 'pasang cylinder head → langkah perakitan');
  t(/Compression pressure measurement/.test(pilih(I('tes', 'compression pressure'))[0] ?? ''), 'ukur kompresi → gambar pengukuran (dulu -3)');
  t(/Overheating/.test(pilih(I('troubleshooting', 'overheating'))[0] ?? ''), 'mesin overheat → troubleshooting mesin (dulu ditolak -4)');
  const pompa = pilih(I('cara_kerja', 'main pump', 'hidrolik'));
  t(pompa.length > 0 && !pompa.some(x => /^Mesin 6BG1/.test(x)), 'main pump hidrolik tidak pernah menarik gambar mesin', pompa.join(' | '));
  const tanpaSistem = pilih(I('umum', 'main pump'));
  t(!tanpaSistem.some(x => /Oil pump/.test(x)), 'tag salah "main pump/pompa hidrolik" di gambar oil pump mesin diabaikan', tanpaSistem.join(' | '));
  const hist = [{ role: 'user', content: 'berapa torsi baut cylinder head engine' }, { role: 'assistant', content: 'Pakai metode sudut (Engine Manual — Major Part Fixing Nuts and Bolts). Step 1 69 N·m.' }];
  const ktx = konteksGambar('Section: ENGINE ASSEMBLY III - Major component reassembly steps II\nisi', hist);
  t(/Major Part Fixing Nuts and Bolts/.test(ktx) && /Major component reassembly/.test(ktx), 'konteks = judul section data + sitasi jawaban sebelumnya', ktx);
  const awal = { intent: I('tes', 'cylinder head'), figures: selectFigures(I('tes', 'cylinder head'), KANDIDAT, 'ZX200-5G').figures, more: [], kandidat: KANDIDAT };
  t(/straight edge/.test(awal.figures[0]?.title ?? ''), 'tanpa konteks: "mna gambarnya" (dibaca tes) memilih gambar ukur kerataan');
  const sesudah = sesuaikanKonteks(awal, ktx, 'ZX200-5G');
  t(/fixing nuts and bolts/.test(sesudah.figures[0]?.title ?? ''), 'dengan konteks jawaban sebelumnya: gambar urutan baut (Major parts fixing nuts and bolts) di depan', sesudah.figures.map(f => f.title).join(' | '));
  t(sesuaikanKonteks({ ...awal, kandidat: undefined }, ktx).figures === awal.figures, 'tanpa daftar kandidat: hasil tidak diubah');
  t(sesuaikanKonteks(awal, '').figures === awal.figures, 'konteks kosong: hasil tidak diubah');
  t(/fixing nuts and bolts/.test(pilih(I('spesifikasi', 'cylinder head bolt'))[0] ?? ''), 'torsi baut cylinder head (spesifikasi) → gambar Major parts fixing nuts and bolts');
  return done();
};
