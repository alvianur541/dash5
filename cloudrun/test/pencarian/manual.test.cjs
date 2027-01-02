const { extractSearchTerms, searchTechnicalManualMulti, generateResponseStream, runWithDeps, mockDeps, suite } = require('../helpers.cjs');

function emptySupabase() {
  const q = {
    select() { return q; }, or() { return q; }, contains() { return q; }, ilike() { return q; }, limit() { return q; },
    then(resolve) { return Promise.resolve({ data: [], error: null }).then(resolve); },
  };
  return { from: () => q, rpc: () => Promise.resolve({ data: [], error: null }) };
}

module.exports = async function () {
  const { t, done } = suite('manual search: a failed search is not "not in the manual"');

  { const { d } = mockDeps([[]], { supabase: emptySupabase(), embed: async () => { throw new Error('embed down'); } });
    const r = await runWithDeps(d, () => searchTechnicalManualMulti(['swing motor weight'], 'ZX200-5G'));
    t(!r.hasResults && /embed down/.test(r.ragError ?? ''), 'embedding failed and nothing found → ragError, not a silent miss'); }

  { const broken = emptySupabase(); broken.rpc = name => Promise.resolve(name === 'match_documents' ? { data:null, error:{message:'database unavailable'} } : {data:[],error:null});
    const { d } = mockDeps([[]], { supabase: broken, embed: async () => [0.1, 0.2] });
    const r = await runWithDeps(d, () => searchTechnicalManualMulti(['boom cylinder weight'], 'ZX200-5G'));
    t(!r.hasResults && /database unavailable/.test(r.ragError ?? ''), 'vector RPC error is surfaced as retrieval degradation'); }

  { const { d } = mockDeps([[]], { supabase: emptySupabase(), embed: async () => [0.1, 0.2] });
    const r = await runWithDeps(d, () => searchTechnicalManualMulti(['boom cylinder weight'], 'ZX200-5G'));
    t(!r.hasResults && !r.ragError, 'healthy search with no hits → plain miss'); }

  {
    const calls = [];
    const valid = 'Section: CAN Communication\nFault code 13006-02';
    const misleading = ['Part no. 913006-2', 'Fault code 13006-20', 'Fault code 13006-2A', 'Fault code 13006-2-1'];
    const supabase = {
      from() {
        let filters, variants;
        const q = {
          select: () => q,
          or: value => { variants = value; return q; },
          contains: (_field, value) => { filters = value; return q; },
          async limit() {
            calls.push({ filters, variants });
            return { data: (filters.Kategori ? misleading : [valid, ...misleading]).map((content, i) => ({ id: i + 1, content, metadata: filters })), error: null };
          },
        };
        return q;
      },
    };
    const { d } = mockDeps([[]], { supabase, rerank: async (_q, docs) => ({ results: docs.map((_, index) => ({ index, score: 0.9 })), source: 'google' }) });
    const r = await runWithDeps(d, () => searchTechnicalManualMulti(extractSearchTerms('13006-2'), 'ZX200-5G'));
    t(calls.length === 2 && calls[1].filters.Model === 'ZX200-5G' && calls[0].variants.includes('13006-02'), 'false hits in the preferred category permit same-model fallback with zero-padded variant');
    t(r.content === valid && r.confidence === 'medium' && r.evidence?.[0]?.document_id === 1, 'only exact fault code evidence is used and the fallback retains its source ID');
  }

  {
    const faultDb = replies => {
      const calls = [];
      return { calls, supabase: { from() {
        let filters;
        const q = { select: () => q, or: () => q, contains: (_f, v) => { filters = v; return q; },
          async limit() { calls.push(filters); return replies(calls.length, filters); } };
        return q;
      } } };
    };
    const timeout = { data: null, error: { message: 'canceling statement due to statement timeout' } };
    const hit = f => ({ data: [{ id: 7109, content: 'Section: FAULT CODE DETAIL - 20109\n20109-2 Pilot Control Shut-Off Lever Alarm', metadata: f }], error: null });
    const rerank = async (_q, docs) => ({ results: docs.map((_, index) => ({ index, score: 0.9 })), source: 'google' });

    { const db = faultDb(() => timeout);
      const { d } = mockDeps([[]], { supabase: db.supabase, rerank });
      const r = await runWithDeps(d, () => searchTechnicalManualMulti(extractSearchTerms('20109-02'), 'ZX200-5G'));
      t(!r.hasResults && /statement timeout/.test(r.ragError ?? ''), 'fault code: database timeout is reported as a search failure, not "code not in manual"'); }

    { const db = faultDb(n => (n === 1 ? timeout : hit({ Model: 'ZX200-5G', Kategori: 'TROUBLESHOOTING' })));
      const { d } = mockDeps([[]], { supabase: db.supabase, rerank });
      const r = await runWithDeps(d, () => searchTechnicalManualMulti(extractSearchTerms('20109-02'), 'ZX200-5G'));
      t(r.hasResults && /20109-2/.test(r.content) && db.calls.length === 2 && db.calls[1].Kategori === 'TROUBLESHOOTING',
        'fault code: one database timeout is retried in the same category before giving up'); }

    { const db = faultDb(() => ({ data: [], error: null }));
      const { d } = mockDeps([[]], { supabase: db.supabase, rerank });
      const r = await runWithDeps(d, () => searchTechnicalManualMulti(extractSearchTerms('99999-9'), 'ZX200-5G'));
      t(!r.hasResults && !r.ragError, 'fault code: healthy search with no match stays a plain "not found"'); }
  }

  {
    const rows = [
      { id: 8345, content: 'Section: CONTROL VALVE - OVERLOAD RELIEF VALVE & MAKE-UP VALVE\nControl valve make-up operation.' },
      { id: 8362, content: 'Section: TRAVEL DEVICE - OVERLOAD RELIEF VALVE\nTravel make-up valve operation.' },
      { id: 8334, content: 'Section: SWING DEVICE - VALVE UNIT\nMake-up valve opens during swing stopping.' },
    ].map(r => ({ ...r, similarity: 0.8, metadata: { Model: 'ZX200-5G', Kategori: 'OPERATIONAL PRINCIPLE' } }));
    const run = async (optimizedQuery, available = rows, question = 'Bagaimana make up valve melindungi swing saat berhenti?', unit = 'ZX200-5G', history = []) => {
      let terms, prompt;
      const { d } = mockDeps([[]], {
        supabase: { ...emptySupabase(), rpc: async (fn, args) => {
          if (fn === 'match_documents_keyword_ranked') terms = args.p_terms;
          return { data: available, error: null };
        } },
        embed: async () => [0.1],
        rerank: async (_query, docs) => ({ source: 'google', results: docs.map((_, index) => ({ index, score: 0.9 - index * 0.1 })) }),
        generate: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ shouldSearch: true, searchType: 'technical', optimizedQuery }) }] } }] }),
        stream: async (body, _model, onChunk) => {
          prompt = body.contents.at(-1).parts[0].text;
          onChunk({ text: 'Make-up valve berfungsi saat swing berhenti.', finishReason: 'STOP' });
        },
      });
      await runWithDeps(d, () => generateResponseStream(unit, 'Teknisi', history, question, () => {}));
      return { terms, prompt, route: d.meta.route, confidence: d.meta.confidence, classified: d.meta.stages?.some(s => s.stage === 'intent') };
    };
    const direct = await run('', rows, 'Fungsi make up valve di swing');
    const wrongPort = await run('pump 1 port B pressure', rows, 'berapa tekanan pompa 2 di port A');
    t(wrongPort.terms.includes('pump 2') && wrongPort.terms.includes('port a') && !wrongPort.terms.includes('pump 1'), 'titik ukur literal mengalahkan nomor pompa dan port keliru dari klasifikasi');
    const omittedPort = await run('pilot pressure', rows, 'berapa tekanan di port B3');
    t(omittedPort.terms.includes('port b3') && omittedPort.terms[0].includes('pilot'), 'port yang terlewat dipulihkan sambil mempertahankan terjemahan teknis');
    t(!direct.classified && direct.terms[0].startsWith('swing ') && direct.prompt.includes('SWING DEVICE - VALVE UNIT'), 'pertanyaan fungsi satu komponen langsung mencari manual sesuai rakitan');
    const polite = await run('', rows, 'Tolong jelaskan fungsi make up valve di swing');
    t(!polite.classified && polite.prompt.includes('SWING DEVICE - VALVE UNIT'), 'pembuka sopan tetap memilih bukti untuk rakitan swing');
    const directAlt = await run('', rows, 'cara krja swing make up valve');
    t(directAlt.terms[0].startsWith('swing ') && !directAlt.classified && directAlt.prompt.includes('SWING DEVICE - VALVE UNIT'), 'singkatan dan urutan rakitan tetap mencari bukti swing');
    const missing = await run('make up valve function');
    t(missing.classified, 'pertanyaan di luar pola persis tetap menjalankan analisis intent');
    t(missing.terms[0].startsWith('swing ') && missing.terms.includes('make-up valve') && missing.terms.includes('make up valve'),
      'keyword search restores swing and matches spaced and hyphenated terms');
    t(missing.prompt.includes('SWING DEVICE - VALVE UNIT') && !/TRAVEL DEVICE -|CONTROL VALVE -/.test(missing.prompt),
      'matching swing section excludes other assembly chunks even when their reranker scores are higher');
    const wrong = await run('travel make up valve function');
    t(wrong.terms[0].includes('swing') && !wrong.terms.join(' ').includes('travel'), 'a conflicting rewrite falls back to the literal question');
    const fallback = await run('make up valve function', rows.slice(0, 2));
    t(fallback.prompt.includes('CONTROL VALVE -') && fallback.confidence === 'low',
      'results from other assemblies can still provide context with low confidence');
    const complaintRows = [
      { id: 9001, content: 'Section: TROUBLESHOOTING - SWING SYSTEM\nSwing speed is slow. Check swing motor drain.' },
      { id: 9002, content: 'Section: CONTROL VALVE - PILOT OPERATION CONTROL CIRCUIT (Spool Movement)\nSwing spool pilot pressure shifts the spool.' },
      { id: 9003, content: 'Section: SIGNAL CONTROL VALVE - SHUTTLE VALVE (Highest Pressure Selection)\nSwing pilot signal is selected by the shuttle valve.' },
    ].map(r => ({ ...r, similarity: 0.8, metadata: { Model: 'ZX200-5G', Kategori: 'OPERATIONAL PRINCIPLE' } }));
    const complaint = await run('swing speed slow', complaintRows, 'swing lambat');
    const travel = 'ngga mau maju unitnya mundur bisa';
    const zw = [{ ...complaintRows[0], metadata: { Model: 'ZW140', Kategori: 'TROUBLESHOOTING' }, content: 'Section: Travel System Troubleshooting T-1\nForward and reverse lever.' }];
    const forward = await run('travel forward failure', zw, travel, 'ZW140');
    t(forward.prompt?.includes('satu arah berfungsi'), 'ZW140: mundur bisa tidak membuktikan komponen sehat');
    const hist = [{ role: 'user', content: travel }, { role: 'assistant', content: 'Apa hasil pemeriksaan?' }];
    const ack = await run('travel', zw, 'oke saya coba dlu\\', 'ZW140', hist);
    t(!ack.prompt && ack.route === 'acknowledgement', 'niat mencoba bukan hasil tes atau permintaan prosedur');
    const result = await run('travel forward failure', zw, 'sudah saya coba masih ngga mau maju', 'ZW140', hist);
    t(!!result.prompt, 'laporan hasil tetap diproses');
    const { catatKasus } = require('../helpers.cjs');
    const facts = catatKasus(['Gejala pada unit: boom lambat', 'boom lambat naik', 'Terasa sepanjang langkah', 'Turun aja?']
      .map(content => ({ role: 'user', content })).concat({ role: 'assistant', content: 'Travel normal' }), 'Lanjut').fakta;
    t(facts.join('|') === 'boom lambat naik|Terasa sepanjang langkah', 'arah dan fase dari teknisi saja');
    const boom = await run('boom slow', [{ ...complaintRows[0], content: 'Section: TROUBLESHOOTING F-3 - Some cylinders are slow.\nWhen travel and swing are normal, primary pilot pressure is considered normal.' }], 'Gejala pada unit: boom lambat');
    t(boom.prompt?.includes('bukan bukti main pump normal') && boom.prompt.includes('jangan ulang pertanyaan'), 'syarat F-3 dan batas kesimpulan ikut ke prompt');
    t(complaint.prompt.includes('CONTROL VALVE - PILOT OPERATION') && complaint.prompt.includes('SIGNAL CONTROL VALVE -') && complaint.confidence !== 'low',
      'keluhan swing tetap membawa section control valve & signal control valve (saringan rakitan hanya untuk sub-komponen kembar)');
  }

  {
    const supabase = {
      from() {
        let filters;
        const q = {
          select: () => q, or: () => q,
          contains: (_field, value) => { filters = value; return q; },
          async limit() {
            const rows = ['Section: ENGINE - FAULT CODE\nFault code 11450-2 Engine speed sensor', 'Part no. 911450-2'];
            return { data: rows.map((content, i) => ({ id: i + 1, content, metadata: filters })), error: null };
          },
        };
        return q;
      },
    };
    const { d } = mockDeps([[]], { supabase, rerank: async (_q, docs) => ({ results: docs.map((_, index) => ({ index, score: 0.9 })), source: 'google' }) });
    const r = await runWithDeps(d, () => searchTechnicalManualMulti(extractSearchTerms('11450'), 'ZW140'));
    t(r.hasResults && r.content.includes('11450-2 Engine speed sensor') && !r.content.includes('911450'),
      'kode tanpa akhiran ("11450") tetap menemukan chunk yang hanya menulis 11450-2');
  }

  {
    const topic = 'Section: ENGINE REASSEMBLY - CYLINDER HEAD, ROCKER ARM & VALVE CLEARANCE';
    const row = { id: 7, content: topic + '\nModel: ZX200-5G\nRocker arm valve clearance adjustment.', metadata: { Model: 'ZX200-5G', Kategori: 'ENGINE MANUAL' } };
    const { d } = mockDeps([[]], {
      supabase: { from: () => {
        const builder = { select: () => builder, contains: () => builder, ilike: (_, like) => { builder.like = like; return builder; },
          filter: () => builder, limit: async () => ({ data: builder.like === topic + '%' ? [row] : [] }) };
        return builder;
      }, rpc: async () => ({ data: [] }) },
      stream: async (body, _m, chunk) => { const prompt = body.contents.at(-1).parts[0].text; t(prompt.includes(row.content), 'permintaan gambar lanjutan mempertahankan section mesin lengkap termasuk koma');
        chunk({ text: 'Cek celah klep.', finishReason: 'STOP' }); },
    });
    const history = [{ role: 'user', content: 'cara setel klep' }, { role: 'assistant', content: 'Periksa celah klep.' }];
    await runWithDeps(d, () => generateResponseStream('ZX200-5G', 'Teknisi', history, 'nga ad gambarnya', () => {}));
    t(d.meta.route === 'rag_found' && d.meta.confidence === 'high', 'judul literal menyertakan bukti dari model dan kategori yang sesuai');
  }
  return done();
};
