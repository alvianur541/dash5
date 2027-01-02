const { suite, selectFigures, gabungGambarKatalog, intentCadangan } = require('../helpers.cjs');

module.exports = async function () {
  const { t, done } = suite('ZX200-5G: gambar sesudah harga monitor');
  const intent = { ...intentCadangan('Ngga ad gambarny'), purpose: 'urai', component: 'Monitor', system: 'listrik' };
  const rows = [
    ...require('../fixtures/manual-figures-zx200-ts.json').filter(r => /^CAN0 Harness Check.*Monitor Controller/.test(r.title)),
    ...require('../fixtures/manual-figures-zx200.json').filter(r => /^Konektor MONITOR CONTROLLER/.test(r.title)),
  ].map(r => ({ ...r, pn_hit: false, lex_rank: 1, trgm_sim: 0, cos_sim: null }));
  const select = it => selectFigures(it, rows, 'ZX200-5G');
  const early = select(intent);
  t(!early.figures.length && !early.more.length && !early.suggestions?.length,
    'tanpa PN, kandidat troubleshooting dan konektor tidak masuk prompt atau usulan gambar urai');
  const catalog = { title: 'ELECTRIC PARTS (4)', kind: 'exploded', kategori: 'PARTS CATALOG',
    storagePath: 'catalog.webp', partNumbers: ['YA00001076'], legend: '00 YA00001076 MONITOR' };
  const final = gabungGambarKatalog(early, [catalog], intent);
  t(final.figures.length === 1 && final.figures[0] === catalog && !final.suggestions?.length,
    'hanya gambar katalog item 00 saat tersedia setelah lookup awal');
  const connector = { ...intent, purpose: 'konektor' };
  const asked = gabungGambarKatalog(select(connector), [catalog], connector);
  t(asked.figures[0] === catalog && asked.figures.some(f => f.kind === 'connector'),
    'konektor yang diminta tetap tampil setelah katalog');
  t(select({ ...intent, purpose: 'wiring' }).figures.some(f => f.kategori === 'Circuit Diagram'), 'wiring tetap tersedia');
  t(select({ ...intent, purpose: 'troubleshooting' }).figures.some(f => /CAN0 Harness Check/.test(f.title)), 'troubleshooting tetap tersedia');
  return done();
};
