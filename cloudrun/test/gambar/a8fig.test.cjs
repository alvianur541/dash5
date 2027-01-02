const m = require('../helpers.cjs');
const rows = require('../fixtures/manual-figures-zx200-op.json');
const swing = 'Gerakan swing sering sendat sendat';
const history = (content, figures) => [{ role: 'user', content }, { role: 'assistant', content: 'Cek kondisi sesuai manual.', figures }];
async function ask(q, prior, candidates) {
  const { d, calls } = m.mockDeps([[{ text: candidates ? 'Flow Combiner Valve bekerja pada control valve. '.repeat(4) : 'Jawaban model.', finishReason: 'STOP', live: true, usageMetadata: m.USAGE }]]);
  if (candidates) {
    d.figures = { enabled: true, auto: true };
    d.embed = async () => [0.1];
    d.rerank = async () => ({ results: [{ index: 0, score: 0.9 }], source: 'google' });
    const docs = [{ id: 1, similarity: 0.9, content: 'Section: CONTROL VALVE - FLOW COMBINER VALVE\nFlow Combiner Valve', metadata: { Model: 'ZX200-5G', Kategori: 'OPERATIONAL PRINCIPLE' } }];
    d.supabase = { rpc: async name => ({ data: name === 'match_manual_figures' || name === 'figure_catalog' ? candidates : docs, error: null }) };
  }
  const touched = [];
  for (const key of ['generate', 'embed', 'rerank']) {
    const fn = d[key];
    d[key] = (...args) => { touched.push(key); return fn(...args); };
  }
  const text = await m.runWithDeps(d, () => m.generateResponseStream('ZX200-5G', '', prior, q, () => {}));
  return { text, d, idle: !calls() && !touched.length };
}
module.exports = async function () {
  const { t, done } = m.suite('A8: relevansi gambar dan koreksi');
  for (const q of ['Kenapa muncul kode fault pada gambar ini?', 'Kok indikator pada foto ini muncul?', 'Kenapa tekanan di diagram ini berbeda?', 'Kenapa gambar ini pakai dua valve?']) {
    t((await ask(q, history(swing))).d.meta.route !== 'figure_feedback', q);
  }
  for (const q of ['Kenapa kamu kasi gambar main pump', 'Kok fotonya beda?', 'Diagram tadi salah']) {
    const { text, d, idle } = await ask(q, history(swing));
    t(idle && d.meta.route === 'figure_feedback' && /belum bisa memastikan/i.test(text) && /swing/i.test(text) && !d.meta.figures, q);
  }
  for (const q of ['Kenapa muncul gambar indikator tekanan oli di monitor?', 'Kok gambar muncul di dashboard?', 'Kenapa muncul gambar indikator tekanan oli?']) {
    t((await ask(q, history(swing, [{ title: 'Pump Device' }]))).d.meta.route !== 'figure_feedback', q);
  }
  const attached = await ask('Kenapa kamu kasih gambar main pump?', history(swing, [{ title: 'Pump Device (Component Layout)' }]));
  t(attached.idle && attached.text.includes('Pump Device') && /swing/i.test(attached.text), 'gunakan judul yang tercatat, bukan dugaan');
  for (const q of ['Kirim gambar main pump', 'Apa beda gambar ini dan diagram lain?', 'Tampilkan gambar posisi yang salah', 'Kenapa gambar tidak muncul?', 'koq ngga kirim gambarny', 'Gambarnya salah, tolong tampilkan diagram swing motor']) {
    t((await ask(q, history(swing))).d.meta.route !== 'figure_feedback', q);
  }
  const pump = rows.find(r => /Pump Device.*Layout/i.test(r.title) && /Pilot Pump/.test(r.legend));
  const answer = '### Cek pump 1 delivery pressure sensor\nPeriksa pilot pump dan pump device sebelum menyimpulkan penyebab gangguan. '.repeat(3);
  const auto = q => m.pilihOtomatis([m.entriGambar(pump)], [], answer, q, 1, [{ title: 'Swing Motor' }]);
  t(!auto(swing).length, 'subjudul jawaban bukan izin menambah layout pump ke keluhan swing');
  t(auto('Cara cek pump 1 delivery pressure sensor').length === 1, 'subjek pump yang ditanyakan tetap cocok');
  const unrelated = m.entriGambar({ ...pump, title: 'Torque Control Solenoid Valve', keywords: [], tautan: [[1, 1]] });
  const incidental = '### Cek torque control solenoid valve\nSwing motor dan torque control solenoid valve dibahas. '.repeat(3);
  t(!m.pilihOtomatis([unrelated], [1], incidental, swing, 1, [{ title: 'Swing Motor' }]).length, 'tautan dokumen bukan bukti topik kedua');
  const topic = 'Cara kerja combiner valve';
  const catalog = rows.filter(r => /combiner/i.test(`${r.legend} ${r.title}`)).map(m.entriGambar);
  for (const [q, prior] of [[topic, []], ['Jelaskan yg detail', history(topic)]]) {
    const { d } = await ask(q, prior, catalog.map(e => e.c));
    t(d.meta.figures?.length === 1 && /^Flow Combiner Valve/.test(d.meta.figures[0].title), `${q}: metadata hanya untuk Flow Combiner Valve`);
    t(d.resolvedQuestion?.manualTopic?.component === 'flow combiner valve', `${q}: arahkan ke heading valve yang sama`);
    t(!auto(d.resolvedQuestion.text).length, `${q}: tanpa layout generik`);
  }
  const explanation = '### Flow Combiner Valve Control Spool\nFlow combiner valve pada control valve saat combined operation. '.repeat(3);
  const extra = m.pilihOtomatis(catalog, [], explanation, topic, 1, [{ title: 'Flow Combiner Valve (Control Valve)' }]);
  t(!extra.length, `tidak tambah layout via legenda combiner: ${extra.map(r => r.title)}`);
  const it = { show: 'helpful', purpose: 'cara_kerja', component: 'combiner valve', partNumbers: [], optional: false };
  const aux = rows.filter(r => /Auxiliary Flow Combiner/.test(r.title)).map(r => m.entriGambar(r).c);
  t(!m.selectFigures(it, aux).figures.length, 'jangan ganti combiner dengan auxiliary');
  t(!m.intentDariRag('Section: CONTROL VALVE - Auxiliary Flow Combiner Valve', it), 'fallback tidak boleh mengubah varian');
  t(m.selectFigures({ ...it, show: 'explicit', component: 'auxiliary flow combiner valve' }, aux).figures.length > 0, 'auxiliary eksplisit tetap berlaku');
  return done();
};
