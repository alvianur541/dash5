const { computeConfidence, rerankDocs, mmrSelect, runWithDeps, mockDeps, suite } = require('../helpers.cjs');

module.exports = async function () {
  const { t, done } = suite('rerank: Google utama, ambang keyakinan per sumber');

  const s = x => [{ content: 'x', score: x }];
  t(computeConfidence(s(0.35), 'google').confidence === 'high', 'google 0.35 → high');
  t(computeConfidence(s(0.19), 'google').confidence === 'medium', 'google 0.19 → medium (kasus nyata ZW140 "stuck 5 km/jam", data ada di manual)');
  t(computeConfidence(s(0.08), 'google').confidence === 'low', 'google 0.08 → low');
  t(computeConfidence(s(0.35)).confidence === 'high', 'tanpa sumber → ambang Google');

  {
    const docs = ['Section: A\nsatu', 'Section: B\ndua', 'Section: C\ntiga'];
    const { d } = mockDeps([], { rerank: async () => ({ results: [{ index: 2, score: 0.4 }, { index: 0, score: 0.1 }], source: 'google' }) });
    const out = await runWithDeps(d, () => rerankDocs('q', docs, 2));
    t(out.source === 'google' && out.docs[0].content === docs[2] && out.docs[1].content === docs[0], 'sumber & urutan dari reranker diteruskan');
    t(computeConfidence(out.docs, out.source).confidence === 'high', 'skor Google 0.40 dinilai dengan ambang Google → high');
  }

  {
    let dikirim = null;
    const panjang = 'Section: SWING MOTOR - DISASSEMBLY\n' + 'x '.repeat(1500) + 'swing motor assembly weight: 48 kg';
    const { d } = mockDeps([], { rerank: async (_q, docs) => { dikirim = docs; return { results: [{ index: 0, score: 0.5 }], source: 'google' }; } });
    await runWithDeps(d, () => rerankDocs('swing motor weight', [panjang, 'x'.repeat(30000)], 2));
    t(dikirim[0] === panjang && dikirim[0].includes('weight: 48'), 'chunk 3000+ huruf dinilai utuh (fakta di ekor ikut terbaca)');
    t(dikirim[1].length === 8000, 'chunk ekstrem 30k huruf tetap dibatasi 8000');
  }

  {
    const { d } = mockDeps([], { rerank: async () => ({ results: [{ index: 0, score: 0.5 }] }) });
    const out = await runWithDeps(d, () => rerankDocs('q', ['a', 'b'], 1));
    t(out.source === 'google', 'hasil tanpa label sumber dianggap Google');
  }

  {
    const { d } = mockDeps([], { rerank: async () => ({ results: [], error: 'dua-duanya gagal' }) });
    const out = await runWithDeps(d, () => rerankDocs('q', ['a', 'b', 'c'], 2));
    t(!!out.error && out.docs.length === 2, 'semua reranker gagal → urutan asli dipakai + ditandai error');
  }

  {
    const docs = [
      { content: 'pump pressure relevant procedure one', score: 0.10 },
      { content: 'pump pressure relevant procedure two', score: 0.09 },
      { content: 'unrelated cabin radio', score: 0 },
    ];
    const out = mmrSelect(docs, 2, 0.7);
    t(out[1].content.includes('pump pressure'), 'MMR tidak memilih dokumen skor nol hanya demi variasi');
  }

  {
    const langkah = 'travel motor drain measurement procedure disconnect hose measure amount oil standard evaluation cause remedy';
    const docs = [
      { content: `Section: Travel slow A ${langkah} step one two three`, score: 0.25 },
      { content: `Section: Travel slow B ${langkah} step four five six`, score: 0.18 },
      { content: 'Section: Cab radio antenna speaker wiring unrelated topic', score: 0.07 },
    ];
    const google = mmrSelect(docs, 2, 0.7);
    const skala = mmrSelect(docs.map(d => ({ ...d, score: d.score * 3.2 })), 2, 0.7);
    t(google[1].content.includes('Travel slow B'), 'MMR skala skor Google: lanjutan prosedur tidak kalah oleh chunk tak berhubungan');
    t(skala[1].content === google[1].content, 'MMR memilih sama walau skala skor 3,2× lebih besar');
    const kembar = mmrSelect([{ content: langkah, score: 0.3 }, { content: langkah, score: 0.29 }, { content: 'swing motor relief valve pressure setting check', score: 0.2 }], 2, 0.7);
    t(kembar[1].content.includes('swing motor'), 'MMR tetap membuang chunk kembar');
  }

  {
    const { GoogleAuth } = require('google-auth-library');
    const asliClient = GoogleAuth.prototype.getClient;
    GoogleAuth.prototype.getClient = async () => ({ getAccessToken: async () => ({ token: 'tok' }) });
    const fetchAsli = global.fetch;
    let dikirim = null;
    global.fetch = async (url, opts) => {
      dikirim = { url, opts, body: JSON.parse(opts.body) };
      return { ok: true, status: 200, json: async () => ({ records: [{ id: '1', score: 0.62 }, { id: '0', score: 0.2 }] }) };
    };
    const { googleRerank } = require('../../server/upstream');
    const res = await googleRerank('swing motor weight', ['Section: SWING DEVICE\nMotor weight: 48 kg', 'tanpa judul'], 2);
    t(res[0].index === 1 && res[0].score === 0.62 && res[1].index === 0, 'jawaban Google dipetakan ke index dokumen');
    t(dikirim.body.records[0].title === 'Section: SWING DEVICE' && !('title' in dikirim.body.records[1]), 'judul section dikirim kalau ada');
    t(dikirim.body.model === 'semantic-ranker-fast-004' && dikirim.opts.headers['x-goog-user-project'] === 'test-project', 'model fast-004 + header project');
    await googleRerank('engine oil change', ['Chapter: MAINTENANCE\nTopic: Change Engine Oil\nModel: ZX200-5G\nDocument Type: OPERATOR MANUAL\n\nDrain the oil.'], 1);
    t(dikirim.body.records[0].title === 'Section: MAINTENANCE - Change Engine Oil', 'Operator Manual: judul dari Chapter + Topic');

    global.fetch = async () => ({ ok: false, status: 403, json: async () => ({ error: { message: 'Permission denied' } }) });
    let err = null;
    try { await googleRerank('q', ['a'], 1); } catch (e) { err = e; }
    t(err && err.status === 403, 'Google menolak → melempar error (urutan asli dipakai, jawaban ditandai degraded)');

    let ke = 0;
    global.fetch = (_url, { signal }) => {
      if (++ke === 1) return new Promise((_, tolak) => signal.addEventListener('abort', () => tolak(new Error('dibatalkan')), { once: true }));
      return Promise.resolve({ ok: true, status: 200, json: async () => ({ records: [{ id: '0', score: 0.5 }] }) });
    };
    const mulaiRank = Date.now();
    const hasilRank = await googleRerank('q', ['a'], 1);
    t(hasilRank[0].score === 0.5 && ke === 2 && Date.now() - mulaiRank < 2000, 'ranking menggantung → koneksi cadangan menolong di bawah 2 detik (dulu menunggu batas 4 detik)');

    global.fetch = fetchAsli;
    GoogleAuth.prototype.getClient = asliClient;
  }

  return done();
};
