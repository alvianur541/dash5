const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { buildSync } = require('esbuild');

const { outputFiles } = buildSync({ entryPoints: [path.join(__dirname, 'riwayat.ts')], bundle: true, format: 'cjs', write: false });
const mod = { exports: {} };
new Function('module', 'exports', outputFiles[0].text)(mod, mod.exports);
const { cariRiwayat, kelompokRiwayat } = mod.exports;

const now = new Date(2026, 11, 24, 0, 30);
const s = (id, title, model, at) => ({ id, title, model, updatedAt: at.getTime() });
const data = [
  s('a', 'Swing lemah dua arah', 'ZX200-5G', new Date(2026, 11, 24, 0, 5)),
  s('b', 'Harga seal kit arm', 'ZW140', new Date(2026, 11, 23, 23, 50)),
  s('c', 'Kode 13006-2', 'ZX138MF-5G', new Date(2026, 11, 17, 9, 0)),
  s('d', 'Transmisi selip', 'KCM 60ZV', new Date(2026, 10, 30, 9, 0)),
  s('e', 'Swing bunyi', 'ZX48U-5A', new Date(2026, 8, 1, 9, 0)),
];

test('riwayat dikelompokkan menurut tanggal kalender, bukan selisih jam', () => {
  assert.deepEqual(kelompokRiwayat(data, now).map(k => [k.label, k.items.map(i => i.id).join('')]),
    [['Hari ini', 'a'], ['Kemarin', 'b'], ['7 hari terakhir', 'c'], ['30 hari terakhir', 'd'], ['Lebih lama', 'e']]);
});

test('kelompok kosong tidak tampil, tanggal rusak masuk yang terlama', () => {
  assert.deepEqual(kelompokRiwayat([], now), []);
  assert.deepEqual(kelompokRiwayat([{ id: 'x', title: 't', model: 'ZW140', updatedAt: undefined }], now).map(k => k.label), ['Lebih lama']);
});

test('pencarian cocok ke judul dan unit, tanpa peduli huruf besar dan strip', () => {
  const cari = q => cariRiwayat(data, q).map(i => i.id).join('');
  assert.equal(cari(''), 'abcde');
  assert.equal(cari('  SWING '), 'ae');
  assert.equal(cari('zx2005g'), 'a');
  assert.equal(cari('swing zx48'), 'e');
  assert.equal(cari('130062'), 'c');
  assert.equal(cari('tidak ada'), '');
});
