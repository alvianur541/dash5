const { suite, mockDeps, runWithDeps, generateResponseStream, resolvePartsQuery, PROMO_KATEGORI, resetHargaWebCache } = require('../helpers.cjs');

const model = 'ZX200-5G';
const doc = (id, section, rows, Kategori = 'PARTS CATALOG') => ({
  id, metadata: { Model: model, Kategori }, content: `Section: ${section}\nModel: ${model}\nKategori: ${Kategori}\n\n${rows}`,
});
const pump = doc(6679, 'PUMP;UNIT', '27 | 2052073 | VALVE | qty:1 | svc:K2 (Cylinder kit)\n28 | 2052067 | VALVE | qty:1 | svc:K2 (Cylinder kit)');
const swing = doc(6674, 'MOTOR;OIL (SWING)', '131 | 0788809 | PLATE;VALVE | qty:1');
const boom = doc(6753, 'BOOM CYLINDER (L)', '00 | 4679673 | CYL.;BOOM | qty:1 | svc:H (H)');
const promo = doc(11221, `${PROMO_KATEGORI} - REMAN COMPONENT (Komponen Remanufacture: Pump, Motor, Cylinder, Engine)`,
  ['YA60039378PI | CYL.;BOOM LH', 'YA60039377PI | CYL;BOOM RH'].map(s => `${s} | Rp 69.847.900 | 20% | Rp 55.878.320  [Unit: ZX200-5G,ZX210F-5G,ZX210MF-5G]`).join('\n'), PROMO_KATEGORI);

module.exports = async () => {
  const { t, done } = suite('ZX200-5G: item dan posisi harus cocok');
  const prices = [];
  let data = [pump, swing];
  const supabase = {
    from() { return this; }, select() { return this; }, contains() { return this; }, in() { return this; },
    ilike() { return this; }, filter() { return this; }, order() { return this; }, limit: async () => ({ data }),
    rpc: async (_, { filter }) => ({ data: data.filter(d => d.metadata.Kategori === filter.Kategori) }),
  };
  const { d } = mockDeps([[]], { supabase, embed: async () => [1], webPrice: async pn => {
    prices.push(pn);
    return [];
  } });
  const ask = (q, history = []) => runWithDeps(d, () => generateResponseStream(model, 'Test', history, q, () => {}));
  const route = (q, history = []) => runWithDeps(d, () => resolvePartsQuery(q, history, model));
  const env = process.env.PROMO_UJI;
  try {
    process.env.PROMO_UJI = 'on';
    resetHargaWebCache();
    const q = 'Valve plate main pump harga';
    const a = await ask(q);
    const history = [{ role: 'user', content: q }, { role: 'assistant', content: 'VALVE 2052067 / 2052073' }];
    const b = await ask('Kirim part number valve plate ny', history);
    for (const text of [a, b]) t(/valve plate/i.test(text) && !/2052067|2052073|0788809/.test(text), 'tanpa VALVE generik atau plate motor swing');
    t(!prices.length, 'tanpa cek harga kandidat salah');
    t((await route('harga valve plate main pump 2052067')).content?.includes('2052067'), 'PN eksplisit tetap dicari');
    data = [doc(1, 'PUMP;UNIT (REINFORCEMENT TYPE)', '01 | 1234567 | PLATE;VALVE | qty:1\n02 | 1234568 | VALVE | qty:1'), swing];
    const match = await route(q);
    t(match.content?.includes('1234567') && !/1234568|0788809/.test(match.content), 'plate eksplisit pada varian pump tetap ditemukan');
    data = [promo, boom];
    prices.length = 0;
    const prior = [{ role: 'user', content: 'Cek harga boom' }];
    const cy = await ask('Cylinder boom', prior);
    t(cy.includes('55.878.320') && !cy.includes('4679673'), 'harga saja: reman tanpa baris kosong');
    const first = 'Berapa part number dan harga cylinder boom';
    const table = await ask(first);
    t(/YA60039378PI.*LH.*Reman.*69.847.900.*55.878.320/i.test(table) && /YA60039377PI.*RH/.test(table) && table.indexOf('YA60039378PI') < table.indexOf('4679673'), 'harga reman dahulu, katalog tetap ada untuk permintaan PN');
    data = [promo, doc(2, 'REMAN COMPONENT', 'YA60039379PI | CYL.;ARM | Rp 83.985.300 | 20% | Rp 67.188.240 [Unit: ZX200-5G]', PROMO_KATEGORI)];
    const arm = await ask('Klo arm cylinder', [{role:'user', content:first},{role:'assistant',content:table}]);
    t(arm.includes('67.188.240') && !arm.includes('BOOM'), 'follow-up arm tidak mencampur boom');
    data = [promo, boom];
    const pn = await route('PN cylinder boom');
    t(pn.content?.includes('4679673') && !pn.content.includes('YA6003937'), 'bukti untuk generator juga bersih');
    data = [{ ...promo, content: promo.content.replaceAll('[Unit: ZX200-5G,', '[Unit: ') }];
    t((await route('Cylinder boom', prior)).type === 'rag_canned', 'tanpa katalog minta konfirmasi');
  } finally {
    resetHargaWebCache();
    if (env === undefined) delete process.env.PROMO_UJI; else process.env.PROMO_UJI = env;
  }
  return done();
};
