const { kodePart, fotoPartUntuk, lookupFigures, pilihFotoPart, selectFigures, mockDeps, runWithDeps, generateResponseStream, suite } = require('../helpers.cjs');

const foto = (pn, nama, extra = {}) => ({
  id: pn, kind: 'photo', kategori: 'FOTO PART', doc_name: 'Foto part Blibli — PT Hexindo Adiperkasa Tbk Flagship Store',
  title: `Foto part: ${nama} — P/N ${pn}`, page_num: 1, fig_code: 'PTH-70008-00001', storage_path: `zx200-5g/foto-part-blibli/${pn}.webp`,
  part_numbers: [pn], keywords: ['foto part', nama.toLowerCase(), pn.toLowerCase()], caption: '', width: 800, height: 800,
  focus: null, legend: null, pn_hit: false, lex_rank: 0.1, trgm_sim: 0, cos_sim: null, ...extra,
});
const brosur = (judul, extra = {}) => ({
  ...foto('X', 'X'), id: judul, kategori: 'BROCHURE', doc_name: 'Brosur ZX200-5G', title: `Foto: ${judul}`,
  part_numbers: [], keywords: ['foto', 'brosur'], storage_path: `brosur/${judul}.webp`, ...extra,
});
const INTENT = { show: 'explicit', purpose: 'foto_unit', component: '', system: '', partNumbers: [], optional: false, fullSheet: false };

module.exports = async function () {
  const { t, done } = suite('Foto part toko resmi Hexindo ikut jawaban parts & permintaan foto');

  const filterAc = foto('YA00001490', 'AIR CONDITIONER FILTER');
  const thermo1 = foto('4436537', 'SENSOR THERMO', { storage_path: 'a.webp' });
  const thermo2 = foto('4436537', 'SENSOR THERMO', { storage_path: 'b.webp' });
  const oring = foto('971489', 'O-RING');
  const tooth = foto('4363714PS', 'ADAPTER TOOTH', { part_numbers: ['4363714', '4363714PS'] });
  const semua = [filterAc, thermo1, thermo2, oring, tooth];

  const rag = 'Section: AIR-CONDITIONER UNIT\nModel: ZX200-5G\n 01 | YA00001490 | FILTER | qty:1\n 02 | Z971489 | O-RING | qty:2\nZX200-5G tahun 2026';
  const kode = kodePart(rag);
  t(kode.includes('YA00001490') && kode.includes('Z971489') && !kode.some(k => /^ZX200/.test(k)) && !kode.includes('2026'), 'PN diambil dari data, kode unit & tahun tidak', JSON.stringify(kode));

  const harga = pilihFotoPart(semua, '| YA00001490 | AIR CONDITIONER FILTER | Rp 250.000 |\n| 4436537 | SENSOR THERMO | Rp 900.000 |');
  t(harga.length === 2 && harga[0].storagePath === filterAc.storage_path && harga[1].storagePath === 'a.webp', 'jawaban harga 2 PN → satu foto per PN, urut sesuai jawaban', JSON.stringify(harga.map(h => h.storagePath)));
  t(pilihFotoPart(semua, 'O-ring Z971489 qty 2').map(h => h.storagePath).join() === oring.storage_path, 'PN katalog berawalan Z cocok ke foto tanpa Z');
  t(pilihFotoPart(semua, 'Adapter tooth 4363714 dipakai di bucket').map(h => h.storagePath).join() === tooth.storage_path, 'PN dasar katalog cocok ke foto varian');
  t(pilihFotoPart(semua, 'Komponen ini tidak ada PN-nya di data.').length === 0, 'tanpa PN dikutip → tanpa foto');
  t(pilihFotoPart(semua, 'YA00001490 4436537 971489 4363714PS').length === 3, 'paling banyak 3 foto part');

  const pnMinta = selectFigures({ ...INTENT, partNumbers: ['YA00001490'] }, [{ ...filterAc, pn_hit: true }, brosur('tampak samping'), thermo1]);
  t(pnMinta.figures.length === 1 && pnMinta.figures[0].storagePath === filterAc.storage_path, 'minta foto lewat PN → hanya foto PN itu, brosur tidak ikut', JSON.stringify(pnMinta.figures.map(f => f.title)));

  const unit = selectFigures(INTENT, [brosur('tampak samping'), brosur('kabin'), filterAc, thermo1]);
  t(unit.figures.length === 2 && unit.figures.every(f => f.kategori === 'BROCHURE'), 'minta foto unit → foto part tidak menyusup ke galeri brosur', JSON.stringify(unit.figures.map(f => f.title)));

  const komp = selectFigures({ ...INTENT, component: 'thermo sensor' }, [thermo1, thermo2, filterAc]);
  t(komp.figures.length >= 1 && komp.figures.every(f => /SENSOR THERMO/.test(f.title)), 'minta foto komponen → foto part yang cocok saja', JSON.stringify(komp.figures.map(f => f.title)));

  const zx138 = 'ZX138MF-5G';
  const shared = foto('4436535', 'SENSOR PRESSURE');
  const blibli = [shared, foto('4436537', 'SENSOR THERMO'), foto('4436535PS', 'SENSOR VARIAN')];
  const conditions = [];
  const sb = {
    from() {
      const filters = {};
      return {
        select() { return this; },
        eq(k, v) { filters[k] = v; return this; },
        neq(k, v) { filters['not_' + k] = v; return this; },
        overlaps(_, values) { filters.parts = values; return this; },
        limit() {
          conditions.push(filters);
          const rows = filters.kategori === 'PARTS CATALOG' ? [shared] : filters.doc_name ? blibli : [];
          return Promise.resolve({ data: rows.filter(row => row.part_numbers.some(pn => filters.parts.includes(pn))) });
        },
      };
    },
  };
  const { d } = mockDeps([], { supabase: sb });
  const hasil = await runWithDeps(d, () => fotoPartUntuk(zx138, ['4436535', '4436537', '4436535PS']));
  t(hasil.length === 1 && hasil[0].id === shared.id, 'foto Blibli lintas indeks hanya untuk PN persis di katalog ZX138');
  t(pilihFotoPart(hasil, '4436535PS').length === 0, 'varian/sufiks tidak memakai foto lintas indeks PN dasar');
  t(conditions.some(f => f.model === zx138 && f.kategori === 'PARTS CATALOG' && f.enabled)
    && conditions.some(f => f.doc_name === shared.doc_name && f.kind === 'photo' && f.enabled), 'bukti katalog aktif dan sumber toko resmi dibatasi');
  const byPn = await runWithDeps(d, () => lookupFigures(zx138, { ...INTENT, partNumbers: ['4436535'] }));
  t(byPn.figures.length === 1 && byPn.figures[0].storagePath === shared.storage_path, 'permintaan foto oleh PN mengambil foto asli');
  const missing = await runWithDeps(d, () => lookupFigures(zx138, { ...INTENT, partNumbers: ['4436537'] }));
  t(!missing.figures.length && missing.reason === 'no_match', 'PN yang tidak terkonfirmasi tidak mengambil foto unit lain');
  const { d: stream } = mockDeps([], { supabase: { ...sb, rpc: async () => ({ data: [] }) }, figures: { enabled: true, auto: true } });
  const response = await runWithDeps(stream, () => generateResponseStream(zx138, 'Teknisi', [], 'Foto part 4436535 dari Blibli', () => {}));
  t(stream.meta.figures?.[0]?.storagePath === shared.storage_path && /Blibli/.test(response), 'foto tetap tampil saat jalur jawaban teks tidak menemukan rincian PN');
  return done();
};
