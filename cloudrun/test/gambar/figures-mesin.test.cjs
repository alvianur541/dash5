const { selectFigures, sesuaikanKonteks, konteksGambar, suite } = require('../helpers.cjs');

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
  const liner = [
    fig('Mesin 6BG1 special tool: Cylinder liner installer (5-8522-1018-0)', EM, ['cylinder liner']),
    fig('Mesin 6BG1: Cylinder body and liner — langkah 1: Hold a straight edge along the top edge of the cylinder liner to be measured', EM, ['cylinder liner']),
  ];
  const ukur = selectFigures(I('tes', 'cylinder liner'), liner, 'ZX200-5G');
  t(ukur.figures.length === 1 && /straight edge/.test(ukur.figures[0].title) && !ukur.suggestions?.length, 'pengukuran cylinder liner memakai langkah ukur tanpa gambar alat pemasang');
  t(/installer/.test(selectFigures(I('tes', 'cylinder liner installer'), liner, 'ZX200-5G').figures[0]?.title ?? ''), 'gambar alat khusus masih bisa dipilih bila nama alat diminta');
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
  {
    const seat = [
      fig('Mesin 6BG1: Valve depression — langkah 1: Install the valve 1 to the cylinder head 2', EM, [...MESIN, 'valve depression', 'valve seat insert', 'klep']),
      fig('Mesin 6BG1: Valve seat insert removal — langkah 1: Arc weld the entire inside circumference 1of the valve seat insert 2', EM, [...MESIN, 'valve seat insert', 'seat insert']),
      fig('Mesin 6BG1: Valve seat insert installation — langkah 1: Carefully place the attachment 1', EM, [...MESIN, 'valve seat insert', 'seat insert', 'press']),
      fig('Mesin 6BG1: Valve seat insert correction — langkah 3: Apply abrasive compound to the valve seat insert surface', EM, [...MESIN, 'valve seat insert', 'lapping']),
      fig('Mesin 6BG1: Valve guide — langkah 1: Measure the valve stem outside diameter', EM, [...MESIN, 'klep', 'valve']),
    ];
    const ambil = it => selectFigures(it, seat, 'ZX200-5G').figures.map(f => f.title);
    t(/insert installation/.test(ambil(I('rakit', 'valve seat insert'))[0] ?? ''), 'pasang valve seat insert → gambar pemasangan (attachment/press) di depan', ambil(I('rakit', 'valve seat insert')).join(' | '));
    t(/insert removal/.test(ambil(I('bongkar', 'valve seat insert'))[0] ?? ''), 'lepas valve seat insert → gambar arc weld');
    t(/Valve depression/.test(ambil(I('tes', 'valve depression'))[0] ?? ''), 'ukur valve depression → gambar pengukuran depression');
    t(/Valve depression/.test(ambil(I('spesifikasi', 'valve depression + valve seat insert'))[0] ?? ''), 'spek ketinggian valve buat pasang seat → gambar valve depression');
  }
  {
    const starter = [
      fig('Mesin 6BG1: Compression pressure measurement — langkah 4: Crank the engine with the starter motor', EM, [...MESIN, 'kompresi']),
      fig('Mesin 6BG1 troubleshooting: Starter inoperative (Hard Starting)', EM, [...MESIN, 'starter', 'motor starter']),
    ];
    const hasil = selectFigures(I('tes', 'starter motor'), starter, 'ZX200-5G').figures.map(f => f.title);
    t(hasil.length === 1 && /Starter inoperative/.test(hasil[0]), 'cek starter motor: gambar ukur kompresi (starter hanya disebut di kalimat langkah) tidak dipilih', hasil.join(' | '));
  }
  const { resolveQuestion, SYSTEM_PROMPT } = require('../helpers.cjs');
  const topic = resolveQuestion('Klo injection pump gmna cra pasangny', [{ role: 'user', content: 'Brpa pcs bautny' }], 'ZX48U-5A').manualTopic;
  t(topic?.heading === 'FUEL SYSTEM › Fuel Injection Pump › Installation of Fuel Injection Pump' && topic?.purpose === 'rakit', 'query asli menuju bab pemasangan Yanmar, bukan bongkar');
  const variants = [
    fig('Fuel Injection Pump › Removal of Fuel Injection Pump — Figure 7-13: drive gear cover', EM, ['injection pump']),
    fig('Fuel Injection Pump › Installation of Fuel Injection Pump — Figure 7-24: TNV94 - 106 model engines', EM, ['injection pump']),
    fig('Fuel Injection Pump › Installation of Fuel Injection Pump — Figure 7-34: fuel injection pump insulator', EM, ['injection pump']),
    fig('Fuel Injection Pump › Installation of Fuel Injection Pump — Figure 7-23: TNV82 - 88 model engines', EM, ['injection pump']),
  ];
  const it = { ...I('rakit', 'injection pump'), detail: topic?.figureDetail, source: EM };
  const result = selectFigures(it, variants, 'ZX48U-5A');
  t(result.figures.length === 1 && /7-23/.test(result.figures[0].title) && !result.suggestions?.length, 'hanya diagram pemasangan yang cocok varian');
  t(selectFigures(it, variants.slice(0, -1), 'ZX48U-5A').reason === 'no_match', 'tanpa diagram pemasangan gear, jangan substitusi dengan gambar insulator, bongkar, atau varian lain');
  t(/WARNING.*NOTICE.*sebelum langkah/.test(SYSTEM_PROMPT('ZX48U-5A')), 'prompt mempertahankan peringatan manual sebelum langkah');
  return done();
};
