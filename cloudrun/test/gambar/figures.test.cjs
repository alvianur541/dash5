const fs = require('fs');
const path = require('path');
const { FIGURE_TIMEOUT_MS, FIGURE_GRACE_MS, rpcTerms, selectFigures, lookupFigures, figurePromptNote, intentCadangan, intentDariRag, saringDenganJawaban, analyzeFigureIntent,
  generateResponseStream, runWithDeps, mockDeps, suite, USAGE } = require('../helpers.cjs');

const ROWS = fs.readdirSync(path.join(__dirname, '../fixtures')).filter(f => /^manual-figures-zx200.*\.json$/.test(f))
  .flatMap(f => JSON.parse(fs.readFileSync(path.join(__dirname, '../fixtures', f), 'utf8')));
const n = s => ` ${String(s).toLowerCase().replace(/[^0-9a-z]+/g, ' ').trim()} `;

function recall(terms, pns = [], limit = 30) {
  const real = terms.filter(t => !t.startsWith('#'));
  const prio = r => ((terms.includes('gambar urai') && r.kind === 'exploded') || (terms.includes('#workshop') && r.kategori === 'WORKSHOP MANUAL')
    || (terms.includes('#troubleshooting') && r.kategori === 'TROUBLESHOOTING') || (terms.includes('#foto') && r.kind === 'photo')
    || (terms.includes('#operator') && r.kategori === 'OPERATOR MANUAL')) ? 0 : r.kategori === 'WORKSHOP MANUAL' ? 2 : 1;
  return ROWS.map(r => {
    const hay = n(`${r.title} ${(r.keywords || []).join(' ')} ${r.legend || ''}`);
    const hits = real.filter(t => hay.includes(n(t))).length;
    const pn_hit = pns.length > 0 && (r.part_numbers || []).some(p => pns.includes(p));
    return { ...r, keywords: r.keywords || [], part_numbers: r.part_numbers || [], caption: '', pn_hit, lex_rank: hits * 0.1, trgm_sim: hits ? 0.7 : 0, cos_sim: null, _p: prio(r) };
  }).filter(r => r.pn_hit || r.lex_rank > 0 || (terms.includes('#foto') && r.kind === 'photo'))
    .sort((a, b) => (b.pn_hit - a.pn_hit) || (a._p - b._p) || (b.lex_rank - a.lex_rank)).slice(0, limit);
}
const I = (show, purpose, component, system = '', partNumbers = [], optional = false) => ({ show, purpose, component, system, partNumbers, optional });
const pilih = it => selectFigures(it, recall(rpcTerms(it), it.partNumbers), 'ZX200-5G');
const judul = r => r.figures.map(f => f.title);
const CHUNK = 'Section: ELECTRICAL CIRCUIT - Fuse Box Layout, Rating & Circuit Protected\nModel: ZX200-5G\nKategori: Circuit Diagram\n\nFuse box 20 slot. Fuse 1 5A GLOW PLUG RELAY.';
const jawabLLM = text => ({ candidates: [{ content: { parts: [{ text }] } }] });

