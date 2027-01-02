const { callProxyStream, runWithDeps, resetPemutus, USAGE, suite, BODY, MODEL_CHAIN } = require('../helpers.cjs');

module.exports = async () => {
  const { t, done } = suite('hedge model cadangan saat model utama diam');
  resetPemutus();
  process.env.HEDGE_MS = '60';
  const [UTAMA, CADANGAN] = MODEL_CHAIN;
  const models = []; let utamaDibatalkan = false;
  const d = {
    supabase: null, embed: async () => [], rerank: async () => ({ results: [] }), generate: async () => ({}),
    stream: (_b, model, onChunk, { signal }) => {
      models.push(model);
      if (model === UTAMA) {
        onChunk({ live: true, text: '', sources: [{ title: 'Sumber utama' }] });
        return new Promise(res => signal.addEventListener('abort', () => { utamaDibatalkan = true; res(); }));
      }
      onChunk({ text: 'Jawaban cadangan.', usageMetadata: USAGE, live: true, finishReason: 'STOP' });
      return Promise.resolve();
    },
    usage: { input: 0, output: 0, calls: 0, thinking: 0, cached: 0 }, meta: {},
  };
  const t0 = Date.now();
  const r = await runWithDeps(d, () => callProxyStream(BODY, () => {}));
  const ms = Date.now() - t0;
  t(r === 'Jawaban cadangan.' && models.join() === `${UTAMA},${CADANGAN}`, `cadangan dikirim paralel dan dipakai (${models.join(' → ')})`);
  t(!d.meta.webSources, 'sumber dari heartbeat model yang kalah tidak masuk jawaban');
  t(utamaDibatalkan, 'koneksi model utama dibatalkan setelah cadangan menjawab');
  t(ms < 2000, `tidak menunggu batas 45 dtk (${ms} ms)`);
  t(d.meta.fallbackTo === CADANGAN && d.meta.fallbackSebab === 'hedge', 'tercatat fallback sebab "hedge"');

  resetPemutus();
  const m2 = [];
  const d2 = { ...d, meta: {}, stream: (_b, model, onChunk) => { m2.push(model); return new Promise(res => setTimeout(() => { onChunk({ text: 'Utama.', usageMetadata: USAGE, live: true, finishReason: 'STOP' }); res(); }, 10)); } };
  const r2 = await runWithDeps(d2, () => callProxyStream(BODY, () => {}));
  t(r2 === 'Utama.' && m2.join() === UTAMA, 'model utama yang cepat tidak memicu cadangan');
  const stalled = { ...d, meta: {}, stream: (body, model, send, opts) => model === UTAMA
    ? new Promise(() => {}) : d.stream(body, model, send, opts) };
  const r3 = await runWithDeps(stalled, () => Promise.race([
    callProxyStream(BODY, () => {}), new Promise(resolve => setTimeout(() => resolve('timeout'), 800)),
  ]));
  t(r3 === 'Jawaban cadangan.', 'final tidak menunggu koneksi kalah yang mengabaikan abort');
  const m4 = [];
  const busy = { ...d, meta: {}, stream: (_body, model, send) => {
    m4.push(model);
    if (model === UTAMA) { send({ error: 'busy', code: 429 }); return Promise.resolve(); }
    return new Promise(resolve => setTimeout(() => { send({ text: 'Selesai.', finishReason: 'STOP' }); resolve(); }, 140));
  } };
  const r4 = await runWithDeps(busy, () => callProxyStream(BODY, () => {}));
  t(r4 === 'Selesai.' && m4.filter(m => m === UTAMA).length === 1, 'tidak mengulang hedge ke model yang baru 429');
  resetPemutus();
  delete process.env.HEDGE_MS;
  return done();
};
