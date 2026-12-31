const assert = require('node:assert');
const m = require('./helpers.cjs');

const cek = (t, label, uji) => {
  try { uji(); t(true, label); } catch (err) { t(false, `${label} (${err.message.split('\n').slice(0, 12).join(' ')})`); }
};

const baris = (id, title, extra = {}) => ({
  id, kind: 'component', title, doc_name: 'Technical Manual', kategori: 'OPERATIONAL PRINCIPLE', page_num: 10,
  storage_path: `zx200-5g/${id}.webp`, width: 800, height: 600, ...extra,
});

const WIPER = `Arus wiper terputus sebelum sampai motor.

### Kemungkinan penyebab
* Wiper relay rusak

### Langkah 1. Cek wiper relay
1. Tukar wiper relay dengan relay lain.
**Kalau normal:** lanjut.

### Langkah 2. Cek wiper motor
1. Ukur tegangan wiper motor.
**Kalau di luar standar:** ganti motor.`;

const SWING = `Swing lambat biasanya karena drain swing motor berlebih.

### Kemungkinan penyebab
* Swing motor aus

### Langkah 1. Cek swing motor drainage
1. Ukur drain swing motor.

### Langkah 2. Cek pressure sensor swing
1. Lihat nilai di MPDr.

### Langkah 3. Cek swing parking brake
1. Pastikan brake release.`;

module.exports = async function () {
  const { t, done } = m.suite('gambar otomatis dari katalog');
  const kat = [
    baris('w', 'Wiper Circuit (Electrical System) [1/2]'),
    baris('l', 'Work Light (9) Circuit (Electrical System)'),
    baris('s', 'Swing Motor Drainage — Summary (Component Test)', { kategori: 'TROUBLESHOOTING', tautan: [[7143, 0.9]] }),
    baris('b', 'Relief Valve — High-Pressure Relief Operation (Travel Device)', { tautan: [[7143, 0.9]] }),
    baris('p', 'Electrical System (Overview) (Component Layout)', { keywords: ['letak komponen'], legend: '1- Pressure Sensor (Swing); 2- Horn' }),
    baris('o', 'Swing Motor (Optional)'),
    baris('f', 'MC Fault Codes 11304, 11307 — Preparation (Troubleshooting A)', { kategori: 'TROUBLESHOOTING', tautan: [[7097, 1]] }),
    baris('g', 'MC Fault Codes 11200, 11202 — Preparation (Troubleshooting A)', { kategori: 'TROUBLESHOOTING', tautan: [[7097, 1]] }),
    baris('d', 'Disassembly of Swing Motor (Swing Device)', { kategori: 'WORKSHOP MANUAL', tautan: [[7588, 0.9]] }),
    baris('a', 'Assembly of Swing Motor (Swing Device)', { kategori: 'WORKSHOP MANUAL', tautan: [[7588, 0.6]] }),
    baris('h', 'Component Layout (Air Conditioner) [1/2]', { keywords: ['letak komponen'], legend: '1- Pressure Sensor (Swing); 2- Wiper Relay' }),
    baris('c', 'Swing Motor Circuit', { kind: 'sheet', kategori: 'Circuit Diagram' }),
  ].map(m.entriGambar);
  const judul = (tanya, jawab, ids = [], maks, ada) => m.pilihOtomatis(kat, ids, jawab, tanya, maks, ada).map(f => f.id);

  cek(t, 'keluhan wiper memunculkan rangkaian wiper tanpa diminta', () => assert.deepStrictEqual(judul('wipernya mati', WIPER), ['w']));
  cek(t, 'swing lambat: gambar tes dan letak sensor ikut, sistem lain dan opsional tidak', () => {
    const r = judul('swing lambat', SWING, [7143]);
    assert.ok(r.includes('s') && r.includes('p'), r.join());
    assert.ok(!r.some(x => ['b', 'o', 'c', 'w'].includes(x)), r.join());
  });
  cek(t, 'fault code hanya memakai gambar kode yang dibahas', () => assert.deepStrictEqual(
    judul('11307-04 artinya apa', 'Fault code 11307-04 berarti sensor abnormal. MC fault codes 11307 diperiksa dari konektor sensor. '.repeat(3), [7097]), ['f']));
  cek(t, 'bongkar memilih gambar bongkar, bukan rakit', () => assert.strictEqual(
    judul('cara bongkar swing motor', 'Disassembly swing motor dimulai dengan melepas housing swing motor dari swing device. '.repeat(3), [7588])[0], 'd'));
  cek(t, 'gambar yang sudah ada tidak diulang dan jatah dihormati', () => {
    const [w] = m.pilihOtomatis(kat, [], WIPER, 'wipernya mati');
    assert.deepStrictEqual(judul('wipernya mati', WIPER, [], 2, [w]), []);
    assert.deepStrictEqual(judul('wipernya mati', WIPER, [], 0), []);
  });
  cek(t, 'jawaban pendek atau topik lain tidak ditempeli gambar', () => {
    assert.deepStrictEqual(judul('wipernya mati', 'Oke, wiper sudah normal.'), []);
    assert.deepStrictEqual(judul('apa itu landcros', 'LANDCROS adalah merek baru Hitachi Construction Machinery yang dipakai sejak tahun lalu untuk semua unit. '.repeat(2)), []);
  });

  const panggil = [];
  const sb = isi => ({ rpc: async (nama, arg) => { panggil.push([nama, arg.p_model]); return isi; } });
  const jalan = (audience, isi) => m.runWithDeps({ supabase: sb(isi), audience, meta: {} }, () => m.katalogGambar('ZX200-5G'));
  m.kosongkanKatalogGambar();
  const baik = { data: [baris('x', 'Swing Motor'), baris('y', 'Travel Mode Control (ZX130-5G)')], error: null };
  const gagal = await jalan('technician', { data: null, error: { message: 'mati' } });
  const satu = await jalan('technician', baik);
  const dua = await jalan('technician', { data: [], error: null });
  const n = panggil.length;
  await jalan('customer', { data: [], error: null });
  cek(t, 'katalog gagal dibaca tidak disimpan, yang berhasil dipakai bersama teknisi', () => {
    assert.deepStrictEqual([gagal.length, satu.length, dua.length, n], [0, 1, 1, 2]);
  });
  cek(t, 'akun selain teknisi tidak memakai simpanan teknisi', () => assert.strictEqual(panggil.length, n + 1));
  m.kosongkanKatalogGambar();
  return done();
};