module.exports = async function () {
  const { t, done } = suite('Gambar manual: intent → sumber → gambar');

  {
    const layout = (title, legend) => ({ title, legend, kind: 'component', kategori: 'OPERATIONAL PRINCIPLE',
      keywords: ['letak komponen', ...legend.split('; ')], storage_path: title, part_numbers: [], lex_rank: 1, cos_sim: null });
    const wrong = layout('Travel Device', '1- Pressure Sensor (Front Attachment); 2- Travel Motor');
    const right = layout('Signal Control Valve', '1- Pressure Sensor (Swing); 2- Pressure Sensor (Travel)');
    for (const subject of ['travel sensor', 'sensor travel', 'travel pressure sensor', 'pressure sensor (travel)']) {
      const it = I('explicit', 'letak', subject);
      const res = selectFigures(it, [wrong, right], 'ZX200-5G');
      t(judul(res).join() === right.title && !res.more.length, 'one label identifies ' + subject);
      t(res.items?.join() === '2- Pressure Sensor (Travel)', 'only the correct label enters the prompt for ' + subject);
      t(!selectFigures(it, [wrong], 'ZX200-5G').figures.length, 'no mixed label fallback for ' + subject);
    }
    const auto = selectFigures(I('helpful', 'letak', 'travel sensor'), [right], 'ZX200-5G');
    t(saringDenganJawaban(auto, 'Pressure sensor (travel) di blok valve.').figures.length === 1, 'sensor label order can differ');
    t(!saringDenganJawaban(auto, 'Pressure sensor (swing). Travel motor.').figures.length, 'different sentences cannot combine to identify a sensor');
  }

  {
    const { d } = mockDeps([[]], { generate: async () => jawabLLM('{"show":"explicit","purpose":"cara_kerja","component":"arm regenerative valve ZX200-5G","system":"hidrolik","partNumbers":["ya-0000-1400"],"optional":false}') });
    const it = await runWithDeps(d, () => analyzeFigureIntent('Kitimkn sy gambat inner parts YA00001400 arm regenerative dan fungsiny', []));
    t(it?.show === 'explicit' && it.purpose === 'cara_kerja' && it.component === 'arm regenerative valve' && it.partNumbers[0] === 'YA00001400', 'intent LLM dibaca & dirapikan (nama model dibuang, PN dinormalkan)', JSON.stringify(it));
    const invented = await runWithDeps(d, () => analyzeFigureIntent('kirim gambar arm regenerative', []));
    t(!invented.partNumbers.length, 'PN yang hanya muncul pada hasil klasifikasi tidak mempengaruhi gambar');
    const corrected = await runWithDeps(d, () => analyzeFigureIntent('PN YA00001400\nLanjutan teknisi: kirim gambar PN ZD00002209', []));
    t(corrected.partNumbers.join() === 'ZD00002209', 'nomor part terbaru bertahan saat classifier menyalin nomor lama');
    const { d: d2 } = mockDeps([[]], { generate: async () => jawabLLM('{"show":"maybe","purpose":"xyz","component":"","system":"air","partNumbers":"x"}') });
    const it2 = await runWithDeps(d2, () => analyzeFigureIntent('halo', []));
    t(it2?.show === 'none' && it2.purpose === 'umum' && it2.system === '' && it2.partNumbers.length === 0, 'nilai ngawur dari LLM → nilai aman');
    const { d: d3 } = mockDeps([[]], { generate: async () => { throw new Error('down'); } });
    t(await runWithDeps(d3, () => analyzeFigureIntent('gambar fuse box', [])) === null, 'LLM gagal → null (orkestrator memakai cadangan regex)');
  }

  const c1 = intentCadangan('Gmbatny kirim fuse box');
  t(c1?.show === 'explicit' && /fuse box/.test(c1.component), 'cadangan tanpa LLM: salah ketik "Gmbatny" tetap dikenali sebagai permintaan gambar', JSON.stringify(c1));
  t(intentCadangan('berapa harga seal kit') === null && intentCadangan('kenapa engine tidak mau start') === null, 'cadangan: bukan permintaan gambar → null');
  t(intentCadangan('dimana letak relay starter')?.purpose === 'letak' && intentCadangan('wiring wiper motor')?.purpose === 'wiring', 'cadangan menebak tujuan sederhana');
  t(!intentCadangan('Monitor on cuma tidak ada gambarnya') && intentCadangan('monitor on tapi tidak ada gambarnya, kirim wiring monitor')?.purpose === 'wiring', 'laporan LCD kosong dan permintaan wiring dapat dibedakan');
  t(intentCadangan('please send the drawing of starter relay')?.component === 'starter relay', 'permintaan gambar Inggris tetap mengirim nama komponen saat klasifikasi tidak tersedia');

  const kasus = [
    [I('explicit', 'cara_kerja', 'arm regenerative valve', 'hidrolik'), /^Arm Regenerative Valve/, 'inner parts + fungsi arm regenerative → prinsip kerja (OP)'],
    [I('explicit', 'rakit', 'valve plate', 'hidrolik'), /^Assembly of Pump Device.*valve plate/, '"pemasangan valve plate" → Workshop Assembly'],
    [I('explicit', 'letak', 'starter relay', 'listrik'), /Relays\) \(Component Layout\)/, 'lokasi relay → gambar letak komponen'],
    [I('helpful', 'konektor', 'stepping motor', 'listrik'), /^Konektor STEPPING MOTOR/, 'pin EC motor → konektor (Circuit Diagram)'],
    [I('explicit', 'wiring', 'wiper motor', 'listrik'), /^WIPER/, 'wiring wiper motor → Circuit Diagram'],
    [I('helpful', 'bongkar', 'travel motor', 'hidrolik'), /^Disassembly of Travel Motor/, 'cara bongkar travel motor → Workshop Disassembly'],
    [I('helpful', 'troubleshooting', 'swing', 'hidrolik'), /Swing System Troubleshooting/, 'unit tidak mau swing → Troubleshooting swing'],
    [I('explicit', 'cara_kerja', 'starting circuit', 'listrik'), /^Starting Circuit/, 'cara kerja starting circuit → OP (bukan Operator Manual)'],
    [I('explicit', 'cara_kerja', 'center joint', 'hidrolik'), /^Center Joint/, 'gambar center joint → OP'],
  ];
  for (const [it, re, label] of kasus) {
    const r = pilih(it);
    t(re.test(r.figures[0]?.title ?? ''), label, JSON.stringify(judul(r)));
  }
  const starting = pilih(I('explicit', 'cara_kerja', 'starting circuit', 'listrik'));
  t(![...starting.figures, ...(starting.suggestions ?? [])].some(f => f.kategori === 'OPERATOR MANUAL'), 'cara kerja: Operator Manual tidak ikut (gambar maupun tombol)');
  const makeUp = recall(['make up valve']);
  const wiperIntent = I('explicit', 'wiring', 'wiper motor', 'listrik');
  const semanticCandidates = ['Blower Motor', 'Wiper Circuit'].map((title, i) => ({ ...ROWS[0], title, kategori: 'Circuit Diagram', kind: 'component', keywords: [], cos_sim: 0.91, lex_rank: 0, pn_hit: false, storage_path: String(i) }));
  const semantic = selectFigures(wiperIntent, semanticCandidates, 'ZX48U-5A');
  t(semantic.figures.length === 1 && semantic.figures[0].title === 'Wiper Circuit' && !semantic.suggestions?.length, 'kemiripan tinggi dengan blower tidak cukup, wiper tetap ditemukan dari bukti subjek');
  const drainage = { ...semanticCandidates[0], title: 'Swing Motor Drainage — Summary (Component Test)', kategori: 'TROUBLESHOOTING' };
  const diagnosis = I('helpful', 'troubleshooting', 'swing', 'hidrolik');
  t(!selectFigures(diagnosis, [drainage], 'ZX48U-5A').figures.length && selectFigures({ ...diagnosis, component: 'swing motor drainage' }, [drainage], 'ZX48U-5A').figures.length === 1, 'keluhan swing umum tidak memilih uji drainase sebelum pekerjaan itu teridentifikasi');
  for (const show of ['explicit', 'helpful']) {
    const scoped = selectFigures({ ...I(show, 'cara_kerja', 'make up valve', 'hidrolik'), assembly: 'swing' }, makeUp, 'ZX200-5G');
    t(scoped.figures[0]?.title === 'Make-Up Valve (Swing Device)' && !scoped.suggestions?.length,
      `make-up valve di swing (${show}) tidak membawa gambar dari travel atau control valve`);
  }
  const flow = selectFigures(I('helpful', 'cara_kerja', 'flow combiner valve'), recall(['flow combiner']), 'ZX200-5G', 'CONTROL VALVE - FLOW COMBINER VALVE (Combined Front Operation)');
  t(/^Flow Combiner Valve/i.test(flow.figures[0]?.title) && !flow.suggestions?.some(f => /auxiliary/i.test(f.title)), 'judul section combined operation tidak mengalihkan ke auxiliary flow combiner');
  const compared = pilih(I('explicit', 'cara_kerja', 'swing make up valve + travel make up valve', 'hidrolik'));
  t(compared.figures.some(f => /Swing Device/.test(f.title)) && compared.figures.some(f => /Travel Device/.test(f.title)),
    'dua assembly yang diminta sama-sama boleh ditampilkan');
  const helpful = pilih(I('helpful', 'bongkar', 'travel motor', 'hidrolik'));
  t(helpful.figures.length === 1, 'tidak diminta (helpful) → cukup 1 gambar');
  const kembar = pilih(I('explicit', 'bongkar', 'travel motor', 'hidrolik'));
  const kunci = [...kembar.figures, ...(kembar.suggestions ?? [])].map(f => f.title.split(' — ')[0]);
  t(new Set(kunci).size === kunci.length && (kembar.suggestions ?? []).length <= 2, 'gambar & tombol tidak kembar (langkah prosedur sama hanya sekali)', JSON.stringify(kunci));
  const dua = pilih(I('explicit', 'wiring', 'stepping motor + ECF', 'listrik'));
  t(dua.figures.length === 2 && dua.figures.some(f => /STEPPING/.test(f.title)) && dua.figures.some(f => /ECF/.test(f.title)), 'jalur dua komponen → satu gambar per komponen', JSON.stringify(judul(dua)));
  const brochurePhotos = ['Foto: Kursi operator di kabin ZX48U-5A', 'Foto: ZX48U-5A versi canopy — foto sampul brosur']
    .map((title, i) => ({ ...ROWS[0], kind: 'photo', kategori: 'BROCHURE', keywords: [], lex_rank: 0, title, storage_path: String(i) }));
  const gallery = selectFigures(I('explicit', 'foto_unit', ''), brochurePhotos, 'ZX48U-5A');
  t(gallery.figures.length === 2 && gallery.figures[0].title === brochurePhotos[1].title, 'foto sampul unit tampil sebelum detail kabin');
  const foto = pilih(I('explicit', 'foto_unit', ''));
  t(foto.figures.length >= 4 && foto.figures.every(f => f.kind === 'photo'), 'foto unit → galeri foto brosur saja', foto.figures.length);
  const news = { ...ROWS.find(r => r.kind === 'photo'), kategori: 'TECHNICAL NEWS', lex_rank: 1, pn_hit: false };
  const bulletin = { ...news, title: 'Tabel S/N break cylinder KYB - HENGLI', kind: 'sheet', keywords: ['serial number break'] };
  const pictures = ['KYB', 'HENGLI'].map(brand => ({ ...news, title: `Foto identifikasi cylinder ${brand}`, storage_path: brand, keywords: ['KYB', 'HENGLI', 'serial number break'] }));
  const visual = it => selectFigures(it, [bulletin, ...pictures], 'ZX200-5G');
  t(visual(I('explicit', 'spesifikasi', 'serial number break')).figures.map(f => f.title).join() === bulletin.title, 'tabel S/N break mendahului foto dengan tag sama');
  const brands = visual(I('explicit', 'foto_unit', 'HENGLI + KYB'));
  t(brands.figures.length === 2 && new Set(brands.figures.map(f => f.storagePath)).size === 2, 'foto identifikasi kedua pabrikan masing-masing tampil sekali');
  t(!visual(I('explicit', 'foto_unit', '')).figures.length, 'foto silinder tidak masuk galeri tampilan unit');
  const spek = pilih(I('explicit', 'spesifikasi', 'working range'));
  t(/working range/i.test(spek.figures[0]?.title ?? '') && ![...spek.figures, ...(spek.suggestions ?? [])].some(f => /ZX210K/.test(f.title)), 'jangkauan unit → working range, tanpa varian ZX210K', JSON.stringify(judul(spek)));
  t([...spek.figures, ...(spek.suggestions ?? [])].every(f => /working range/i.test(f.title)), 'jangkauan arm hanya mengambil gambar jangkauan kerja');
  const pin = pilih(I('explicit', 'spesifikasi', 'pin and bushing'));
  t(pin.figures.some(f => f.figCode === 'W1V1-04-01-012') && [...pin.figures, ...(pin.suggestions ?? [])].every(f => !/greas/i.test(f.title)), 'diameter pin bucket memilih diagram standar dan membuang gambar titik grease');
  const urai = pilih(I('explicit', 'urai', '', '', ['4179155']));
  t(urai.figures.length > 0 && urai.figures.every(f => f.kind === 'exploded') && (urai.items ?? []).some(x => /4179155/.test(x)), 'PN → gambar urai + baris legenda item PN', JSON.stringify({ f: judul(urai), items: urai.items }));
  const pnSemua = selectFigures(I('explicit', 'urai', '', '', ['X1']), [1, 2, 3].map(k => ({ ...ROWS.find(r => r.kind === 'exploded'), title: `ASSY ${k} — gambar urai`, storage_path: `p${k}`, pn_hit: true, lex_rank: 0, trgm_sim: 0, cos_sim: null })), 'ZX200-5G');
  t(pnSemua.reason === 'pn_ambiguous' && pnSemua.pnAmbiguousCount === 3, 'PN muncul di >2 assy tanpa nama komponen → minta nama komponen');
  t(pilih(I('explicit', 'cara_kerja', 'flux capacitor')).reason === 'no_match', 'komponen tidak ada di indeks → no_match');
  const potong = pilih(I('explicit', 'cara_kerja', 'main pump cross-section', 'hidrolik'));
  t(potong.figures.some(f => /^Main Pump \(Pump Device\)/.test(f.title)) && !potong.figures.some(f => /Signal Control Valve|Detail A/.test(f.title)), 'kata jenis gambar di komponen ("cross-section") tidak menyesatkan: penampang Main Pump, bukan Signal Control Valve', JSON.stringify(judul(potong)));
  const dalam = pilih(I('explicit', 'urai', 'main pump inner parts', 'hidrolik'));
  t(dalam.figures.length > 0 && dalam.figures.every(f => f.kind === 'exploded' && /PUMP/.test(f.title)), '"main pump inner parts" → gambar urai pompa (dulu 0 gambar)', JSON.stringify(judul(dalam)));

  {
    const sheets = ROWS.filter(r => r.kind === 'sheet' && /circuit/i.test(r.kategori));
    const sb = {
      rpc: async (_fn, a) => ({ data: recall(a.p_terms, a.p_part_numbers), error: null }),
      from: () => { const q = { _t: '', select: () => q, eq: () => q, ilike: (_c, v) => { q._t = v.replace(/%/g, ''); return q; }, limit: () => q, then: r => r({ data: sheets.filter(s => s.title.includes(q._t)), error: null }) }; return q; },
    };
    const cari = (it, model = 'ZX200-5G') => { const { d } = mockDeps([[]], { supabase: sb }); return runWithDeps(d, () => lookupFigures(model, it)); };
    const hanyaPn = await cari(I('explicit', 'umum', '', '', ['4179155']));
    t(hanyaPn.figures.length > 0 && hanyaPn.items?.some(x => /4179155/.test(x)), 'PN tanpa nama komponen atau tag tetap memanggil RPC');
    const biasa = await cari(I('explicit', 'cara_kerja', 'regenerative valve', 'hidrolik'));
    const semua = [...biasa.figures, ...(biasa.suggestions ?? [])];
    t(semua.length > 0 && !semua.some(f => f.kind === 'sheet' && /circuit/i.test(f.kategori)), 'lembar penuh diagram TIDAK ikut kalau tidak diminta', JSON.stringify(semua.map(f => f.title)));
    const kosong = await cari(I('explicit', 'cara_kerja', 'flux capacitor', 'hidrolik'));
    t(!kosong.figures.length, 'komponen tak ada gambarnya → tidak diganti lembar penuh');
    const alur = await cari(I('explicit', 'wiring', 'flux capacitor', 'hidrolik'));
    t(alur.figures.length === 1 && alur.intent.fullSheet && /Hydraulic Circuit Diagram/.test(alur.figures[0].title), 'diminta diagram, potongannya tidak ada → lembar diagram penuh tampil', JSON.stringify(alur.figures.map(f => f.title)));
    t(intentCadangan('gambar Mna gambarnya Cek rangkaian alur diagram hidrolikny')?.system === 'hidrolik', 'sistem diagram terbaca walau ejaannya lapangan');
    const harness = await cari({ ...I('explicit', 'wiring', 'monitor harness', 'listrik'), fullSheet: true });
    t(harness.figures.length === 1 && /Monitor Harness/.test(harness.figures[0].title), 'lembar penuh harness monitor tidak digantikan skema kelistrikan umum');
    const absent = await cari({ ...I('explicit', 'wiring', 'nonexistent harness', 'listrik'), fullSheet: true });
    t(!absent.figures.length, 'harness yang tidak ditemukan tidak menampilkan lembar lain');
    const penuh = await cari({ ...I('explicit', 'wiring', '', 'hidrolik'), fullSheet: true });
    t(penuh.figures.length === 1 && /Hydraulic Circuit Diagram/.test(penuh.figures[0].title), 'diminta "diagram hidrolik lengkap" → lembar penuh tampil', JSON.stringify(penuh.figures.map(f => f.title)));
    t(intentCadangan('kirim diagram hidrolik lengkap')?.fullSheet === true && intentCadangan('gambar wiring wiper motor')?.fullSheet === false, 'cadangan regex mengenali permintaan diagram lengkap');
    sheets.splice(0, sheets.length, ...[
      'Electrical Circuit Diagram (Air Conditioner) (Optional)', 'Electrical Circuit Diagram (Auto Shut-Down) (Optional)',
      'Electrical Circuit Diagram (Standard)', 'Air Conditioner Floor Harness (Optional)', 'Floor Harness',
      'Overload Alarm Harness 1 (Optional)', 'Overload Alarm Harness 2 (Optional)',
    ].map(title => ({ ...sheets[0], storage_path: 'zx48u-5a/' + title, title: title + ' (lembar penuh)' })));
    for (const [component, optional, expected] of [
      ['', false, 'Electrical Circuit Diagram (Standard)'], ['AC', false, 'Electrical Circuit Diagram (Air Conditioner)'],
      ['auto shutdown', true, 'Electrical Circuit Diagram (Auto Shut-Down)'], ['', true, null],
      ['floor harness', false, 'Floor Harness'], ['overload alarm harness 2', true, 'Overload Alarm Harness 2'],
      ['overload alarm harness', true, null],
    ]) {
      const r = await cari({ ...I('explicit', 'wiring', component, 'listrik', [], optional), fullSheet: true }, 'ZX48U-5A');
      t(expected ? r.figures.length === 1 && r.figures[0].title.startsWith(expected) : !r.figures.length,
        'lembar ZX48U ' + (component || (optional ? 'opsi tanpa nama' : 'standar')) + ' → ' + (expected || 'ambigu'));
    }
  }

  const swing = pilih(I('helpful', 'troubleshooting', 'swing', 'hidrolik'));
  t(saringDenganJawaban(swing, 'Cek fuse dan relay R6 dulu, lalu ukur tegangan di konektor.').figures.length === 0, 'gambar tidak-diminta yang tidak nyambung dengan isi jawaban dibuang');
  t(saringDenganJawaban(swing, 'Ikuti troubleshooting S-1: cek pilot pressure swing dulu.').figures.length === 1, 'gambar tidak-diminta yang nyambung dengan jawaban tetap tampil');
  const asap = (title) => ({ intent: I('helpful', 'troubleshooting', 'exhaust smoke', ''), figures: [{ id: 'x', title, kind: 'component', kategori: 'ENGINE MANUAL', docName: 'EM', pageNum: 1, storagePath: title }], more: [] });
  const jawabAsap = 'Kalau asap putih terus keluar sesudah warm-up, ikuti tabel white exhaust smoke: water in fuel, injection timing, compression pressure. Engine harus di-start dulu sampai suhu kerja.';
  t(saringDenganJawaban(asap('Mesin 6BG1 troubleshooting: Engine turns over but does not start (Hard Starting)'), jawabAsap).figures.length === 0
    && saringDenganJawaban(asap('Mesin 6BG1 troubleshooting: Dark exhaust smoke'), jawabAsap).figures.length === 0
    && saringDenganJawaban(asap('Mesin 6BG1 troubleshooting: White exhaust smoke'), jawabAsap).figures.length === 1,
    'kasus 21 Nov "unit ngasep putih": satu kata judul yang kebetulan ada (start) tidak cukup — gambar Hard Starting & Dark smoke dibuang, White smoke tetap');
  const gearbox = intentDariRag('Section: TRAVEL DEVICE - GEARBOX ASSEMBLY (Part 1)\nModel: ZX200-5G', I('explicit', 'urai', ''));
  t(gearbox?.component === 'TRAVEL DEVICE',
    'kasus 21 Nov "kirim detail gambarnya" sesudah berat travel device: komponen kosong diisi assembly dari judul section, bukan "GEARBOX ASSEMBLY"', gearbox?.component);
  t(intentDariRag('Section: ENGINE INSPECTION - CYLINDER HEAD\nModel: ZX200-5G', I('explicit', 'tes', ''))?.component === 'CYLINDER HEAD',
    'judul section berawalan kategori (ENGINE INSPECTION) tetap memakai bagian komponennya');
  t(intentDariRag('Section: ENGINE TROUBLESHOOTING - WHITE EXHAUST SMOKE\nModel: ZX200-5G', I('helpful', 'troubleshooting', 'engine'))?.component === 'WHITE EXHAUST SMOKE',
    'kasus 21 Nov "unit ngasep putih": komponen umum "engine" diganti subjek judul section (white exhaust smoke)');
  const spekSwing = selectFigures(I('explicit', 'spesifikasi', 'swing motor', 'hidrolik'), recall(['swing', 'swing motor', 'maintenance standard', '#workshop']), 'ZX200-5G');
  t(spekSwing.figures.some(f => f.kategori === 'WORKSHOP MANUAL') || !ROWS.some(r => r.kategori === 'WORKSHOP MANUAL' && (r.keywords || []).includes('maintenance standard') && /swing motor/i.test(r.title)),
    'kasus 21 Nov "spesifikasi swing motor": halaman Maintenance Standard (tag maintenance standard) boleh dipakai', spekSwing.figures.map(f => f.title).join(' | ') || spekSwing.reason);
  t(selectFigures(I('helpful', 'troubleshooting', 'engine', ''), recall(['engine']), 'ZX200-5G').figures.length === 0,
    'gambar tidak-diminta untuk komponen umum saja ("engine") tidak ditebak');
  const diminta = pilih(I('explicit', 'cara_kerja', 'center joint', 'hidrolik'));
  t(saringDenganJawaban(diminta, 'Teks lain.').figures.length === diminta.figures.length, 'gambar yang DIMINTA tidak dibuang oleh saringan jawaban');
  const dariRag = intentDariRag('Section: SWING DEVICE - Swing Motor\nModel: ZX200-5G', I('explicit', 'umum', 'swing'));
  t(dariRag?.component === 'Swing Motor', 'cadangan dari judul section RAG saat gambar tidak ketemu', JSON.stringify(dariRag));
  const ragCampur = 'Section: Main Pump\n\n---\n\nSection: SWING DEVICE - Swing Motor\nModel: ZX200-5G';
  t(intentDariRag(ragCampur, I('explicit', 'umum', 'swing'))?.component === 'Swing Motor', 'cadangan melewati judul RAG dari komponen lain');
  t(intentDariRag('Section: Pilot Pump Device', I('explicit', 'umum', 'main pump')) === null, 'istilah generik yang sama tidak cukup untuk mengganti main pump dengan pilot pump');
  t(intentDariRag(ragCampur, I('explicit', 'umum', '', '', ['4179155'])) === null, 'cadangan judul RAG tidak mengganti pencarian PN');

  t(/GAMBAR MANUAL TERLAMPIR/.test(figurePromptNote(diminta)) && /LEGENDA|Legenda/.test(figurePromptNote(pilih(I('explicit', 'urai', '', '', ['4179155'])))), 'catatan prompt: daftar gambar + legenda');
  t(/TIDAK TERSEDIA/.test(figurePromptNote({ intent: I('explicit', 'umum', 'x'), figures: [], more: [], reason: 'no_match' })), 'diminta tapi tidak ada → model diminta jujur');
  t(figurePromptNote({ intent: I('helpful', 'umum', 'x'), figures: [], more: [], reason: 'no_match' }) === '' && figurePromptNote({ intent: I('explicit', 'umum', 'x'), figures: [], more: [], reason: 'timeout' }) === '', 'tidak diminta / timeout → diam');
  t(/menyebut nama komponen/.test(figurePromptNote(pnSemua)), 'PN ambigu → model meminta nama komponen');
  const note = figurePromptNote({ ...diminta, suggestions: [{ ...diminta.figures[0], title: 'Usulan di tombol', storagePath: 'suggestion' }] });
  t(!note.includes('Usulan di tombol') && note.includes(diminta.figures[0].title), 'prompt menyebut gambar terlampir saja, tanpa mengklaim saran sudah ditampilkan');

  const rpcCalls = [];
  const supabase = {
    rpc: async (fn, args) => {
      rpcCalls.push({ fn, args });
      if (fn === 'match_manual_figures') return { data: recall(args.p_terms, args.p_part_numbers), error: null };
      return { data: [{ id: 10186, similarity: 0.8, content: CHUNK, metadata: { Model: 'ZX200-5G', Kategori: 'Circuit Diagram' } }], error: null };
    },
    from: () => { const q = { select: () => q, or: () => q, contains: () => q, ilike: () => q, eq: () => q, in: () => q, not: () => q, limit: async () => ({ data: [] }), then: r => r({ data: [] }) }; return q; },
  };
  const generateDgn = gambar => async body => {
    const sys = body.systemInstruction?.parts?.[0]?.text ?? '';
    if (/OFFICIAL MANUAL FIGURE/.test(sys)) { if (gambar instanceof Error) throw gambar; return jawabLLM(gambar); }
    return jawabLLM('{"shouldSearch":true,"searchType":"technical","optimizedQuery":"fuse box"}');
  };
  const jalankan = async (teks, gambar, figures = { enabled: true, auto: true }, rpcOverride, history = [], answer = 'Fuse box ada di belakang kursi operator.', unit = 'ZX200-5G') => {
    let sent = '', first = 0;
    const { d } = mockDeps([[{ text: answer, usageMetadata: USAGE, finishReason: 'STOP' }]], {
      supabase: rpcOverride ? { ...supabase, rpc: rpcOverride } : supabase, embed: async () => [0.1],
      rerank: async (_q, docs) => ({ results: docs.map((_, index) => ({ index, score: 0.8 })), source: 'google' }), figures, generate: generateDgn(gambar),
    });
    const orig = d.stream;
    d.stream = async (body, model, onChunk, opts) => { sent = JSON.stringify(body.contents.at(-1)); return orig(body, model, onChunk, opts); };
    const t0 = Date.now();
    await runWithDeps(d, () => generateResponseStream(unit, 'Teknisi', history, teks, () => { first ||= Date.now(); }));
    return { d, sent, ms: Date.now() - t0, first: first - t0 };
  };
  const FUSE = '{"show":"explicit","purpose":"letak","component":"fuse box","system":"listrik","partNumbers":[],"optional":false}';
  const figCalls = () => rpcCalls.filter(c => c.fn === 'match_manual_figures');
  const swingHistory = [{ role: 'user', content: 'berapa berat swing motor' }, { role: 'assistant', content: 'Berat swing motor tercantum pada manual.' }];
  for (const request of ['kirim desain gambarnya', 'mana gambarnya']) {
    const r = await jalankan(request, JSON.stringify(I('explicit', 'foto_unit', '')), undefined, undefined, swingHistory, 'Diagram swing motor.');
    t(r.d.meta.figures?.[0]?.title === 'Swing Motor (Swing Device)' && r.sent.includes('hanya meminta gambar'),
      `${request} mengikuti komponen yang dibahas dan menghasilkan instruksi jawaban pendek`);
    swingHistory.push({ role: 'user', content: request }, { role: 'assistant', content: 'Diagram swing motor.' });
  }
  const ranges = 'Halaman brosur: SPECIFICATIONS — Working Ranges';
  const boomFigures = [ranges, 'Foto sampul ZX48U-5A', 'Control Valve Layout'].map((title, i) => ({
    ...ROWS[0], id: String(i), title, storage_path: 'zx48u-5a/' + i, kind: i === 1 ? 'photo' : 'diagram',
    kategori: i === 2 ? 'TECHNICAL MANUAL' : 'BROCHURE', keywords: ['working range'], lex_rank: 0.1, cos_sim: 0.9,
  }));
  const wrongUnit = { ...boomFigures[0], storage_path: 'zx200-5g/working-range.png', pn_hit: true };
  t(!selectFigures(I('explicit', 'spesifikasi', 'working range'), [wrongUnit], 'ZX48U-5A').figures.length,
    'matching title and PN cannot override a different source unit');
  const boom = await jalankan('detail panjang boomnya dan beratnya berapa', JSON.stringify(I('explicit', 'foto_unit', '')),
    undefined, (fn, args) => fn === 'match_manual_figures' ? { data: boomFigures, error: null } : supabase.rpc(fn, args),
    [], 'Panjang boom 2,68 m (Brosur, Working Ranges). Berat boom belum ditemukan.', 'ZX48U-5A');
  t(boom.d.meta.figures?.[0]?.title === ranges && !boom.d.meta.figureSuggestions?.length
    && /^helpful:spesifikasi:1/.test(boom.d.meta.figureTrigger), 'panjang boom memilih halaman Working Ranges tanpa foto sampul atau control valve');
  const swing48 = await jalankan('Kirim detail ggambarny donk', JSON.stringify(I('none', 'umum', '')), undefined,
    (fn, args) => fn === 'match_manual_figures' ? { data: [{ ...boomFigures[0], title: 'SWING DEVICE — gambar urai (hal. 063)',
      kategori: 'PARTS CATALOG', kind: 'exploded', keywords: ['swing device'] }], error: null } : supabase.rpc(fn, args),
    [{ role: 'user', content: 'Pembongkaran swing' }, { role: 'assistant', content: 'Pelepasan swing device.' }], 'Gambar urai swing device.', 'ZX48U-5A');
  t(swing48.d.meta.figures?.[0]?.title.startsWith('SWING DEVICE') && swing48.sent.includes('hanya meminta gambar'),
    'permintaan gambar salah ketik sesudah pembongkaran langsung mendapat gambar urai swing');
  const unavailable = await jalankan('Gambar sensor suhu air', '', {enabled:false, unavailable:true}, undefined, [], 'Ilustrasi manual belum tersedia.', 'KCM 60ZV');
  t(unavailable.sent.includes('Pengambilan gambar untuk unit ini tidak aktif') && !unavailable.sent.includes('Indeks ilustrasi') && !unavailable.sent.includes('MODE SUARA'), 'missing unit index is distinct from live voice');
  const fotoLanjut = await jalankan('Berikan fotonya', FUSE, undefined, undefined,
    [{ role: 'user', content: 'Di mana fuse box?' }, { role: 'assistant', content: 'Di belakang kursi.' }]);
  t(fotoLanjut.sent.includes('Permintaan foto lanjutan') && fotoLanjut.sent.includes('fuse box'), 'follow-up foto mempertahankan konteks dan membedakan diagram');
  const beforeGreeting = rpcCalls.length;
  const greeting = await jalankan('halo', FUSE);
  t(!greeting.d.meta.stages.some(s => s.stage === 'figure_intent' || s.op === 'warm') && rpcCalls.length === beforeGreeting,
    'sapaan deterministik melewati analisis gambar dan pemanasan database');
  const auto = await jalankan('Fungsi make up valve di swing', FUSE, undefined, undefined, [], 'Make-up valve bekerja saat swing berhenti.');
  t(!auto.d.meta.stages.some(s => s.stage === 'figure_intent' || s.stage === 'intent') && auto.d.meta.figures?.some(f => /Make-Up Valve \(Swing Device\)/.test(f.title)),
    'pertanyaan fungsi eksplisit melewati dua klasifikasi dan memilih gambar rakitan swing');
  for (const request of ['cara kerja swing make up valve', 'cara krja make-up valve di swing']) {
    const r = await jalankan(request, FUSE, undefined, undefined, [], 'Make-up valve pada swing motor.');
    t(r.d.meta.figures?.[0]?.title === 'Make-Up Valve (Swing Device)', `susunan kata dan singkatan teknisi: ${request}`);
  }
  const make = await jalankan('koq ngga kirim gambarny', FUSE, undefined, undefined,
    [{ role: 'user', content: 'cek cara kerja make valve di swing motor' }, { role: 'assistant', content: 'Katup mencegah kavitasi.' }], 'Diagram katup swing.');
  t(make.d.meta.figures?.[0]?.title === 'Make-Up Valve (Swing Device)' && !make.d.meta.figureSuggestions?.length,
    'susulan dengan ejaan koq/ngga mengikuti make-up valve pada swing');
  const beforeFuse = figCalls().length;
  const a = await jalankan('tolong tampilkan gambar fuse box', FUSE);
  t(figCalls().length - beforeFuse >= 1 && figCalls().length - beforeFuse <= 3 && figCalls().slice(beforeFuse).every(c => c.args.p_model === 'ZX200-5G' && c.args.p_query_embedding === null) && figCalls().some(c => c.args.p_terms.includes('fuse')), 'orkestrator: intent → RPC gambar (dengan/tanpa tag/frasa, paralel, tanpa embedding), terfilter model', String(figCalls().length));
  t(/Rear Tray|FUSE BOX/.test(a.d.meta.figures?.[0]?.title ?? '') && /^explicit:letak:/.test(a.d.meta.figureTrigger ?? ''), 'meta.figures terisi untuk SSE', a.d.meta.figureTrigger);
  t(/GAMBAR MANUAL TERLAMPIR/.test(a.sent), 'gambar yang diminta dikabarkan ke model');
  const b = await jalankan('tolong tampilkan gambar fuse box', new Error('down'));
  t(/FUSE BOX/.test(b.d.meta.figures?.[0]?.title ?? ''), 'intent LLM gagal → cadangan regex tetap menemukan gambar');
  const c = await jalankan('fuse box fungsinya apa', '{"show":"helpful","purpose":"cara_kerja","component":"fuse box","system":"listrik","partNumbers":[],"optional":false}');
  t(!/GAMBAR MANUAL TERLAMPIR/.test(c.sent) && /FUSE BOX/.test(c.d.meta.figures?.[0]?.title ?? ''), 'gambar tidak-diminta: tidak dikabarkan ke model, tetap tampil karena nyambung dengan jawaban', c.d.meta.figureTrigger);
  const salahRakitan = await jalankan('tampilkan gambar make up valve di swing', JSON.stringify(I('explicit', 'cara_kerja', 'travel make up valve', 'hidrolik')));
  t(salahRakitan.d.meta.figures?.[0]?.title === 'Make-Up Valve (Swing Device)' && !salahRakitan.d.meta.figureSuggestions?.length,
    'orkestrator memakai rakitan dari pertanyaan teknisi saat intent gambar menyebut rakitan yang keliru');
  const sebelum = figCalls().length;
  const e = await jalankan('berapa harga seal kit', '{"show":"none","purpose":"umum","component":"","system":"","partNumbers":[],"optional":false}');
  t(figCalls().length === sebelum && !e.d.meta.figures, 'intent "none" (harga) → RPC gambar tidak dipanggil');
  const f = await jalankan('tolong tampilkan gambar fuse box', FUSE, { enabled: false });
  t(figCalls().length === sebelum && !f.d.meta.figures, 'figures mati (Live Voice / flag off) → tanpa lookup');
  const g = await jalankan('tolong tampilkan gambar fuse box', FUSE, { enabled: true }, (fn, args) => fn === 'match_manual_figures' ? new Promise(() => {}) : supabase.rpc(fn, args));
  t(!g.d.meta.figures && g.ms - f.ms <= FIGURE_TIMEOUT_MS + 900, `RPC menggantung → timeout ${FIGURE_TIMEOUT_MS}ms, jawaban tetap jalan (+${g.ms - f.ms}ms)`);
  t(g.first > 0 && g.first - f.first <= FIGURE_GRACE_MS + 500, `teks pertama tidak tertahan lookup lambat (${g.first}ms vs ${f.first}ms)`);
  t(/JANGAN membahas status gambar/.test(g.sent) && !/akan ditempel/.test(g.sent), 'gambar diminta tapi belum siap → model dilarang menjanjikan "gambar menyusul" maupun bilang "tidak tersedia"');
  const telat = await jalankan('tolong tampilkan gambar fuse box', FUSE.replace('fuse box', 'fuse'), { enabled: true, auto: true }, async (fn, args) => {
    if (fn !== 'match_manual_figures') {
      const r = await supabase.rpc(fn, args);
      return { ...r, data: r.data.map(row => ({ ...row, content: row.content.replace('Fuse Box Layout, Rating & Circuit Protected', 'Fuse Box') })) };
    }
    if (args.p_terms.includes('fuse box')) {
      return { data: recall(['fuse box']), error: null };
    }
    await new Promise(resolve => setTimeout(resolve, FIGURE_GRACE_MS + 50));
    return { data: [], error: null };
  });
  t(telat.d.meta.figures?.some(f => /fuse box/i.test(f.title)) && /:late$/.test(telat.d.meta.figureTrigger ?? ''), 'hasil kosong yang datang setelah grace tetap mencoba judul RAG');

  const generic = JSON.stringify(I('explicit', 'umum', 'Daftar Part Khusus'));
  const range = await jalankan('Koq gambarny itu', generic, undefined, undefined, [
    { role: 'user', content: 'Berapa jangkauan armny' },
    { role: 'assistant', content: 'Cek tabel jangkauan kerja.' },
  ]);
  t(/working ranges?/i.test(range.d.meta.figures?.[0]?.title ?? '') && /^explicit:spesifikasi:/.test(range.d.meta.figureTrigger ?? ''), 'follow-up jangkauan arm dengan label generik → Working Ranges', range.d.meta.figureTrigger);
  const pump = await jalankan('Kirim detail gambarnya', JSON.stringify(I('explicit', 'urai', 'Daftar Part Khusus')), undefined, undefined, [
    { role: 'user', content: 'Kirim part number main pump' },
    { role: 'assistant', content: 'Cek daftar part khusus.' },
  ]);
  t(/pump/i.test(pump.d.meta.figures?.[0]?.title ?? ''), 'follow-up gambar daftar part generik → main pump dari pertanyaan teknisi', pump.d.meta.figureTrigger);

  return done();
};
