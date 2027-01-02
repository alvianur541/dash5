const { selectFigures, arahPemasangan, resolveQuestion, suite } = require('../helpers.cjs');

const fig = (title, kategori, keywords = [], kind = 'component') => ({ id: title, kind, title, fig_code: null, doc_name: 'D', kategori, page_num: 1, storage_path: `${title}.webp`,
  part_numbers: [], keywords, caption: '', width: 1, height: 1, focus: null, pn_hit: false, lex_rank: 0.4, trgm_sim: 0.7, cos_sim: null });
const KANDIDAT = [
  fig('Halaman brosur: SPECIFICATIONS — Bucket And Arm Digging Forces', 'BROCHURE', ['brosur', 'spesifikasi', 'bucket', 'spec'], 'sheet'),
  fig('Hydraulic Cylinder Cycle Time — Preparation (Machine Performance Test) · T105-06-03-020', 'TROUBLESHOOTING', ['cycle time', 'waktu siklus', 'silinder', 'performance test']),
  fig('Halaman brosur: SPECIFICATIONS — Working Ranges', 'BROCHURE', ['brosur', 'spesifikasi', 'working range'], 'sheet'),
];
const I = (show, purpose, component) => ({ show, purpose, component, system: '', partNumbers: [], optional: false, fullSheet: false });
const pilih = it => selectFigures(it, KANDIDAT, 'ZX200-5G').figures.map(f => f.title);

module.exports = async function () {
  const { t, done } = suite('Gambar spesifikasi: brosur tidak ditempel ke pertanyaan nilai yang tak bernama');
  t(pilih(I('helpful', 'spesifikasi', '')).length === 0, 'helpful/spesifikasi tanpa komponen → tanpa gambar (kasus "cycle time standart brpa" dapat brosur Digging Forces)', pilih(I('helpful', 'spesifikasi', '')).join(' | '));
  t(/Cycle Time/.test(pilih(I('helpful', 'spesifikasi', 'hydraulic cylinder cycle time'))[0] ?? ''), 'spesifikasi cycle time → gambar persiapan Machine Performance Test');
  t(/Cycle Time/.test(pilih(I('helpful', 'tes', 'hydraulic cylinder cycle time'))[0] ?? ''), 'tes cycle time → gambar persiapan Machine Performance Test');
  t(pilih(I('explicit', 'spesifikasi', '')).some(x => /brosur/.test(x)), 'minta gambar spesifikasi unit secara eksplisit → halaman brosur tetap boleh');
  t(/Working Ranges/.test(pilih(I('helpful', 'spesifikasi', 'working range'))[0] ?? ''), 'working range tetap ke halaman brosur Working Ranges');

  const cycle = resolveQuestion('Cek cycle time standart brpa', [], 'ZX200-5G').manualTopic;
  t(cycle?.matchFigureHeading && cycle?.component === 'hydraulic cylinder cycle time' && cycle?.kategori === 'TROUBLESHOOTING', 'cycle time generik terarah ke prosedur uji silinder');
  const swing = resolveQuestion('Gambar makeup valve di swing, masa enggak bisa kamu carikan?', [], 'ZX200-5G').manualTopic;
  t(swing?.matchFigureHeading && swing?.heading === 'SWING DEVICE - VALVE UNIT', 'permintaan eksplisit make-up valve swing terarah ke manual swing');
  const pilihTopik = (topic, cands) => topic ? selectFigures({ ...I('explicit', topic.purpose, topic.component), source: topic.kategori,
    matchHeading: topic.matchFigureHeading, detail: topic.figureDetail }, cands, 'ZX200-5G').figures.map(f => f.title) : [];
  t(pilihTopik(cycle, KANDIDAT).every(x => x.includes('Hydraulic Cylinder Cycle Time')) && pilihTopik(cycle, KANDIDAT).length === 1,
    'cycle time memilih diagram persiapan, bukan brosur gaya gali');
  const swingFig = fig('Make-Up Valve (Swing Device)', 'OPERATIONAL PRINCIPLE');
  const controlFig = fig('Make-Up Operation (Control Valve)', 'OPERATIONAL PRINCIPLE', ['make-up valve']);
  t(pilihTopik(swing, [controlFig, swingFig]).join('') === swingFig.title, 'diagram make-up valve memilih swing device, bukan control valve');
  t(pilihTopik(swing, [controlFig]).length === 0, 'tidak mengganti gambar swing dengan control valve bila kandidat swing tidak ada');
  t(!resolveQuestion('berapa cycle time swing 3 putaran', [], 'ZX200-5G').manualTopic, 'cycle time swing bukan prosedur silinder');
  const special = fig('Mesin 6BG1 special tool: Crankshaft front oil seal installer (9-8522-0034-0)', 'ENGINE MANUAL', ['upper roller', 'bolt']);
  t(!selectFigures(I('helpful', 'umum', 'upper roller bolt'), [special], 'ZX200-5G').figures.length, 'alat spesial tidak menjadi gambar otomatis baut upper roller');

  const POMPA = ['pompa hidrolik', 'main pump', 'pompa utama', 'gambar urai', 'parts catalog'];
  const katalog = [
    fig('PUMP DEVICE — gambar urai (hal. 059)', 'PARTS CATALOG', ['pump device', ...POMPA], 'exploded'),
    fig('FUEL FEED PUMP — gambar urai (hal. 279)', 'PARTS CATALOG', POMPA, 'exploded'),
    fig('WITHOUT FUEL FEED PUMP PARTS — gambar urai (hal. 281)', 'PARTS CATALOG', POMPA, 'exploded'),
  ];
  const urai = selectFigures(I('explicit', 'urai', 'main pump'), katalog, 'ZX48U-5A').figures.map(f => f.title);
  t(urai.length === 1 && /^PUMP DEVICE/.test(urai[0]), 'inner main pump → hanya PUMP DEVICE; FUEL FEED PUMP bertag "main pump" tidak ikut', urai.join(' | '));

  const EM = 'ENGINE MANUAL', FIP = ['4tnv88', 'mesin', 'engine', 'pompa injeksi', 'injection pump', 'fip'];
  const fip = [
    fig('Mesin 4TNV88 (Yanmar TNV DI): Fuel Injection Pump — Removal of Fuel Injection Pump (pompa injeksi) — Figure 7-13: fuel injection pump drive gear cover, gear case cover', EM, FIP),
    fig('Mesin 4TNV88 (Yanmar TNV DI): Fuel Injection Pump — Installation of Fuel Injection Pump (pompa injeksi) — Figure 7-26: nut, fuel injection pump drive gear', EM, FIP),
  ];
  const lp = I('helpful', 'lepas_pasang', 'fuel injection pump');
  const pasang = arahPemasangan(lp, 'Klo injection pump gmna cra pasangny');
  t(pasang.purpose === 'rakit', 'tanya "cara pasang" → tujuan rakit');
  t(/Installation/.test(selectFigures(pasang, fip, 'ZX48U-5A').figures[0]?.title ?? ''), 'cara pasang injection pump → gambar Installation, bukan Removal');
  t(arahPemasangan(lp, 'cara lepas pasang injection pump').purpose === 'lepas_pasang', 'lepas pasang tetap lepas_pasang');
  t(arahPemasangan(lp, 'cara ganti injection pump').purpose === 'lepas_pasang', 'ganti tetap lepas_pasang');
  return done();
};
