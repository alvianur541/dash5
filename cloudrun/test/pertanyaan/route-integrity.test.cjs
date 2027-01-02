const { mockDeps, suite, runWithDeps, resolvePartsQuery, resolveMultiAspectQuery, searchTechnicalManualMulti, resetHargaWebCache } = require('../helpers.cjs');

const model = 'ZX200-5G';
const history = [
  { role: 'user', content: 'harga oil filter' },
  { role: 'assistant', content: 'FILTER;OIL `4658521`' },
];

module.exports = async () => {
  const { t, done } = suite('Route integrity');
  const prices = async (q, turns = history) => {
    resetHargaWebCache();
    const checked = [];
    const { d } = mockDeps([[]], { webPrice: async pn => {
      checked.push(pn);
      return pn === '4658521' ? [{ pn, nama: 'FILTER;OIL', harga: 'Rp 100.000' }] : [];
    } });
    const result = await runWithDeps(d, () => resolvePartsQuery(q, turns, model));
    return { checked, result };
  };
  const literal = await prices('harga 9999999');
  t(literal.checked.join() === '9999999' && literal.result.type === 'rag_canned',
    `missing literal PN must not borrow a previous price (${literal.checked})`);
  const changed = await prices('harga roller lower');
  t(!changed.checked.length && changed.result.type === 'rag_canned', 'unmatched new component cannot reuse oil filter');
  const repeat = await prices('harganya berapa');
  t(repeat.result.content?.includes('Rp 100.000'), 'price-only follow-up keeps preceding PN');

  const catalog = { id: 10, metadata: { Model: model, Kategori: 'PARTS CATALOG' },
    content: 'Section: ENGINE OIL FILTER\n 01 | 4658521 | FILTER;OIL | qty:1\n 02 | 4436537 | SENSOR;THERMO | qty:1' };
  const db = row => ({ from() {
    let filter;
    return {
      select() { return this; }, or() { return this; }, ilike() { return this; },
      contains(_, f) { filter = f; return this; },
      limit() { return { data: !filter.Kategori || filter.Kategori === row.metadata.Kategori ? [row] : [] }; },
    };
  } });
  resetHargaWebCache();
  const checked = [];
  const { d } = mockDeps([[]], { supabase: db(catalog), webPrice: async pn => { checked.push(pn); return []; } });
  const multi = await runWithDeps(d, () => resolveMultiAspectQuery('harga 4658521 dan cek PN 4436537', [], model, undefined,
    { asks: ['price 4658521', 'check PN 4436537'], need: 'fact', photo: false }));
  t(multi.aspectConfidence?.every(a => a.status === 'found') && checked.join() === '4658521',
    `price lookup excludes PN-only aspect and adjacent catalog rows (${checked})`);

  const fault = async (kategori, forced) => {
    const row = { id: 11, metadata: { Model: model, Kategori: kategori }, content: 'Section: Controller\n20109-02' };
    const { d } = mockDeps([[]], { supabase: db(row), rerank: async () => ({ results: [{ index: 0, score: 0.95 }], source: 'google' }) });
    return runWithDeps(d, () => searchTechnicalManualMulti(['20109-02'], model, 4, forced));
  };
  t(!(await fault('WORKSHOP MANUAL', 'OPERATOR MANUAL')).hasResults, 'forced manual does not silently broaden fault search');
  t(!(await fault('PARTS CATALOG')).hasResults, 'catalog number cannot serve as a fault code match');
  const loose = await fault('WORKSHOP MANUAL');
  t(loose.hasResults && loose.confidence !== 'high', 'unscoped fault keeps weaker alternate manual evidence');

  const lookup = async (q, turns) => {
    resetHargaWebCache();
    const calls = [];
    const { d } = mockDeps([[]], {
      supabase: { ...db(catalog), rpc: async () => ({ data: [{ ...catalog, similarity: 0.9 }] }) },
      embed: async () => [0.1],
      rerank: async (_, docs) => ({ results: docs.map((_, index) => ({ index, score: 0.95 })), source: 'google' }),
      webPrice: async pn => { calls.push(pn); return []; },
    });
    const r = await runWithDeps(d, () => resolvePartsQuery(q, turns, model, undefined, 'engine oil filter'));
    return r.type === 'rag_found' ? calls.join() : 'lookup failed';
  };
  t(await lookup('berapa PN oil filter', history) === '', 'berapa PN asks for a number, not a price');
  const reset = history.concat({ role: 'user', content: 'berapa tekanan pilot' }, { role: 'assistant', content: 'Pilot pressure' });
  t(await lookup('oil filter', reset) === '', 'unrelated pressure question breaks price inheritance');
  t(await lookup('berapa harga dan PN oil filter', []) === '4658521', 'explicit combined PN and price keeps lookup');
  return done();
};
