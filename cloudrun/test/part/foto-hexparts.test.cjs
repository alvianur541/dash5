const { fetchHexParts, hargaWeb, resetHargaWebCache, fotoDiJawaban, runWithDeps, mockDeps, suite } = require('../helpers.cjs');

const SITUS = {
  YA00001076: [{ name: 'YA00001076', slug: 'ya00001076', short_description: 'MONITOR', price: { amount: '37700000.0000' },
    base_image: { path: 'https://hexindoparts.com/storage/media/EhUI6H451brb2WqSwI7LDViX8ZjxcZjg6Bmf8fGH.jpg' } }],
  YA00002098: [{ name: 'YA00002098', slug: 'ya00002098', short_description: 'UNIT;CONTROL', price: { amount: '35200000.0000' },
    base_image: { path: 'https://evil.example/storage/media/x.jpg' } }],
  '4658521': [{ name: '4658521', slug: 'bad slug/../x', short_description: 'FILTER;OIL', price: { amount: '658152.0000' },
    base_image: { path: 'https://hexindoparts.com/storage/media/AbCdEfGh12345678.png' } }],
};

module.exports = async () => {
  const { t, done } = suite('foto produk hexindoparts.com ikut jawaban harga');
  const asli = global.fetch;
  global.fetch = async (url) => {
    const q = decodeURIComponent(String(url).split('query=')[1]);
    return { ok: true, headers: { get: () => 'application/json' }, json: async () => ({ products: { data: SITUS[q] ?? [] } }) };
  };
  try {
    const [monitor] = await fetchHexParts('YA00001076');
    t(monitor.foto === 'https://hexindoparts.com/storage/media/EhUI6H451brb2WqSwI7LDViX8ZjxcZjg6Bmf8fGH.jpg', 'foto produk dari base_image.path');
    t(monitor.link === 'https://hexindoparts.com/products/ya00001076', 'tautan halaman produk dari slug');
    const [luar] = await fetchHexParts('YA00002098');
    t(luar.foto === undefined && luar.harga.startsWith('Rp'), 'foto dari domain lain dibuang, harga tetap');
    const [filter] = await fetchHexParts('4658521');
    t(filter.foto && filter.link === undefined, 'slug aneh tidak jadi tautan');

    resetHargaWebCache();
    const { d } = mockDeps([[]], { webPrice: (pn) => fetchHexParts(pn) });
    await runWithDeps(d, () => hargaWeb(['YA00001076', 'YA00002098', '4658521']));
    const fotos = d.meta.partPhotos ?? [];
    t(fotos.length === 2 && fotos.every(f => f.foto.startsWith('https://hexindoparts.com/storage/media/')), `foto terkumpul per permintaan (${fotos.length})`);

    const jawaban = '| Part Number | Nama Part | Harga |\n|---|---|---|\n| `YA00001076` | MONITOR | Rp 37.700.000 |';
    const dipakai = fotoDiJawaban(fotos, jawaban);
    t(dipakai.length === 1 && dipakai[0].pn === 'YA00001076', 'hanya PN yang disebut di jawaban yang dikirim');
    t(fotoDiJawaban(fotos, 'Filter 4658-521 tersedia').length === 1, 'PN ditulis dengan pemisah tetap cocok');
    t(fotoDiJawaban(undefined, jawaban).length === 0 && fotoDiJawaban(fotos, '').length === 0, 'tanpa foto/jawaban → kosong');
  } finally {
    global.fetch = asli;
    resetHargaWebCache();
  }
  return done();
};
