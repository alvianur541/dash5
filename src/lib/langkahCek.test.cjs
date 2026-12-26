const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { transformSync } = require('esbuild');
const vm = require('node:vm');
const context = { module: { exports: {} } };
vm.runInNewContext(transformSync(readFileSync(path.join(__dirname, 'langkahCek.ts'), 'utf8'), { loader: 'ts', format: 'cjs' }).code, context);
const { hasilCek, judulLangkah, rapikanHasilCek } = context.module.exports;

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
  assert.match(css, /h3\.md-step \{[^}]*font-size: var\(--chat-h2\)/);
  assert.match(nomor, /background: var\(--accent-main\)/);
  assert.doesNotMatch(nomor, /font-size/);
});
