const fs = require('fs');
const path = require('path');
const { potonganKatalog, cocokKatalog, petakanKatalog, pilihGambarKatalog, catatanKatalog, gabungGambarKatalog, lookupFigures,
  generateResponseStream, runWithDeps, mockDeps, suite, USAGE } = require('../helpers.cjs');

const FX = JSON.parse(fs.readFileSync(path.join(__dirname, '../fixtures', 'katalog-gambar-zx200.json'), 'utf8'));
const chunk = c => `Section: ${c.section}\nModel: ZX200-5G\nKategori: PARTS CATALOG\nDocument: ZX200-5G Parts Catalog\n\nParts List:\n${c.pns.map((p, i) => `      ${String(i + 1).padStart(2, '0')} | ${p.padEnd(18)} | PART | qty:1`).join('\n')}`;
const RAG = id => FX.chunks.filter(c => [].concat(id).includes(c.id)).map(chunk).join('\n\n---\n\n');
const FIGS = FX.figs.map(f => ({ ...f, kategori: 'PARTS CATALOG', fig_code: null, keywords: [], caption: '', width: 800, height: 600, focus: null, legend: null }));
const jawabLLM = text => ({ candidates: [{ content: { parts: [{ text }] } }] });
const INTENT = { show: 'helpful', purpose: 'urai', component: '', system: '', partNumbers: [], optional: false, fullSheet: false };

