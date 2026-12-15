const {
  SYSTEM_PROMPT, SYSTEM_PROMPT_CASUAL, fastTechnicalQuery, fastPartsQuery, translateWorkshopQuery,
  findSymptomSections, resetSymptomIndex, searchPartsCatalog, lookupFigures, generateResponseStream,
  runWithDeps, mockDeps, suite, USAGE,
} = require('./helpers.cjs');

const NONE = { parts: false, fault: false, web: false, image: false };

function fakeSb(rows = [], rpcRows = []) {
  const q = {
    select() { return q; },
    contains() { return q; },
    ilike() { return q; },
    or() { return q; },
    filter() { return q; },
    eq() { return q; },
    overlaps() { return q; },
    limit() { return q; },
    in() { return q; },
    then(r) { return Promise.resolve({ data: rows, error: null }).then(r); },
  };
  return { from: () => q, rpc: async fn => ({ data: fn === 'match_manual_figures' ? [] : rpcRows, error: null }) };
}

module.exports = async function () {
  const { t, done } = suite('optimasi latensi, prompt compact & query intent');

  {
    const a = SYSTEM_PROMPT('ZX200-5G', false, NONE);
    const b = SYSTEM_PROMPT('ZW140', false, NONE);
    let common = 0;
    while (common < a.length && common < b.length && a[common] === b[common]) common++;
    const full = SYSTEM_PROMPT('ZX200-5G', false);
    const casual = SYSTEM_PROMPT_CASUAL('ZX200-5G', false);
    t(a.length < 17_500, `SYSTEM_PROMPT base terkompresi <17.5K (${a.length} chars)`);
    t(full.length < 26_000, `SYSTEM_PROMPT full terkompresi <26K (${full.length} chars)`);
    t(casual.length < 1_700, `SYSTEM_PROMPT_CASUAL terkompresi <1.7K (${casual.length} chars)`);
    t(common > 8_000, `prefix statis lintas model tetap >8K untuk Vertex cache (${common} chars)`);
  }

  {
    t(translateWorkshopQuery('harga dinamo starter').query === 'price starter motor' && translateWorkshopQuery('harga dinamo starter').allKnown, 'slang dinamo starter → starter motor');
    t(translateWorkshopQuery('harga dinamo cas').query === 'price alternator' && translateWorkshopQuery('harga dinamo cas').allKnown, 'slang dinamo cas → alternator');
    t(translateWorkshopQuery('torsi baut kepala silinder').query === 'bolt tightening torque cylinder head', 'frasa torsi baut kepala silinder → bolt tightening torque cylinder head');
    t(translateWorkshopQuery('harga kuku bucket').query === 'price bucket tooth', 'slang kuku bucket → bucket tooth');
    t(translateWorkshopQuery('part number stang seher').query === 'part number connecting rod', 'slang stang seher → connecting rod');
    t(translateWorkshopQuery('harga bospom').query === 'price fuel injection pump', 'slang bospom → fuel injection pump');
  }

  {
    t(fastTechnicalQuery('spesifikasi umum ZX200-5G') === 'machine specifications operating weight dimensions engine power', 'fast-path spesifikasi umum');
    t(fastTechnicalQuery('Please let me know the general specification of ZX200-5G') === 'machine specifications operating weight dimensions engine power', 'fast-path general specification English');
    t(fastTechnicalQuery('berapa berat main pump') === 'pump device weight', 'fast-path berat main pump → pump device weight');
    t(fastTechnicalQuery('berat swing motor') === 'swing motor weight', 'fast-path berat swing motor');
    t(fastTechnicalQuery('kapasitas oli mesin') === 'capacity engine oil', 'fast-path kapasitas oli mesin');
    t(fastTechnicalQuery('berapa track sag') === 'track sag adjustment specification', 'fast-path track sag');
    t(fastTechnicalQuery('standar cycle time') === 'cycle time operational performance standard', 'fast-path cycle time');
    t(fastTechnicalQuery('torsi baut cylinder head') === 'bolt tightening torque cylinder head', 'fast-path torsi baut cylinder head');
    t(fastTechnicalQuery('bagaimana kondisinya swing motor') === null, 'pertanyaan terbuka tetap lewat analyzeIntent');
    t(fastTechnicalQuery('berapa berat swing motor dan travel motor') === null, 'pertanyaan multi/konjungsi tidak masuk fast-path');
    t(fastTechnicalQuery('bandingkan tekanan pompa 1 vs pompa 2') === null, 'pertanyaan perbandingan tetap lewat analyzeIntent');
    t(fastTechnicalQuery('pilot pressure travel 4.0') === null, 'kasus nyata: laporan hasil ukur berangka desimal tidak masuk fast-path');
    t(fastTechnicalQuery('tekanan pump 1 34 MPa') === null, 'nilai ukur bersatuan dari teknisi tetap lewat analyzeIntent');
    t(fastTechnicalQuery('Beratny brpa') === null, 'kasus nyata: salah ketik "brpa" tidak dianggap komponen');
    t(fastTechnicalQuery('berat swing motor brpa') === 'swing motor weight', 'salah ketik berapa dibuang, komponen tetap dikenali');
    t(fastTechnicalQuery('kapasitas fuel tank ZX200-5G') === 'capacity fuel tank', 'kode unit bukan nilai ukur');
  }

  {
    t(fastPartsQuery('cek harga seal kit swing motor') === 'price seal kit swing motor', 'fast-path parts harga seal kit swing motor');
    t(fastPartsQuery('part number filter oli mesin') === 'part number engine oil filter', 'fast-path parts PN filter oli mesin');
    t(fastPartsQuery('harga roller bawah') === 'price lower roller', 'fast-path parts harga roller bawah');
    t(fastPartsQuery('harga barang aneh tidak dikenal xyzabc') === null, 'istilah tidak dikenal tetap lewat analyzeIntent');
  }

  {
    let generateCalls = 0;
    const partRow = { id: 101, content: 'Section: SWING MOTOR\nModel: ZX200-5G\nKategori: PARTS CATALOG\n01 | 4451039 | SEAL KIT | qty:1 | svc:K', metadata: { Model: 'ZX200-5G', Kategori: 'PARTS CATALOG' }, similarity: 0.85 };
    const { d } = mockDeps([[{ text: '| Part Number | Nama Part | Harga |\n|---|---|---|\n| `4451039` | SEAL KIT | Rp 500.000 |', usageMetadata: USAGE, finishReason: 'STOP' }]], {
      supabase: fakeSb([partRow], [partRow]),
      embed: async () => [0.1],
      rerank: async (_q, docs) => ({ results: docs.map((_, i) => ({ index: i, score: 0.85 })), source: 'google' }),
      webPrice: async pn => [{ pn, nama: 'SEAL KIT', harga: 'Rp 500.000' }],
      figures: { enabled: true, auto: true },
      generate: async () => { generateCalls++; return { candidates: [{ content: { parts: [{ text: '{}' }] } }] }; },
    });
    await runWithDeps(d, () => generateResponseStream('ZX200-5G', 'Teknisi', [], 'cek harga seal kit swing motor', () => {}));
    t(generateCalls === 0 && !d.meta.stages.some(s => s.stage === 'intent' || s.stage === 'figure_intent'),
      `harga seal kit swing motor → 0 panggilan analyzeIntent & analyzeFigureIntent (calls=${generateCalls})`);
  }

  {
    let generateCalls = 0;
    const weightRow = { id: 202, content: 'Section: PUMP DEVICE - REMOVAL & INSTALLATION\nModel: ZX200-5G\nKategori: WORKSHOP MANUAL\nPump device weight: 170 kg', metadata: { Model: 'ZX200-5G', Kategori: 'WORKSHOP MANUAL' }, similarity: 0.88 };
    const { d } = mockDeps([[{ text: 'Berat pump device 170 kg.', usageMetadata: USAGE, finishReason: 'STOP' }]], {
      supabase: fakeSb([weightRow], [weightRow]),
      embed: async () => [0.1],
      rerank: async (_q, docs) => ({ results: docs.map((_, i) => ({ index: i, score: 0.88 })), source: 'google' }),
      figures: { enabled: true, auto: true },
      generate: async () => { generateCalls++; return { candidates: [{ content: { parts: [{ text: '{}' }] } }] }; },
    });
    await runWithDeps(d, () => generateResponseStream('ZX200-5G', 'Teknisi', [], 'berapa berat main pump', () => {}));
    t(generateCalls === 0 && !d.meta.stages.some(s => s.stage === 'intent' || s.stage === 'figure_intent'),
      `berapa berat main pump → 0 panggilan analyzeIntent & analyzeFigureIntent (calls=${generateCalls})`);
  }

  {
    let figureCalled = false;
    const torqueRow = { id: 203, content: 'Section: CYLINDER HEAD\nModel: ZX200-5G\nKategori: ENGINE MANUAL\nCylinder head bolt tightening torque: 196 N·m', metadata: { Model: 'ZX200-5G', Kategori: 'ENGINE MANUAL' }, similarity: 0.88 };
    const { d } = mockDeps([[{ text: 'Torsi baut cylinder head 196 N·m.', usageMetadata: USAGE, finishReason: 'STOP' }]], {
      supabase: fakeSb([torqueRow], [torqueRow]),
      embed: async () => [0.1],
      rerank: async (_q, docs) => ({ results: docs.map((_, i) => ({ index: i, score: 0.88 })), source: 'google' }),
      figures: { enabled: true, auto: true },
      generate: async body => {
        if (/OFFICIAL MANUAL FIGURE/.test(body.systemInstruction?.parts?.[0]?.text ?? '')) {
          figureCalled = true;
          return { candidates: [{ content: { parts: [{ text: '{"show":"helpful","purpose":"spesifikasi","component":"cylinder head bolt","system":"","partNumbers":[],"optional":false,"fullSheet":false}' }] } }] };
        }
        return { candidates: [{ content: { parts: [{ text: '{"shouldSearch":true,"searchType":"technical","optimizedQuery":"cylinder head bolt torque"}' }] } }] };
      },
    });
    await runWithDeps(d, () => generateResponseStream('ZX200-5G', 'Teknisi', [], 'torsi baut cylinder head', () => {}));
    t(figureCalled && !d.meta.stages.some(s => s.stage === 'intent'), 'torsi baut tetap cek gambar urutan baut sambil melewati analyzeIntent');
  }

  {
    resetSymptomIndex();
    let rerankCalls = 0;
    const symRow = { id: 301, content: 'Section: TROUBLESHOOTING E-13 - Engine overheat\nModel: ZX200-5G\nKategori: TROUBLESHOOTING\nSymptom: Engine overheats.', metadata: { Model: 'ZX200-5G', Kategori: 'TROUBLESHOOTING' } };
    const { d } = mockDeps([[]], {
      supabase: fakeSb([symRow]),
      rerank: async () => { rerankCalls++; return { source: 'google', results: [{ index: 0, score: 0.85 }] }; },
      generate: async () => ({ candidates: [{ content: { parts: [{ text: '[1]' }] } }] }),
    });
    const found = await runWithDeps(d, () => findSymptomSections('ZX200-5G', ['Engine overheat', 'engine overheat?'], 'engine overheat?', 'engine overheat'));
    t(rerankCalls === 1 && found.length === 1, `kueri simtom duplikat beda kapital/tanda baca → 1x rerank saja (calls=${rerankCalls})`);
  }

  {
    const mk = i => ({ id: 400 + i, content: `Section: PART_${i}\nModel: ZX200-5G\nKategori: PARTS CATALOG\n0${i} | 465852${i} | PART ${i} | qty:1`, metadata: { Model: 'ZX200-5G', Kategori: 'PARTS CATALOG' }, similarity: 0.7 - i * 0.05 });
    const rows = Array.from({ length: 8 }, (_, i) => mk(i));
    const { d } = mockDeps([[]], {
      supabase: {
        from: () => fakeSb().from(),
        rpc: async (_fn, args) => ({ data: args?.filter?.Kategori === 'PARTS CATALOG' ? rows : [], error: null }),
      },
      embed: async () => [0.1],
      rerank: async (_q, docs) => ({
        source: 'google',
        results: docs.map((_, i) => ({ index: i, score: i < 2 ? 0.85 - i * 0.1 : i < 4 ? 0.20 : 0.01 })),
      }),
    });
    const res = await runWithDeps(d, () => searchPartsCatalog('engine oil filter', 'ZX200-5G', true, 12));
    const chunks = res.content.split('\n\n---\n\n');
    t(chunks.length === 4, `tail chunk parts skor 0.01 dipangkas saat confidence high (${chunks.length} chunk tersisa)`);
  }

  {
    let rpcCount = 0;
    const { d } = mockDeps([[]], {
      supabase: {
        from: () => fakeSb().from(),
        rpc: async () => { rpcCount++; return { data: [], error: null }; },
      },
    });
    await runWithDeps(d, () => lookupFigures('ZX200-5G', {
      show: 'explicit', purpose: 'spesifikasi', component: 'swing motor', system: 'hidrolik', partNumbers: [], optional: false, fullSheet: false,
    }));
    t(rpcCount <= 3, `lookupFigures dibatasi maksimal 3 RPC paralel (actual=${rpcCount})`);
  }

  return done();
};
