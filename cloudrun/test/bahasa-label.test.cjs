const { lengkapiHarga, resetHargaWebCache, langDirective, runWithDeps, mockDeps, suite } = require('./helpers.cjs');

module.exports = async () => {
  const { t, done } = suite('jawaban berbahasa Inggris: label tetap ikut berbahasa Inggris');

  const en = langDirective('en');
  for (const label of ['Part Name', 'Not available', 'Check failed, please resend', 'Type the PN to check', 'Price source: Hexindoparts.com',
    'Prices exclude VAT.', 'Before you start', 'Standard', 'If normal', 'If out of standard', 'Condition', 'Description', 'Manual action', '## Code X']) {
    t(en.includes(label), `langDirective EN menyebut label "${label}"`);
  }
  t(!/Nama Part|Belum tersedia|Sumber harga|Langkah Cek|Tindakan Manual/.test(en), 'langDirective EN tidak memuat label Indonesia');
  t(langDirective('id').startsWith('[BAHASA:'), 'langDirective ID tidak berubah');

  resetHargaWebCache();
  const web = { YA00020592: [{ pn: 'YA00020592', nama: 'VALVE', harga: 'Rp 942.464' }], 4724585: [] };
  const { d } = mockDeps([[]], { webPrice: async pn => { if (pn === 'XB00003796') throw new Error('500'); return web[pn] ?? []; } });
  const jawab = 'Here are the parts:\n\n| Part Number | Part Name | Price |\n| :--- | :--- | :--- |\n| `4724585` | VALVE | Type the PN to check |\n| `YA00020592` | VALVE | Type the PN to check |\n| `XB00003796` | ROD | Type the PN to check |\n\nPrice source: Hexindoparts.com';
  const out = await runWithDeps(d, () => lengkapiHarga(jawab, new Map(), '', 'en'));
  t(out.includes('| `4724585` | VALVE | Not available |'), 'kasus nyata 24 Nov: PN tak terdaftar di jawaban EN → "Not available" (bukan "Belum tersedia")');
  t(out.includes('| `XB00003796` | ROD | Check failed, please resend |'), 'situs error di jawaban EN → "Check failed, please resend"');
  t(out.includes('Rp 942.464'), 'harga tetap terisi');
  t(!/Belum tersedia|Gagal dicek/.test(out), 'tidak ada label Indonesia di jawaban EN');

  resetHargaWebCache();
  const id = await runWithDeps(d, () => lengkapiHarga(jawab.replace(/Part Name \| Price/, 'Nama Part | Harga').replace(/Type the PN to check/g, 'Ketik PN untuk cek')));
  t(id.includes('| `4724585` | VALVE | Belum tersedia |') && id.includes('Gagal dicek, kirim ulang'), 'jawaban Indonesia tetap memakai label Indonesia');

  return done();
};
