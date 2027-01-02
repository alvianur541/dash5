const { suite, mockDeps, runWithDeps, generateResponseStream, resolvePartsQuery, assemblyRequest, PROMO_KATEGORI, lengkapiHarga } = require('../helpers.cjs');

module.exports = async () => {
  const { t, done } = suite('Audit 8: assembly, kemasan oli, dan diskon');
  const model = 'ZX200-5G';
  const doc = (id, section, rows, Kategori = 'PARTS CATALOG') => ({ id, metadata: { Model: model, Kategori },
    content: `Section: ${section}\nModel: ${model}\nKategori: ${Kategori}\n${rows}` });
  const data = [
    doc(1, 'PUMP DEVICE', '00 | 1234567 | PUMP-DEVICE | qty:1\n01 | 1234568 | MAIN PUMP | qty:1\n02 | 1234569 | MAIN PUMP | qty:1'),
    doc(2, 'SWING DEVICE', '00 | 4610138 | MOTOR;OIL | qty:1\n01 | 4610139 | MOTOR;OIL | qty:1'),
    doc(3, 'TRAVEL DEVICE', '00 | 4610140 | MOTOR;OIL | qty:1'),
  ];
  const supabase = {
    from() { return this; }, select() { return this; }, contains() { return this; }, in() { return this; },
    filter() { return this; }, order() { return this; }, limit: async () => ({ data }),
  };
  const prices = { 1234567: 'Rp 100.000', 4610138: 'Rp 200.000', 4610140: 'Rp 300.000' };
  const ask = async (q, partsOnly = false) => {
    const { d } = mockDeps([[]], { supabase,
      generate: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ searchType: 'parts', question: q, optimizedQuery: q }) }] } }] }),
      webPrice: async pn => prices[pn] ? [{ pn, nama: 'PART', harga: prices[pn] }] : [] });
    return runWithDeps(d, async () => partsOnly ? (await resolvePartsQuery(q, [], model)).priceTable : generateResponseStream(model, 'Test', [], q, () => {}));
  };
  const q = 'Oke kirim harga main pump sm swing motor';
  const a = await ask(q);
  t(/1234567.*100.000/.test(a) && /4610138.*200.000/.test(a) && !/123456[89]|4610139|4610140/.test(a)
    && /hexindoparts\.com/i.test(a) && /S\/N/.test(a), 'harga dua assembly tanpa deretan PN kosong atau travel motor');
  const b = await ask('PN dan harga main pump sama swing motor', true);
  t(/1234568/.test(b) && /4610139/.test(b), 'permintaan PN tetap lengkap');
  t(!assemblyRequest(q + ' 4610138', [], model), 'PN literal tidak dialihkan');
  data.splice(1, 1);
  const partial = await ask(q);
  t(/SWING MOTOR.*belum terverifikasi/.test(partial) && /1234567/.test(partial), 'motor tanpa data tidak hilang dari jawaban');
  data.push(doc(4, `${PROMO_KATEGORI} - LUBRICANT — Berlaku Semua Model`,
    'HTCDH1P | HTC ENG OIL DH1 PAIL | Rp 2.337.200 | 15% | Rp 1.986.620\nHTC46TPP | HYD OIL PAIL | Rp 300.000\n4658521 | ENGINE OIL FILTER | Rp 400.000', PROMO_KATEGORI));
  prices.HTCDH1P = 'Rp 2.400.000';
  const old = process.env.PROMO_UJI;
  let oil;
  try {
    process.env.PROMO_UJI = 'on';
    const current = await ask('Harga oli mesin berapa sekarang');
    t(/HTCDH1P.*2\.400\.000.*1\.986\.620/.test(current), 'harga normal web dan promo aktif terpisah');
    process.env.PROMO_UJI = 'off';
    oil = await ask('Harga oli mesin berapa sekarang');
  } finally {
    if (old === undefined) delete process.env.PROMO_UJI; else process.env.PROMO_UJI = old;
  }
  t(assemblyRequest('Harga oli mesin berapa sekarang', [], 'ZX65USB-5A')?.oil, 'kemasan oli untuk model lain');
  t(/HTCDH1P.*PAIL.*2\.400\.000/.test(oil) && /hexindoparts\.com/i.test(oil)
    && !/HTC46TPP|4658521|\d+\s*(?:L\b|liter)|1\.986\.620/i.test(oil), 'hanya kemasan tertera dan harga web setelah promo berakhir');
  const follow = 'Ngaa ad diskon gitu';
  const { d } = mockDeps([[{ text: 'Tidak ada diskon.', live: true, finishReason: 'STOP' }]]);
  let streamed = '';
  const answer = await runWithDeps(d, () => generateResponseStream(model, 'Test', [
    { role: 'user', content: 'Harga oli mesin berapa sekarang' }, { role: 'assistant', content: oil },
  ], follow, chunk => { streamed += chunk; }));
  t(!/tidak ada diskon/i.test(streamed) && /belum terverifikasi/i.test(streamed), 'tidak menyiarkan penolakan diskon mentah');
  t(/diskon belum terverifikasi/i.test(answer), 'jawaban akhir follow-up diskon tidak menyimpulkan ketiadaan');
  const check = text => runWithDeps(d, () => lengkapiHarga(text));
  for (const claim of ['Saat ini tidak ada diskon untuk oli mesin.', 'Belum ada promo berlaku.', 'Diskon tidak tersedia saat ini.', 'Tidak ada promo atau diskon yang aktif.', 'Saat ini **tidak ada diskon** tambahan.', 'Diskon untuk oli mesin tidak ada.']) {
    const reply = await check(claim + '\n\nSumber harga: hexindoparts.com');
    t(/belum.*terverifikasi/i.test(reply) && !reply.includes(claim) && reply.includes('hexindoparts.com'), `${follow}: ${claim}`);
  }
  const stated = 'Promo Q3 berakhir 31 Desember. Diskon 15% tercantum pada baris promo.';
  t(await check(stated) === stated, 'tidak mengubah promo positif');
  return done();
};
