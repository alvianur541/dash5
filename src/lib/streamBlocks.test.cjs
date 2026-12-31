const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { transformSync } = require('esbuild');
const context = { module: { exports: {} } };
vm.runInNewContext(transformSync(readFileSync(path.join(__dirname, 'streamBlocks.ts'), 'utf8'), { loader: 'ts', format: 'cjs' }).code, context);
const splitBlocks = md => [...context.module.exports.splitBlocks(md)];

const CONTOH = [
  'Kalimat pembuka.\n\n### Langkah 1. Cek fuse\nAlasan.\n\n1. Buka cover.\n2. Lihat fuse.\n\n**Standar:** `24 V`\n\n### Langkah 2. Cek relay\n1. Tukar relay.',
  '1. Satu\n\n2. Dua\n\n   lanjutan dua\n\n3. Tiga\n\nParagraf sesudah daftar.\n\n- a\n\n- b\n  - c\n\nTutup.',
  '## Harga\n\n| PN | Harga |\n|---|---|\n| `4658695` | Rp 1 |\n\nSumber harga: Hexindoparts.com\n\n> catatan\n\n> kedua',
  'Awal\n\n```\nkabel 12\n\n### bukan judul\n```\n\n~~~\na\n\nb\n~~~\n\nAkhir',
  '\n\nMulai kosong\n\n\n\nJeda lebar\n\n    kode indent\n\nSelesai\n\n',
];

async function html() {
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { default: Markdown } = await import('react-markdown');
  const { default: gfm } = await import('remark-gfm');
  const satu = md => renderToStaticMarkup(createElement(Markdown, { remarkPlugins: [gfm] }, md)).trim();
  const rapat = s => s.replace(/>\n+</g, '><');
  return { utuh: md => rapat(satu(md)), potong: md => rapat(splitBlocks(md).map(satu).join('\n')) };
}

test('jawaban yang dipecah per bagian tampil sama persis dengan yang utuh', async () => {
  const { utuh, potong } = await html();
  const contoh = process.env.CONTOH_JAWABAN ? JSON.parse(readFileSync(process.env.CONTOH_JAWABAN, 'utf8')) : CONTOH;
  for (const md of contoh) assert.equal(potong(md), utuh(md));
});

test('bagian yang sudah lengkap tidak berubah saat teks bertambah', () => {
  const md = CONTOH[0];
  const akhir = splitBlocks(md);
  assert.ok(akhir.length === 4);
  for (let n = 1; n <= md.length; n++) {
    const kini = splitBlocks(md.slice(0, n));
    assert.deepEqual(kini.slice(0, -1), akhir.slice(0, kini.length - 1));
  }
});
