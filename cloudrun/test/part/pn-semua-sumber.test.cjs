const { exactPartRows, searchPartsCatalog, resolvePartsQuery, runWithDeps, mockDeps, suite } = require('../helpers.cjs');

const row = (Kategori, content) => ({ content, metadata: { Model: 'ZX200-5G', Kategori } });
const ROWS = [
  row('TECHNICAL NEWS', 'Section: Serial Number Break KYB/HENGLI & Part Bulletin\nHPB00000032'),
  row('TECHNICAL NEWS', 'Section: Bulletin berbeda\nHPB00000032A'),
  row('PARTS CATALOG', 'Section: OTHER\nHPB00000032'),
  row('TECHNICAL NEWS', 'Section: TECHNICAL NEWS - Kit repair valve\nPart utama: YA00092237 / KIT;REPAIR\n  MAIN/H : YA00029688'),
  row('OH PACKAGE', 'Section: OH PACKAGE - Main Pump\n    1  YB00001703    BRG;Roll               2\n    7  4451039       KIT;SEAL               1'),
  row('CPM', 'Section: CPM - Periodic Maintenance\n  1    Engine Oil Filter                          YA00058283                   1       1'),
  row('PARTS CATALOG', 'Section: PUMP;UNIT\n  100 | 4451039            | KIT;SEAL | qty:1'),
  row('PROMO Q3 FY2026', 'Section: PROMO Q3 FY2026 - REMAN COMPONENT (Komponen Remanufacture: Pump, Motor, Cylinder, Engine)\n  YB60001225PI           | PUMP-DEVICE                                  |    Rp 165.800.600 |   20% |    Rp 132.640.480  [Unit: ZX200-5G,ZX210F-5G,ZX210MF-5G]'),
  row('PROMO Q2 FY2026', 'Section: PROMO Q2 FY2026 - REMAN COMPONENT\n  YB60001225PI           | PUMP-DEVICE                                  |    Rp 165.800.600 |   20% |    Rp 132.640.480'),
  row('WORKSHOP MANUAL', 'Section: PUMP - replace kit 4451039 | see figure |'),
  row('PARTS CATALOG', 'Section: X\n  01 | 44510390           | BOLT   | qty:1'),
];

function fakeSupabase(rows, log) {
  function from() {
    let terms = [];
    const q = {
      select: () => q, contains: () => q, limit: () => q,
      ilike: (_c, v) => { terms = [v.replace(/%/g, '').toUpperCase()]; return q; },
      or: v => { terms = v.split(',').map(p => p.slice('content.ilike.%'.length, -1).toUpperCase()); return q; },
      then: r => Promise.resolve({ data: rows.filter(x => terms.some(s => x.content.toUpperCase().includes(s))), error: null }).then(r),
    };
    return q;
  }
  return { from, rpc: (n) => { log.push(n); return Promise.resolve({ data: [], error: null }); } };
}

module.exports = async () => {
  const { t, done } = suite('PN literal: katalog, promo aktif, OH package, CPM — tanpa pencarian semantik');
  const rpc = [];
  let embed = 0;
  const { d } = mockDeps([[]], { supabase: fakeSupabase(ROWS, rpc), embed: async () => { embed++; return []; } });
  const cari = pn => runWithDeps(d, () => exactPartRows(pn, 'ZX200-5G'));
  const kat = rows => rows.map(r => r.metadata.Kategori);

  const yRows = ['YNM129604-21000', 'YNM12960421000', 'YNM129604-210001'].map(content => ({
    content, metadata: { Model: 'ZX48U-5A', Kategori: 'ENGINE PARTS CATALOG' },
  }));
  const { d: yd } = mockDeps([[]], { supabase: fakeSupabase(yRows, []) });
  for (const code of ['YNM12960421000', 'YNM129604-21000']) {
    const docs = await runWithDeps(yd, () => exactPartRows(code, 'ZX48U-5A'));
    t(docs.length === 2 && docs.every(d => !d.content.endsWith('001')), 'PN Yanmar ' + code + ' menemukan dua ejaan persis');
  }
  const kit = await cari('4451039');
  t(kat(kit).join() === 'PARTS CATALOG,OH PACKAGE', 'kit seal main pump: katalog dulu, lalu OH package; Workshop & 44510390 tidak ikut', JSON.stringify(kat(kit)));
  t(kat(await cari('YA00058283')).join() === 'CPM', 'PN di tabel CPM berspasi (tanpa |) ketemu');
  t(kat(await cari('YA00092237')).length === 0, 'Technical News bukan sumber PN');
  const prices = [];
  d.webPrice = async code => { prices.push(code); return []; };
  const bulletin = await runWithDeps(d, () => resolvePartsQuery('cek hpb00000032', [], 'ZX200-5G'));
  t(bulletin.type === 'rag_found' && bulletin.evidence?.length === 1 && bulletin.evidence[0].evidence_role === 'serial_bulletin'
    && prices.length === 0 && /Serial Number Break/.test(bulletin.content), 'nomor HPB mengambil buletin persis, tanpa cek harga atau suffix');
  const missing = await runWithDeps(d, () => resolvePartsQuery('HPB00000033', [], 'ZX200-5G'));
  t(missing.type === 'rag_canned' && missing.text.includes('Technical News') && prices.length === 0, 'nomor buletin yang kosong dilaporkan sesuai sumber');
  const partial = await runWithDeps(d, () => resolvePartsQuery('HPB00000032 dan HPB00000033', [], 'ZX200-5G'));
  t(partial.type === 'rag_found' && partial.evidence.length === 1 && partial.confidence === 'medium' && partial.content.includes('HPB00000033') && prices.length === 0, 'dua nomor bulletin berbagi data unik dan mencatat nomor yang belum ditemukan');
  const changed = await runWithDeps(d, () => resolvePartsQuery('harga 4451039\nLanjutan teknisi: pn YA00058283', [], 'ZX200-5G'));
  t(changed.type === 'rag_found' && changed.evidence.some(e => e.source === 'CPM') && !changed.evidence.some(e => e.source === 'OH PACKAGE'), 'susulan dengan PN baru mencari nomor terbaru');
  const reman = await cari('YB60001225');
  t(kat(reman).join() === 'PROMO Q3 FY2026' && /Rp 132\.640\.480/.test(reman[0].content), 'PN tanpa sufiks menemukan YB60001225PI di promo Q3 aktif (harga promo ikut); Q2 diabaikan');

  const r = await runWithDeps(d, () => searchPartsCatalog('harga 4451039', 'ZX200-5G'));
  t(r.hasResults && r.confidence === 'high' && /OH PACKAGE/.test(r.content) && /PUMP;UNIT/.test(r.content), 'tanya PN: langsung hasil literal');
  t(embed === 0 && rpc.length === 0, `tanya PN tidak memanggil embedding/pencarian semantik (embed=${embed}, rpc=${rpc.length})`);
  const kosong = await runWithDeps(d, () => searchPartsCatalog('harga 4451040', 'ZX200-5G'));
  t(!kosong.hasResults && embed === 0, 'PN tak ada di sumber part → langsung "tidak ada", tanpa menyodorkan part mirip');
  return done();
};
