const {
  analyzeIntent, isMultiAspectQuery, drawingOnlyRequest, exactPartRows, fetchHexParts,
  findComponentWeight, rankAndSelect, resolvePartsQuery, selectFigures, figurePromptNote,
  CATATAN_GAMBAR_MENYUSUL, MAX_PHOTO_FIGURES, generateResponse, generateResponseStream,
  runWithDeps, mockDeps, suite, USAGE,
} = require('../helpers.cjs');

function mockSb(rows, calls = []) {
  const q = {
    select() { return q; },
    contains(c, v) { calls.push(['contains', c, v]); return q; },
    ilike(c, v) { calls.push(['ilike', c, v]); return q; },
    or(v) { calls.push(['or', v]); return q; },
    filter(c, op, v) { calls.push(['filter', c, op, v]); return q; },
    limit() { return q; },
    then(r) { return Promise.resolve({ data: rows, error: null }).then(r); },
  };
  return { from: () => q, rpc: () => Promise.resolve({ data: [], error: null }) };
}

const fig = (over) => ({
  id: over.title, kind: 'exploded', title: over.title, fig_code: null, doc_name: 'Parts Catalog',
  kategori: 'PARTS CATALOG', page_num: 263, storage_path: over.title + '.webp', part_numbers: [],
  keywords: [], caption: '', width: 800, height: 600, focus: null, legend: null,
  pn_hit: false, lex_rank: 0.5, trgm_sim: 0.8, cos_sim: null, ...over,
});

