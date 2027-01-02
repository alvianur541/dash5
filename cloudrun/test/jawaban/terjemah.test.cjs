const { mintaTerjemah, generateResponseStream, runWithDeps, mockDeps, suite } = require('../helpers.cjs');

module.exports = async function () {
  const { t, done } = suite('permintaan terjemah menyalin jawaban sebelumnya apa adanya');

  for (const q of ['dude i ask in english', 'in english please', 'answer in english', 'pake bahasa inggris', 'jawab pakai bahasa indonesia',
    'translate', 'terjemahkan ke bahasa inggris', 'bahasa inggrisnya dong']) t(mintaTerjemah(q), `terjemah: "${q}"`);
  for (const q of ['berapa tekanan relief swing', 'please search parts number of main pump', 'can u check price for no 2 in that picture previously',
    'apa bahasa inggrisnya kunci momen untuk kalibrasi torque wrench di manual swing device']) t(!mintaTerjemah(q), `bukan terjemah: "${q}"`);

  const sebelumnya = 'Untuk arm cylinder seal kit ZX48U-5A:\n| Part Number | Nama Part | Qty | Harga |\n| :--- | :--- | :---: | :--- |\n| `YD00005193` | KIT;SEAL | 1 | Rp 6.794.603 |\nPeriode Promo: 5 November 2026 – 31 Desember 2026 (Harga normal: Rp 8.493.254, diskon 20%).';
  const history = [{ role: 'user', content: 'hei can u cek price for arm kit seal cylinder' }, { role: 'assistant', content: sebelumnya }];
  let body = null;
  const { d } = mockDeps([['ok']], { stream: async (b, _m, onChunk) => { body = b; onChunk('ok'); } });
  await runWithDeps(d, () => generateResponseStream('ZX48U-5A', 'Hasanuddin', history, 'dude i ask in english', () => {}));
  const terakhir = body?.contents?.at(-1)?.parts?.map(p => p.text).join('') ?? '';
  t(terakhir.includes('[PERMINTAAN TERJEMAH') && terakhir.includes('| `YD00005193` | KIT;SEAL | 1 | Rp 6.794.603 |'),
    'kasus nyata 24 Nov: jawaban sebelumnya (harga promo Rp 6.794.603) ikut utuh ke AI');
  t(/jangan menukar harga/i.test(terakhir), 'AI dilarang menukar harga promo/normal saat menerjemahkan');
  return done();
};
