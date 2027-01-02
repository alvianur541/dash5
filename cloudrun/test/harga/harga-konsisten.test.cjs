const { lengkapiHarga, resetHargaWebCache, runWithDeps, mockDeps, suite } = require('../helpers.cjs');

const WEB = {
  1102302: [{ pn: '1102302', nama: 'ROD;PISTON', harga: 'Rp 40.600.640' }],
  ZD00003084: [],
  YA00001392: [{ pn: 'YA00001392', nama: 'KIT;SEAL', harga: 'Rp 4.315.605' }],
  ZD00003202: [],
  XP00000080PS: [{ pn: 'XP00000080PS', nama: 'KIT SEAL', harga: 'Rp 5.583.303' }],
  YD00000471: [],
  YD00008373: [{ pn: 'YD00008373', nama: 'HARNESS;WIRE', harga: 'Rp 18.701.491' }],
};

module.exports = async () => {
  const { t, done } = suite('harga konsisten: kalimat "tidak terdaftar" tidak boleh membantah harga di tabel');
  resetHargaWebCache();
  const { d } = mockDeps([[]], { webPrice: async pn => WEB[pn] ?? [] });
  const run = text => runWithDeps(d, () => lengkapiHarga(text));

  {
    const id = 'Di katalog cylinder bucket ZX200-5G, part number untuk rod cylinder tercatat `1102302` dan `ZD00003084`.\n\nSebagai catatan pembanding, harga rod yang muncul pada data di atas (`0998902` seharga Rp 37.120.000) adalah milik **boom cylinder**, bukan bucket cylinder.\n\n| Part Number | Nama Part | Harga |\n| :--- | :--- | :--- |\n| `1102302` | ROD;PISTON (Bucket) | Rp 40.600.640 |\n| `ZD00003084` | ROD;PISTON (Bucket) | Belum tersedia |\n\nSumber harga: Hexindoparts.com';
    const o = await run(id);
    t(!/Gagal dicek/.test(o.split('\n').filter(l => !l.startsWith('|')).join('\n')), 'harga tak terverifikasi di kalimat → tidak jadi "seharga Gagal dicek"');
    t(!/0998902/.test(o), 'kalimat berisi harga tak terverifikasi dibuang utuh');
    t(o.includes('tercatat `1102302` dan `ZD00003084`.') && o.includes('Sumber harga: Hexindoparts.com'), 'kalimat lain & sumber tetap');
  }
  {
    const id2 = '| Part Number | Nama Part | Harga |\n| :--- | :--- | :--- |\n| `YD00000471` | Main Harness | Belum tersedia |\n| `YD00008373` | HARNESS;WIRE | Rp 18.701.491 |\n\nHarga untuk PN `YD00000471` tidak terdaftar di data promo — konfirmasi ke Parts Counter. Coba cek nomor seri unitnya di nameplate.';
    const o = await run(id2);
    t(!/tidak terdaftar|Parts Counter/.test(o), 'ID: "tidak terdaftar" + Parts Counter dibuang bila tabel berisi harga');
    t(o.includes('Coba cek nomor seri unitnya di nameplate.'), 'ID: saran S/N tetap ada');
  }
  {
    const unit = 'Harga unit excavator ZX210 tidak tersedia di data promo maupun katalog part.\n\nNamun, jika yang dimaksud adalah harga parts promo untuk varian ZX210, berikut beberapa item:\n\n| Part Number | Nama Part | Harga |\n| :--- | :--- | :--- |\n| `1102302` | ROD;PISTON | Rp 40.600.640 |';
    const o = await run(unit);
    t(!/tidak tersedia/.test(o) && /^Jika yang dimaksud adalah harga parts promo/.test(o),
      'kasus 21 Nov "Harga exca Hitachi 210": kalimat klaim dibuang tanpa menyisakan "Namun," menggantung di awal jawaban', o.slice(0, 80));
  }
  {
    const ppn = '| Part Number | Nama Part | Harga Promo |\n| :--- | :--- | :--- |\n| `1102302` | ROD;PISTON | Rp 40.600.640 |\n\nHarga belum termasuk PPN (periode promo berlaku 8 Oktober 2026 – 31 Desember 2026).';
    t((await run(ppn)).includes('Harga belum termasuk PPN'), 'catatan PPN promo tidak ikut terbuang');
    const kosong = '| Part Number | Nama Part | Harga |\n| :--- | :--- | :--- |\n| `ZD00003084` | ROD;PISTON | Belum tersedia |\n\nHarga `ZD00003084` tidak terdaftar di hexindoparts.com.';
    t((await run(kosong)).includes('tidak terdaftar di hexindoparts.com'), 'tabel tanpa satu pun harga → kalimat status tidak disentuh');
  }
  {
    const { generateResponseStream, USAGE } = require('../helpers.cjs');
    const CPM = { metadata: { Model: 'ZX200-5G', Kategori: 'CPM' }, content: 'Section: CPM MAINTENANCE SCHEDULE\nModel: ZX200-5G\nKategori: CPM\n\n  No   Part Description                           Part Number              500hr  1000hr  2000hr\n  1    Engine Oil Filter                          4658521                      1       1       1\n' };
    const q = { select() { return q; }, contains() { return q; }, ilike() { return q; }, filter() { return q; }, limit() { return q; }, or() { return q; }, then(r) { return Promise.resolve({ data: [], error: null }).then(r); } };
    const supabase = { from: () => q, rpc: (_n, a) => Promise.resolve({ data: a.filter.Kategori === 'CPM' ? [{ ...CPM, similarity: 0.9 }] : [], error: null }) };
    const jawab = (teks) => [[{ text: teks, usageMetadata: USAGE, live: true, finishReason: 'STOP' }]];
    const webPrice = async pn => (pn === '4658521' ? [{ pn: '4658521', nama: 'FILTER;ENG OIL', harga: 'Rp 645.593' }] : []);
    let sent = null;
    resetHargaWebCache();
    const { d } = mockDeps(jawab('| Part Number | Nama Part | Qty | Harga |\n| :--- | :--- | :---: | :--- |\n| `4658521` | Engine Oil Filter | 1 | Rp 645.593 |\n\nSumber harga: Hexindoparts.com'), { supabase, embed: async () => [0.1], webPrice });
    const stream = d.stream; d.stream = (b, m, cb, o) => { sent = b; return stream(b, m, cb, o); };
    await runWithDeps(d, () => generateResponseStream('ZX200-5G', 'Alvianur', [], 'Pket 2000', () => {}));
    const user = sent.contents[sent.contents.length - 1].parts.map(p => p.text).join('\n');
    t(user.includes('[HARGA HEXINDOPARTS.COM') && !user.includes('CONFIDENCE: MEDIUM'), 'data berisi harga web → tanpa catatan "CONFIDENCE: MEDIUM"');
    t(d.meta.route === 'rag_found' && d.meta.confidence === undefined, `jawaban tabel berharga → dicatat data persis (confidence=${d.meta.confidence})`);
    resetHargaWebCache();
    let sent2 = null;
    const { d: d2 } = mockDeps(jawab('Filter oli diganti tiap 500 jam.'), { supabase, embed: async () => [0.1], webPrice: async () => [] });
    const s2 = d2.stream; d2.stream = (b, m, cb, o) => { sent2 = b; return s2(b, m, cb, o); };
    await runWithDeps(d2, () => generateResponseStream('ZX200-5G', 'Alvianur', [], 'Pket 2000', () => {}));
    const user2 = sent2.contents[sent2.contents.length - 1].parts.map(p => p.text).join('\n');
    t(user2.includes('CONFIDENCE: MEDIUM'), 'situs tanpa harga satu pun → catatan "CONFIDENCE: MEDIUM" tetap dikirim');
  }
  const TABEL_OLI = '\n\n| Part Number | Nama Part | Harga |\n| --- | --- | --- |\n| `4448336` | OIL FILTER | Rp 250.000 |';
  const daftar = await runWithDeps(mockDeps([], { webPrice: async () => [] }).d, () => lengkapiHarga('Part number untuk filter (Transmission Oil Filter, Fuel Filter, dan Engine Oil Filter) harganya belum tersedia.' + TABEL_OLI, new Map([['4448336', new Set(['250000'])]]), '', 'id'));
  t(!/Fuel Filter\.|Fuel Filter$/m.test(daftar), 'kalimat berisi daftar tidak dipotong di tengah', daftar);
  return done();
};
