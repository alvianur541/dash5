const fs = require('fs');
const path = require('path');
const { planFigureQuery, selectFigures, figureSearchTerms, rpcTerms, normalisasiKetik, sesuaikanKonteks, konteksDariRag, lookupFigures, figurePromptNote, generateResponseStream, runWithDeps, mockDeps, suite, USAGE } = require('./helpers.cjs');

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

  for (const ask of ['circuitnya', 'circuitny', 'wiringnya', 'skematiknya', 'coba gambarny', 'gambarny mna']) {
    const q = planFigureQuery(ask, H('ec motor zx200 error'));
    const r = q && selectFigures(q, recallTerms(figureSearchTerms(q)));
    t(q?.trigger === 'followup' && r?.figures.some(f => /STEPPING MOTOR/.test(f.title)),
      `susulan "${ask}" → STEPPING MOTOR`, JSON.stringify(r?.figures.map(f => f.title) ?? q));
  }

  const hCode = [
    { id: '1', role: 'user', content: 'code 11006 engine tidak bisa naik rpm', timestamp: 0 },
    { id: '2', role: 'assistant', content: 'Gangguan biasanya di **Stepping Motor (4360509)** atau kabelnya.', timestamp: 0 },
  ];
  const qAsst = planFigureQuery('gambarnya mana?', hCode);
  const rAsst = qAsst && selectFigures(qAsst, recallTerms(figureSearchTerms(qAsst)));
  t(rAsst?.figures.some(f => /STEPPING MOTOR/.test(f.title)),
    'susulan saat nama komponen hanya disebut asisten → STEPPING MOTOR', JSON.stringify(rAsst?.figures.map(f => f.title)));

  for (const [ask, re] of [
    ['gambar jalur ec motor ecu', /STEPPING MOTOR/],
    ['wiring harness monitor controller', /MONITOR CONTROLLER|Monitor Harness/],
    ['gambar pompa injeksi solar', /FUEL FEED/],
    ['gambar dinamo cas', /^ALTERNATOR/],
    ['gambar dinamo stater', /^STARTER$/],
    ['gambar sikring', /^FUSE BOX/],
    ['gambar selenoid gate lock', /PILOT SHUT-OFF/i],
  ]) {
    const q = planFigureQuery(ask, [], true, false);
    const r = q && selectFigures(q, recallTerms(figureSearchTerms(q)));
    t(!!r && r.figures.length >= 1 && re.test(r.figures[0].title), `"${ask}" → ${re}`, JSON.stringify(r?.figures.map(f => f.title) ?? r?.reason));
  }

  const qSem = planFigureQuery('gambar pengisian aki', []);
  const semCand = [{ ...ROWS.find(r => /ALTERNATOR/.test(r.title)), caption: '', pn_hit: false, lex_rank: 0, trgm_sim: 0.2, cos_sim: 0.78 }];
  const semRes = qSem && selectFigures(qSem, semCand);
  t(semRes?.figures.length === 1 && /ALTERNATOR/.test(semRes.figures[0].title),
    'cos_sim >= 0.72 pada permintaan eksplisit tetap lolos meski lex_rank = 0');

  const CHUNK_STEP = 'Section: ELECTRICAL CIRCUIT - STEPPING MOTOR\nFault Code: 11006-2\nModel: ZX200-5G\nKategori: Circuit Diagram\nDocument: Circuit Diagram (TTDCD-EN-01)\n\nStepping motor (#4360509) mengatur governor engine.';
  const sbRag = {
    rpc: async (fn, args) => {
      if (fn === 'match_manual_figures') {
        const pns = (args.p_part_numbers || []).map(p => p.replace(/[^0-9A-Z]/gi, '').toUpperCase());
        return { data: ROWS.map(r => {
          const hay = n(`${r.title} ${r.keywords.join(' ')}`);
          const hits = (args.p_terms || []).filter(t => hay.includes(n(t))).length;
          const pn_hit = pns.length > 0 && r.part_numbers.some(p => pns.includes(p));
          return { ...r, caption: '', pn_hit, lex_rank: hits * 0.1, trgm_sim: hits ? 0.7 : 0, cos_sim: null };
        }).filter(r => r.pn_hit || r.lex_rank > 0).slice(0, 12), error: null };
      }
      return { data: [{ id: 201, similarity: 0.85, content: CHUNK_STEP, metadata: { Model: 'ZX200-5G', Kategori: 'Circuit Diagram' } }], error: null };
    },
    from: () => {
      const res = { data: [{ id: 201, content: CHUNK_STEP, metadata: { Model: 'ZX200-5G', Kategori: 'Circuit Diagram' } }], error: null };
      const qb = { select: () => qb, or: () => qb, contains: () => qb, ilike: () => qb, eq: () => qb, in: () => qb, not: () => qb, limit: async () => res, then: r => Promise.resolve(res).then(r) };
      return qb;
    },
  };
  const { d: dRag } = mockDeps([[{ text: 'Kode 11006 merujuk ke Stepping Motor (4360509). Lihat gambar di bawah.', usageMetadata: USAGE }]], {
    supabase: sbRag,
    embed: async () => new Array(3072).fill(0.01),
    rerank: async (_q, docs) => ({ results: docs.map((_, index) => ({ index, score: 0.85 })), source: 'google' }),
    figures: { enabled: true, autoOnPn: true },
  });
  await runWithDeps(dRag, () => generateResponseStream('ZX200-5G', 'Teknisi', [], 'code 11006-2 gambarnya mana?', () => {}));
  t(Array.isArray(dRag.meta.figures) && /STEPPING MOTOR/.test(dRag.meta.figures[0].title),
    'fault code + "gambarnya" fallback ke komponen/PN dari chunk RAG', JSON.stringify(dRag.meta.figures?.map(f => f.title) ?? dRag.meta.figureTrigger));

  t(planFigureQuery('cek harga pin bucket', [], false, true) === null, 'pertanyaan harga tidak memicu gambar/chip (dulu chip Silinder Bucket)');
  t(planFigureQuery('berat swing motor berapa', [], false, true) === null, 'pertanyaan berat/kapasitas tidak memicu gambar otomatis');
  const travel = await lookup(planFigureQuery('travel kiri lambat', [], false, true));
  t(!travel.figures.length && travel.suggestions?.some(f => /Motor Travel — Hidrolik Standard/.test(f.title)) && !travel.suggestions.some(f => /Optional/.test(f.title)),
    'cocok sebagian → jadi chip (Motor Travel Standard), varian Optional tidak ikut', JSON.stringify(travel.suggestions?.map(f => f.title)));
  t(/TOMBOL/.test(figurePromptNote(travel, false)) && !/TIDAK TERSEDIA/.test(figurePromptNote(travel, true)), 'AI diberi tahu ada tombol gambar, tidak bilang gambar tidak tersedia');
  const wiper = await lookup(planFigureQuery('gambar wiring wiper motor', [], false, true));
  t(/WIPER/.test(wiper.figures[0]?.title ?? '') && wiper.suggestions?.some(f => f.kind === 'sheet' && /Electrical/.test(f.title)) && wiper.suggestions.length <= 3,
    'gambar langsung + chip diagram kelistrikan lengkap (maks 3 chip)', JSON.stringify(wiper.suggestions?.map(f => f.title)));
  t(!(wiper.suggestions ?? []).some(s => wiper.figures.some(f => f.storagePath === s.storagePath)), 'chip tidak mengulang gambar yang sudah tampil');

  const op = (title, keywords) => ({ id: `op-${title}`, kind: 'component', title, fig_code: null, doc_name: 'Technical Manual Operational Principle ZX200-5G (TODCD-EN-00)', kategori: 'OPERATIONAL PRINCIPLE', page_num: 1, storage_path: `op/${n(title).trim().replace(/ /g, '-')}.webp`, part_numbers: [], keywords, caption: '', width: 800, height: 600, focus: [] });
  const OP = [
    op('Pump Device (Component Layout) · T1V1-01-02-032', ['letak komponen', 'Pilot Pump', 'Pump 1 Delivery Pressure Sensor', 'N Sensor', 'pompa hidrolik', 'pump device', 'sensor tekanan', 'pressure sensor', 'engine speed sensor']),
    op('Pump Control (Control System)', ['pump device', 'pompa', 'pressure sensor', 'sensor tekanan']),
    op('N Sensor (Engine Speed Sensor) (Pump Device)', ['N sensor', 'engine speed sensor', 'pump device']),
    op('Electrical System (Overview) (Component Layout)', ['letak komponen', 'Wiper Motor', 'motor wiper', 'wiper', 'Monitor']),
    op('Outline (Swing Device)', ['swing device', 'swing', 'unit swing']),
    op('Make-Up Valve (Swing Device)', ['swing device', 'swing', 'make-up valve']),
    op('CAN Circuit (Controller) · TDAA-02-05-001', ['can', 'can bus', 'komunikasi can']),
    op('CAN Circuit (Controller) · TDCD-02-01-002', ['can', 'can bus', 'komunikasi can']),
    op('Signal Control Valve (Component Layout) · T1V1-01-02-014', ['signal control valve', 'katup sinyal', 'layout komponen']),
  ];
  const mix = terms => {
    const opHits = OP.map(r => { const hay = n(`${r.title} ${r.keywords.join(' ')}`); const hits = terms.filter(x => hay.includes(n(x))).length; return { ...r, pn_hit: false, lex_rank: hits * 0.2, trgm_sim: hits ? 0.8 : 0, cos_sim: null }; }).filter(r => r.lex_rank > 0);
    return [...opHits, ...recallTerms(terms)].sort((a, b) => b.lex_rank - a.lex_rank);
  };
  const pilih = text => { const q = planFigureQuery(text, [], false, true); return q && selectFigures(q, mix(figureSearchTerms(q))); };
  const layout = pilih('letak komponen pump device');
  t(/Pump Device \(Component Layout\)/.test(layout?.figures[0]?.title ?? ''), 'Operational Principle: "letak komponen pump device" → gambar letak (Component Layout)', JSON.stringify(layout?.figures.map(f => f.title)));
  const nsen = pilih('dimana letak N sensor');
  t(nsen?.figures.some(f => /N Sensor/.test(f.title)) && !nsen.figures.some(f => /HIGH PRESS/.test(f.title)), '"N sensor" dikenali (dulu hanya "sensor" → HIGH PRESS S)', JSON.stringify(nsen?.figures.map(f => f.title)));
  const wiperOp = pilih('gambar wiring wiper motor');
  t(/WIPER/.test(wiperOp?.figures[0]?.title ?? ''), 'pertanyaan wiring tetap mendahulukan Circuit Diagram, bukan gambar letak OP', JSON.stringify(wiperOp?.figures.map(f => f.title)));
  const swing = pilih('unit tidak mau swing');
  t(swing?.figures[0]?.title === 'Outline (Swing Device)', 'gejala swing → Outline (Swing Device), bukan sub-komponen acak', JSON.stringify(swing?.figures.map(f => f.title)));
  const can = pilih('Can 1 berapa ohm');
  const labels = (can?.suggestions ?? []).map(f => f.title.replace(/\s+·\s+.*$/, ''));
  t(new Set(labels).size === labels.length, 'chip tidak kembar walau beda kode gambar (CAN Circuit 2×)', JSON.stringify(can?.suggestions?.map(f => f.title)));
  t(!(pilih('travel kiri lambat, pressure pompa normal')?.suggestions ?? []).some(f => /Control System/.test(f.title)), 'diagram logika Control System tidak jadi chip untuk keluhan');
  t(planFigureQuery('undercarriage parts number', [], false, true) === null && planFigureQuery('Klo bushing center joint brpa part numberny', [], false, true) === null, '"parts number"/"part numberny" = pertanyaan part, tanpa gambar/chip');

  // Kasus produksi 17 Nov sore (10:09–10:13 UTC): stopword lapangan, akhiran -nya pada kata benda, dan promo
  t(planFigureQuery('promo bulan ini apa', [], false, true) === null, 'pertanyaan promo tidak memicu lookup gambar otomatis');
  const qShuttle = planFigureQuery('shuttle valve namanya apa', [], false, true);
  t(!!qShuttle && !qShuttle.terms.some(w => /namanya/.test(w)) && selectFigures(qShuttle, recallTerms(figureSearchTerms(qShuttle))).figures.some(f => /Shuttle/i.test(f.title)),
    '"shuttle valve namanya apa" → tidak terjebak kata "namanya"', JSON.stringify(qShuttle?.terms));
  const qCari = planFigureQuery('carikan signal control valve', [], false, true);
  t(!!qCari && !qCari.terms.some(w => /carikan/.test(w)) && selectFigures(qCari, mix(figureSearchTerms(qCari))).figures.some(f => /Signal Control Valve/i.test(f.title)),
    '"carikan signal control valve" → bersih dari "carikan"', JSON.stringify(qCari?.terms));
  const qDmna = planFigureQuery('bukan, relay dmna?', [], false, false);
  t(!!qDmna && !qDmna.terms.some(w => /bukan|dmna/.test(w)) && qDmna.terms.includes('relay'),
    '"bukan, relay dmna?" → hanya cari "relay"', JSON.stringify(qDmna?.terms));
  const qNya = planFigureQuery('monitornya kedip-kedip', [], false, true);
  t(!!qNya && qNya.terms.includes('monitor') && !qNya.terms.some(w => /monitornya|kedip/.test(w)),
    '"monitornya kedip-kedip" → stem "monitor", buang "kedip"', JSON.stringify(qNya?.terms));

  // Kasus produksi 17 Nov malam (12:26–12:30 UTC): typo gbar/ad/sm, dalaman, relay 1-9, redo cek lagi, dan isolasi konteks
  const qGbar = planFigureQuery('Coba kirim gbar dalaman main pump', [], true, false);
  t(qGbar?.trigger === 'explicit' && qGbar.asked === true && qGbar.hints.parts === true && qGbar.terms.includes('main pump'),
    '"Coba kirim gbar dalaman main pump" → explicit + parts + main pump', JSON.stringify(qGbar));
  const qKitSm = planFigureQuery('Kit seal arm,,coba kirim part number sm gambarny', [], true, false);
  t(!!qKitSm && !qKitSm.terms.includes('sm') && qKitSm.terms.includes('arm') && qKitSm.hints.parts === true,
    '"Kit seal arm,,coba kirim part number sm gambarny" → bersih dari "sm"', JSON.stringify(qKitSm?.terms));
  const qAd = planFigureQuery('Ad gambarny', H('Cek part number kit seal regulator'), true, false);
  t(qAd?.trigger === 'followup' && qAd.terms.includes('regulator'),
    '"Ad gambarny" sesudah regulator → susulan regulator', JSON.stringify(qAd?.terms));
  const qCekLagi = planFigureQuery('Cek lagi', [
    { id: '1', role: 'user', content: 'Cek part number kit seal regulator', timestamp: 0 },
    { id: '2', role: 'assistant', content: 'KIT;SEAL regulator ada YA00029688.', timestamp: 1 },
    { id: '3', role: 'user', content: 'Ad gambarny', timestamp: 2 },
    { id: '4', role: 'assistant', content: 'Belum tersedia.', timestamp: 3 },
  ], true, false);
  t(qCekLagi?.trigger === 'followup' && qCekLagi.terms.includes('regulator'),
    '"Cek lagi" sesudah "Ad gambarny" → mewarisi susulan gambar regulator', JSON.stringify(qCekLagi?.terms));
  const opRelay = op('Electrical System (Rear Tray) (Component Layout) · TDCD-01-02-009',
    ['letak komponen', 'Wiper Relay (R6)', 'Work Light Relay 1 (R7)', 'Work Light Relay 2 (R8)', 'Washer Relay (R9)', 'Horn Relay (R10)', 'Security Relay (R5)', 'Starter Cut Relay (R4)', 'Security Horn Relay (R3)', 'Pilot Shut-Off Relay (R2)', 'Load Damp Relay (R1)']);
  const qRelay = planFigureQuery('bukan relay 1 -9 posisiny dmna', [], false, false);
  const rRelay = qRelay && selectFigures(qRelay, [{ ...opRelay, pn_hit: false, lex_rank: 0.4, trgm_sim: 0.8, cos_sim: null }]);
  t(rRelay?.figures.some(f => /Rear Tray/.test(f.title)),
    '"bukan relay 1 -9 posisiny dmna" → Electrical System (Rear Tray)', JSON.stringify(rRelay?.figures.map(f => f.title)));
  const noteExp = figurePromptNote({
    trigger: 'explicit',
    figures: [{ id: 'f1', title: 'CYL.;ARM — gambar urai (hal. 067)', kind: 'exploded', docName: 'PC', kategori: 'PARTS CATALOG', pageNum: 67, storagePath: 'x.webp', width: 800, height: 600, legend: '100 KIT;SEAL (YA00001400); 14 SEAL;CUSHION (1100508)' }],
    more: [],
    items: ['100 KIT;SEAL (YA00001400)'],
  }, true);
  t(/Legenda resmi Parts Catalog.*YA00001400/.test(noteExp), 'figurePromptNote menyertakan legenda gambar urai untuk LLM');

  const { resolveQuestion, isMultiAspectQuery } = require('./helpers.cjs');
  const hDed = [
    { id: '1', role: 'user', content: 'Coba kirim gbar dalaman main pump', timestamp: 0 },
    { id: '2', role: 'assistant', content: '...', timestamp: 1 },
    { id: '3', role: 'user', content: 'Gambar part 4179155', timestamp: 2 },
    { id: '4', role: 'assistant', content: '...', timestamp: 3 },
    { id: '5', role: 'user', content: 'Kit seal arm,,coba kirim part number sm gambarny', timestamp: 4 },
    { id: '6', role: 'assistant', content: '...', timestamp: 5 },
  ];
  const rqArm = resolveQuestion('Mna part numberny', hDed, 'ZX200-5G');
  t(!rqArm.text.includes('4179155') && !rqArm.text.includes('main pump') && rqArm.text.includes('Kit seal arm'),
    '"Mna part numberny" hanya mewarisi topik Kit seal arm, tidak terseret 4179155/main pump', rqArm.text);
  t(!isMultiAspectQuery('Kit seal arm,,coba kirim part number sm gambarny'),
    '"part number sm gambarny" tidak dianggap multi-aspek RAG');

  // Kasus produksi 17 Nov 20:03–20:34 WIB: "inner part ... dan harganya", chip gambar urai, dan isolasi fungsi dari riwayat harga
  const qInner = planFigureQuery('Kirim gambar inner part main pump dan harganya', [], true, false);
  t(!!qInner && qInner.hints.parts === true && qInner.terms.includes('main pump') && !qInner.terms.some(w => /inner|harga/.test(w)),
    '"Kirim gambar inner part main pump dan harganya" → bersih dari inner/harga + hints.parts', JSON.stringify(qInner?.terms));

  let sawIntentHistoryLen = -1;
  let sentFlowPrompt = '';
  const { d: dFlow } = mockDeps([[{ text: 'Flow combiner valve menggabungkan aliran Pump 1 dan Pump 2.', usageMetadata: USAGE }]], {
    generate: async body => {
      sawIntentHistoryLen = (body.contents?.[0]?.parts?.[0]?.text ?? '').includes('Cek harga bucket') ? 1 : 0;
      return { candidates: [{ content: { parts: [{ text: '{"shouldSearch":true,"searchType":"parts","optimizedQuery":"flow combiner valve function"}' }] } }] };
    },
    embed: async () => new Array(3072).fill(0.01),
    rerank: async (_q, docs) => ({ results: docs.map((_, index) => ({ index, score: 0.9 })), source: 'google' }),
    supabase: {
      rpc: async () => ({ data: [{ id: 8343, similarity: 0.9, content: 'Section: CONTROL VALVE - FLOW COMBINER VALVE\nModel: ZX200-5G\nKategori: OPERATIONAL PRINCIPLE\n\nFlow combiner valve combines oil from Pump 1 and Pump 2.', metadata: { Model: 'ZX200-5G', Kategori: 'OPERATIONAL PRINCIPLE' } }], error: null }),
      from: () => { const qb = { select: () => qb, or: () => qb, contains: () => qb, ilike: () => qb, eq: () => qb, in: () => qb, not: () => qb, limit: async () => ({ data: [] }), then: r => Promise.resolve({ data: [] }).then(r) }; return qb; },
    },
  });
  const origFlowStream = dFlow.stream;
  dFlow.stream = async (body, model, onChunk, opts) => { sentFlowPrompt = JSON.stringify(body.contents.at(-1)); return origFlowStream(body, model, onChunk, opts); };
  await runWithDeps(dFlow, () => generateResponseStream('ZX200-5G', 'Teknisi', H('Cek harga bucket'), 'Carikan fungsi flow combiner', () => {}));
  t(sawIntentHistoryLen === 0 && /FLOW COMBINER VALVE/.test(sentFlowPrompt),
    '"Carikan fungsi flow combiner" sesudah "Cek harga bucket" → cari Operational Principle, bukan Parts Catalog', `${sawIntentHistoryLen}`);

  // 7 sumber: skematik aki tidak boleh dibelokkan ke Operator Manual, & legenda Workshop ikut ke prompt
  const qAkiWire = planFigureQuery('skematik battery', [], false, false);
  t(!!qAkiWire && !qAkiWire.hints.upkeep && !rpcTerms(qAkiWire).includes('#operator'),
    '"skematik battery" tidak masuk kategori perawatan (#operator)', JSON.stringify(qAkiWire?.hints));
  const noteWs = figurePromptNote({
    trigger: 'explicit',
    figures: [{ id: 'w1', title: 'Disassembly of Swing Motor — langkah 2', kind: 'component', docName: 'WM', kategori: 'WORKSHOP MANUAL', pageNum: 12, storagePath: 'w.webp', width: 800, height: 600, legend: '1- Housing; 2- Rotor; ST 1460' }],
    more: [],
  }, true);
  t(/Legenda resmi gambar.*ST 1460/.test(noteWs), 'figurePromptNote menyertakan legenda gambar Workshop/Troubleshooting');

  // Regresi audit 22:00 WIB: foto unit, desain unit, "Cari lagi.", & "Ada gambar cara pngecekanny" setelah keluhan baru
  const qFoto = planFigureQuery('Foto unitny', [{ role: 'user', content: 'Coba kirim keunggulan desain unitnya', timestamp: 1 }]);
  t(!!qFoto && qFoto.trigger === 'explicit' && qFoto.terms.includes('brosur') && qFoto.hints.photo === true,
    '"Foto unitny" sesudah "keunggulan desain" → langsung cari foto brosur unit', JSON.stringify(qFoto));
  const qDesain = planFigureQuery('Klo untuk desain unitny kirim gambarny', H('Coba kirim jangkauan unitnya'));
  t(!!qDesain && qDesain.terms.includes('desain') && qDesain.hints.photo === true,
    '"Klo untuk desain unitny kirim gambarny" → cari gambar/foto desain brosur', JSON.stringify(qDesain));
  const qCariLagi = planFigureQuery('Cari lagi.', H('Cek detail gambar travel device.'));
  t(!!qCariLagi && qCariLagi.trigger === 'followup' && qCariLagi.terms.includes('travel'),
    '"Cari lagi." bertitik sesudah tanya gambar tetap dianggap ulangi gambar', JSON.stringify(qCariLagi));

  const histSwing = [
    { role: 'user', content: 'Cek part number kit seal center joint', timestamp: 1 },
    { role: 'assistant', content: 'Kit seal center joint YB00003778.', timestamp: 2 },
    { role: 'user', content: 'Gambar sama harganya', timestamp: 3 },
    { role: 'assistant', content: 'Gambar urai JOINT;CENTER terlampir.', timestamp: 4 },
    { role: 'user', content: 'Ynit tidak mau swing', timestamp: 5 },
    { role: 'assistant', content: 'Cek sesuai Troubleshooting S-1.', timestamp: 6 },
  ];
  const qCekSwing = planFigureQuery('Ada gambar cara pngecekanny', histSwing);
  t(!!qCekSwing && qCekSwing.trigger === 'followup' && qCekSwing.terms.includes('swing') && !qCekSwing.terms.includes('pngecekan') && qCekSwing.hints.test === true && !qCekSwing.terms.includes('center'),
    '"Ada gambar cara pngecekanny" setelah "Ynit tidak mau swing" → cek swing (#troubleshooting), bukan center joint', JSON.stringify(qCekSwing));

  let sawSwingLeak = false;
  const { d: dSwing } = mockDeps([[{ text: 'Langkah pengecekan swing S-1.', usageMetadata: USAGE }]], {
    generate: async body => {
      const txt = (body.contents?.[0]?.parts?.[0]?.text ?? '');
      if (txt.includes('center joint')) sawSwingLeak = true;
      return { candidates: [{ content: { parts: [{ text: '{"shouldSearch":true,"searchType":"technical","optimizedQuery":"swing troubleshooting check procedure"}' }] } }] };
    },
    embed: async () => new Array(3072).fill(0.01),
    rerank: async (_q, docs) => ({ results: docs.map((_, index) => ({ index, score: 0.9 })), source: 'google' }),
    supabase: {
      rpc: async () => ({ data: [{ id: 9001, similarity: 0.9, content: 'Section: TROUBLESHOOTING S-1 - Swing is slow or unmoving\nModel: ZX200-5G\nKategori: TROUBLESHOOTING\n\nLangkah 1 cek MPDr.', metadata: { Model: 'ZX200-5G', Kategori: 'TROUBLESHOOTING' } }], error: null }),
      from: () => { const qb = { select: () => qb, or: () => qb, contains: () => qb, ilike: () => qb, eq: () => qb, in: () => qb, not: () => qb, limit: async () => ({ data: [] }), then: r => Promise.resolve({ data: [] }).then(r) }; return qb; },
    },
  });
  await runWithDeps(dSwing, () => generateResponseStream('ZX200-5G', 'Teknisi', histSwing, 'Ada gambar cara pngecekanny', () => {}));
  t(!sawSwingLeak, '"Ada gambar cara pngecekanny" tidak mewarisi "center joint" dari turn awal');

  const ketik = [['Gmbatny kirim', /^gambarnya kirim$/], ['Kitimkn sy gambat inner parts', /^kirimkan saya gambar inner parts$/], ['Mna gmbarny', /gambarnya$/],
    ['Cara pemasanagn valve', /pemasangan valve/], ['Plate valve mksudny', /maksudnya/], ['Cek dara ec motor', /Cek data ec motor/], ['sklian hargany', /^sekalian/]];
  t(ketik.every(([a, re]) => re.test(normalisasiKetik(a))), 'salah ketik teknisi 18 Nov dibetulkan (gmbat/gambat/gmbarny/kitimkn/sy/mksud/dara/sklian/pemasanagn)', JSON.stringify(ketik.map(([a]) => normalisasiKetik(a))));
  const aman = 'travel kiri lambat crank pilot plate pressure delay lever light fuse kit seal data relay lock swing boom monitor cabin hose filter regulator solenoid pemanasan peralatan kanan dari kata'.split(' ');
  t(aman.every(w => normalisasiKetik(w) === w), 'istilah teknis & kata biasa tidak ikut "dibetulkan"', JSON.stringify(aman.filter(w => normalisasiKetik(w) !== w)));
  t(planFigureQuery('Mna gmbarny', H('Kitimkn sy gambat inner parts arm regenerative dan fungsiny'))?.terms.includes('regenerative'), '"Mna gmbarny" = susulan gambar (dulu jadi istilah "gmbar")');
  const kitim = planFigureQuery('Kitimkn sy gambat inner parts arm regenerative dan fungsiny', []);
  t(kitim?.trigger === 'explicit' && !kitim.terms.some(x => /kitim|gambat|^sy$/.test(x)) && !rpcTerms(kitim).includes('gambar urai'), 'permintaan gambar salah ketik dikenali; "gambar urai" tidak membanjiri pencarian saat juga minta fungsi', JSON.stringify(kitim && rpcTerms(kitim)));

  const pin = planFigureQuery('pinnya di kabelnya', H('cek pin di ec motor'), false, true);
  t(pin?.terms.includes('stepping'), 'susulan "pinnya di kabelnya" mewarisi komponen (EC motor) dari pertanyaan sebelumnya', JSON.stringify(pin?.terms));
  const plate = planFigureQuery('Plate valve mksudny', H('Cara pemasanagn valve pada main pump'), false, true);
  t(plate?.hints.procedure && plate.terms.includes('plate') && plate.terms.includes('pump'), 'klarifikasi "…maksudnya" mewarisi niat pemasangan + istilah main pump', JSON.stringify(plate && { terms: plate.terms, proc: plate.hints.procType }));
  const relay = planFigureQuery('lokasi relay dimana', H('cara kerja starting circuit'), false, true);
  t(relay?.hints.letak && !relay.hints.kerja, 'niat sendiri (letak) tidak ditimpa niat pertanyaan lalu (cara kerja)');
  t(planFigureQuery('Ynit tidak mau swing', H('Gambar sama harganya'), false, true)?.hints.parts !== true, 'keluhan baru tidak mewarisi niat parts dari turn sebelumnya');
  t(planFigureQuery('Beratny brpa', H('Gambar travel device'), false, true) === null, '"Beratny brpa" bukan permintaan gambar');
  t(planFigureQuery('Cara pemasanagn valve pada main pump', [], false, true)?.hints.procType === 'Pemasangan', '"pemasangan" menerima Assembly maupun Installation');

  const wsRow = (title) => ({ ...op(title, ['valve plate', 'pump device', 'main pump']), kategori: 'WORKSHOP MANUAL', doc_name: 'Workshop Manual ZX200-5G', pn_hit: false, lex_rank: 0.5, trgm_sim: 0.8, cos_sim: null });
  const pemasangan = selectFigures(plate, [wsRow('Assembly of Pump Device — langkah 36: Insert pins (61) of valve plate (62) into the hole (Pump Device)'), wsRow('Removal of Pump Device — langkah 2: Remove valve plate cover (Pump Device)')]);
  t(/^Assembly of Pump Device/.test(pemasangan.figures[0]?.title ?? ''), '"pemasangan valve plate" mendahulukan gambar Assembly', JSON.stringify(pemasangan.figures.map(f => f.title)));

  const row = (title, kategori, kind = 'component', keywords = []) => ({ ...op(title, keywords), kategori, kind, pn_hit: false, lex_rank: 0.5, trgm_sim: 0.8, cos_sim: null });
  const kon = planFigureQuery('mna gambar konektor monitor', []);
  const konR = selectFigures(kon, [row('Monitor Display (Operator)', 'OPERATOR MANUAL', 'component', ['monitor']), row('Foto: Layar monitor', 'BROCHURE', 'photo', ['monitor']), row('Konektor MONITOR CONTROLLER A', 'Circuit Diagram', 'connector', ['monitor', 'konektor'])]);
  t(konR.figures.length === 1 && /Konektor MONITOR/.test(konR.figures[0].title) && !(konR.suggestions ?? []).some(s => /BROCHURE|OPERATOR/.test(s.kategori)), 'permintaan konektor: tanpa gambar Operator Manual / foto brosur', JSON.stringify(konR.figures.map(f => f.title)));
  const start = planFigureQuery('cara kerja starting circuit', []);
  const startR = selectFigures(start, [row('Before Starting Engine', 'OPERATOR MANUAL', 'component', ['starting']), row('Starting Circuit (Key Switch: START) (Electrical System)', 'OPERATIONAL PRINCIPLE', 'component', ['starting circuit'])]);
  t(startR.figures.every(f => f.kategori !== 'OPERATOR MANUAL') && !(startR.suggestions ?? []).some(s => s.kategori === 'OPERATOR MANUAL'), 'cara kerja circuit: Operator Manual ("Before Starting Engine") tidak ikut');
  const jangkau = planFigureQuery('Coba kirim jangkauan unitnya', [], false, true);
  const jR = selectFigures({ ...jangkau, model: 'ZX200-5G' }, [row('Working Ranges (Grouser shoe)', 'OPERATOR MANUAL', 'component', ['jangkauan']), row('ZX210K-5G, 210LCK-5G (Specifications)', 'OPERATIONAL PRINCIPLE', 'component', ['jangkauan kerja'])]);
  t(![...jR.figures, ...(jR.suggestions ?? [])].some(f => /ZX210K/.test(f.title)), 'gambar spesifikasi varian lain (ZX210K) tidak ditawarkan untuk ZX200-5G');
  const cj = planFigureQuery('gambar center joint', []);
  const cjR = selectFigures(cj, [row('Center Joint (Others (Undercarriage))', 'OPERATIONAL PRINCIPLE', 'component', ['center joint']), row('Front Joint Pins --- 500 hours (A. GREASING)', 'OPERATOR MANUAL', 'component', ['joint', 'greasing'])]);
  t(!(cjR.suggestions ?? []).some(s => /Front Joint/.test(s.title)), 'chip wajib memuat semua kata inti: "center joint" tidak menawarkan "Front Joint Pins"');

  const swingQ = planFigureQuery('unit tidak mau swing', [], false, true);
  const swingPool = [row('Outline (Swing Device)', 'OPERATIONAL PRINCIPLE', 'component', ['swing']), row('Swing System Troubleshooting (Troubleshooting B)', 'TROUBLESHOOTING', 'component', ['swing'])];
  const swingRes = { trigger: 'auto', figures: selectFigures(swingQ, swingPool).figures, more: [], pool: swingPool, query: swingQ };
  const sesuai = sesuaikanKonteks(swingRes, { teks: `unit tidak mau swing\n${konteksDariRag('Section: TROUBLESHOOTING B - S-1 Swing is slow or unmoving.\nModel: ZX200-5G')}`, jawaban: 'Kita cek sesuai troubleshooting S-1: pilot pressure swing dulu…' }, true);
  t(/Swing System Troubleshooting/.test(sesuai.figures[0]?.title ?? ''), 'gambar otomatis mengikuti section data manual yang dipakai jawaban (S-1 → Swing System Troubleshooting)', JSON.stringify(sesuai.figures.map(f => f.title)));
  const meleset = sesuaikanKonteks({ ...swingRes, figures: swingRes.figures }, { teks: 'unit tidak mau swing', jawaban: 'Cek fuse dan relay R6 dulu, lalu ukur tegangan di konektor.' }, true);
  t(meleset.figures.length === 0, 'gambar otomatis yang tidak nyambung dengan isi jawaban tidak ditempel', JSON.stringify(meleset.figures.map(f => f.title)));
  const travelQ = planFigureQuery('Cek cara bongkar travel motor', []);
  const step = (n) => row(`Disassembly of Travel Motor — langkah ${n}: Remove part (${n}) (Travel Device)`, 'WORKSHOP MANUAL', 'component', ['travel motor']);
  const stepRes = selectFigures(travelQ, [row('Disassembly of Travel Motor (Travel Device)', 'WORKSHOP MANUAL', 'component', ['travel motor']), step(7), step(11), step(17), row('Disassembly of Travel Device — langkah 11: Remove bearing nut (Travel Device)', 'WORKSHOP MANUAL', 'component', ['travel motor'])]);
  t((stepRes.suggestions ?? []).filter(s => /^Disassembly of Travel Motor — langkah/.test(s.title)).length <= 1, 'chip langkah prosedur yang sama tidak kembar 3×', JSON.stringify(stepRes.suggestions?.map(s => s.title)));

  return done();
};
