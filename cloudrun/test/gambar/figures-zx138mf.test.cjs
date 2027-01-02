const { selectFigures, intentDariRag, rpcTerms, figurePromptNote, resolveQuestion, saringDenganJawaban, generateResponseStream, runWithDeps, mockDeps, USAGE, suite } = require('../helpers.cjs');

const M = 'ZX138MF-5G';
const fig = (title, kategori, extra = {}) => ({ id: title, kind: 'component', title, fig_code: null, doc_name: 'D', kategori, page_num: 1,
  storage_path: `zx138mf-5g/x/${title.replace(/[^a-z0-9]+/gi, '-')}.webp`, part_numbers: [], keywords: [], caption: '', legend: null,
  width: 1, height: 1, focus: null, pn_hit: false, lex_rank: 0.4, trgm_sim: 0.7, cos_sim: null, ...extra });
const I = (purpose, component, show = 'explicit') => ({ show, purpose, component, system: '', partNumbers: [], optional: false, fullSheet: false });
const judul = r => r.figures.map(f => f.title);

module.exports = async function () {
  const { t, done } = suite('Gambar manual ZX138MF-5G: varian unit, P-Q, bongkar, konektor, judul Group');

  const pq = selectFigures(I('spesifikasi', 'main pump P-Q diagram'), [
    fig('Main Pump P-Q Diagram (ZX110MF-5G) (Standard) · T178-04-05-001', 'TROUBLESHOOTING', { keywords: ['main pump'] }),
    fig('Main Pump P-Q Diagram (ZX130-5G, ZX138MF-5G) (Standard) · T178-04-05-001', 'TROUBLESHOOTING', { keywords: ['main pump'] }),
  ], M);
  t(judul(pq).length === 1 && /ZX138MF/.test(judul(pq)[0]), 'P-Q diagram: varian ZX138MF terpilih, ZX110MF dibuang', judul(pq));

  const travel = selectFigures(I('letak', 'travel device'), [
    fig('Travel Device (ZX130-5G) (Component Layout)', 'OPERATIONAL PRINCIPLE', { keywords: ['letak komponen'] }),
    fig('Travel Device (ZX110MF-5G, ZX138MF-5G) (Component Layout)', 'OPERATIONAL PRINCIPLE', { keywords: ['letak komponen'] }),
  ], M);
  t(judul(travel).length === 1 && !/ZX130/.test(judul(travel)[0]), 'travel device: gambar khusus ZX130-5G tidak tampil', judul(travel));

  const bongkar = selectFigures(I('bongkar', 'swing motor'), [
    fig('Swing Motor (Swing Device)', 'OPERATIONAL PRINCIPLE'),
    fig('Swing Motor Drainage — Preconditions for Measurement (Component Test)', 'TROUBLESHOOTING'),
    fig('SWING DEVICE — gambar urai (hal. 084)', 'PARTS CATALOG', { kind: 'exploded', legend: '1 MOTOR;SWING; 2 GEAR;RING' }),
  ], M);
  t(!judul(bongkar).some(x => /Drainage/.test(x)), 'bongkar: gambar tes Troubleshooting tidak dipakai', judul(bongkar));
  t(/SWING DEVICE/.test(judul(bongkar)[0] ?? ''), 'bongkar tanpa Workshop: gambar urai katalog didahulukan', judul(bongkar));

  const disassembly = fig('Disassembly of Swing Motor (Swing Device)', 'WORKSHOP MANUAL', { page_num: 321 });
  const assembly = fig('Assembly of Swing Motor (Swing Device)', 'WORKSHOP MANUAL', { page_num: 324 });
  t(judul(selectFigures(I('bongkar', 'swing motor'), [assembly, disassembly], M)).join() === disassembly.title, 'bongkar mengambil Workshop hal. 321 dan melewati assembly');
  t(judul(selectFigures(I('rakit', 'swing motor'), [disassembly, assembly], M)).join() === assembly.title, 'rakit mengambil Workshop hal. 324 dan melewati disassembly');
  const flywheel = fig('Mesin 4BG1: Engine Assembly II — FLYWHEEL', 'ENGINE MANUAL', { page_num: 84 });
  t(judul(selectFigures({ ...I('rakit', 'flywheel'), source: 'ENGINE MANUAL' }, [assembly, flywheel], M)).join() === flywheel.title, 'gambar Engine Manual 4BG1 ditemukan dalam cakupan sumber');
  const konektor = selectFigures(I('konektor', 'ECM'), [
    fig('ECF Fault Code 16605 (Troubleshooting A)', 'TROUBLESHOOTING', { keywords: ['controller', 'kontroler'] }),
    fig('ECF Fault Code 16603 (Troubleshooting A) · TDC1-05-05-024', 'TROUBLESHOOTING', { keywords: ['controller'] }),
  ], M);
  t(!judul(konektor).length, 'konektor ECM: gambar fault code bukan gambar konektor', judul(konektor));

  const pilot = selectFigures(I('cara_kerja', 'pilot valve'), [
    fig('Operation (Auxiliary Pilot Valve) (Pilot Valve) · TDC1-03-04-005', 'OPERATIONAL PRINCIPLE'),
    fig('Shockless Function (Only for Travel Pilot Valve) (Pilot Valve)', 'OPERATIONAL PRINCIPLE'),
    fig('Outline (Pilot Valve) · TDC1-03-04-001', 'OPERATIONAL PRINCIPLE'),
  ], M);
  t(/^Outline \(Pilot Valve\)/.test(judul(pilot)[0] ?? ''), 'pilot valve: Outline didahulukan dari varian auxiliary', judul(pilot));
  const aux = selectFigures(I('cara_kerja', 'auxiliary pilot valve'), [
    fig('Operation (Auxiliary Pilot Valve) (Pilot Valve) · TDC1-03-04-005', 'OPERATIONAL PRINCIPLE'),
    fig('Outline (Pilot Valve) · TDC1-03-04-001', 'OPERATIONAL PRINCIPLE'),
  ], M);
  t(/Auxiliary/.test(judul(aux)[0] ?? ''), 'auxiliary pilot valve yang diminta tetap teratas', judul(aux));

  const rag = 'Section: SECTION 3 COMPONENT OPERATION - Group 3 Control Valve → Group 4 Pilot Valve\nModel: ZX138MF-5G\n\nisi';
  const dariRag = intentDariRag(rag, I('cara_kerja', '', 'explicit'));
  t(dariRag?.component === 'Control Valve', 'judul section "Group 3 Control Valve" → komponen Control Valve', dariRag?.component);
  const ws = 'Section: SECTION 3 UPPERSTRUCTURE - Group 8 Pump Device\nModel: ZX138MF-5G\n\nisi';
  t(intentDariRag(ws, I('bongkar', 'pump'))?.component === 'Pump Device', 'judul Workshop "Group 8 Pump Device" → Pump Device', intentDariRag(ws, I('bongkar', 'pump'))?.component);

  t(rpcTerms(I('spesifikasi', 'main pump P-Q diagram')).includes('p-q diagram'), 'kueri gambar membawa istilah p-q diagram');

  const op = 'OPERATIONAL PRINCIPLE';
  const intent = text => {
    const { manualTopic: topic, assembly } = resolveQuestion(text, [], M);
    return { ...I('cara_kerja', topic?.component ?? ''), source: topic?.kategori, assembly, matchHeading: topic?.matchFigureHeading, detail: topic?.figureDetail };
  };
  const valve = intent('Gambar make-up valve di swing');
  const drawing = fig('Valve Unit (Swing Device) · TDAD-03-02-005', op, { legend: '1- Port M; 2- Make-Up Valve; 4- Control Valve' });
  const choices = [
    fig('Valve Unit (Swing Device) · TDAD-03-02-004', op, { legend: '1- Poppet; 2- Spring', keywords: ['make-up valve'] }),
    fig('Make-Up Valve (Travel Device)', op),
    fig('Make-Up Valve (Swing Device)', op, { storage_path: 'zx200-5g/x/other.webp' }),
    drawing,
  ];
  const swing = selectFigures(valve, choices, M);
  t(judul(swing).join() === drawing.title && !swing.suggestions, 'judul serupa, rakitan dan model berbeda, pilih legenda persis');
  t(figurePromptNote(swing).includes('2- Make-Up Valve'), 'legenda pendek ikut dikirim untuk gambar eksplisit');
  const helpful = { ...swing, intent: { ...valve, show: 'helpful' } };
  t(saringDenganJawaban(helpful, 'Make-up valve di swing device.').figures.length === 1, 'legenda cocok dengan jawaban walau judul Valve Unit generik');
  t(!saringDenganJawaban(helpful, 'Make-up valve pada travel device.').figures.length, 'legenda sama pada rakitan lain ditolak');
  const pump = intent('Pengontrolan flow rate pompa 2');
  const wrong = fig('Pump 1 Flow Rate Control Valve (Signal Control Valve)', op, { keywords: ['pump 2'], cos_sim: 0.99 });
  const right = fig('Pump 1 Flow Rate Control Valve, Pump 2 Flow Rate Control Valve (Signal Control Valve)', op);
  t(rpcTerms(pump).includes('pump 2 flow rate control valve') && judul(selectFigures(pump, [wrong, right], M)).join() === right.title, 'pertahankan nomor pompa dari kueri hingga hasil');
  t(!selectFigures({ ...pump, matchHeading: false }, [wrong], M).figures.length, 'kemiripan dan tag tidak boleh menggantikan nomor pompa');
  const limit = intent('Fungsi pump 2 flow rate limit control');
  const layout = fig('Pump Control (Control System) · TDCR-02-02-012', op, { caption: 'Legenda: 1- Sensor', legend: '21- Maximum Pump 2 Flow Rate Limit Control Solenoid Valve' });
  t(rpcTerms(limit).every(v => v.length <= 40) && selectFigures(limit, [right, { ...layout, title: 'Pump Control (Control System) · TDCR-02-013' }, layout], M).figures[0]?.title === layout.title, 'pembatas opsional berbeda dari control valve, istilah RPC muat 40 karakter');
  t(!resolveQuestion('Penyebab solenoid flow pompa 2 error', [], M).manualTopic, 'keluhan tetap lewat diagnosis');
  t(!resolveQuestion('PN make up valve swing', [], M).manualTopic, 'permintaan nomor part tetap lewat katalog');

  const manual = (id, section, body) => ({ id, metadata: { Model: M, Kategori: op }, content: 'Section: ' + section + '\nModel: ' + M + '\nKategori: ' + op + '\n\n' + body });
  const docs = [
    manual(1, 'SECTION 3 COMPONENT OPERATION - Group 2 Swing Device', '### Valve Unit\n#### Make-Up Valve\nVALVE_EVIDENCE\n### Relief Valve\nOTHER_SECTION'),
    manual(2, 'SECTION 3 COMPONENT OPERATION - Group 6 Signal Control Valve', '### Pump 1 Flow Rate Control Valve, Pump 2 Flow Rate Control Valve\nFLOW_EVIDENCE'),
    manual(3, 'SECTION 2 SYSTEM - Group 2 Control System', '### Pump 2 Flow Rate Limit Control (Only Machine with Optional Parts Equipped)\nLIMIT_EVIDENCE'),
  ];
  const run = async (question, history, answer) => {
    const db = {
      from() {
        let pat = '';
        return { select() { return this; }, contains() { return this; }, ilike(_, pattern) { pat = pattern; return this; },
          limit: async () => ({ data: docs.filter(doc => pat && pat.split('%').every(s => doc.content.includes(s))) }) };
      },
      rpc: async name => ({ data: name === 'match_manual_figures' ? [...choices, right, wrong, layout] : [] }),
    };
    const { d } = mockDeps([[{ text: answer, usageMetadata: USAGE, finishReason: 'STOP' }]], { supabase: db, figures: { enabled: true, auto: true } });
    let sent = '';
    const stream = d.stream;
    d.stream = async (body, ...args) => { sent = JSON.stringify(body.contents.at(-1)); return stream(body, ...args); };
    await runWithDeps(d, () => generateResponseStream(M, 'Teknisi', history, question, () => {}));
    return { sent, image: d.meta.figures?.[0]?.title };
  };
  const answer = await run('Cara kerja make up valve swing', [], 'Make-up valve pada swing device.');
  t(answer.image === drawing.title && answer.sent.includes('VALVE_EVIDENCE') && !answer.sent.includes('OTHER_SECTION'), 'RAG dan gambar otomatis satu subbagian');
  const follow = await run('Kirim gambarnya', [{ role: 'user', content: 'Cara kerja make up valve swing' }], 'Make-up valve pada swing device.');
  t(follow.image === drawing.title && follow.sent.includes('2- Make-Up Valve'), 'gambar susulan memakai rakitan dan legenda pertanyaan awal');
  const flow = await run('Pengontrolan flow rate pompa 2', [], 'Pump 2 Flow Rate Control Valve.');
  t(flow.image === right.title && flow.sent.includes('FLOW_EVIDENCE') && flow.sent.includes('LIMIT_EVIDENCE') && flow.sent.includes('opsional'), 'pertanyaan umum mendapat dua fungsi yang dibedakan');
  return done();
};
