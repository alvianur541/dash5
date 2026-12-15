const { selectFigures, intentDariRag, rpcTerms, suite } = require('./helpers.cjs');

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

  return done();
};
