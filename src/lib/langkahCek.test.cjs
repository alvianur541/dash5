const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { transformSync } = require('esbuild');
const vm = require('node:vm');
const context = { module: { exports: {} } };
vm.runInNewContext(transformSync(readFileSync(path.join(__dirname, 'langkahCek.ts'), 'utf8'), { loader: 'ts', format: 'cjs' }).code, context);
const { hasilCek, judulData, judulKode, judulLangkah, rapikanHasilCek } = context.module.exports;

test('label hasil cek dikenali dalam Indonesia dan Inggris', () => {
  for (const [teks, jenis] of [
    ['Standar: 3.4 - 4.0 MPa', 'standar'], ['Standard: 5 MPa', 'standar'],
    ['Kalau normal: lanjut ke Langkah 2.', 'normal'], ['If normal: go to Step 2.', 'normal'],
    ['Kalau di luar standar (kurang dari 3.4 MPa): pilot valve rusak.', 'luar'],
    ['Kalau ada yang tidak beres: ganti.', 'luar'], ['If out of standard: faulty pilot valve.', 'luar'],
  ]) assert.equal(hasilCek(teks), jenis, teks);
  for (const teks of ['Kalau travel juga lambat: cek A-3.', 'Standar kecepatan swing dibaca dari MPDr', 'Catatan: unit dingin']) assert.equal(hasilCek(teks), null, teks);
});

test('judul langkah dipisah menjadi nomor dan nama cek', () => {
  assert.deepEqual({ ...judulLangkah('Langkah 2. Cek Pump 2 Control Pressure') }, { nomor: 'Langkah 2', judul: 'Cek Pump 2 Control Pressure' });
  assert.deepEqual({ ...judulLangkah('Step 10: Check drainage') }, { nomor: 'Step 10', judul: 'Check drainage' });
  assert.equal(judulLangkah('Kemungkinan penyebab'), null);
  assert.equal(judulLangkah('Langkah 2'), null);
});

test('label di dalam butir atau menempel menjadi paragraf sendiri', () => {
  assert.equal(
    rapikanHasilCek('4. Baca nilainya.\n   - **Standar:** 3 MPa\n- **Kalau normal:** lanjut.\n**Kalau di luar standar:** ganti.\n### Langkah 2. Cek lain'),
    '4. Baca nilainya.\n\n**Standar:** 3 MPa\n\n**Kalau normal:** lanjut.\n\n**Kalau di luar standar:** ganti.\n\n### Langkah 2. Cek lain',
  );
});

test('jawaban tanpa langkah cek dan isi blok kode tidak disentuh', () => {
  const spek = 'Torsi baut:\n- **Standar:** 58 N·m\n- **Kunci:** 8 mm';
  assert.equal(rapikanHasilCek(spek), spek);
  const kode = '**Kalau normal:** lanjut.\n\n```\n- **Standar:** x\n```';
  assert.equal(rapikanHasilCek(kode), kode);
});

test('nomor dan judul langkah memakai ukuran huruf yang sama', () => {
  const css = readFileSync(path.join(__dirname, '../index.css'), 'utf8');
  const nomor = css.match(/\.markdown-body \.md-step-no \{[^}]*\}/)[0];
  assert.match(css, /h3\.md-step \{[^}]*font-size: 16px/);
  assert.match(nomor, /background: var\(--accent-main\)/);
  assert.doesNotMatch(nomor, /font-size/);
});

