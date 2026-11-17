const fs = require('fs');
const path = require('path');
const { FIGURE_TIMEOUT_MS, FIGURE_GRACE_MS, rpcTerms, planFigureQuery, selectFigures, figureSearchTerms, figureTerms, figurePartNumbers, figurePromptNote, generateResponseStream, runWithDeps, mockDeps, suite, USAGE } = require('./helpers.cjs');

const ROWS = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'manual-figures-zx200.json'), 'utf8'));
const n = s => ` ${s.toLowerCase().replace(/[^0-9a-z]+/g, ' ').trim()} `;

function recall(q, rows = ROWS, limit = 12) {
  const pns = q.partNumbers.map(p => p.replace(/[^0-9A-Z]/gi, '').toUpperCase());
  const terms = q.hints ? rpcTerms(q, figureSearchTerms(q)) : q.terms;
  const real = terms.filter(t => !t.startsWith('#'));
  const prio = r => ((terms.includes('gambar urai') && r.kind === 'exploded') || (terms.includes('#workshop') && r.kategori === 'WORKSHOP MANUAL')
    || (terms.includes('#troubleshooting') && r.kategori === 'TROUBLESHOOTING') || (terms.includes('#foto') && r.kind === 'photo')
    || (terms.includes('#operator') && r.kategori === 'OPERATOR MANUAL') || (r.kategori === 'BROCHURE' && terms.some(x => x.startsWith('#') || x === 'gambar urai'))) ? 0 : r.kategori === 'WORKSHOP MANUAL' ? 2 : 1;
  return rows.map(r => {
    const hay = n(`${r.title} ${r.keywords.join(' ')}`);
    const hits = real.filter(t => hay.includes(n(t))).length;
    const pn_hit = pns.length > 0 && r.part_numbers.some(p => pns.includes(p));
    return { ...r, caption: '', pn_hit, lex_rank: hits * 0.1, trgm_sim: hits ? 0.7 : 0, cos_sim: null, _p: prio(r) };
  }).filter(r => r.pn_hit || r.lex_rank > 0).sort((a, b) => (b.pn_hit - a.pn_hit) || (a._p - b._p) || (b.lex_rank - a.lex_rank)).slice(0, limit);
}
const pick = (text, history = [], auto = false) => {
  const q = planFigureQuery(text, history, auto);
  return { q, r: q ? selectFigures(q, recall(q)) : null };
};
const titles = r => (r ? r.figures.map(f => f.title) : []);
const CHUNK = 'Section: ELECTRICAL CIRCUIT - Fuse Box Layout, Rating & Circuit Protected\nModel: ZX200-5G\nKategori: Circuit Diagram\nDocument: Circuit Diagram (TTDCD-EN-01)\n\nFuse box 20 slot. Fuse 1 5A GLOW PLUG RELAY, fuse 2 10A WIPER, fuse 3 20A HEATER, fuse 19 20A HORN.';