module.exports = async function () {
  const { t, done } = suite('Gambar urai Parts Catalog ikut chunk katalog yang dipakai jawaban');

  const pot = potonganKatalog(`${RAG([6679, 6681])}\n\n---\n\nSection: OH PACKAGE - Main Pump\nModel: ZX200-5G\nKategori: OH PACKAGE\n    1  YB00001703    BRG;Roll   2`);
  t(pot.length === 2 && pot[0].section === 'PUMP;UNIT' && pot[0].pns.includes('YB00001703'), 'hanya chunk PARTS CATALOG yang dibaca (OH PACKAGE diabaikan), PN dari kolom tabel', JSON.stringify(pot.map(p => p.section)));

  const engineRag = [
    'Section: CRANKSHAFT, PISTON', 'Model: ZX48U-5A', 'Engine: YANMAR 4TNV88-BPHBB',
    'Category: PARTS CATALOG', 'Catalog: ENGINE PARTS CATALOG', 'Parts List:',
    '       1 | YNM129604-21000 | CRANKSHAFT ASSY | qty:1',
  ].join('\n');
  const engine = { ...FIGS[0], title: 'Mesin Yanmar 4TNV88: CRANKSHAFT, PISTON — gambar urai (hal. 015)',
    kategori: 'ENGINE PARTS CATALOG', part_numbers: ['YNM12960421000'], storage_path: 'engine.webp' };
  const body = { ...engine, kategori: 'PARTS CATALOG', storage_path: 'body.webp' };
  const yanmar = petakanKatalog(potonganKatalog(engineRag), [body, engine]);
  for (const pn of ['YNM129604-21000', 'YNM12960421000']) {
    const refs = pilihGambarKatalog(yanmar, pn);
    t(refs.length === 1 && refs[0].storagePath === engine.storage_path, 'kutipan ' + pn + ' hanya memakai katalog mesin dari section Yanmar');
  }

  const fig = title => FIGS.find(f => f.title.startsWith(title));
  const cyl = FX.chunks.find(c => c.id === 6666);
  t(cocokKatalog(cyl.section, cyl.pns, fig('CYL.;ARM —')) > cocokKatalog(cyl.section, cyl.pns, fig('CYL.;BOOM (R) — gambar urai 1/2')),
    '"CYL.;ARM (WITH HOSE RUPTURE VALVE)" → gambar CYL.;ARM, bukan boom yang berbagi seal');
  const bucket = FX.chunks.find(c => c.id === 6672);
  const petaBucket = petakanKatalog([{ ...bucket, kategori: 'PARTS CATALOG' }], FIGS);
  t(/^CYL\.;BUCKET/.test(petaBucket[0]?.figures[0]?.title ?? ''), '"CYL.;BUCKET <K>" (kit) → gambar CYL.;BUCKET walau PN kit-nya juga ada di gambar boom', petaBucket[0]?.figures[0]?.title);
  t(cocokKatalog('AIR CONDITIONER UNIT', ['X1', 'X2', 'X3'], { title: 'ELECTRIC PARTS (5-2) — gambar urai (hal. 110)', part_numbers: ['X1', 'Y2', 'Y3'] }) === 0,
    'judul beda + PN sama cuma sedikit → tidak dianggap gambar section itu');

  const peta = petakanKatalog(potonganKatalog(RAG([6679, 6681, 6676, 6666, 6778])), FIGS);
  t(!peta.some(p => p.section === 'CAB (2)'), 'section tanpa gambar urai di arsip (CAB (2)) → tidak dipetakan');

  const regulator = pilihGambarKatalog(peta, 'Seal kit regulator `4455719` dan `YB00000330`, regulator assy `YB60000400` / `YB60000401`.');
  t(regulator.length === 2 && regulator.every(f => /^REGULATOR;PUMP/.test(f.title)) && new Set(regulator.map(f => f.pageNum)).size === 2,
    'jawaban mengutip PN regulator → 2 gambar REGULATOR;PUMP (regulator 1 & 2, halaman beda)', regulator.map(f => f.title).join(' | '));
  const assy = pilihGambarKatalog(peta, 'Main pump reman `YB60001225PI` PUMP-DEVICE Rp 132.640.480.');
  t(assy.length === 1 && /^PUMP DEVICE/.test(assy[0].title), 'PN reman bersufiks (YB60001225PI) cocok ke baris katalog YB60001225; PUMP DEVICE ada di 2 katalog → cukup satu gambar', assy.map(f => `${f.title} ${f.docName}`).join(' | '));
  const pump = pilihGambarKatalog(peta, '| `YB00001703` | BRG;Roll |\n| `2052956` | Rotor |');
  t(pump.length >= 1 && pump.every(f => /^PUMP;UNIT/.test(f.title)), 'PN rotor/bearing pump unit → gambar urai PUMP;UNIT (halaman yang memuat PN-nya)', pump.map(f => f.title).join(' | '));
  t(pilihGambarKatalog(peta, 'Main pump adalah pompa piston aksial bent-axis.').length === 0, 'jawaban tidak memakai data katalog (tanpa PN) → tanpa gambar katalog');
  const salahHalaman = { ...fig('CYL.;ARM —'), part_numbers: ['1111111'] };
  const tepatHalaman = { ...fig('CYL.;BUCKET —'), part_numbers: ['2222222'] };
  const halaman = [
    { section: 'CYL.;ARM', pns: ['2222222'], figures: [salahHalaman] },
    { section: 'CYL.;BUCKET', pns: ['2222222'], figures: [tepatHalaman] },
  ];
  t(pilihGambarKatalog(halaman.slice(0, 1), 'Gunakan PN `2222222`.').length === 0
    && pilihGambarKatalog(halaman, 'Gunakan PN `2222222`.')[0]?.storagePath === tepatHalaman.storage_path,
  'halaman tanpa PN yang dikutip dilewati dan tidak menutupi gambar dari halaman yang memuat PN itu');
  const banyak = pilihGambarKatalog(peta, FX.chunks.flatMap(c => c.pns.slice(0, 3)).map(p => `\`${p}\``).join(', '));
  t(banyak.length <= 4, `jumlah gambar katalog dibatasi (${banyak.length} ≤ 4)`);

  t(/GAMBAR URAI PARTS CATALOG/.test(catatanKatalog(peta)) && /JANGAN bilang gambarnya tidak tersedia/.test(catatanKatalog(peta)) && catatanKatalog([]) === '',
    'model diberi tahu gambar urai menyusul otomatis → tidak menulis "gambar belum ketemu"');

  const op = { id: 'op', title: 'Outline (Pump Device)', kind: 'component', kategori: 'OPERATIONAL PRINCIPLE', docName: 'OP', pageNum: 1, storagePath: 'op.webp', width: 1, height: 1 };
  const rpcPc = { id: 'pc', title: 'REGULATOR;PUMP — gambar urai (hal. 007)', kind: 'exploded', kategori: 'PARTS CATALOG', docName: 'PC', pageNum: 2, storagePath: 'lain.webp', width: 1, height: 1 };
  const gab = gabungGambarKatalog({ intent: { ...INTENT, show: 'explicit' }, figures: [rpcPc, op], more: [] }, assy, INTENT);
  t(gab.figures[0].storagePath === assy[0].storagePath && gab.figures.some(f => f.storagePath === 'op.webp') && !gab.figures.some(f => f.storagePath === 'lain.webp'),
    'gabung: gambar katalog yang dikutip menang atas tebakan gambar urai lain; gambar sumber lain (OP) tetap');
  t(gabungGambarKatalog(null, [], INTENT) === null && gabungGambarKatalog(null, assy, INTENT).figures.length === 1, 'tanpa hasil intent tetap bisa mengirim gambar katalog');

  {
    const rpc = [];
    const kandidat = { 'cab glass': [{ ...FIGS[0], id: 'g', title: 'Dimensions of Cab Glass', kategori: 'WORKSHOP MANUAL', kind: 'component', keywords: ['cab glass'], pn_hit: false, lex_rank: 0.3, trgm_sim: 0.9, cos_sim: null }] };
    const supabase = { rpc: async (_n, a) => { rpc.push(a); return { data: a.p_terms.length === 1 ? (kandidat[a.p_terms[0]] ?? []) : [], error: null }; } };
    const { d } = mockDeps([[]], { supabase });
    const it = { show: 'explicit', purpose: 'urai', component: 'cab glass', system: '', partNumbers: [], optional: false, fullSheet: false };
    const r = await runWithDeps(d, () => lookupFigures('ZX200-5G', it, new Array(3072).fill(0.1)));
    t(r.figures[0]?.title === 'Dimensions of Cab Glass', 'frasa "cab glass" dicari terpisah → tidak tenggelam oleh ratusan gambar "cab"/"gambar urai"', JSON.stringify(rpc.map(a => a.p_terms)));
    t(rpc.every(a => a.p_query_embedding === null), 'tahap pertama tanpa embedding (embedding membuat RPC 0,7–2,9 dtk → timeout)');
    rpc.length = 0;
    const r2 = await runWithDeps(d, () => lookupFigures('ZX200-5G', { ...it, component: 'wiper' }, new Array(3072).fill(0.1)));
    t(!r2.figures.length && rpc.some(a => a.p_query_embedding) && rpc.findIndex(a => a.p_query_embedding) >= rpc.length - 1, 'tak ada gambar dari kata → baru dicoba sekali lagi dengan embedding');
    let dipanggil = 0;
    const malas = async () => { dipanggil++; return new Array(3072).fill(0.1); };
    const r3 = await runWithDeps(d, () => lookupFigures('ZX200-5G', it, malas));
    t(r3.figures.length === 1 && dipanggil === 0, 'gambar ketemu dari kata → embedding tidak dihitung sama sekali (hemat ±0,45 dtk + kuota embedding)');
    await runWithDeps(d, () => lookupFigures('ZX200-5G', { ...it, component: 'wiper' }, malas));
    t(dipanggil === 1, 'embedding baru dihitung kalau kata-kata tidak menemukan gambar');
  }

  {
    const kirim = [];
    const regulator = FX.chunks.find(c => c.id === 6681);
    const DOC = { content: chunk(regulator), metadata: { Model: 'ZX200-5G', Kategori: 'PARTS CATALOG' } };
    const from = tabel => {
      const q = { _ov: [], _like: '', select: () => q, eq: () => q, contains: () => q, in: () => q, not: () => q, or: () => q, filter: () => q,
        ilike: (_c, v) => { q._like = v.replace(/%/g, '').toUpperCase(); return q; },
        overlaps: (_c, v) => { q._ov = v; return q; }, limit: () => q,
        then: r => r({ data: tabel === 'manual_figures'
          ? FIGS.filter(f => f.part_numbers.some(p => q._ov.includes(p)))
          : [DOC].filter(x => q._like && x.content.toUpperCase().includes(q._like)), error: null }) };
      return q;
    };
    const jawab = 'Seal kit regulator: `4455719` (Kit;Seal reg 1), pasangannya `YB00000330`.';
    const { d } = mockDeps([[]], {
      supabase: { from, rpc: async () => ({ data: [], error: null }) }, embed: async () => [0.1], figures: { enabled: true, auto: true },
      generate: async () => jawabLLM('{"show":"none","purpose":"umum","component":"","system":"","partNumbers":[],"optional":false}'),
      stream: async (body, _m, onChunk) => { kirim.push(JSON.stringify(body)); onChunk({ text: jawab, usageMetadata: USAGE, finishReason: 'STOP' }); },
    });
    await runWithDeps(d, () => generateResponseStream('ZX200-5G', 'Teknisi', [], 'harga 4455719', () => {}));
    t((d.meta.figures ?? []).some(f => /^REGULATOR;PUMP/.test(f.title)) && /katalog\d/.test(d.meta.figureTrigger ?? ''),
      'orkestrator: tanya PN → chunk katalog dipakai jawaban → gambar urai terkirim walau teknisi tidak minta gambar', `${d.meta.figureTrigger} ${(d.meta.figures ?? []).map(f => f.title).join(' | ')}`);
    t(/GAMBAR URAI PARTS CATALOG/.test(kirim.join('')), 'orkestrator: catatan gambar katalog ikut ke model');
    d.meta = {};
    kirim.length = 0;
    await runWithDeps(d, () => generateResponseStream('ZX200-5G', 'Teknisi', [], 'harga 4455719 tanpa gambar', () => {}));
    t(!d.meta.figures?.length && !/GAMBAR URAI PARTS CATALOG|MODE SUARA/.test(kirim.join('')), 'permintaan teks saja juga berlaku untuk gambar katalog otomatis');
  }

  return done();
};
