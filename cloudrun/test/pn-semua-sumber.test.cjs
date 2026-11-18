const { exactPartRows, runWithDeps, mockDeps, suite } = require('./helpers.cjs');

const row = (Kategori, content) => ({ content, metadata: { Model: 'ZX200-5G', Kategori } });
const ROWS = [
  row('TECHNICAL NEWS', 'Section: TECHNICAL NEWS - Kit repair valve\nPart utama: YA00092237 / KIT;REPAIR\n  MAIN/H : YA00029688'),
  row('OH PACKAGE', 'Section: OH PACKAGE - Main Pump\n    1  YB00001703    BRG;Roll               2\n    7  4451039       KIT;SEAL               1'),
  row('CPM', 'Section: CPM - Periodic Maintenance\n  1    Engine Oil Filter                          YA00058283                   1       1'),
  row('PARTS CATALOG', 'Section: PUMP;UNIT\n  100 | 4451039            | KIT;SEAL | qty:1'),
  row('PROMO Q2 FY2026', 'Section: PROMO Q2 FY2026 - REMAN COMPONENT\nPeriode Promo  : 15 Juli 2026 - 30 September 2026\n  YB60001225PI           | PUMP-DEVICE                                  |    Rp 165.800.600 |   20% |    Rp 132.640.480'),
  row('WORKSHOP MANUAL', 'Section: PUMP - replace kit 4451039 | see figure |'),
  row('PARTS CATALOG', 'Section: X\n  01 | 44510390           | BOLT   | qty:1'),
];

function fakeSupabase(rows) {
  let kata = '';
  const q = {
    select: () => q, contains: () => q, limit: () => q,
    ilike: (_c, v) => { kata = v.replace(/%/g, '').toUpperCase(); return q; },
    then: r => Promise.resolve({ data: rows.filter(x => x.content.toUpperCase().includes(kata)), error: null }).then(r),
  };
  return { from: () => q, rpc: () => Promise.resolve({ data: [], error: null }) };
}

module.exports = async () => {
  const { t, done } = suite('PN literal dicari di semua data part (katalog, promo, OH package, CPM, Technical News)');
  const { d } = mockDeps([[]], { supabase: fakeSupabase(ROWS) });
  const cari = pn => runWithDeps(d, () => exactPartRows(pn, 'ZX200-5G'));
  const kat = rows => rows.map(r => r.metadata.Kategori);

  const kit = await cari('4451039');
  t(kat(kit).join() === 'PARTS CATALOG,OH PACKAGE', 'kit seal main pump: katalog dulu, lalu OH package; Workshop & 44510390 tidak ikut', JSON.stringify(kat(kit)));
  t(kat(await cari('YA00092237')).join() === 'TECHNICAL NEWS', 'PN yang hanya ada di Technical News ketemu (dulu "PN tidak ada")');
  t(kat(await cari('YA00058283')).join() === 'CPM', 'PN di tabel CPM berspasi (tanpa |) ketemu');
  const reman = await cari('YB60001225');
  t(reman.length === 1 && /SUDAH BERAKHIR/.test(reman[0].content) && !/Rp\s?\d/.test(reman[0].content), 'PN tanpa sufiks menemukan YB60001225PI di promo lama — tanpa harga, dengan catatan promo berakhir');
  return done();
};