test('sub-langkah di bawah hasil cek tidak berubah menjadi blok kode', () => {
  const jawaban = [
    '2. Monitor `EC Dial (V)`.',
    '   - **Standard:** `0.6±0.1 V`.',
    '   - **If normal:** inspect wiring.',
    '   - **If out of standard (voltage is lower):**',
    '     - Turn key switch OFF.',
    '     - Measure resistance:',
    '       - **Standard:** `0.5 Ω`.',
    '       - If out of standard: Faulty engine control dial.',
    '     - If dial resistance is normal, measure harness.',
    '   - **If out of standard (voltage is higher):**',
    '     - Measure resistance again.',
    '',
    '## Code ENG:0005B-04',
  ].join('\n');
  const hasil = rapikanHasilCek(jawaban);
  assert.equal(hasil, [
    '2. Monitor `EC Dial (V)`.', '',
    '**Standard:** `0.6±0.1 V`.', '',
    '**If normal:** inspect wiring.', '',
    '**If out of standard (voltage is lower):**', '',
    '- Turn key switch OFF.',
    '- Measure resistance:',
    '  - **Standard:** `0.5 Ω`.',
    '  - If out of standard: Faulty engine control dial.',
    '- If dial resistance is normal, measure harness.', '',
    '**If out of standard (voltage is higher):**', '',
    '- Measure resistance again.', '',
    '## Code ENG:0005B-04',
  ].join('\n'));
});

test('butir biasa sesudah label ikut digeser, langkah berikutnya tetap', () => {
  assert.equal(
    rapikanHasilCek('10. Ukur.\n    - **Kalau normal:** lanjut.\n    - Pasang lagi connector.\n      - Kencangkan.\n11. Cek lain.\n    - Lepas.'),
    '10. Ukur.\n\n**Kalau normal:** lanjut.\n\n- Pasang lagi connector.\n  - Kencangkan.\n11. Cek lain.\n    - Lepas.',
  );
});

test('judul fault code dikenali, judul biasa tidak', () => {
  for (const [teks, nomor, judul] of [
    ['Code 13006-02', 'Code 13006-02', ''], ['Kode 11000-02 (11000-2)', 'Kode 11000-02 (11000-2)', ''],
    ['Code ENG:0005B-04', 'Code ENG:0005B-04', ''], ['Kode E: 1100', 'Kode E: 1100', ''], ['Kode AC:44', 'Kode AC:44', ''],
    ['Kode 004BA-04 / P1202 (P1202/4)', 'Kode 004BA-04 / P1202 (P1202/4)', ''],
    ['Kode 11004-2 — MC Communication Error', 'Kode 11004-2', 'MC Communication Error'],
    ['Code W:2307: Engine Control Dial Failure', 'Code W:2307', 'Engine Control Dial Failure'],
  ]) assert.deepEqual({ ...judulKode(teks) }, { nomor, judul }, teks);
  for (const teks of ['Code Correlation & Root Cause Analysis', 'Analisa Hubungan Kode', 'Kode error di monitor', 'Hubungan Kedua Kode', 'Langkah 2. Cek kode 11004-2', 'Dugaan penyebab']) assert.equal(judulKode(teks), null, teks);
  assert.deepEqual({ ...judulKode('Dugaan 2. Lelah logam dari lubang pin') }, { nomor: 'Dugaan 2', judul: 'Lelah logam dari lubang pin' });
  assert.deepEqual({ ...judulKode('Cause 1: Shock load') }, { nomor: 'Cause 1', judul: 'Shock load' });
});

test('bubble oranye hanya untuk judul spesifikasi dan harga, bukan judul penjelasan', () => {
  for (const teks of ['Engine Specifications', 'Engine Settings & Performance Standards', 'Electrical & Auxiliary Settings', 'Harga part', 'Swing motor price', 'Berat Swing Motor', 'Dimensi Utama Unit (Std. Specification)', 'Data Teknis Pengikat Cylinder Head', 'Engine Compression Pressure Standard']) assert.equal(judulData(teks), true, teks);
  for (const teks of ['Possible Causes', 'Kemungkinan penyebab dan urutan pemeriksaan hydraulic system', 'Preparation', 'Persiapan', 'If All Checks Are Normal', 'Inspection Procedure', 'Standar dan Prosedur Pengukuran Sinyal CAN', 'Operation', 'Component Construction', 'Prinsip dasarnya']) assert.equal(judulData(teks), false, teks);
});

test('judul fault code berlabel oranye seperti langkah', () => {
  const css = readFileSync(path.join(__dirname, '../index.css'), 'utf8');
  assert.match(css, /h2\.md-code,\s*\.markdown-body h3\.md-code,\s*\.markdown-body h3\.md-step \{/);
});
