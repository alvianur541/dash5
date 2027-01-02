const { suite, runWithDeps, mockDeps, searchTechnicalManualMulti, rankAndSelect } = require('../helpers.cjs');
module.exports = async () => {
  const { t, done } = suite('Manual fusion: coverage, degraded retrieval and near-ties');
  const model = 'ZX200-5G';
  const row = (id, title) => ({ id, content: `Section: ${title}\nModel: ${model}\nTest ${id}`, metadata: { Model: model, Kategori: 'TROUBLESHOOTING' }, similarity: 0.8 });
  const noise = Array.from({ length: 16 }, (_, i) => row(i + 1, `ENGINE ${i}`));
  const hit = row(17, 'COMPONENT TEST - TRAVEL MOTOR DRAINAGE');
  async function lookup(kw, vec, empty = false) {
    let inputs, calls = 0;
    const { d } = mockDeps([], { embed: async () => [1], supabase: { rpc: async (name, p) => {
      const keyword = name === 'match_documents_keyword_ranked';
      if ((keyword ? p.p_filter : p.filter).Model !== model) throw Error('missing scope');
      return { data: keyword ? kw : vec };
    } }, rerank: async (_, docs) => { inputs = docs; calls++; if (empty) return { results: [] }; throw Error('test unavailable'); } });
    const out = await runWithDeps(d, () => searchTechnicalManualMulti(['travel motor drainage'], model, 4));
    return { inputs, calls, out };
  }
  const kw = [row(30, 'Travel motor'), row(31, 'Swing motor'), hit];
  const a = await lookup(kw, [...noise, hit]);
  t(a.inputs[0] === hit.content && a.out.evidence[0].document_id === 17, 'keyword #3 + vector #17 survive a failed reranker');
  t(a.inputs.length === 19 && a.calls === 1 && a.out.ragError && a.out.confidence !== 'high', 'one call, no duplicate, degraded status retained');
  const b = await lookup([kw[0], kw[0], hit], [hit, kw[0]]);
  t(b.inputs[0] === kw[0].content && b.inputs.length === 2, 'stable tie, duplicate cannot cast a second vote');
  const c = await lookup([kw[0], kw[0], hit], [hit]);
  t(c.inputs[0] === hit.content, 'one repeated keyword hit cannot beat agreement');
  const v = await lookup([], noise, true);
  t(v.inputs.every((x,i)=>x===noise[i].content) && v.out.hasResults && v.out.ragError, 'empty ranking on nonempty candidates uses ordered fallback');
  const drift = 'Section: MACHINE TEST - SWING FUNCTION DRIFT CHECK';
  const bearing = 'Section: MACHINE TEST - SWING BEARING PLAY';
  async function check(query, score, heading = bearing) {
    const items = [drift, heading, ...noise.slice(0, 5).map(i => i.content)];
    const { d } = mockDeps([], { rerank: async () => ({ results: items.map((_, index) => ({ index, score: index === 0 ? 0.3512 : index === 1 ? score : 0.15 })) }) });
    return runWithDeps(d, () => rankAndSelect(query, items, [], false, false, 4, 0));
  }
  const exact = await check('swing bearing clearance check', 0.3449);
  t(exact.content.startsWith(bearing) && exact.topScore === 0.3449, 'prefer exact bearing test to drift without inflating Google score');
  t((await check('swing bearing clearance check', 0.12)).content.startsWith(drift), 'strong disagreement is not overridden');
  t((await check('swing bearing clearance and drift check', 0.3449)).content.startsWith(drift), 'do not pin a partial match');
  t((await check('pilot pressure test', 0.3449, 'Section: COMPONENT TEST - SECONDARY PILOT PRESSURE')).content.startsWith(drift), 'no inferred secondary circuit');
  return done();
};
