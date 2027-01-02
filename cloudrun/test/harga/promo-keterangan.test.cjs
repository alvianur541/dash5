const { tandaiPromo, hargaPromoSaja, assemblyPriceTable, suite } = require('../helpers.cjs');

module.exports = async () => {
  const { t, done } = suite('promo: kolom Keterangan menyebut Promo Q berapa');
  const data = '4658521                | Engine Oil Filter         |        Rp 645.593 |   20% |        Rp 516.474';
  const m = hargaPromoSaja(data);
  t(m.get('4658521')?.has('516474') && !m.get('4658521')?.has('645593'), 'hanya harga promo yang terbaca, bukan harga normal');

  const dua = tandaiPromo('| Part Number | Nama Part | Harga Normal | Harga Promo |\n|---|---|---|---|\n| `YD00005192` | KIT;SEAL | Rp 9.223.243 | Rp 7.378.594 |\n| `XB00003745` | ROD | Rp 1.000 | - |\n| **Total** | | | **Rp 7.378.594** |').split('\n');
  t(dua[0].endsWith('| Keterangan |') && dua[1].endsWith('| :--- |'), `kolom Keterangan ditambahkan (${dua[0]})`);
  t(dua[2].endsWith('| Rp 7.378.594 | Promo Q3 |'), `baris promo ditandai (${dua[2]})`);
  t(!/Promo Q3/.test(dua[3] + dua[4]), 'baris tanpa promo dan baris total tidak ditandai');
  t(new Set(dua.map(l => l.split('|').length)).size === 1, 'jumlah kolom semua baris sama');

  const ket = tandaiPromo('| Part Number | Nama Part | Harga | Keterangan |\n|---|---|---|---|\n| `4658521` | Filter | Rp 516.474 | Section CYL |\n| `4658521` | Filter | Rp 645.593 | Section CYL |', m).split('\n');
  t(ket[2].endsWith('| Promo Q3 · Section CYL |') && ket[3].endsWith('| Section CYL |'), `satu kolom harga: ditandai hanya bila angkanya harga promo (${ket[2]})`);
  const sudah = tandaiPromo('| PN | Harga Promo | Keterangan |\n|---|---|---|\n| `4658521` | Rp 516.474 | PROMO Q3 FY2026 |');
  t(sudah.endsWith('| Promo Q3 |'), 'tulisan promo yang sudah ada diseragamkan, tidak dobel');
  t(/\| Remarks \|\n/.test(tandaiPromo('| Part Number | Normal Price | Promo Price |\n|---|---|---|\n| `4658521` | Rp 2 | Rp 1 |')), 'tabel Inggris memakai Remarks');
  const biasa = '| Part Number | Nama Part | Harga |\n|---|---|---|\n| `4610138` | MOTOR | Rp 5 |';
  t(tandaiPromo(biasa, m) === biasa, 'tabel tanpa promo tidak berubah');

  const tabel = assemblyPriceTable([{ pn: '4610138', label: 'SWING MOTOR', catalog: true, promo: 'Rp 80' }, { pn: '4610139', label: 'SWING MOTOR', catalog: true }],
    new Map([['4610138', [{ pn: '4610138', nama: 'X', harga: 'Rp 100' }]], ['4610139', [{ pn: '4610139', nama: 'X', harga: 'Rp 90' }]]]), 'id', true);
  t(/`4610138` \|[^\n]*\| Rp 80 \| Promo Q3 \|/.test(tabel) && !/`4610139`[^\n]*Promo/.test(tabel), `tabel assembly ikut (${tabel})`);
  return done();
};
