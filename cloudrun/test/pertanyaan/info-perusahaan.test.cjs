const { generateResponseStream, runWithDeps, mockDeps, suite, USAGE } = require('../helpers.cjs');
const { tanyaPerusahaan } = require('../.build/entry.cjs');

module.exports = async function () {
  const { t, done } = suite('info perusahaan: Hexindo, Hitachi, LANDCROS lewat Google Search, termasuk customer');

  for (const q of ['alamat hexindo sampit dmna', 'nomor telepon Hexindo cabang Balikpapan', 'apa itu LANDCROS', 'Global e-Service itu apa',
    'kantor hexindo di palangkaraya', 'website Hitachi Construction Machinery', 'consite bisa lihat apa saja']) {
    t(tanyaPerusahaan(q), `"${q}" → info perusahaan`);
  }
  for (const q of ['harga filter di hexindoparts', 'alamat pin sensor di controller', 'cara kerja pump regulator', 'unit tidak bisa swing',
    'part number element air cleaner', 'hexindo parts promo filter']) {
    t(!tanyaPerusahaan(q), `"${q}" bukan info perusahaan`);
  }

  const jalan = async ({ tanya, audience, intent, history = [] }) => {
    let kirim = '', web = null;
    const layar = [];
    const { d } = mockDeps([[{ text: '**Hexindo Cabang Sampit**\n- Alamat: sesuai situs resmi', usageMetadata: USAGE, live: true, finishReason: 'STOP',
      sources: [{ title: 'hexindo-tbk.co.id', uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/a' }] }]], {
      supabase: (() => {
        const q = { select: () => q, contains: () => q, ilike: () => q, filter: () => q, limit: () => q, or: () => q, in: () => q, eq: () => q, order: () => q,
          then: (r) => Promise.resolve({ data: [], error: null }).then(r) };
        return { from: () => q, rpc: () => Promise.resolve({ data: [], error: null }) };
      })(),
      embed: async () => [0.1],
      rerank: async (_q, docs) => ({ results: docs.map((_, i) => ({ index: i, score: 0.5 })), source: 'google' }),
      generate: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(intent ?? { shouldSearch: true, searchType: 'technical', optimizedQuery: 'x' }) }] } }] }),
    });
    if (audience) d.audience = audience;
    const stream = d.stream;
    d.stream = (body, model, cb, opts) => {
      kirim = body.contents.at(-1).parts[0].text;
      web = opts?.enableGoogleSearch === true;
      return stream(body, model, cb, opts);
    };
    const hasil = await runWithDeps(d, () => generateResponseStream('ZX200-5G', 'Mustika', history, tanya, (c) => layar.push(c)));
    return { kirim, web, hasil, meta: d.meta, layar: layar.join('') };
  };

  const cust = await jalan({ tanya: 'alamat hexindo sampit dmna', audience: 'customer' });
  t(cust.web === true, 'customer: alamat cabang memakai Google Search');
  t(cust.meta.route === 'google_company', `route google_company (dapat: ${cust.meta.route})`);
  t(cust.kirim.includes('[INFO PERUSAHAAN') && /PERSIS seperti di sumber/.test(cust.kirim), 'arahan info perusahaan + larangan mengarang alamat ikut terkirim');
  t(!/teknisi Hexindo, jadi belum bisa/.test(cust.hasil), 'tidak dijawab template "hanya untuk teknisi"');

  const lanjut = await jalan({
    tanya: 'kalau yang di palangkaraya?',
    intent: { shouldSearch: false, searchType: 'company', optimizedQuery: 'Hexindo cabang Palangkaraya alamat' },
    history: [{ role: 'user', content: 'alamat hexindo sampit dmna' }, { role: 'assistant', content: '**Hexindo Cabang Sampit** ...' }],
  });
  t(lanjut.web === true && lanjut.meta.route === 'google_company', 'pertanyaan lanjutan yang dikenali intent "company" → web');

  const lain = await jalan({ tanya: 'siapa presiden amerika', intent: { shouldSearch: false, searchType: 'off_topic', optimizedQuery: '' } });
  t(lain.web !== true && lain.meta.route === 'rag_canned', `topik tak terkait tetap ditolak (route: ${lain.meta.route})`);

  return done();
};
