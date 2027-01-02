const { callProxyStream, runWithDeps, resetPemutus, USAGE, suite, BODY, MODEL_CHAIN } = require('../helpers.cjs');

const OK = 'Jawaban lengkap.';
function deps(perModel, models) {
  return {
    supabase: null, embed: async () => [], rerank: async () => ({ results: [] }), generate: async () => ({}),
    stream: async (_b, model, onChunk) => { models.push(model); for (const c of perModel(model)) onChunk(c); },
    usage: { input: 0, output: 0, calls: 0, thinking: 0, cached: 0 }, meta: {},
  };
}
const sehat = [{ text: OK, usageMetadata: USAGE, live: true, finishReason: 'STOP' }];

module.exports = async () => {
  const { t, done } = suite('pemutus sirkuit model');
  resetPemutus();
  const [UTAMA, CADANGAN] = MODEL_CHAIN;

  const m1 = [];
  await runWithDeps(deps(m => (m === UTAMA ? [{ error: 'Resource exhausted', code: 429 }] : sehat), m1), () => callProxyStream(BODY, () => {}));
  t(m1.join() === `${UTAMA},${CADANGAN}`, `pertanyaan pertama: ${UTAMA} 429 → ${CADANGAN}`);

  const m2 = [];
  const d2 = deps(() => sehat, m2);
  const r2 = await runWithDeps(d2, () => callProxyStream(BODY, () => {}));
  t(m2.join() === CADANGAN && r2 === OK, `pertanyaan berikutnya langsung ke ${CADANGAN} tanpa menunggu ${UTAMA} (${m2.join(' → ')})`);
  t(d2.meta.fallbackTo === CADANGAN && d2.meta.fallbackSebab === 'pemutus', 'tercatat di usage_logs sebagai fallback sebab "pemutus"');

  const m3 = [];
  await runWithDeps(deps(m => (m === CADANGAN ? [{ error: 'Resource exhausted', code: 429 }] : sehat), m3), () => callProxyStream(BODY, () => {}));
  t(m3.join() === `${CADANGAN},${UTAMA}`, `cadangan ikut 429 → model utama tetap dicoba sebagai cadangan (${m3.join(' → ')})`);

  resetPemutus();
  const m4 = [];
  await runWithDeps(deps(() => sehat, m4), () => callProxyStream(BODY, () => {}));
  t(m4.join() === UTAMA, 'sesudah masa sakit habis → kembali ke model utama');

  resetPemutus();
  process.env.HEDGE_MS = '40';
  const diam = () => new Promise(() => {});
  const m6 = [];
  const macet = { ...deps(() => sehat, m6), stream: (_b, model, onChunk, { signal }) => {
    m6.push(model);
    if (model === UTAMA) { onChunk({ error: null }); return new Promise(res => { signal.addEventListener('abort', res); setTimeout(res, 20); }); }
    for (const c of sehat) onChunk(c);
    return Promise.resolve();
  } };
  await runWithDeps(macet, () => callProxyStream(BODY, () => {}));
  const m7 = [];
  const d7 = { ...deps(() => sehat, m7), stream: (_b, model, onChunk) => {
    m7.push(model);
    if (model === CADANGAN) return diam();
    for (const c of sehat) onChunk(c);
    return Promise.resolve();
  } };
  const r7 = await runWithDeps(d7, () => Promise.race([callProxyStream(BODY, () => {}), new Promise(res => setTimeout(() => res('timeout'), 900))]));
  t(m6.join() === `${UTAMA},${CADANGAN}` && m7.join() === `${CADANGAN},${UTAMA}` && r7 === OK, `utama ditandai macet lalu cadangan ikut lambat → utama ditemani paralel (${m7.join(' → ')})`);
  const m8 = [];
  await runWithDeps(deps(() => sehat, m8), () => callProxyStream(BODY, () => {}));
  t(m8.join() === UTAMA, 'utama yang sudah menjawab lagi langsung dianggap sehat');
  delete process.env.HEDGE_MS;

  resetPemutus();
  const m5 = [];
  const d5 = { ...deps(() => [{ error: 'AbortError: This operation was aborted' }], m5), aborted: () => true };
  let e5 = null;
  try { await runWithDeps(d5, () => callProxyStream(BODY, () => {})); } catch (e) { e5 = e; }
  t(m5.join() === UTAMA && e5 && !d5.meta.fallbackTo && !d5.meta.fallbackSebab, `klien sudah menekan Stop → tidak pindah ke model cadangan, tidak tercatat fallback (${m5.join(' → ')})`);

  return done();
};
