const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const ts = require('typescript');

const mod = { exports: {} };
new Function('module', 'exports', ts.transpileModule(readFileSync(join(__dirname, 'labelHarga.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText)(mod, mod.exports);
const { labelHarga, tanpaSitusWeb, PRICE_SRC_RE } = mod.exports;

const T = '| Part Number | Harga Normal | Harga Promo |\n|---|---|---|\n| `YD00005192` | Rp 9.223.243 | Rp 7.378.594 |';
const RAPI = T + '\n\nSumber harga: Hexindoparts.com';

test('baris situs web di chat lama tidak ditampilkan, kalimat biasa tetap', () => {
  assert.equal(tanpaSitusWeb('Seri LX.\n\nRujukan web: hitachicm.com · hexindo-tbk.co.id · lectura-specs.com'), 'Seri LX.');
  assert.equal(tanpaSitusWeb('LX series.\n\nWeb references: hitachicm.com'), 'LX series.');
  for (const s of ['Rujukan web tidak dipakai di sini.', 'Cek alamatnya di hexindo-tbk.co.id.']) assert.equal(tanpaSitusWeb(s), s);
});

test('semua variasi keterangan harga jadi satu label yang sama', () => {
  for (const c of [
    'Sumber harga: Hexindoparts.com',
    'Sumber harga: Hexindoparts.com\nHarga belum termasuk PPN.',
    'Sumber harga: Hexindoparts.com\n\nHarga belum termasuk PPN.',
    'Sumber harga: **Hexindoparts.com**. Harga belum termasuk PPN.',
    'Sumber harga: Hexindoparts.com · PROMO Q3 FY2026 · Harga belum termasuk PPN.',
    'Reman: daftar harga promo. Cek harga online: Hexindoparts.com · PROMO Q3 FY2026 · Harga belum termasuk PPN.',
    'Harga belum termasuk PPN (periode promo berlaku 8 Oktober 2026 – 31 Desember 2026).',
    '> *Harga promo belum termasuk PPN 11%.*',
    'Periode promo: 8 Oktober 2026 – 31 Desember 2026',
  ]) assert.equal(labelHarga(T + '\n\n' + c), RAPI, c);
  assert.equal(labelHarga(T), RAPI);
  assert.equal(labelHarga(T + '\nSumber harga: Hexindoparts.com'), RAPI);
  assert.equal(labelHarga(RAPI), RAPI);
});

test('kalimat lain tetap utuh', () => {
  const tawaran = 'Mau saya carikan harga rod-nya juga?';
  assert.equal(labelHarga(T + '\n\nSumber harga: Hexindoparts.com. ' + tawaran), RAPI + '\n\n' + tawaran);
  assert.equal(labelHarga(T + '\n\nHarga 2 varian lain gagal dicek.'), RAPI + '\n\nHarga 2 varian lain gagal dicek.');
  const ongkir = 'Harga belum termasuk PPN dan ongkos kirim.';
  assert.equal(labelHarga(T + '\n\n' + ongkir), RAPI + '\n\n' + ongkir);
  assert.equal(labelHarga('Harga belum termasuk PPN.'), 'Harga belum termasuk PPN.');
  const spek = '| Item | Total |\n|---|---|\n| Bolt | 4 |\n\nHarga tidak ditanya.';
  assert.equal(labelHarga(spek), spek);
});

test('tabel berbahasa Inggris memakai label Inggris, tiap tabel harga dapat label', () => {
  const en = '| Part Number | Price |\n|---|---|\n| `4658521` | Rp 1 |';
  assert.equal(labelHarga(en + '\n\nPrice source: Hexindoparts.com\nPrices exclude VAT.'), en + '\n\nPrice source: Hexindoparts.com');
  assert.equal(labelHarga(T + '\n\nLainnya:\n\n' + T + '\n\nSumber harga: Hexindoparts.com'), RAPI + '\n\nLainnya:\n\n' + RAPI);
});

test('selama jawaban mengalir label tidak berkedip di antara baris tabel', () => {
  assert.equal(labelHarga(T + '\n', true).trimEnd(), T);
  assert.equal(labelHarga(T + '\n| `YD0', true), T + '\n| `YD0');
  for (const c of ['S', 'Sumber har', 'Sumber harga: Hexindoparts.com\nHarga belum']) assert.equal(labelHarga(T + '\n\n' + c, true), RAPI, c);
});

test('label hanya dikenali tanpa keterangan tambahan', () => {
  assert.ok(PRICE_SRC_RE.test('Sumber harga: Hexindoparts.com') && PRICE_SRC_RE.test('Price source: Hexindoparts.com'));
  assert.ok(!PRICE_SRC_RE.test('Sumber harga: Hexindoparts.com · PROMO Q3 FY2026'));
});
