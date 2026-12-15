const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { transformSync } = require('esbuild');
const vm = require('node:vm');
const context = { module: { exports: {} } };
vm.runInNewContext(transformSync(readFileSync(path.join(__dirname, 'figurePlacement.ts'), 'utf8'), { loader: 'ts', format: 'cjs' }).code, context);
const { placeFigures, uniqueFigures, figureTokens, citedFigure } = context.module.exports;

const fig = (title, kind = 'component') => ({ id: title, title, kind, storagePath: `p/${title}`, kategori: 'WORKSHOP MANUAL', docName: 'WM', pageNum: 1, width: 10, height: 10 });

test('rujukan hanya membuka satu gambar dengan dokumen dan halaman yang pasti', () => {
  const a = { ...fig('A'), docName: 'Workshop Manual', pageNum: 7 };
  const b = { ...fig('B'), docName: a.docName, pageNum: 70 };
  assert.equal(citedFigure('Sumber: Workshop Manual — Hal. 7', [a, b]), a);
  assert.equal(citedFigure('Workshop Manual, page 70', [a, b]), b);
  assert.equal(citedFigure('Manual, hal. 7', [a]), undefined);
  assert.equal(citedFigure('Workshop Manual, hal. 7–8', [a]), undefined);
  assert.equal(citedFigure('Workshop Manual, hal. 7', [a, { ...b, pageNum: 7 }]), undefined);
});
const JAWAB = [
  'Berikut urutan pembongkaran swing motor sesuai Workshop Manual.',
  '### Persiapan\n- Kuras oli dan siapkan special tool.',
  '1. Lepas `valve cover (24)` dari `casing (1)`.\n2. Keluarkan `shaft (4)`.',
  '### Swing motor\n16. Lepas inner race `bearing (3)` dari `shaft (4)` menggunakan mesin press.\n17. Keluarkan `piston (13)` dari `casing (1)`.',
  'Kalau nanti lanjut ke perakitan, kabari saja.',
].join('\n\n');

test('gambar diletakkan sesudah bagian jawaban yang menyebut komponennya, bukan selalu di bawah', () => {
  const seg = placeFigures(JAWAB, [fig('Disassembly of Swing Motor — langkah 16: Remove inner race of bearing (3) from shaft (4) (Swing Device)')]);
  const idx = seg.findIndex(s => s.kind === 'fig');
  assert.ok(idx > 0 && idx < seg.length - 1, 'gambar ada di tengah jawaban');
  assert.match(seg[idx - 1].text, /16\. Lepas inner race/);
  assert.equal(seg.map(s => s.kind === 'md' ? s.text : '').join('\n\n').replace(/\n{3,}/g, '\n\n'), JAWAB, 'teks jawaban utuh, tidak ada yang hilang');
});

test('gambar tanpa kecocokan dan galeri foto tetap di akhir', () => {
  const seg = placeFigures(JAWAB, [fig('Hydraulic Circuit Diagram (Standard) (lembar penuh)', 'sheet'), fig('Foto: ZX200-5G tampak samping', 'photo')]);
  assert.equal(seg.at(-1).kind, 'fig');
  assert.equal(seg.at(-1).figures.length, 2);
  assert.equal(seg.filter(s => s.kind === 'fig').length, 1);
});

test('judul bagian (heading) tidak dipisahkan dari isinya', () => {
  const md = 'Pengantar singkat.\n\n### Swing Motor\n\nIsi tentang swing motor dan parking brake.\n\nPenutup.';
  const seg = placeFigures(md, [fig('Swing Motor (Swing Device)')]);
  const idx = seg.findIndex(s => s.kind === 'fig');
  assert.match(seg[idx - 1].text, /Isi tentang swing motor/);
});

test('blok kode tidak dipotong walau berisi baris kosong', () => {
  const md = 'Awal swing motor.\n\n```\nbaris 1\n\nbaris 2 swing motor\n```\n\nAkhir.';
  const seg = placeFigures(md, [fig('Swing Motor (Swing Device)')]);
  assert.ok(seg.filter(s => s.kind === 'md').every(s => (s.text.match(/```/g) ?? []).length % 2 === 0));
});

test('gambar langkah tetap sesudah kondisi dan hasil yang menjorok ke langkah itu', () => {
  const md = '1. **Periksa swing motor**\n\n   - Kondisi dari manual.\n\n   - Hasil dari manual.\n\n2. Lanjutkan pemeriksaan.';
  const segments = placeFigures(md, [fig('Swing Motor')]);
  assert.equal(segments[1].kind, 'fig');
  assert.match(segments[0].text, /Hasil dari manual\.$/);
  assert.match(segments[2].text, /^2\./);
});

test('gambar kembar (utama + tambahan) hanya tampil sekali; token judul bersih', () => {
  const a = fig('Swing Motor (Swing Device)');
  assert.equal(uniqueFigures([a], [a, fig('X')]).length, 2);
  assert.deepEqual([...figureTokens('REGULATOR;PUMP — gambar urai (hal. 007)')], ['regulator', 'pump']);
});
