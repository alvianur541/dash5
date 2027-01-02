const { suite } = require('../helpers.cjs');
const H = require('../.build/entry.cjs');
const { chunks, figures } = require('../fixtures/kcm-katalog.json');

module.exports = async function () {
  const { t, done } = suite('KCM 60ZV: gambar katalog, shift lever');
  const figs = figures.map(f => ({ ...f, kind: 'exploded', storage_path: f.title, keywords: [], page_num: 0, doc_name: 'x' }));
  const isi = id => chunks.find(c => c.id === id).content;
  const peta = id => H.petakanKatalog(H.potonganKatalog(isi(id)), figs);
  t(H.pilihGambarKatalog(peta(8621), 'WHEEL,DISC `43424-61550`').every(f => f.title.includes('NB6-451'))
    && H.pilihGambarKatalog(peta(8621), 'WHEEL,DISC `43424-61550`').length === 2, 'PN velg memunculkan gambar TIRE & DISC WHEEL');
  t(H.pilihGambarKatalog(peta(8643), 'seal kit `49327-90930`')[0]?.title.includes('NB6-771'), 'seal kit lift cylinder memunculkan gambar silinder');
  t(peta(8674).filter(p => p.kode.startsWith('VB4')).every(p => !p.figures.some(f => f.fig_code.startsWith('NB6'))), 'halaman opsi VB4 tidak memakai gambar standar NB6');

  const calls = [];
  const row = (title, kategori, x = {}) => ({ id: title, title, kategori, kind: 'diagram', storage_path: title, keywords: [], part_numbers: [],
    page_num: 1, doc_name: 'x', fig_code: null, legend: null, caption: '', pn_hit: false, lex_rank: 1, trgm_sim: 0.5, cos_sim: null, ...x });
  const lever = row('Shift Lever · Function & Structure Torque Converter and Transmission Group', 'WORKSHOP MANUAL');
  const supabase = { rpc: async (_fn, a) => { calls.push(a.p_terms); return { data: a.p_terms.includes('#workshop') ? [lever] : [], error: null }; } };
  const it = { show: 'helpful', purpose: 'cara_kerja', component: 'shift lever', system: '', partNumbers: [], optional: false, fullSheet: false, source: 'WORKSHOP MANUAL' };
  const cari = m => H.runWithDeps({ supabase, meta: {}, usage: H.newUsage?.() ?? {} }, () => H.lookupFigures(m, it));
  t((await cari('KCM 60ZV')).figures[0]?.title === lever.title, 'gambar Shift Lever diambil dari Shop Manual');
  t(calls.some(c => c.includes('#workshop')), 'pencarian KCM memakai tag workshop');
  calls.length = 0; await cari('ZX200-5G');
  t(!calls.some(c => c.includes('#workshop')), 'pencarian unit lain tidak berubah');
  return done();
};
