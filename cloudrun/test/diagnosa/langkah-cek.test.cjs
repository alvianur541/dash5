const { testNames, findTestProcedures, runWithDeps, mockDeps, suite } = require('../helpers.cjs');
const { SYSTEM_PROMPT, rapikanFormat } = require('../.build/entry.cjs');

const S1 = `| 6 | Measure the swing motor drainage. | With constant speed | 0.4 L/min or less | Faulty swing motor |
| 5 | Monitor Pump 2 Delivery Pressure | When relieving swing | approx. 33.5 MPa | Faulty swing relief valve |
| 7 | Check if the main relief set pressure is correct. | — | — | — |`;

const TES = `Section: SECTION 4 OPERATIONAL PERFORMANCE TEST - Group 5 Component Test
Model: ZX138MF-5G
Kategori: TECHNICAL MANUAL

# SECTION 4 OPERATIONAL PERFORMANCE TEST
## Group 5 Component Test

### Main Pump Flow Rate Measurement

isi lain

---

# SECTION 4 OPERATIONAL PERFORMANCE TEST
## Group 5 Component Test

### Swing Motor Drainage

**Summary:**
1. Measure the amount of oil draining from the swing motor.

**Preparation:**
1. Install plug (ST 6214) to the return pipe.

**Measurement:**
1. Operate and hold the swing lever full stroke.

**Evaluation:**
Refer to T4-2.

### Travel Motor Drainage

isi travel`;

function fakeDb() {
  const q = {
    select() { return q; }, contains() { return q; }, filter() { return q; }, order() { return q; }, eq() { return q; }, limit() { return q; },
    then(resolve) { return Promise.resolve({ data: [{ id: 2036, content: TES, metadata: { Model: 'ZX138MF-5G', Kategori: 'TECHNICAL MANUAL' } }], error: null }).then(resolve); },
  };
  return { from: () => q, rpc: async () => ({ data: [], error: null }) };
}

module.exports = async function () {
  const { t, done } = suite('Troubleshooting rinci: prosedur ukur & bahasa');
  const names = testNames(S1);
  t(names.includes('swing motor drainage') && names.includes('main relief set pressure'), 'nama tes dari tabel troubleshooting', names);
  t(!names.some(n => /pump 2 delivery/.test(n)), 'item "Monitor …" (MPDr) bukan prosedur tes', names);

  const acak = testNames('5 Measure the travel motor With the motor The measured values Faulty travel motor drainage relieved are not within');
  t(acak.includes('travel motor drainage'), 'tabel ZX200 kolom teracak tetap terbaca', acak);
  const { d } = mockDeps([], { supabase: fakeDb() });
  const hasil = await runWithDeps(d, () => findTestProcedures('ZX138MF-5G', S1, S1));
  const isi = hasil?.content ?? '';
  t(/### Swing Motor Drainage/.test(isi) && /ST 6214/.test(isi) && /Evaluation/.test(isi), 'potongan Swing Motor Drainage lengkap sampai Evaluation', isi.slice(0, 200));
  t(!/Travel Motor Drainage|Main Pump Flow Rate/.test(isi), 'tes lain di chunk yang sama tidak ikut', isi);
  t(/^Section: SECTION 4/.test(isi), 'header sumber dipertahankan');

  const p = SYSTEM_PROMPT('ZX138MF-5G', false);
  t(/\*\*Sebelum mulai:\*\*/.test(p) && /kenapa ini dicek/.test(p) && /SATU aksi per nomor/.test(p) && /\*\*Standar:\*\*/.test(p) && /\*\*Kalau normal:\*\*/.test(p) && /\*\*Kalau di luar standar:\*\*/.test(p), 'format LANGKAH CEK memuat persiapan, alasan, langkah bernomor, standar, arti hasil');
  t(/### 1\. Cek Swing/.test(rapikanFormat('### 1. Cek Swing Pilot Pressure\n**Kalau normal:** lanjut.')), 'nomor heading cek dipertahankan pada format baru');
  t(/Kalimat WAJIB Bahasa Indonesia/.test(p) && /Fully swing/.test(p), 'aturan kalimat Indonesia + contoh salah');
  const cek = rapikanFormat('#### 1. Pemeriksaan Swing Pilot Pressure\n* **Hasil dan tindakan:** lanjut ke Langkah 2.\n     $$\\Delta Q = 60 \\times \\frac{q}{t}$$');
  t(/#### 1\. Pemeriksaan/.test(cek), 'nomor langkah di judul LANGKAH CEK dipertahankan', cek);
  t(/ΔQ = 60 × q\/t/.test(cek) && !/\$\$|\\frac/.test(cek), 'rumus LaTeX jadi teks biasa', cek);
  t(rapikanFormat('Pemeriksaan ini untuk memastikan relay bekerja.') === 'Kita cek ini untuk memastikan relay bekerja.'
    && rapikanFormat('Pemeriksaan ini bertujuan memastikan relay bekerja.') === 'Kita cek ini untuk memastikan relay bekerja.'
    && rapikanFormat('Pemeriksaan ini memastikan relay bekerja.') === 'Kita cek ini untuk memastikan relay bekerja.', 'pembuka kaku "Pemeriksaan ini untuk" jadi kalimat biasa');
  t(rapikanFormat('1. Baca nilainya.\n**Kalau normal:** lanjut.\n**Kalau ada yang tidak beres:** ganti.') === '1. Baca nilainya.\n\n**Kalau normal:** lanjut.\n\n**Kalau ada yang tidak beres:** ganti.', 'label hasil cek tampil sebagai paragraf sendiri');
  t(rapikanFormat('- **Standar:** `3 MPa`\n- **Kalau normal:** lanjut') === '- **Standar:** `3 MPa`\n- **Kalau normal:** lanjut', 'label di dalam butir tidak diubah');
  t(rapikanFormat('### 2. Cara kerja\nisi') === '### Cara kerja\nisi', 'judul bernomor di jawaban biasa tetap dirapikan');
  const ulang = rapikanFormat('- **Standar:** Kurang dari `15 L/min` (`less than 15 L/min`) pada kondisi relieved.\n- **Hasil dan tindakan:** di luar standar → travel motor rusak (*Faulty travel motor*). Rumus: $ΔQ = 60 × q/t$ (L/min). Harga $5$ USD tetap?');
  t(!/less than|Faulty/.test(ulang), 'ulangan kalimat Inggris dalam kurung dibuang', ulang);
  t(/Rumus: ΔQ = 60 × q\/t \(L\/min\)/.test(ulang), 'LaTeX satu dolar jadi teks biasa', ulang);
  t(/`15 L\/min` pada/.test(ulang), 'nilai standar tetap utuh', ulang);
  return done();
};
