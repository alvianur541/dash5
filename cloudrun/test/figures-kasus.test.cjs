const fs = require('fs');
const path = require('path');
const { planFigureQuery, selectFigures, figureSearchTerms, lookupFigures, figurePromptNote, runWithDeps, mockDeps, suite } = require('./helpers.cjs');

const ROWS = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'manual-figures-zx200.json'), 'utf8'));
const n = s => ` ${s.toLowerCase().replace(/[^0-9a-z]+/g, ' ').trim()} `;
const recallTerms = terms => ROWS.map(r => {
  const hay = n(`${r.title} ${r.keywords.join(' ')}`);
  const hits = terms.filter(t => hay.includes(n(t))).length;
  return { ...r, caption: '', pn_hit: false, lex_rank: hits * 0.1, trgm_sim: hits ? 0.7 : 0, cos_sim: null };
}).filter(r => r.lex_rank > 0).sort((a, b) => b.lex_rank - a.lex_rank).slice(0, 12);
const H = (...u) => u.flatMap((c, i) => [{ id: `u${i}`, role: 'user', content: c, timestamp: i * 2 }, { id: `a${i}`, role: 'assistant', content: 'Begini…', timestamp: i * 2 + 1 }]);
const lookup = async q => {
  const f = {};
  const qb = { select: () => qb, eq: (k, v) => { f[k] = v; return qb; }, ilike: (k, v) => { f[k] = v; return qb; }, limit: () => qb,
    then: r => Promise.resolve({ data: ROWS.filter(x => (!f.kind || x.kind === f.kind) && (!f.title || n(x.title).includes(n(f.title.replace(/%/g, ''))))), error: null }).then(r) };
  const { d } = mockDeps([[]], { supabase: { from: () => qb, rpc: (_fn, a) => Promise.resolve({ data: recallTerms(a.p_terms).filter(x => x.kind !== 'sheet'), error: null }) } });
  return runWithDeps(d, () => lookupFigures('ZX200-5G', q));
};

module.exports = async function () {
  const { t, done } = suite('gambar manual: kasus nyata 17 Nov (sinonim, salah ketik, susulan, lembar penuh)');

  const q1 = planFigureQuery('letak konektor pressure sensor pump 1', []);
  const r1 = q1 && selectFigures(q1, recallTerms(figureSearchTerms(q1)));
  t(r1?.figures.some(f => /HIGH PRESS S/.test(f.title)), '"letak konektor pressure sensor pump 1" → HIGH PRESS S (pump = pompa)', JSON.stringify(r1?.figures.map(f => f.title)));

  const q2 = planFigureQuery('gambar komentor sensor pump delivery', []);
  const r2 = q2 && selectFigures(q2, recallTerms(figureSearchTerms(q2)));
  t(!q2?.terms.includes('komentor') && r2?.figures.some(f => /HIGH PRESS S/.test(f.title)), 'salah ketik "komentor" tidak jadi istilah komponen', JSON.stringify(q2?.terms));

  const q3 = planFigureQuery('gambarny di manual coba kirim', H('letak konektor pressure sensor pump 1'));
  t(q3?.trigger === 'followup' && q3.terms.includes('pressure') && !q3.terms.some(x => /gambarny|coba/.test(x)), '"gambarny di manual coba kirim" = susulan, istilah dari pertanyaan sebelumnya', JSON.stringify(q3?.terms));

  const q4 = planFigureQuery('gambarny kirim', H('cek circuit arm anti drift'));
  t(q4?.trigger === 'followup' && q4.fallback === 'hidrolik', '"gambarny kirim" sesudah "circuit arm anti drift" → susulan dengan cadangan lembar hidrolik');
  const r4 = q4 && await lookup(q4);
  t(r4?.sheetFallback === true && r4.figures.length === 1 && /Hydraulic Circuit Diagram \(Standard\)/.test(r4.figures[0].title), 'komponen tanpa potongan sendiri → lembar penuh diagram hidrolik Standard', JSON.stringify(r4?.figures.map(f => f.title)));
  t(/LEMBAR PENUH/.test(figurePromptNote(r4, true)), 'AI diberi tahu bahwa yang terlampir lembar penuh');

  const q5 = planFigureQuery('mna gambarnya', H('cek circuit arm anti drift'));
  t(q5?.trigger === 'followup' && q5.fallback === 'hidrolik', 'kasus nyata 10.41: "mna gambarnya" = susulan, bukan istilah "mna"', JSON.stringify(q5?.terms));
  const q6 = planFigureQuery('cek circuit arm anti drift', []);
  const r6 = q6 && await lookup(q6);
  t(r6?.sheetFallback === true && /Hydraulic Circuit Diagram \(Standard\)/.test(r6.figures[0]?.title ?? ''), 'pencarian biasa tidak memuat lembar penuh (seperti database asli) → lembar diambil langsung', JSON.stringify(r6?.figures.map(x => x.title)));
  t(planFigureQuery('letak konektor fuse box', [])?.fallback === undefined, 'permintaan konektor tidak memakai cadangan lembar penuh');
  t(planFigureQuery('dimana letak relay starter', [])?.fallback === undefined, '"letak" kelistrikan tanpa permintaan gambar → tanpa cadangan');
  const tanpa = await lookup(planFigureQuery('gambar sensor tekanan pompa', []));
  t(!tanpa.sheetFallback && tanpa.figures.some(f => /HIGH PRESS S/.test(f.title)), 'komponen yang punya potongan tetap tampil sebagai potongan, bukan lembar penuh');
  const kasus = [
    ['Kirimkn data untuk jalur wiring lampu depan', [], /BOOM LIGHT/],
    ['Gambar circuitnya', H('Kirimkn data untuk jalur wiring lampu depan'), /BOOM LIGHT/],
    ['jalur dari ec motor ke ecu,,,kirim detail gambarnya', [], /STEPPING MOTOR/, /ECF/],
  ];
  for (const [teks, hist, ...harap] of kasus) {
    const r = await lookup(planFigureQuery(teks, hist, false, true));
    t(harap.every(re => r.figures.some(f => re.test(f.title))), `kasus nyata 10.43–10.53: "${teks}" → gambar yang tepat`, JSON.stringify(r.figures.map(f => f.title)));
  }
  const otomatis = await lookup(planFigureQuery('unit tidak mau swing', [], false, true));
  t(otomatis.trigger === 'auto' && otomatis.figures.length === 1 && /Motor Swing/.test(otomatis.figures[0].title), 'mode otomatis: keluhan swing tanpa kata gambar → 1 gambar Motor Swing');
  t(planFigureQuery('harga wiper motor', [], false, true) === null, 'mode otomatis tidak menempel gambar di pertanyaan harga');
  const salah = await lookup(planFigureQuery('Kabel can terkadang short to ground short to power', [], false, true));
  t(!salah.figures.length, 'mode otomatis tidak memecah kalimat jadi potongan kata (dulu menempel POWER DIG SW)');
  t(planFigureQuery('unit tidak mau swing', [], false, false) === null, 'mode otomatis mati → tidak ada lookup tanpa kata gambar');
  return done();
};
