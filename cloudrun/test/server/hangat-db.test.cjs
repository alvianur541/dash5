const { hangatkanDb, runWithDeps, mockDeps, suite, siapkanUnit, resetSymptomIndex, kosongkanKatalogGambar } = require('../helpers.cjs');

const buatSupabase = (catat, jawab = () => []) => {
  const rantai = tabel => {
    const isi = { tabel };
    const q = new Proxy({}, { get: (_, nama) => {
      if (nama === 'then') { catat.push(isi); return (ok, gagal) => Promise.resolve(jawab(isi)).then(data => ({ data, error: null })).then(ok, gagal); }
      return (...a) => { isi[nama] = a; return q; };
    } });
    return q;
  };
  return { from: rantai, rpc: async (fn, a) => { catat.push({ fn, a }); return { data: jawab({ fn }), error: null }; } };
};

module.exports = async function () {
  const { t, done } = suite('Pemanasan database di awal permintaan');
  const p = [];
  const { d } = mockDeps([[]], { supabase: buatSupabase(p), embed: async () => { throw new Error('tidak boleh dipanggil'); } });
  const now = Date.now;
  let clock = now();
  const unit = i => p[i]?.contains?.[1].Model;
  try {
    Date.now = () => clock;
    const warm = model => runWithDeps(d, () => hangatkanDb(model));
    for (let i = 0; i < 10; i++) warm('TEST-UNIT-A');
    await new Promise(setImmediate);
    t(p.length === 1 && p[0].tabel === 'documents' && unit(0) === 'TEST-UNIT-A' && /zzhangatzz/.test(p[0].like[1]) && p[0].limit[0] === 1,
      'sepuluh permintaan berdekatan memicu satu pembacaan teks manual unit tersebut, tanpa embedding');
    clock += 179_999;
    warm('TEST-UNIT-A');
    warm('TEST-UNIT-B');
    await new Promise(setImmediate);
    t(p.length === 2 && unit(1) === 'TEST-UNIT-B', 'unit lain bisa langsung melakukan pemanasan');
    clock++;
    warm('TEST-UNIT-A');
    await new Promise(setImmediate);
    t(p.length === 3 && unit(2) === 'TEST-UNIT-A', 'unit pertama bisa dipanaskan lagi setelah 3 menit');
  } finally {
    Date.now = now;
  }
  const { d: d2 } = mockDeps([[]], { supabase: { from: () => { throw new Error('putus'); } } });
  let lempar = false;
  try { await runWithDeps(d2, async () => { hangatkanDb('UJI-HANGAT'); await new Promise(r => setTimeout(r, 20)); }); } catch { lempar = true; }
  t(!lempar, 'database gagal → pemanasan dilewati diam-diam, permintaan tidak terganggu');
  const { d: d3 } = mockDeps([[]], { supabase: null });
  t(runWithDeps(d3, () => hangatkanDb('ZX200-5G')) === undefined, 'tanpa Supabase → tidak melakukan apa-apa');

  resetSymptomIndex();
  kosongkanKatalogGambar();
  const s = [];
  const jawab = q => (q.fn === 'figure_catalog' ? [{ id: 'f1', title: 'Swing Motor', kategori: 'WORKSHOP MANUAL', kind: 'component' }]
    : q.filter ? [{ id: 1, content: 'Section: TROUBLESHOOTING - SWING\nswing', metadata: { Model: 'ZW140' } }] : []);
  const { d: d4 } = mockDeps([[]], { supabase: buatSupabase(s, jawab), audience: 'technician' });
  Date.now = () => now() + 240_000;
  try {
    await runWithDeps(d4, () => siapkanUnit('ZW140'));
    await runWithDeps(d4, () => siapkanUnit('ZW140'));
  } finally {
    Date.now = now;
  }
  t(s.length === 3 && s[2].fn === 'figure_catalog', `unit disiapkan sekali: teks manual, indeks gejala, daftar gambar (${s.length} panggilan)`);
  const { d: d6 } = mockDeps([[]], { supabase: buatSupabase(s, jawab), audience: 'customer' });
  await runWithDeps(d6, () => siapkanUnit('KCM 60ZV'));
  t(s.length === 3, 'akun customer tidak memicu penyiapan');
  resetSymptomIndex();
  kosongkanKatalogGambar();
  return done();
};
