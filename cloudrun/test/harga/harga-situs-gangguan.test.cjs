const { hargaWeb, blokHargaWeb, lengkapiHarga, resetHargaWebCache, situsHargaGangguan, runWithDeps, mockDeps, suite } = require('../helpers.cjs');

module.exports = async () => {
  const { t, done } = suite('situs harga mati: cek dilewati sementara, label tidak menyuruh kirim ulang');
  resetHargaWebCache();
  try {
    let panggil = 0;
    const mati = async () => { panggil++; throw new Error('fetch failed'); };

    const satu = mockDeps([[]], { webPrice: mati });
    await runWithDeps(satu.d, () => hargaWeb(['4610138']));
    t(!situsHargaGangguan(), 'satu PN gagal belum dianggap situs mati');

    const dua = mockDeps([[]], { webPrice: mati });
    const hasil = await runWithDeps(dua.d, () => hargaWeb(['8099394', '8099395']));
    t(situsHargaGangguan(), 'tiga PN gagal beruntun → situs dianggap gangguan');
    t([...hasil.values()].every(v => v === null), 'hasil gagal tetap null');
    t(/kirim ulang TIDAK membantu/.test(blokHargaWeb(hasil)), 'blok data memberi tahu model situs gangguan');

    const sebelum = panggil;
    const tiga = mockDeps([[]], { webPrice: mati });
    const cepat = Date.now();
    const lewat = await runWithDeps(tiga.d, () => hargaWeb(['263G6-73101', '263E6-72011']));
    t(panggil === sebelum && Date.now() - cepat < 200, `saat gangguan situs tidak dipanggil lagi (${panggil - sebelum} panggilan)`);
    t([...lewat.values()].every(v => v === null), 'PN saat gangguan bernilai null');

    const jawaban = '| Part Number | Nama Part | Harga |\n|---|---|---|\n| `4610138` | MOTOR;OIL | Gagal dicek, kirim ulang |';
    const id = await runWithDeps(mockDeps([[]], { webPrice: mati }).d, () => lengkapiHarga(jawaban));
    t(id.includes('Situs harga gangguan') && !id.includes('kirim ulang'), 'sel harga: "Situs harga gangguan"');
    const en = await runWithDeps(mockDeps([[]], { webPrice: mati }).d, () => lengkapiHarga(jawaban, new Map(), '', 'en'));
    t(en.includes('Price site unavailable'), 'sel harga EN: "Price site unavailable"');

    resetHargaWebCache();
    const kadang = async (pn) => { if (pn === '4610138') throw new Error('HTTP 500'); return []; };
    await runWithDeps(mockDeps([[]], { webPrice: kadang }).d, () => hargaWeb(['4610138', '8099394', '8099395', '8099396']));
    t(!situsHargaGangguan(), 'ada PN yang dijawab situs → tidak dianggap gangguan');
  } finally {
    resetHargaWebCache();
  }
  return done();
};
