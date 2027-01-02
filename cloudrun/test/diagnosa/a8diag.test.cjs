const { suite, mockDeps, runWithDeps, mulaiGejala, gejalaUntuk, rankAndSelect, sejenisGejala, SYSTEM_PROMPT } = require('../helpers.cjs');

module.exports = async () => {
  const { t, done } = suite('Motion quality vs speed and operating condition');
  const model = 'ZX200-5G';
  const q = 'Gerakan swing sering sendat sendat';
  const slow = 'Section: TROUBLESHOOTING S-1 - Swing is slow or unmoving.\nProcedure Inspection';
  const combined = 'Section: TROUBLESHOOTING S-2 - Swing is slow during\nSymptom: Swing is slow during combined operation of swing and arm roll-in.';
  const rough = 'Section: TROUBLESHOOTING HIDROLIK - Gerakan Kasar, Tersendat, Berisik';
  const rows = [slow, combined, rough].map((content, i) => ({ id: 7143 + i, content, metadata: { Model: model } }));
  const db = { select() { return this; }, contains() { return this; }, filter() { return this; }, limit: async () => ({ data: rows }) };
  let calls = 0;
  const { d } = mockDeps([], {
    supabase: { from: () => db }, niat: { need: 'complaint' }, resolvedQuestion: { text: q },
    rerank: async (_, docs) => { calls++; return { source: 'google', results: docs.map((_, index) => ({ index, score: 0.98 })) }; },
    generate: async () => { calls++; return { candidates: [{ content: { parts: [{ text: '[1,2]' }] } }] }; },
  });
  const pick = text => runWithDeps(d, () => {
    mulaiGejala(model, text);
    return gejalaUntuk(model, ['swing slow malfunction'], text, 'swing slow malfunction');
  });
  const picked = await pick(q);
  t(!!d.gejalaAwal && picked.length === 1 && picked[0] === rough && !calls, 'early unique rough match without rank or verify');
  const generic = await runWithDeps(d, () => rankAndSelect('swing slow', [slow, combined, rough], [slow], false, false, 3, 0));
  t(generic.content.includes('Tersendat') && !generic.content.includes('Swing is slow'), 'generic retrieval excludes wrong charts despite rewrite');
  for (const text of [q, 'swing tersendat-sendat bukan lambat', 'swing jerky', 'swing intermittent'])
    t(!sejenisGejala(text, slow) && !sejenisGejala(text, combined), text);
  t(!sejenisGejala('boom nyentak', 'Section: TROUBLESHOOTING F-3 - Some cylinders are not operated or speeds are slow.'), 'another actuator');
  t(!sejenisGejala('swing lambat', combined) && !sejenisGejala('swing lambat saat kombinasi arm roll-in', slow)
    && sejenisGejala('swing lambat saat kombinasi arm roll-in', combined), 'combined condition from full symptom');
  for (const text of ['swing lambat', 'swing tidak bisa berputar', 'swing tersendat dan lambat'])
    t((await pick(text)).includes(slow), text);
  t(!sejenisGejala('swing lambat', rough), 'speed alone does not justify rough motion chart');
  t(!sejenisGejala('swing sendat saat kombinasi arm', combined), 'combined does not imply speed loss');
  rows[2].content = 'Section: TROUBLESHOOTING HIDROLIK - Gerakan Tersendat saat kombinasi';
  t(!(await pick(q)).length, 'do not assume combined operation even in a rough-motion chart');
  const prompt = SYSTEM_PROMPT(model, false);
  t(/tersendat.*satu pertanyaan/i.test(prompt), 'short clarification for uncertain fit');
  t(/drainage.*bertentangan/i.test(prompt) && /penggantian.*hasil cek/i.test(prompt), 'conflicting criteria and replacement require evidence');
  return done();
};
