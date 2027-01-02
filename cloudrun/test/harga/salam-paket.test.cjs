const { salamWaktu, paketTanpaJenis, generateResponseStream, runWithDeps, mockDeps, suite } = require('../helpers.cjs');

const wib = (jam, menit = 0) => new Date(Date.UTC(2026, 10, 20, jam - 7, menit));

module.exports = async function () {
  const { t, done } = suite('Salam waktu dari kode & "harga paket" tanpa jenis');

  t(salamWaktu(wib(7)) === 'Pagi' && salamWaktu(wib(12)) === 'Siang' && salamWaktu(wib(16)) === 'Sore', 'pagi/siang/sore sesuai jam WIB');
  t(salamWaktu(wib(21, 33)) === 'Malam' && salamWaktu(wib(22, 5)) === 'Malam', 'kasus 20 Nov 21.33 & 22.05 WIB → Malam (dulu dijawab "Pagi")');
  t(salamWaktu(wib(2)) === 'Malam' && salamWaktu(wib(4)) === 'Pagi', 'dini hari Malam, mulai 04.00 Pagi');

  t(paketTanpaJenis('harga paket', 'harga paket', null), '"harga paket" tanpa jenis → tanya balik');
  t(!paketTanpaJenis('harga paket 500 jam', 'harga paket 500 jam', null), 'paket + interval → langsung dicari');
  t(!paketTanpaJenis('harga paket OH', 'harga paket OH', null), 'paket OH → langsung dicari');
  t(!paketTanpaJenis('harga paket', 'paket overhaul swing\nLanjutan teknisi: harga paket', null), 'jenis paket dari konteks sebelumnya → langsung dicari');
  t(!paketTanpaJenis('harga paket', 'harga paket', 'swing motor'), 'ada komponen → langsung dicari');
  t(!paketTanpaJenis('paket data hp habis', 'paket data hp habis', null) && !paketTanpaJenis('kirim paket ke 2 unit', 'kirim paket ke 2 unit', null),
    'kalimat "paket" yang bukan tanya harga/isi paket tidak ditanya balik');

  {
    const { d } = mockDeps([[]]);
    let dipanggil = false;
    d.stream = async () => { dipanggil = true; };
    let teks = '';
    await runWithDeps(d, () => generateResponseStream('ZX200-5G', 'Teknisi', [{ role: 'user', content: 'Tes tes.' }, { role: 'assistant', content: 'Halo.' }], 'harga paket', c => { teks += c; }));
    t(!dipanggil && /Periodic Maintenance/.test(teks) && /OH/.test(teks), 'jawaban tanya balik tanpa memanggil model', teks.slice(0, 120));
  }

  return done();
};
