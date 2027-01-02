const { tanyaHargaUnit, generateResponseStream, runWithDeps, mockDeps, suite } = require('../helpers.cjs');

module.exports = async function () {
  const { t, done } = suite('harga unit baru (alat utuh) bukan harga part');

  const ya = ['Harga unit barunya sekarang brpa', 'Harga unit barunya berapa', 'Cek harga unitnya', 'harga unit baru zx200-5g',
    'berapa harga excavator baru', 'harga exca nya brp', 'how much is a new unit', 'harga alat ini berapa'];
  for (const q of ya) t(tanyaHargaUnit(q), `harga unit: "${q}"`);

  const tidak = ['harga control unit', 'cek harga unit control MC', 'harga power unit 12v', 'harga mesin', 'harga ecu',
    'cek harga main pump', 'unit tidak bisa swing', 'harga unit pump', 'berapa harga element air cleaner'];
  for (const q of tidak) t(!tanyaHargaUnit(q), `bukan harga unit: "${q}"`);

  const history = [
    { role: 'user', content: 'Berapa part number element air cleaner?' },
    { role: 'assistant', content: '| `YA00007394` | Air Cleaner Element Outer | Rp 2.024.170 |' },
  ];
  let calls = 0;
  const { d } = mockDeps([[]], { generate: async () => { calls++; return {}; }, stream: async () => { calls++; } });
  let streamed = '';
  const text = await runWithDeps(d, () => generateResponseStream('ZX200-5G', 'Alvianur', history, 'Harga unit barunya berapa', c => { streamed += c; }));
  t(/Sales/.test(text) && streamed === text && !/YA00007394|Rp/.test(text) && calls === 0 && d.meta.route === 'harga_unit',
    'lanjutan sesudah tanya part: dijawab tanpa AI, tidak mewarisi harga air cleaner');
  return done();
};