module.exports = async function () {
  const { t, done } = suite('Gambar manual (manual_figures)');

  t(planFigureQuery('kenapa engine tidak mau start', []) === null, 'pertanyaan biasa → tidak lookup gambar');
  t(planFigureQuery('halo pak', []) === null, 'sapaan → tidak lookup');
  t(planFigureQuery('berapa harga 4255762', []) === null, 'PN tanpa kata visual + AUTO_ON_PN mati → tidak lookup');
  t(planFigureQuery('berapa harga 4255762', [], true)?.trigger === 'pn_auto', 'PN + AUTO_ON_PN → pn_auto');
  const q1 = planFigureQuery('tolong tampilkan gambar fuse box ZX200-5G', []);
  t(q1?.trigger === 'explicit' && q1.asked && q1.terms.includes('fuse box') && !q1.terms.some(x => /zx200|5g|gambar/.test(x)),
    'explicit: istilah bersih dari kata intent & model', JSON.stringify(q1?.terms));
  const q2 = planFigureQuery('dimana letak relay starter', []);
  t(q2?.trigger === 'explicit' && q2.asked === false, '"letak" memicu lookup tapi bukan permintaan gambar eksplisit');
  const hist = [{ id: '1', role: 'user', content: 'cara cek fuse box zx200 gimana', timestamp: 0 }, { id: '2', role: 'assistant', content: 'Begini…', timestamp: 0 }];
  const q3 = planFigureQuery('ada gambarnya?', hist);
  t(q3?.trigger === 'followup' && q3.terms.includes('fuse box'), 'follow-up "ada gambarnya?" → istilah dari pertanyaan sebelumnya', JSON.stringify(q3?.terms));
  t(planFigureQuery('ada gambarnya?', []) === null, 'follow-up tanpa riwayat → tidak lookup');
  t(JSON.stringify(figurePartNumbers('gambar part #4255762 dan 7123-7840')) === '["4255762","71237840"]', 'PN dinormalisasi (# dan tanda hubung dibuang)');
  t(!figureTerms('skematik hidrolik ZX200-5G standard').length, 'kata domain/varian tidak jadi istilah komponen');

  const golden = [
    ['tampilkan gambar fuse box', /^FUSE BOX/],
    ['gambar kotak sekring', /FUSE BOX/],
    ['skematik kunci kontak', /^KEY SW/],
    ['gambar relay baterai', /BATTERY RELAY/],
    ['wiring diagram alternator', /^ALTERNATOR/],
    ['gambar konektor monitor controller A', /^Konektor MONITOR CONTROLLER A$/],
    ['pinout konektor fuel feed', /^Konektor FUEL FEED M$/],
    ['gambar pompa hidrolik', /^Pompa Utama.*Standard$/],
    ['skema hidrolik silinder boom', /^Silinder Boom — Hidrolik Standard$/],
    ['gambar motor swing', /^Motor Swing — Hidrolik Standard$/],
    ['gambar silinder boom optional breaker', /^Silinder Boom — Hidrolik Optional$/],
    ['gambar sensor tekanan pompa', /HIGH PRESS S/],
    ['skematik wiper', /WIPER/],
    ['diagram hidrolik lengkap', /Hydraulic Circuit Diagram \(Standard\) \(lembar penuh\)/],
    ['gambar cab harness lengkap', /Cab Harness \(lembar penuh\)/],
  ];
  for (const [text, re] of golden) {
    const { r } = pick(text);
    t(!!r && r.figures.length >= 1 && re.test(r.figures[0].title), `"${text}" → ${re}`, titles(r).join(' | ') || r?.reason);
  }
  const both = pick('gambar silinder boom').r;
  t(both.figures.length === 1, 'Standard & Optional untuk komponen sama → satu gambar saja', titles(both).join(' | '));
  const mc = pick('gambar konektor monitor controller').r;
  t(mc.figures.length === 2 && mc.more.length >= 2, 'lebih dari 2 kandidat setara → 2 tampil, sisanya di "more"', `${titles(mc).join(' | ')} / more=${mc.more.length}`);
  t(mc.figures.every(f => f.kind === 'connector'), 'kata "konektor" → pilih gambar connector chart');
  const mcA = pick('gambar konektor monitor controller A').r;
  t(mcA.figures.length >= 1 && mcA.figures[0].title === 'Konektor MONITOR CONTROLLER A' && !mcA.figures.slice(1).some(f => /CONTROLLER [B-H]$/.test(f.title)), 'huruf varian ("controller A") → hanya konektor A');

  const OP = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'manual-figures-zx200-op.json'), 'utf8'));
  const BOTH = [...ROWS, ...OP];
  const pick2 = text => { const q = planFigureQuery(text, []); return q ? selectFigures(q, recall(q, BOTH)) : null; };
  const kat = r => (r ? r.figures.map(f => f.kategori[0]).join('') : '');
  let r2 = pick2('cara kerja regulator pompa');
  t(r2 && /^Regulator \(Pump Device\)/.test(r2.figures[0]?.title) && r2.figures[0].kategori === 'OPERATIONAL PRINCIPLE', '"cara kerja regulator pompa" → gambar prinsip kerja regulator dulu', titles(r2).join(' | '));
  r2 = pick2('gambar regulator pompa');
  t(r2 && r2.figures.length === 2 && new Set(r2.figures.map(f => f.kategori)).size === 2, 'slot kedua dari sumber lain (skema + prinsip kerja)', kat(r2));
  r2 = pick2('dimana letak battery');
  t(r2 && /Component Layout/.test(r2.figures[0]?.title), '"letak" → gambar component layout (letak fisik), bukan skema dulu', titles(r2).join(' | '));
  r2 = pick2('letak hydraulic oil tank');
  t(r2 && /Main Component/.test(r2.figures[0]?.title), 'nama komponen di legenda layout bisa dicari letaknya', titles(r2).join(' | '));
  r2 = pick2('gambar filter solar');
  t(r2 && r2.figures.length === 0, 'layout: kata dari komponen berbeda ("filter" + "solar") tidak digabung', titles(r2).join(' | '));
  r2 = pick2('gambar fuse box');
  t(r2 && !r2.figures.some(f => /Component Layout/.test(f.title)), 'gambar layout tidak muncul tanpa pertanyaan letak', titles(r2).join(' | '));
  r2 = pick2('cara kerja swing motor');
  t(r2 && /^Swing Motor/.test(r2.figures[0]?.title), '"cara kerja swing motor" → Swing Motor (Swing Device)', titles(r2).join(' | '));
  const withLegend = pick2('cara kerja center joint').figures[0];
  t(withLegend && typeof withLegend.legend === 'string' && withLegend.legend.length > 5, 'legenda callout ikut di ref gambar');
  t(planFigureQuery('cara kerja regulator', [])?.asked === false, '"cara kerja" memicu lookup tanpa klaim "gambar tidak tersedia"');

  const PC = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'manual-figures-zx200-pc.json'), 'utf8'));
  const ALL = [...BOTH, ...PC];
  const pick3 = text => { const q = planFigureQuery(text, []); return q ? selectFigures(q, recall(q, ALL, 24)) : null; };
  const desc = r => (r ? `${titles(r).join(' | ')} ${r.reason ?? ''} items=${JSON.stringify(r.items ?? [])}` : 'null');
  let r3 = pick3('gambar part 4179155');
  t(r3 && r3.figures.map(f => f.figCode).join() === '007,009' && r3.figures.every(f => /^REGULATOR;PUMP/.test(f.title)), 'PN di dua regulator (hal. 007 & 009) → dua gambar urai assy-nya', desc(r3));
  t(r3 && r3.items?.some(i => i.startsWith('04-02 SLEEVE (4179155)')), 'baris legenda PN (nomor item di gambar) ikut ke hasil', desc(r3));
  t(/Baris Parts Catalog yang cocok.*04-02 SLEEVE \(4179155\)/.test(figurePromptNote(r3, true)), 'prompt: nomor item + PN dari katalog untuk LLM');
  t(r3 && r3.figures[0].legend.length > 900, 'legenda gambar urai tidak dipotong 900', `${r3?.figures[0]?.legend?.length}`);
  r3 = pick3('gambar part 0998901');
  t(r3 && r3.figures.map(f => f.figCode).sort().join() === '063A,063B', 'PN di gambar 1/2 & 2/2 assy yang sama → dua halaman, bukan ambigu', desc(r3));
  t(JSON.stringify(figurePartNumbers('gambar part 957366')) === '["957366"]' && figurePartNumbers('gambar jam 123456 pompa').length === 0, 'PN 6 digit hanya dikenali bila ada kata part/PN');
  r3 = pick3('gambar part 957366');
  t(r3 && r3.figures.length === 0 && r3.reason === 'pn_ambiguous' && r3.pnAmbiguousCount === 8, 'PN umum (dipakai 8 assy) → minta nama assy, tidak menebak', desc(r3));
  r3 = pick3('gambar urai seal kit silinder boom');
  t(r3 && r3.figures.length >= 1 && r3.figures.every(f => f.kind === 'exploded' && /CYL\.;BOOM/.test(f.title)), '"gambar urai seal kit silinder boom" → gambar urai CYL.;BOOM', desc(r3));
  t(r3 && r3.items?.some(i => /KIT;SEAL/.test(i)), 'baris KIT;SEAL ikut ke hasil', desc(r3));
  r3 = pick3('gambar urai motor swing');
  t(r3 && /^MOTOR;OIL \(SWING\)/.test(r3.figures[0]?.title), '"gambar urai motor swing" → MOTOR;OIL (SWING)', desc(r3));
  r3 = pick3('gambar sleeve regulator pompa');
  t(r3 && /^REGULATOR;PUMP/.test(r3.figures[0]?.title) && r3.items?.some(i => /SLEEVE/.test(i)), 'nama part dari legenda ("sleeve") → gambar urai + baris item', desc(r3));
  r3 = pick3('cara kerja regulator pompa');
  t(r3 && r3.figures[0]?.kategori === 'OPERATIONAL PRINCIPLE' && !r3.figures.some(f => f.kind === 'exploded'), 'cara kerja → prinsip kerja, gambar urai tidak menyerobot', desc(r3));
  r3 = pick3('gambar regulator pompa');
  t(r3 && r3.figures.length === 2 && !r3.figures.some(f => f.kind === 'exploded') && r3.more.some(m => /gambar urai/.test(m)), 'tanpa konteks sparepart: skema + prinsip tampil, gambar urai ditawarkan (more)', desc(r3));
  for (const [text, re] of [['dimana letak battery', /Component Layout/], ['gambar fuse box', /FUSE BOX/], ['cara kerja swing motor', /^Swing Motor/], ['gambar konektor monitor controller A', /^Konektor MONITOR CONTROLLER A$/]]) {
    r3 = pick3(text);
    t(r3 && re.test(r3.figures[0]?.title ?? ''), `regresi dengan parts catalog: "${text}" → ${re}`, desc(r3));
  }

  // --- lima sumber: + Troubleshooting (TTDCD-EN-00) & Workshop Manual (WDCD-EN-00) ---
  const FIVE = [...ALL, ...['ts', 'wm'].flatMap(k => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', `manual-figures-zx200-${k}.json`), 'utf8')))];
  const pick5 = text => { const q = planFigureQuery(text, []); return q ? selectFigures(q, recall(q, FIVE, 24)) : null; };
  const WS = 'WORKSHOP MANUAL', TS = 'TROUBLESHOOTING';
  let r5 = pick5('cara bongkar pompa hidrolik');
  t(planFigureQuery('cara bongkar pompa hidrolik', []) !== null, '"cara bongkar …" memicu lookup gambar tanpa kata "gambar"');
  t(JSON.stringify(rpcTerms(planFigureQuery('cara bongkar pompa hidrolik', []))) === '["pompa","#workshop","bongkar"]', 'rpcTerms: penanda #workshop + kata jenis prosedur');
  t(r5 && r5.figures.length >= 1 && r5.figures.every(f => f.kategori === WS && /^Disassembly of Pump Device/.test(f.title)), 'cara bongkar pompa hidrolik → Disassembly of Pump Device', desc(r5));
  r5 = pick5('cara lepas pompa hidrolik');
  t(r5 && /^Removal and Installation of Pump Device/.test(r5.figures[0]?.title ?? ''), 'cara lepas pompa hidrolik → Removal and Installation of Pump Device', desc(r5));
  r5 = pick5('cara pasang kembali control valve');
  t(r5 && /^Assembly of Control Valve/.test(r5.figures[0]?.title ?? ''), 'cara pasang kembali control valve → Assembly of Control Valve', desc(r5));
  r5 = pick5('gambar langkah bongkar silinder boom');
  t(r5 && /^Disassembly of Boom, Arm, Bucket Cylinder/.test(r5.figures[0]?.title ?? ''), 'bongkar silinder boom → Disassembly of Boom, Arm, Bucket Cylinder (alias silinder)', desc(r5));
  r5 = pick5('gambar bongkar swing motor');
  t(r5 && /^Disassembly of Swing Motor/.test(r5.figures[0]?.title ?? ''), 'bongkar swing motor → Disassembly of Swing Motor', desc(r5));
  r5 = pick5('gambar kode error 11200');
  t(r5 && r5.figures[0]?.kategori === TS && /11200/.test(r5.figures[0].title), 'kode error 11200 → Troubleshooting A (MC Fault Codes 11200, 11202)', desc(r5));
  r5 = pick5('cara ukur main relief');
  t(r5 && r5.figures[0]?.kategori === TS && /Main Relief/.test(r5.figures[0].title), 'cara ukur main relief → tes komponen Main Relief Set Pressure', desc(r5));
  r5 = pick5('gambar cara ukur tekanan pilot');
  t(r5 && /Pilot Pressure/.test(r5.figures[0]?.title ?? ''), 'ukur tekanan pilot → Primary Pilot Pressure', desc(r5));
  r5 = pick5('gambar regulator pompa');
  t(r5 && r5.figures.length && !r5.figures.some(f => f.kategori === WS), 'tanpa kata prosedur: langkah workshop tidak menyerobot skema/prinsip kerja', desc(r5));
  for (const [text, re] of [['dimana letak battery', /Component Layout/], ['gambar fuse box', /FUSE BOX/], ['cara kerja swing motor', /^Swing Motor/], ['gambar part 4179155', /^REGULATOR;PUMP/], ['gambar konektor monitor controller A', /^Konektor MONITOR CONTROLLER A$/]]) {
    r5 = pick5(text);
    t(r5 && re.test(r5.figures[0]?.title ?? ''), `regresi lima sumber: "${text}" → ${re}`, desc(r5));
  }

  // --- tujuh sumber: + Operator's Manual (ENMDCD-1-1) & brosur (foto asli, kind photo) ---
  const SEVEN = [...FIVE, ...['om', 'br'].flatMap(k => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', `manual-figures-zx200-${k}.json`), 'utf8')))];
  const pick7 = text => { const q = planFigureQuery(text, []); return q ? selectFigures(q, recall(q, SEVEN, 24)) : null; };
  let r7 = pick7('foto unit ZX200-5G');
  t(r7 && r7.figures.length >= 2 && r7.figures.length <= 30 && r7.figures.every(f => f.kind === 'photo') && !r7.suggestions?.some(s => s.kind === 'photo'), '"foto unit ZX200-5G" (tanpa nama komponen) → semua foto tampil langsung tanpa chip foto', desc(r7));
  const rOpsi = pick7('foto yang opsi');
  t(rOpsi && rOpsi.figures.length >= 2 && rOpsi.figures.every(f => f.kind === 'photo') && !rOpsi.suggestions?.some(s => s.kind === 'photo'), '"foto yang opsi" → semua foto opsi tampil langsung tanpa chip foto', desc(rOpsi));
  r7 = pick7('foto kabin operator');
  t(r7 && r7.figures[0]?.kind === 'photo' && /kabin/i.test(r7.figures[0].title), 'foto kabin operator → foto interior kabin', desc(r7));
  r7 = pick7('foto dust proof net');
  t(r7 && /Dust-proof indoor net/.test(r7.figures[0]?.title ?? ''), 'foto dust proof net → foto saringan debu radiator', desc(r7));
  r7 = pick7('gambar working range');
  t(r7 && /^Halaman brosur: SPECIFICATIONS — Working Ranges/.test(r7.figures[0]?.title ?? ''), 'working range → halaman spesifikasi brosur (sheet tanpa penalti)', desc(r7));
  r7 = pick7('gambar kapasitas angkat');
  t(r7 && /LIFTING CAPACITIES/.test(r7.figures[0]?.title ?? ''), 'kapasitas angkat → halaman lifting capacities', desc(r7));
  r7 = pick7('cara ganti filter oli hidrolik');
  t(r7 && r7.figures[0]?.kategori === 'OPERATOR MANUAL' && !r7.figures.some(f => f.kategori === 'WORKSHOP MANUAL' || /Circuit/i.test(f.kategori)),
    '"cara ganti filter oli hidrolik" = perawatan berkala → Operator\'s Manual, bukan Workshop/skema', desc(r7));
  r7 = pick7('cara grease bucket');
  t(r7 && /Front Joint Pins/.test(r7.figures[0]?.title ?? ''), 'cara grease bucket → titik grease front joint pins', desc(r7));
  r7 = pick7('gambar interval perawatan');
  t(r7 && /Interval perawatan/.test(r7.figures[0]?.title ?? ''), 'interval perawatan → foto brosur interval (tidak terdesak Operator\'s Manual)', desc(r7));
  r7 = pick7('gambar tombol auto idle');
  t(r7 && /Auto-Idle/.test(r7.figures[0]?.title ?? ''), 'tombol auto idle → Auto-Idle (Operator\'s Manual)', desc(r7));
  for (const [text, re] of [['cara bongkar pompa hidrolik', /^Disassembly of Pump Device/], ['gambar kode error 11200', /11200/], ['cara kerja swing motor', /^Swing Motor/], ['dimana letak battery', /Component Layout/], ['gambar part 4179155', /^REGULATOR;PUMP/], ['gambar regulator pompa', /Regulator/], ['gambar fuse box', /fuse box/i]]) {
    r7 = pick7(text);
    t(r7 && re.test(r7.figures[0]?.title ?? ''), `regresi tujuh sumber: "${text}" → ${re}`, desc(r7));
  }

  // --- delapan sumber: + Parts Catalog utama PDCD-1-1 (gambar+tabel satu halaman) ---
  const EIGHT = [...SEVEN, ...JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'manual-figures-zx200-pcm.json'), 'utf8'))];
  const pick8 = text => { const q = planFigureQuery(text, []); return q ? selectFigures(q, recall(q, EIGHT, 24)) : null; };
  let r8 = pick8('gambar urai boom foot pin');
  t(r8 && /^BOOM FOOT PIN — gambar urai \(hal\. 003\)$/.test(r8.figures[0]?.title ?? ''), 'gambar urai boom foot pin → katalog utama hal. 003', desc(r8));
  r8 = pick8('gambar part 8102646');
  t(r8 && r8.figures.length === 1 && /BOOM FOOT PIN/.test(r8.figures[0].title) && r8.items?.some(i => i.startsWith('00 PIN (8102646)')), 'PN katalog utama → gambar + baris item', desc(r8));
  r8 = pick8('gambar part YB60000068');
  t(r8 && r8.figures.length === 2 && r8.figures.every(f => /^PUMP DEVICE — gambar urai/.test(f.title)), 'PN pump device assy → katalog utama (059) + inner (001), dua dokumen = dua grup', desc(r8));
  r8 = pick8('gambar urai control valve');
  t(r8 && r8.figures.some(f => /^CONTROL VALVE — gambar urai \(hal\. 061\)/.test(f.title)), 'gambar urai control valve → termasuk pemasangan CV di katalog utama', desc(r8));
  for (const [text, re] of [['gambar part 4179155', /^REGULATOR;PUMP/], ['gambar seal kit silinder bucket', /^CYL\.;BUCKET/], ['gambar regulator pompa', /Regulator/], ['foto unit ZX200-5G', /^Foto:/]]) {
    r8 = pick8(text);
    t(r8 && re.test(r8.figures[0]?.title ?? ''), `regresi delapan sumber: "${text}" → ${re}`, desc(r8));
  }

  for (const text of ['gambar exploded view final drive', 'gambar filter solar', 'skematik kompas', 'gambar sensor sudut boom']) {
    const { r } = pick(text);
    t(r && r.figures.length === 0, `"${text}" → tidak ada gambar`, titles(r).join(' | '));
  }
  const pnOne = pick('gambar part 4255762').r;
  t(pnOne.figures.length === 1 && /BATTERY RELAY/.test(pnOne.figures[0].title), 'PN unik → gambar komponennya', titles(pnOne).join(' | '));
  const amb = [0, 1, 2].map(i => ({ ...ROWS[10 + i], id: `amb-${i}`, part_numbers: ['4436534'], title: `Relay ${i}`, keywords: [] }));
  const pnAmb = selectFigures(planFigureQuery('gambar part 4436534', []), recall({ terms: [], partNumbers: ['4436534'] }, amb));
  t(pnAmb.figures.length === 0 && pnAmb.reason === 'pn_ambiguous' && pnAmb.pnAmbiguousCount === 3, 'PN muncul di >2 gambar → tidak menebak (pn_ambiguous)');
  const iso = selectFigures(planFigureQuery('gambar fuse box', []), []);
  t(iso.figures.length === 0 && iso.reason === 'no_match', 'tanpa kandidat (model lain / belum diindeks) → kosong');

  const f0 = pick('tampilkan gambar fuse box').r.figures[0];
  const keys = Object.keys(f0).sort().join(',');
  t(!/url|signed|base64/i.test(JSON.stringify(f0)) && f0.storagePath.endsWith('.webp'), 'ref figure hanya storagePath (tanpa URL/base64)', keys);
  t(JSON.stringify(pick('gambar konektor monitor controller').r).length < 4000, 'payload SSE figures < 4 KB');

  const note = figurePromptNote(pick('tampilkan gambar fuse box').r, true);
  t(/GAMBAR MANUAL TERLAMPIR/.test(note) && /JANGAN menulis link/.test(note) && /BUKAN letak fisik/.test(note), 'prompt: label gambar + larangan URL + catatan skematik ≠ letak fisik');
  t(/GAMBAR TIDAK TERSEDIA/.test(figurePromptNote(pick('gambar filter solar').r, true)), 'prompt: minta gambar tapi tidak ada → bilang jujur');
  t(figurePromptNote(pick('dimana letak filter solar').r, false) === '', 'prompt: "letak" tanpa minta gambar & tidak ketemu → tanpa catatan');
  t(figurePromptNote({ trigger: 'explicit', figures: [], more: [], reason: 'timeout' }, true) === '', 'prompt: timeout/error → diam (tidak klaim gambar tidak ada)');

  const rpcCalls = [];
  const supabase = {
    rpc: async (fn, args) => {
      rpcCalls.push({ fn, args });
      if (fn === 'match_manual_figures') return { data: recall({ terms: args.p_terms, partNumbers: args.p_part_numbers }), error: null };
      return { data: [{ id: 10186, similarity: 0.8, content: CHUNK, metadata: { Model: 'ZX200-5G', Kategori: 'Circuit Diagram' } }], error: null };
    },
    from: () => { const q = { select: () => q, or: () => q, contains: () => q, ilike: () => q, eq: () => q, in: () => q, not: () => q, limit: async () => ({ data: [] }), then: r => r({ data: [] }) }; return q; },
  };
  let sentPrompt = '';
  const { d } = mockDeps([[{ text: 'Fuse box ada di belakang kursi operator. Lihat gambar di bawah.', usageMetadata: USAGE }]], {
    supabase, embed: async () => [0.1], rerank: async (_q, docs) => ({ results: docs.map((_, index) => ({ index, score: 0.8 })), source: 'google' }),
    figures: { enabled: true },
    generate: async () => ({ candidates: [{ content: { parts: [{ text: '{"shouldSearch":true,"searchType":"technical","optimizedQuery":"fuse box"}' }] } }] }),
  });
  const origStream = d.stream;
  d.stream = async (body, model, onChunk, opts) => { sentPrompt = JSON.stringify(body.contents.at(-1)); return origStream(body, model, onChunk, opts); };
  await runWithDeps(d, () => generateResponseStream('ZX200-5G', 'Teknisi', [], 'tampilkan gambar fuse box', () => {}));
  const figCalls = () => rpcCalls.filter(c => c.fn === 'match_manual_figures');
  t(figCalls().length === 1 && figCalls()[0].args.p_model === 'ZX200-5G', 'orkestrator memanggil RPC gambar sekali, terfilter model', d.meta.route);
  t(Array.isArray(d.meta.figures) && /FUSE BOX/.test(d.meta.figures[0].title), 'meta.figures terisi untuk SSE', d.meta.figureTrigger);
  t(/GAMBAR MANUAL TERLAMPIR/.test(sentPrompt), 'label gambar masuk ke prompt LLM');

  const calls2 = figCalls().length;
  const t2 = Date.now();
  const { d: d2 } = mockDeps([[{ text: 'Jawaban.', usageMetadata: USAGE }]], { supabase, embed: async () => [0.1], rerank: async (_q, docs) => ({ results: docs.map((_, index) => ({ index, score: 0.8 })), source: 'google' }), figures: { enabled: false } });
  await runWithDeps(d2, () => generateResponseStream('ZX200-5G', 'Teknisi', [], 'tampilkan gambar fuse box', () => {}));
  const dt2 = Date.now() - t2;
  t(figCalls().length === calls2 && !d2.meta.figures, 'figures mati (Live Voice / flag off) → RPC tidak dipanggil');

  const slow = { ...supabase, rpc: () => new Promise(() => {}) };
  const { d: d3 } = mockDeps([[{ text: 'Jawaban.', usageMetadata: USAGE }]], { supabase: { ...slow, rpc: (fn, a) => fn === 'match_manual_figures' ? new Promise(() => {}) : supabase.rpc(fn, a) }, embed: async () => [0.1], rerank: async (_q, docs) => ({ results: docs.map((_, index) => ({ index, score: 0.8 })), source: 'google' }), figures: { enabled: true } });
  const t0 = Date.now();
  let firstChunk3 = 0;
  await runWithDeps(d3, () => generateResponseStream('ZX200-5G', 'Teknisi', [], 'tampilkan gambar fuse box', () => { firstChunk3 ||= Date.now(); }));
  const dt3 = Date.now() - t0;
  t(!d3.meta.figures && dt3 - dt2 <= FIGURE_TIMEOUT_MS + 700 && /:0/.test(d3.meta.figureTrigger || ''), `RPC menggantung → timeout ${FIGURE_TIMEOUT_MS}ms, jawaban tetap jalan tanpa gambar (+${dt3 - dt2}ms)`);
  t(firstChunk3 > 0 && firstChunk3 - t0 <= FIGURE_GRACE_MS + 400, `teks pertama tidak tertahan lookup yang lambat (${firstChunk3 - t0}ms)`);

  return done();
};
