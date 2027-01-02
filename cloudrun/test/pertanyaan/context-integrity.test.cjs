const { mockDeps, runWithDeps, bacaPertanyaan, suite, bacaanSetia, blokKasus, lengkapiRiwayatFoto, answerGuard } = require('../helpers.cjs');

module.exports = async () => {
  const { t, done } = suite('Asal data teknisi dan ketepatan konteks');
  const user = content => ({ role: 'user', content });
  const ai = content => ({ role: 'assistant', content });
  const foto = lengkapiRiwayatFoto([user(''), ai('Dugaan kode 11006-02, tegangan 24 V.')]);
  t(!/11006-02/.test(blokKasus(foto, 'lanjut')), 'kode dugaan dari foto bukan laporan teknisi');
  t(!bacaanSetia('tegangannya rendah', 'tegangan terukur 24 V rendah', foto), 'bacaan foto sintetis bukan angka teknisi');
  t(!bacaanSetia('masih lemah', 'tekanan 31 MPa masih lemah', [ai('Standar 31 MPa')]), 'standar AI bukan observasi');
  t(bacaanSetia('masih lemah', 'tekanan 31 MPa masih lemah', [user('tekanan 31 MPa')]), 'pertahankan angka laporan sebelumnya');
  for (const [a, b] of [['suhu -10 °C', 'suhu 10 °C'], ['tekanan 35 bar', 'tekanan 35 MPa'], ['arus 5 mA', 'arus 5 A'], ['tegangan 24 V', 'tegangan 24'], ['pressure 2,5', 'pressure 2,5 MPa'], ['tekanan 5 MPa', 'tekanan 5 MPa saat full stroke']]) {
    t(!bacaanSetia(a, b, []), `jangan ubah atau tambah kondisi: ${a} → ${b}`);
  }
  t(bacaanSetia('tegangan 24 volt', 'tegangan 24 V', []), 'ejaan satuan setara');
  t(bacaanSetia('tekanan 5 MPa', 'tekanan 5 MPa saat full stroke', [user('saat full stroke')]), 'kondisi dari teknisi boleh dipakai');
  const guard = answerGuard(null, 'ZX200-5G', 'PN filter', 'id', 'Section: Maintenance\nSerial: 1234567\nPressure 25000 kPa\nPN: 7654321', false);
  t(guard('PN 1234567').withheld === 1 && guard('PN 25000').withheld === 1, 'serial dan angka standar bukan bukti PN');
  t(guard('PN 7654321').withheld === 0, 'PN eksplisit dipertahankan');
  const original = 'Tegangan sensor terbaca 5 V';
  const bad = { question: 'Tegangan sensor terbaca 5 A', searchType: 'technical', need: 'complaint',
    optimizedQuery: 'sensor current 5 A', asks: ['wrong component current'] };
  const { d } = mockDeps([], { generate: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(bad) }] } }] }) });
  const result = await runWithDeps(d, () => bacaPertanyaan(original, [], 'ZX200-5G'));
  t(result?.question === original && result.optimizedQuery === original && !result.asks.length, 'rewrite ditolak juga membuang kata pencarian yang salah');
  return done();
};
