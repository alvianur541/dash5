const { suite, mockDeps, runWithDeps, isSymptomQuery, sejenisGejala, findSymptomSections, rankAndSelect, generateResponseStream, USAGE } = require('../helpers.cjs');

const model = 'ZX200-5G';
const complaint = 'unit klo digerakkan handle travel kiri yg kanan kadang ikut gerak';
const slow = 'Section: TROUBLESHOOTING T-2 - Travel on one side is slow or stopped (mistrack)\nModel: ZX200-5G\nProcedure Inspection WRONG_STEP';
const match = 'Section: TROUBLESHOOTING T-X - Both tracks move when only one travel lever is operated\nModel: ZX200-5G\nProcedure Inspection MATCH_STEP';

module.exports = async function () {
  const { t, done } = suite('Travel: gerak tak diperintah ≠ satu sisi lambat');
  t(isSymptomQuery(complaint) && !sejenisGejala(complaint, slow), 'keluhan asli bukan T-2');
  t(sejenisGejala('travel kiri lambat, unit mistrack', slow), 'T-2 tetap cocok untuk mistrack');
  const aliases = [complaint, 'tuas trafel kanan ditekan, kiri ikutan jalan', 'pedal travel RH saja, LH bergerak juga',
    'left track moves too when right travel lever is operated', 'travel satu sisi, sebelahnya ikut bergerak', 'travel kiri kanan jalan bareng padahal satu tuas'];
  for (const q of aliases) t(isSymptomQuery(q) && sejenisGejala(q, match) && !sejenisGejala(q, slow), q);
  for (const q of ['travel kiri kanan tidak ikut gerak', 'travel kiri lambat, kanan normal', 'kedua pedal travel ditekan bersamaan']) {
    t(sejenisGejala(q, slow), `jangan paksa mode ikut gerak: ${q}`);
  }
  t(!sejenisGejala('boom kiri kanan ikut gerak', slow) && !sejenisGejala('boom kiri kanan ikut gerak', match), 'boom bukan keluhan travel lambat maupun travel silang');
  const rows = [slow, match].map((content, i) => ({ content, id: i ? 9001 : 7146, metadata: { Model: model, Kategori: 'TROUBLESHOOTING' } }));
  const db = {
    select() { return this; }, contains() { return this; }, filter() { return this; }, limit() { return this; },
    ilike() { return this; }, like() { return this; }, or() { return this; },
    then(resolve) { return Promise.resolve({ data: rows }).then(resolve); },
  };
  const { d } = mockDeps([[]], {
    supabase: { from: () => db, rpc: async () => ({ data: rows }) },
    rerank: async (_, docs) => ({ source: 'google', results: docs.map((_, index) => ({ index, score: 0.98 - index * 0.1 })) }),
    generate: async () => ({ candidates: [{ content: { parts: [{ text: '[1]' }] } }] }),
  });
  const direct = q => runWithDeps(d, () => findSymptomSections(model, ['travel malfunction'], q, q + ' malfunction'));
  const picked = await direct(complaint);
  t(picked.length === 1 && picked[0] === match, 'pilih judul yang cocok walau T-2 peringkat pertama');
  t((await direct('travel kiri lambat'))[0] === slow, 'T-2 valid untuk travel lambat');
  const context = 'Section: SYSTEM - Travel Pilot Circuit\nModel: ZX200-5G\nTravel lever operation';
  const wrong = slow + '\nSee also: both tracks move when only one travel lever is operated. 30 MPa';
  const generic = (q, docs) => runWithDeps({ ...d, resolvedQuestion: { text: q } }, () =>
    rankAndSelect('travel mistrack', docs, [wrong], true, false, 1, 0));
  const result = await generic(complaint, [wrong, context, match]);
  t(result.evidence?.[0]?.content === match && !result.content.includes('WRONG_STEP'), 'generic: keluhan asli mengalahkan rewrite, ranking dan numeric pin');
  const none = await generic(complaint, [wrong]);
  t(!none.hasResults && !none.content, 'generic: tanpa kecocokan jangan gunakan referensi silang di badan T-2');
  t((await generic('travel kanan berhenti', [slow])).hasResults, 'generic: pertahankan T-2 untuk travel berhenti');
  const searches = [];
  async function prompt(contents, rerank = d.rerank) {
    rows.splice(0, rows.length, ...contents.map((content, i) => ({ id: 7146 + i, content, metadata: { Model: model, Kategori: 'TROUBLESHOOTING' } })));
    const { d: deps } = mockDeps([[{ text: 'OK.', usageMetadata: USAGE, live: true, finishReason: 'STOP' }]], {
      supabase: d.supabase, rerank, embed: async q => { searches.push(q); return [0.1]; },
      generate: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ shouldSearch: true, searchType: 'technical', optimizedQuery: 'travel mistrack' }) }] } }] }),
    });
    let sent;
    const stream = deps.stream;
    deps.stream = (body, ...args) => { sent = body; return stream(body, ...args); };
    await runWithDeps(deps, () => generateResponseStream(model, 'Test', [], complaint, () => {}));
    if (rerank !== d.rerank) t(deps.meta.degraded === true, 'empty rank must retain degraded metadata');
    return sent?.contents.at(-1).parts[0].text ?? '';
  }
  const missing = await prompt([slow]);
  t(missing.includes('gerak tanpa perintah') && !/WRONG_STEP|SIMTOM MANUAL PALING MIRIP/.test(missing), 'prompt: tanpa kecocokan, batasi prosedur');
  t(missing.includes('tanpa syarat') && missing.includes('terbawa') && missing.includes('jangan merinci manuver'), 'tanpa bukti: bedakan gerak pasif dan aktif, larang tes ulang tanpa syarat');
  const found = await prompt([slow, match]);
  t(found.includes('MATCH_STEP') && !found.includes('WRONG_STEP'), 'prompt: hanya prosedur yang tepat');
  t(searches.some(q => /both tracks/i.test(q) && /travel lever/i.test(q)), 'pencarian tidak bergantung rewrite mistrack');
  for (const q of ['travel kiri ditekan, boom ikut gerak', 'travel kiri kanan jalan bersamaan saat kedua pedal ditekan', 'travel kiri lambat, kanan tidak ikut bergerak']) {
    t(sejenisGejala(q, slow), `bukan sisi travel ikut: ${q}`);
  }
  for (const q of ['handle travel kiri ditekan track kanan ikut', 'travel kiri digerakkan kanan jalan sendiri', 'travel kiri digerakkan yang kanan ikut muter', 'travel kanan juga bergerak saat tuas kiri ditarik']) {
    t(!sejenisGejala(q, slow), `variasi: ${q}`);
  }
  for (const title of ['Both travel motors rotate when one travel pedal is depressed', 'The opposite track moves when one travel lever is operated', 'Both tracks move when only the left travel lever is operated']) {
    t(sejenisGejala(complaint, title), `judul manual: ${title}`);
  }
  t(!sejenisGejala(complaint, 'Both tracks move slowly when one travel lever is operated'), 'jangan samakan slow dengan ikut gerak');
  const contextual = await prompt([slow, context]);
  t(contextual.includes('Travel Pilot Circuit') && contextual.includes('hanya konteks') && !contextual.includes('WRONG_STEP'), 'rangkaian travel sebagai konteks saja');
  const degraded = await prompt([slow, context], async () => ({ results: [] }));
  t(degraded.includes('tanpa syarat') && degraded.includes('hanya konteks') && !degraded.includes('WRONG_STEP'), 'empty rank must retain cross-travel no-retest guard');
  return done();
};
