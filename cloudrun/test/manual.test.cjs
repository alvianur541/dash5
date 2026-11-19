const { extractSearchTerms, searchTechnicalManualMulti, runWithDeps, mockDeps, suite } = require('./helpers.cjs');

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

  return done();
};
