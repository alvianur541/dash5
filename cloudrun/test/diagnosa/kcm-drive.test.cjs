const { findSymptomSections, generateResponseStream, mockDeps, runWithDeps, suite, USAGE } = require('../helpers.cjs');

const model = 'KCM 60ZV';
const questions = ['Gejala pada unit: unit ngga mau maju', 'mundur bisa maju ngga bisa', 'Gejala pada unit: unit ngga bisa mundur,,maju bisa'];
const rows = [
  [12579, 'T/C & T/M C&A - Clutch Oil Pressure', 'Clutch oil'],
  [12575, 'T/C & T/M F&S - Oil Flow / Shift Lever / Control Valve', 'control cable (6) pushes the T/M control valve spool in'],
  [12461, 'OPERATION - Check after Starting the Engine - Check after Starting the Engine / Check Warning Lamps / Check Fuel Level …', 'Check Transmission Oil Level'],
  [12621, 'ELECTRICAL C&A - Electrical Circuit Check', 'TRANSMISSION CONTROL CIRCUIT'],
  [12561, 'PERFORMANCE CHECK - Cautions on Safety', '- Apply the parking brake.'],
  [12520, 'TROUBLESHOOTING - TROUBLESHOOTING - TROUBLESHOOTING (bagian 1/2)', 'Engine is running but machine does not move | Excessively cold oil / Wrong oil type'],
].map(([id, title, excerpt]) => ({ id, content: `Section: ${title}\nModel: ${model}\nKategori: ${id === 12520 || id === 12461 ? 'OPERATOR' : 'WORKSHOP'} MANUAL\n${excerpt}\n` }));

function client(allowed) {
  return { rpc: async () => ({ data: [] }), from() {
    let data = allowed;
    return {
      select() { return this; },
      contains(_, meta) { data = data.filter(r => meta.Model === model && (!meta.Kategori || r.content.includes(meta.Kategori))); return this; },
      filter(_, op, re) { data = data.filter(r => op === 'imatch' && new RegExp(re, 'i').test(r.content)); return this; },
      or(expr) { data = data.filter(r => expr.split(',').some(s => r.content.startsWith(s.replace(/^content.ilike."?/, '').replace(/%"?$/, '')))); return this; },
      ilike() { data = []; return this; },
      limit(n) { return Promise.resolve({ data: data.slice(0, n) }); },
    };
  } };
}

module.exports = async function () {
  const { t, done } = suite('KCM 60ZV: kehilangan gerak satu arah');
  const lookup = (q, m = model, allowed = rows) => {
    const { d } = mockDeps([], { supabase: client(allowed) });
    return runWithDeps(d, () => findSymptomSections(m, ['transmission'], q, q));
  };
  for (const q of questions) {
    const docs = await lookup(q);
    t(docs[0]?.includes('machine does not move') && docs[1]?.includes('Cautions on Safety') &&
      docs[2]?.includes('Check Transmission Oil Level') && docs[3]?.includes('Shift Lever') && docs[4]?.includes('Clutch Oil Pressure') &&
      docs.length === 5 && !docs.some(c => /Electrical Circuit Check/.test(c)), q);
  }
  t(!(await lookup(questions[0], model, [])).length, 'tidak memakai dokumen milik caller lain');
  t(!(await lookup(questions[0], 'ZW140')).length, 'model lain tidak disisipi');
  for (const q of ['unitnya ngga mau maju dn mundur', 'tidak bisa maju maupun mundur', 'gak mau maju sama mundur'])
    t(!(await lookup(q)).length, `dua arah mati sekaligus → pencarian lengkap: ${q}`);
  t(!(await lookup('alarm mundur tidak berfungsi')).length, 'bukan gejala gerak');
  for (const q of ['lampu mundur ngga bisa nyala', 'kursi ngga bisa maju', 'unit ngga bisa maju, clutch F 1.6 MPa', 'unit tidak bisa maju, bagaimana cara ukur tekanan clutch?', 'unit ngga bisa maju\nLanjutan teknisi: berapa kapasitas oli engine?']) {
    t(!(await lookup(q)).length, `bukan keluhan penggerak: ${q}`);
  }
  for (const q of [...questions, 'Unit tidak bisa maju, transmisi mekanis tanpa controller', 'Unit ngga bisa mundur, tidak menggunakan solenoid']) {
    let sent = '';
    const { d } = mockDeps([], {
      supabase: client(rows),
      generate: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ shouldSearch: true, searchType: 'technical', optimizedQuery: 'electrical transmission forward failure' }) }] } }] }),
      stream: async (body, _, cb) => {
        sent = body.contents.at(-1).parts[0].text;
        cb({ text: 'Oke.', usageMetadata: USAGE, live: true, finishReason: 'STOP' });
      },
    });
    await runWithDeps(d, () => generateResponseStream(model, 'Test', [], q, () => {}));
    t(sent.includes('machine does not move') && sent.includes('Cautions on Safety') && !sent.includes('kesimpulan pilot pump'), `bukti ke model: ${q}`);
    t(sent.includes('Keluhan gerak 60ZV') && sent.includes('800 rpm dan 2.300 rpm') && !sent.includes('Prioritaskan pembeda'), `catatan khusus 60ZV, bukan catatan umum: ${q}`);
    if (!questions.includes(q)) t(!sent.includes('Section: ELECTRICAL'), 'konflik varian tidak memaksakan rangkaian listrik');
  }
  const { SYSTEM_PROMPT } = require('../helpers.cjs');
  t(SYSTEM_PROMPT(model).includes('lewat control cable') && !SYSTEM_PROMPT('ZW140').includes('lewat control cable'), 'catatan transmisi hanya KCM');
  const correction = 'khn ini ngga pakai solenoig langsung pakai lever';
  let prompt = '', policy = '';
  const { d } = mockDeps([], { supabase: client(rows),
    generate: async () => ({ candidates: [{ content: { parts: [{ text: '{"shouldSearch":false,"searchType":"casual"}' }] } }] }),
    stream: async (body, _, cb) => { policy = body.systemInstruction.parts[0].text; prompt = body.contents.at(-1).parts[0].text; cb({ text: 'Test.', live:true, usageMetadata:USAGE, finishReason:'STOP' }); } });
  await runWithDeps(d, () => generateResponseStream(model, 'Test', [{role:'user',content:questions[1]}, {role:'assistant',content:'Cek solenoid F.'}], correction, () => {}));
  t(prompt.includes('Koreksi konfigurasi') && prompt.includes('machine does not move') && !prompt.includes('Section: ELECTRICAL'), 'koreksi aktual mengalahkan asumsi jawaban lama');
  t(policy.includes('tanpa menggerakkan tuas'), 'aturan observasi statis pada system prompt');
  return done();
};
