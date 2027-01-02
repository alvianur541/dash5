const { suite, resetHargaWebCache, generateResponseStream, mockDeps, runWithDeps, assemblyRequest, PROMO_KATEGORI } = require('../helpers.cjs');

const model = 'ZX200-5G';
const row = (id, title, parts, category = 'PARTS CATALOG') => ({
  id, metadata: { Model: model, Kategori: category },
  content: `Section: ${title}\nModel: ${model}\nKategori: ${category}\nDocument: Parts\n\n${parts}`,
});
const swing1 = row(6682, 'SWING DEVICE', '      00 | 4610138            | MOTOR;OIL                           | qty:-\n      02 | 9260804            | SWING-DEVICE                        | qty:1 | svc:D (Dealer-only)\n      02 | 9262916            | SWING-DEVICE                        | qty:1 | svc:S (Service part)\n       1 | 9263407            | SWING-DEVICE                        | qty:1 | svc:S (Service part)');
const swing2 = row(6964, 'SWING DEVICE', '      00 | 9260805            | SWING;DEVICE                        | qty:1\n      00 | 9263407            | SWING-DEVICE                        | qty:1 | svc:S (Service part)');
const bucket = [
  row(1, 'BUCKET 0.8M3 (JIS 94)', '00 | 8094830 | BUCKET | qty:1'),
  row(2, 'BUCKET 1.2M3 (JIS 94)', '00 | 8099395 | BUCKET | qty:1'),
  row(3, `${PROMO_KATEGORI} - ATTACHMENT (Breaker, Bucket)`, '  ZD00001403 | BUCKET 0.91M3 | Rp 44.846.200 | 20% | Rp 35.876.960  [Unit: ZX200]\n  9151537HD-HR | BUCKET HD 0.9 | Rp 77.197.700 | 20% | Rp 61.758.160  [Unit: ZX200]', PROMO_KATEGORI),
];
const TOKO = {
  4610138: [['4610138', 'Rp 95.063.933'], ['4610138PI', 'Rp 56.742.611']],
  9260805: [['9260805', 'Rp 326.373.213']],
  9263407: [['9263407PI', 'Rp 138.762.337']],
  ZD00001403: [['ZD00001403', 'Rp 44.846.200']],
};

module.exports = async () => {
  const { t, done } = suite('Harga reman, harga lanjutan, dan tabel tanpa baris kosong (22 Des)');
  let data = [swing1, swing2], toko = TOKO, mati = false;
  const supabase = {
    from() { return this; }, select() { return this; }, contains() { return this; }, in() { return this; },
    ilike() { return this; }, filter() { return this; }, order() { return this; }, limit: async () => ({ data }),
  };
  const { d } = mockDeps([[]], { supabase, generate: async () => ({}), webPrice: async pn => {
    if (mati) throw new Error('mati');
    return (toko[pn] ?? []).map(([p, harga]) => ({ pn: p, nama: 'PART', harga }));
  } });
  const chat = [];
  const ask = async q => {
    const a = await runWithDeps(d, () => generateResponseStream(model, 'Test', chat.slice(), q, () => {}));
    chat.push({ role: 'user', content: q }, { role: 'assistant', content: a });
    return a;
  };
  const env = process.env.PROMO_UJI;
  try {
    process.env.PROMO_UJI = 'on';
    resetHargaWebCache();
    const a = await ask('Berapa part number dan harga swing device');
    const tabel = s => s.split('\n').filter(l => l.startsWith('|')).join('\n');
    t(/9260805.*326\.373\.213/.test(a) && /9263407PI.*Reman.*138\.762\.337/.test(a), 'varian reman dari toko ikut tampil di samping PN baru', a);
    t(!/Belum tersedia/.test(tabel(a)) && ['9260804', '9262916', '9263407`'].every(p => a.includes(p)), 'PN tanpa harga dipindah ke bawah tabel, tidak hilang', a);
    const b = await ask('Yang reman');
    t(/9263407PI.*138\.762\.337/.test(b) && !b.includes('9260805'), '"Yang reman" memberi swing device reman', b);
    const c = await ask('Klo swing motor');
    t(/4610138`.*95\.063\.933/.test(c) && /4610138PI.*Reman.*56\.742\.611/.test(c), 'swing motor: baru dan reman', c);
    const e = await ask('Yg reman');
    t(/4610138PI.*56\.742\.611/.test(e) && !/95\.063\.933|XB00010860/.test(e), '"Yg reman" memberi swing motor reman, bukan seal kit', e);
    chat.length = 0;
    chat.push({ role: 'user', content: 'Berapa spesifikasi standar untuk swing device' }, { role: 'assistant', content: 'Swing speed 13.5 rpm.' });
    const f = await ask('Harga berapa');
    t(/9260805.*326\.373\.213/.test(f), '"Harga berapa" sesudah spesifikasi mengacu ke swing device utuh', f);
    toko = { 4610138: [['4610138', 'Rp 95.063.933']] };
    resetHargaWebCache(); chat.length = 0;
    const { d: d2 } = mockDeps([[]], { supabase, webPrice: d.webPrice });
    const g = await runWithDeps(d2, () => generateResponseStream(model, 'Test', [], 'harga swing motor reman', () => {}));
    t(/Versi reman SWING MOTOR belum tercantum/.test(g) && g.includes('95.063.933'), 'reman memang tidak ada: dikatakan jelas, PN baru tetap diberikan', g);
    mati = true;
    const { d: d3 } = mockDeps([[]], { supabase, webPrice: d.webPrice });
    const h = await runWithDeps(d3, () => generateResponseStream(model, 'Test', [], 'harga swing motor reman', () => {}));
    t(/belum bisa dipastikan karena cek harga online gagal/.test(h), 'situs gagal tidak disebut "tidak ada"', h);
    mati = false; toko = TOKO; resetHargaWebCache(); data = bucket;
    const { d: d4 } = mockDeps([[]], { supabase, webPrice: d.webPrice });
    const i = await runWithDeps(d4, () => generateResponseStream(model, 'Test', [], 'Berapa part number dan harga bucket', () => {}));
    t(/^\| `ZD00001403`/m.test(i) && /9151537HD-HR.*77\.197\.700.*61\.758\.160/.test(i), 'bucket berharga saja di tabel, harga normal promo terisi', i);
    t(!/8094830|8099395/.test(tabel(i)) && i.includes('- `8094830` BUCKET 0.8 m³'), 'bucket tanpa harga jadi daftar pendek di bawah', i);
    t(!assemblyRequest('yg reman', [{ role: 'user', content: 'cara cek kebocoran' }], model), 'tanpa komponen sebelumnya tidak menebak');
  } finally {
    resetHargaWebCache();
    if (env === undefined) delete process.env.PROMO_UJI; else process.env.PROMO_UJI = env;
  }
  return done();
};
