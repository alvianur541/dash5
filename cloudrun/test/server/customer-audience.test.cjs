const { generateResponseStream, runWithDeps, mockDeps, suite, USAGE } = require('../helpers.cjs');

module.exports = async function () {
  const { t, done } = suite('akun customer: tanpa web, tanpa data teknisi, arahan ke service Hexindo');

  const OM = { id: 7, metadata: { Model: 'ZX200-5G', Kategori: 'OPERATOR MANUAL' }, content: 'Section: Daily Check - Hydraulic Oil Level\nCheck the hydraulic oil level gauge before operation.' };

  const jalan = async ({ audience, tanya, rows, skor = 0.05 }) => {
    let kirim = '', web = null, dipanggil = 0;
    const layar = [];
    const { d } = mockDeps([[{ text: 'Cek level oli hidrolik di sight gauge sebelum kerja.', usageMetadata: USAGE, live: true, finishReason: 'STOP' }]], {
      supabase: (() => {
        const q = { select: () => q, contains: () => q, ilike: () => q, filter: () => q, limit: () => q, or: () => q, in: () => q, eq: () => q, order: () => q,
          then: (r) => Promise.resolve({ data: rows, error: null }).then(r) };
        return { from: () => q, rpc: () => Promise.resolve({ data: rows.map((x) => ({ ...x, similarity: 0.9 })), error: null }) };
      })(),
      embed: async () => [0.1],
      rerank: async (_q, docs) => ({ results: docs.map((_, i) => ({ index: i, score: skor })), source: 'google' }),
      generate: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ shouldSearch: true, searchType: 'technical', optimizedQuery: 'hydraulic oil level check' }) }] } }] }),
    });
    if (audience) d.audience = audience;
    const stream = d.stream;
    d.stream = (body, model, cb, opts) => {
      dipanggil++;
      kirim = body.contents.at(-1).parts[0].text;
      web = opts?.enableGoogleSearch === true;
      return stream(body, model, cb, opts);
    };
    const hasil = await runWithDeps(d, () => generateResponseStream('ZX200-5G', 'Gahara', [], tanya, (c) => layar.push(c)));
    return { kirim, web, hasil, dipanggil, meta: d.meta };
  };

  const prev = process.env.WEB_PELENGKAP;
  process.env.WEB_PELENGKAP = 'medium';

  const cust = await jalan({ audience: 'customer', tanya: 'bagaimana cara cek level oli hidrolik', rows: [OM] });
  t(cust.web === false && cust.meta.route !== 'rag_web', 'customer, keyakinan rendah → tanpa pencarian web');
  t(cust.kirim.includes('[PENANYA: CUSTOMER') && cust.kirim.includes('Check the hydraulic oil level gauge'), 'customer → catatan penanya customer + data Operator Manual tetap dikirim');
  t(!cust.hasil.includes('PENANYA'), 'label penanya tidak bocor ke jawaban');

  const tek = await jalan({ audience: undefined, tanya: 'bagaimana cara cek level oli hidrolik', rows: [OM] });
  t(tek.web === true && !tek.kirim.includes('[PENANYA: CUSTOMER'), 'teknisi (tanpa audience) → perilaku lama, web pelengkap tetap boleh');

  const kosong = await jalan({ audience: 'customer', tanya: 'bagaimana cara setel tekanan main relief valve', rows: [] });
  t(kosong.dipanggil === 0 && kosong.meta.route === 'customer_no_data', 'customer, data kosong → jawaban tetap tanpa model & tanpa Google');
  t(/service Hexindo/.test(kosong.hasil) && /nomor seri/.test(kosong.hasil) && !/Technical Support Department/.test(kosong.hasil), 'arahan ke service Hexindo dengan model, nomor seri, hour meter');

  const kodeCust = await jalan({ audience: 'customer', tanya: '11431-2', rows: [] });
  t(kodeCust.dipanggil === 0 && /`11431-2`/.test(kodeCust.hasil) && /service Hexindo/.test(kodeCust.hasil) && !/tidak ditemukan di manual/.test(kodeCust.hasil), 'fault code customer → arahan aman, bukan "tidak ditemukan"');

  const kodeTek = await jalan({ audience: undefined, tanya: '11431-2', rows: [] });
  t(/tidak ditemukan di manual/.test(kodeTek.hasil), 'fault code teknisi tak ketemu → template lama');

  const kosongEn = await jalan({ audience: 'customer', tanya: 'how do I adjust the main relief valve pressure', rows: [] });
  t(/Hexindo service/.test(kosongEn.hasil) && /serial number/.test(kosongEn.hasil), 'customer berbahasa Inggris → arahan dalam bahasa Inggris');

  if (prev === undefined) delete process.env.WEB_PELENGKAP; else process.env.WEB_PELENGKAP = prev;
  return done();
};