module.exports = async function () {
  const { t, done } = suite('optimasi retrieval & gambar: audit Nov 2026');

  {
    const { d } = mockDeps([[]], {
      generate: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ shouldSearch: true, searchType: 'technical', optimizedQuery: 'general specification' }) }] } }] }),
    });
    const r = await runWithDeps(d, () => analyzeIntent('Please let me know the general specification of ZX200-5G', []));
    t(r.optimizedQuery === 'machine specifications operating weight dimensions engine power', `general specification diperluas jadi spec unit (${r.optimizedQuery})`);
  }

  {
    const specDoc = 'Section: SPECIFICATIONS\nOperating weight: 19800 kg\nEngine power: 125 kW';
    const boilerDoc = 'Section: GENERAL INFORMATION - REPAIR INSTRUCTIONS\nAlways keep the workplace clean and organize tools.';
    const numDoc = 'Section: MACHINE DIMENSIONS\nOverall width: 2800 mm';
    const { d } = mockDeps([[]], { rerank: async () => ({ results: [{ index: 0, score: 0.82 }], source: 'google' }) });
    const r1 = await runWithDeps(d, () => rankAndSelect('machine specifications', [specDoc, boilerDoc], [boilerDoc], true, false, 1, 10));
    t(!r1.content.includes('REPAIR INSTRUCTIONS') && r1.confidence === 'high', 'keyword pin tidak menyisipkan boilerplate non-numerik dan mempertahankan confidence high');
    const r2 = await runWithDeps(d, () => rankAndSelect('machine specifications', [specDoc, numDoc], [numDoc], true, false, 1, 10));
    t(r2.content.includes('2800 mm'), 'keyword pin tetap menyisipkan chunk numerik bersatuan');
  }

  {
    t(!isMultiAspectQuery('PN and price for kit seal center joint'), 'PN and price satu komponen tetap jalur parts tunggal');
    t(!isMultiAspectQuery('cek part number dan harga seal kit swing motor'), 'part number dan harga satu komponen tidak dipecah');
    t(!isMultiAspectQuery('harga dan PN turbocharger'), 'harga dan PN satu komponen tidak dipecah');
    t(isMultiAspectQuery('PN dan harga seal kit swing motor serta beratnya'), 'PN+harga ditambah atribut spec (berat) tetap multi-aspek');
    t(isMultiAspectQuery('harga filter oli dan filter solar'), 'dua komponen terpisah tetap multi-aspek');
  }

  {
    const kcmDashed = { id: 1, content: 'Section: HYDRAULICS\n 01 47131-21800 SEAL KIT 1', metadata: { Model: 'KCM 60ZV', Kategori: 'PARTS CATALOG' } };
    const kcmPlain = { id: 2, content: 'Section: HYDRAULICS\n 01 4713121800 SEAL KIT 1', metadata: { Model: 'KCM 60ZV', Kategori: 'PARTS CATALOG' } };
    const kcmYz = { id: 3, content: 'Section: TURBO\n 01 | YZ1144003890 | TURBOCHARGER | qty:1', metadata: { Model: 'KCM 60ZV', Kategori: 'ENGINE PARTS CATALOG' } };
    const zwDashed = { id: 4, content: 'Section: VALVE\n 01 | 263E7-17091 | VALVE | qty:1', metadata: { Model: 'ZW140', Kategori: 'PARTS CATALOG' } };
    const calls = [];
    const { d } = mockDeps([[]], { supabase: mockSb([kcmDashed, kcmYz, zwDashed], calls) });
    const h1 = await runWithDeps(d, () => exactPartRows('4713121800', 'KCM 60ZV'));
    t(h1.length === 1 && h1[0].content.includes('47131-21800'), 'KCM PN tanpa strip cocok ke baris berstrip');
    const h2 = await runWithDeps(d, () => exactPartRows('1144003890', 'KCM 60ZV'));
    t(h2.length === 1 && h2[0].content.includes('YZ1144003890'), 'KCM engine PN tanpa YZ cocok ke baris YZ');
    const h3 = await runWithDeps(d, () => exactPartRows('263E717091', 'ZW140'));
    t(h3.length === 1 && h3[0].content.includes('263E7-17091'), 'ZW PN tanpa strip cocok ke baris berstrip');
    const { d: dPlain } = mockDeps([[]], { supabase: mockSb([kcmPlain]) });
    const h4 = await runWithDeps(dPlain, () => exactPartRows('47131-21800', 'KCM 60ZV'));
    t(h4.length === 1 && h4[0].content.includes('4713121800'), 'KCM PN berstrip cocok ke baris tanpa strip');
  }

  {
    const origFetch = global.fetch;
    global.fetch = async url => {
      const q = decodeURIComponent(url.split('query=')[1]);
      const db = {
        '1144003890': [{ name: '1144003890', short_description: 'TURBOCHARGER', price: { amount: '32500000.0000' } }],
        '26418-82071': [{ name: '26418-82071', short_description: 'LEVER', price: { amount: '9372279.0000' } }],
      };
      return { ok: true, headers: { get: () => 'application/json' }, json: async () => ({ products: { data: db[q] ?? [] } }) };
    };
    try {
      const yz = await fetchHexParts('YZ1144003890');
      t(yz.length === 1 && yz[0].pn === 'YZ1144003890' && yz[0].harga === 'Rp 32.500.000', 'hexindoparts otomatis lepas prefix YZ untuk PN engine KCM');
      const dash = await fetchHexParts('2641882071');
      t(dash.length === 1 && dash[0].pn === '2641882071' && dash[0].harga === 'Rp 9.372.279', 'hexindoparts mencoba varian 5-5 berstrip bila input tanpa strip');
    } finally {
      global.fetch = origFetch;
    }
  }

  {
    const { d } = mockDeps([[]]);
    const r = await runWithDeps(d, () => resolvePartsQuery('YA00027037\nLanjutan teknisi: seal kit tidak ada', [], 'ZX200-5G'));
    t(r.type === 'rag_canned' && r.text.includes('**seal kit tidak ada**') && !r.text.includes('YA00027037'), 'template tidak-ketemu memakai giliran terbaru, bukan PN giliran lama');
  }

  {
    const calls = [];
    const PUMP = { id: 7556, content: 'Section: PUMP DEVICE - REMOVAL & INSTALLATION\nCAUTION: Pump device (17) weight: 170 kg (375 lb)', metadata: { Model: 'ZX200-5G', Kategori: 'WORKSHOP MANUAL' } };
    const { d } = mockDeps([[]], { supabase: mockSb([PUMP], calls) });
    const w1 = await runWithDeps(d, () => findComponentWeight('ZX200-5G', 'berapa berat main pump', ''));
    const w2 = await runWithDeps(d, () => findComponentWeight('ZX200-5G', 'berat pompa utama', ''));
    t(w1 === PUMP.content && w2 === PUMP.content && calls.some(c => c[0] === 'ilike' && c[2] === '%pump%device%weight%'), 'findComponentWeight memetakan main pump / pompa utama ke pump device');
  }

  {
    let usedWeb = null;
    const PUMP = { id: 7556, content: 'Section: PUMP DEVICE - REMOVAL & INSTALLATION\nCAUTION: Pump device (17) weight: 170 kg (375 lb)', metadata: { Model: 'ZX200-5G', Kategori: 'WORKSHOP MANUAL' } };
    const LOW_DOC = { id: 7001, content: 'Section: HYDRAULIC SYSTEM\nGeneral outline.', metadata: { Model: 'ZX200-5G', Kategori: 'OPERATIONAL PRINCIPLE' } };
    const { d } = mockDeps([[{ text: 'Berat pump device 170 kg.', usageMetadata: USAGE, finishReason: 'STOP' }]], {
      supabase: {
        ...mockSb([PUMP]),
        rpc: async () => ({ data: [{ ...LOW_DOC, similarity: 0.7 }], error: null }),
      },
      embed: async () => [0.1],
      rerank: async (_q, docs) => ({ results: docs.map((_, i) => ({ index: i, score: 0.05 })), source: 'google' }),
      generate: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ shouldSearch: true, searchType: 'technical', optimizedQuery: 'pump device weight' }) }] } }] }),
    });
    const origStream = d.stream;
    d.stream = (body, model, cb, opts) => { usedWeb = opts?.enableGoogleSearch === true; return origStream(body, model, cb, opts); };
    delete process.env.WEB_PELENGKAP;
    await runWithDeps(d, () => generateResponseStream('ZX200-5G', 'Alvianur', [], 'berapa berat main pump', () => {}));
    t(usedWeb === false && d.meta.route === 'rag_found' && d.meta.confidence === 'medium', 'extra literal (berat/standar/simtom) menaikkan low → medium sehingga rag_web tidak terpicu percuma');
  }

  {
    const tools = [];
    let promptSent = '';
    const SAG = { id: 7400, content: 'Section: TRACK SAG ADJUSTMENT\nStandard track sag: 300 to 335 mm.', metadata: { Model: 'ZX200-5G', Kategori: 'OPERATOR MANUAL' } };
    const { d } = mockDeps([[{ text: 'Standar track sag 300-335 mm.', usageMetadata: USAGE, finishReason: 'STOP' }]], {
      supabase: { ...mockSb([SAG]), rpc: async () => ({ data: [{ ...SAG, similarity: 0.85 }], error: null }) },
      embed: async () => [0.1],
      rerank: async () => ({ results: [{ index: 0, score: 0.85 }], source: 'google' }),
      generate: async body => {
        const sys = body?.systemInstruction?.parts?.[0]?.text ?? '';
        const text = sys.includes('TEPAT 2 baris')
          ? 'PN: NONE\nCOMPONENT: NONE\nTOPIC: track sag adjustment specification'
          : sys.includes('You read a technician')
            ? JSON.stringify({ shouldSearch: true, searchType: 'technical', optimizedQuery: 'track sag adjustment specification' })
            : 'NONE';
        return { candidates: [{ content: { parts: [{ text }] } }], usageMetadata: USAGE };
      },
    });
    const origStream = d.stream;
    d.stream = (body, model, cb, opts) => {
      promptSent = JSON.stringify(body.contents.at(-1));
      return origStream(body, model, cb, opts);
    };
    await runWithDeps(d, () => generateResponse('ZX200-5G', 'Alvianur', [], 'Cek', [{ mimeType: 'image/jpeg', data: '/9j/AAAA' }], () => {}, e => { if (e.type === 'tool_call') tools.push(e.tool); }));
    t(tools.includes('search_technical_manual') && promptSent.includes('300 to 335 mm'), 'foto berisi soal teks/halaman manual (TOPIC:) memicu pencarian manual');
  }

  {
    for (const s of ['Ngga ad gmbrnya', 'Give me the detail picture', 'show me the diagram please', 'mana gmbrny', 'kirim gambarnya dong', 'ngga muncul gambarnya', 'kenapa gambarnya tidak tampil', 'the picture is not showing']) {
      t(drawingOnlyRequest(s), `drawingOnlyRequest cocok: "${s}"`);
    }
    for (const s of ['Foto unitny', 'Monitor on cuma tidak ada gambarnya', 'kirim gambar fuse box']) {
      t(!drawingOnlyRequest(s), `drawingOnlyRequest tidak salah cocok: "${s}"`);
    }
  }

  {
    const photos = [
      fig({ kind: 'photo', kategori: 'BROCHURE', title: 'Foto: ZAXIS 210K (versi Demolition K-Series) tampak samping', keywords: ['foto unit'] }),
      fig({ kind: 'photo', kategori: 'BROCHURE', title: 'Foto: ZAXIS 210H (versi Heavy-Duty H-Series) tampak samping', keywords: ['foto unit'] }),
      fig({ kind: 'photo', kategori: 'BROCHURE', title: 'Foto: Pabrik Hitachi Construction Machinery — R&D', keywords: ['foto unit'] }),
      ...Array.from({ length: 14 }, (_, i) => fig({ kind: 'photo', kategori: 'BROCHURE', title: `Foto: ZX200-5G tampak samping ${i + 1}`, keywords: ['foto unit'] })),
    ];
    const r = selectFigures({ show: 'explicit', purpose: 'foto_unit', component: '', system: '', partNumbers: [], optional: false, fullSheet: false }, photos, 'ZX200-5G');
    t(r.figures.length === MAX_PHOTO_FIGURES && MAX_PHOTO_FIGURES === 12, `galeri foto unit dibatasi ${MAX_PHOTO_FIGURES} foto`);
    t(!r.figures.some(f => /210[KH]/.test(f.title)), 'ZAXIS 210K dan ZAXIS 210H diblokir untuk ZX200-5G');
    t(!r.figures.slice(0, 12).some(f => /Pabrik Hitachi/.test(f.title)), 'foto pabrik kalah prioritas dari foto unit ZX200-5G');
  }

  {
    const td = fig({ title: 'TRAVEL DEVICE — gambar urai (hal. 203)', page_num: 263, keywords: ['travel device', 'final drive', 'travel'] });
    const alarm = fig({ title: 'TRAVEL MOTION ALARM DEVICE (2) — gambar urai (hal. 121)', page_num: 169, keywords: ['travel', 'alarm travel'] });
    const rDevice = selectFigures({ show: 'explicit', purpose: 'urai', component: 'travel device', system: 'hidrolik', partNumbers: [], optional: false, fullSheet: false }, [alarm, td], 'ZX48U-5A');
    t(rDevice.figures.length === 1 && rDevice.figures[0].title === td.title && !rDevice.suggestions?.length, 'TRAVEL MOTION ALARM DEVICE tidak ikut saat mencari travel device');
    const rAlarm = selectFigures({ show: 'explicit', purpose: 'urai', component: 'travel alarm', system: 'listrik', partNumbers: [], optional: false, fullSheet: false }, [alarm, td], 'ZX48U-5A');
    t(rAlarm.figures.length === 1 && rAlarm.figures[0].title === alarm.title, 'TRAVEL MOTION ALARM DEVICE tetap muncul saat mencari travel alarm');
    const note = figurePromptNote(rDevice);
    t(note.includes('hal. 203') && !note.includes('hal. 263'), 'figurePromptNote tidak menggandakan nomor halaman PDF saat judul sudah memuat hal.');
    t(/berbasis teks/.test(CATATAN_GAMBAR_MENYUSUL), 'CATATAN_GAMBAR_MENYUSUL melarang klaim berbasis teks');
  }

  {
    let sent = '';
    const tdOp = fig({ kind: 'component', kategori: 'OPERATIONAL PRINCIPLE', title: 'Outline — Outline (Travel Device)', page_num: 225, keywords: ['travel device', 'final drive', 'travel'] });
    const { d } = mockDeps([[{ text: 'Berikut diagram travel device.', usageMetadata: USAGE, finishReason: 'STOP' }]], {
      supabase: {
        ...mockSb([]),
        rpc: async fn => ({ data: fn === 'match_manual_figures' ? [tdOp] : [{ id: 1, similarity: 0.8, content: 'Section: TRAVEL DEVICE\nWeight: 55 kg', metadata: { Model: 'ZX48U-5A', Kategori: 'WORKSHOP MANUAL' } }], error: null }),
      },
      embed: async () => [0.1],
      rerank: async () => ({ results: [{ index: 0, score: 0.8 }], source: 'google' }),
      figures: { enabled: true, auto: true },
      generate: async body => {
        const sys = body?.systemInstruction?.parts?.[0]?.text ?? '';
        const text = /OFFICIAL MANUAL FIGURE/.test(sys)
          ? JSON.stringify({ show: 'none', purpose: 'umum', component: '', system: '', partNumbers: [], optional: false, fullSheet: false })
          : JSON.stringify({ shouldSearch: true, searchType: 'technical', optimizedQuery: 'travel device weight' });
        return { candidates: [{ content: { parts: [{ text }] } }] };
      },
    });
    const origStream = d.stream;
    d.stream = (body, model, cb, opts) => { sent = JSON.stringify(body.contents.at(-1)); return origStream(body, model, cb, opts); };
    const hist = [
      { role: 'user', content: 'berat travel device' },
      { role: 'assistant', content: 'Berat travel device 55 kg.' },
      { role: 'user', content: 'give me the detail picture' },
      { role: 'assistant', content: 'Here is the travel device diagram.' },
    ];
    await runWithDeps(d, () => generateResponseStream('ZX48U-5A', 'Alvianur', hist, 'mana gambarnya', () => {}));
    t(sent.includes('[BAHASA: Teknisi menulis dalam bahasa Indonesia') && !sent.includes('[LANGUAGE:'), 'susulan Indonesia sesudah giliran Inggris dijawab dalam bahasa Indonesia');
    t(d.meta.figures?.[0]?.title === tdOp.title && sent.includes('hanya meminta gambar'), 'permintaan gambar lanjutan tetap pulih menjadi explicit + travel device walau classifier mengembalikan none');
  }

  return done();
};
