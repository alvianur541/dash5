const { buatIndeks, peringkatLeksikal } = require('./leksikal');
const { kemiripanKata, trigram } = require('./trigram');

const AMBANG_MIRIP = 0.6;
const BATAS_MAKS = 30;
const urutNama = new Intl.Collator('en-US').compare;
const enamAngka = x => Number(x.toPrecision(6));
const PENANDA_BROSUR = ['#operator', '#workshop', '#troubleshooting', '#foto', 'gambar urai'];
const PENANDA_MESIN = ['#engine', '#workshop', '#troubleshooting'];

function siapkanGambar(baris) {
  const { indeks, panjang } = buatIndeks(baris.map(b => b.fts || ''));
  const perPn = new Map();
  baris.forEach((b, n) => {
    for (const pn of b.part_numbers ?? []) {
      const daftar = perPn.get(pn);
      if (daftar) daftar.push(n); else perPn.set(pn, [n]);
    }
    delete b.fts;
  });
  return { baris, indeks, panjang, perPn, trigram: new Array(baris.length) };
}

function prioritas(b, istilah) {
  if (istilah.has('gambar urai') && b.kind === 'exploded') return 0;
  if (istilah.has('#workshop') && b.kategori === 'WORKSHOP MANUAL') return 0;
  if (istilah.has('#troubleshooting') && b.kategori === 'TROUBLESHOOTING') return 0;
  if (istilah.has('#foto') && b.kind === 'photo') return 0;
  if (istilah.has('#operator') && b.kategori === 'OPERATOR MANUAL') return 0;
  if (b.kategori === 'ENGINE MANUAL' && PENANDA_MESIN.some(t => istilah.has(t))) return 0;
  if (b.kategori === 'BROCHURE' && PENANDA_BROSUR.some(t => istilah.has(t))) return 0;
  return b.kategori === 'WORKSHOP MANUAL' ? 2 : 1;
}

function cariGambar(k, { p_terms: masukan, p_part_numbers: pn = [], p_limit: batasMinta = 12 }) {
  const batas = Math.min(Math.max(batasMinta, 1), BATAS_MAKS);
  const istilah = new Set(masukan.filter(t => t.length >= 2 && t.length <= 40).map(t => t.toLowerCase()));
  const kata = [...new Set(masukan.filter(t => t.length >= 3 && t.length <= 40 && !t.startsWith('#')).map(t => t.toLowerCase()))].map(trigram);
  const leksikal = peringkatLeksikal(k, [...istilah]);
  const kenaPn = new Set(pn.filter(p => p.length >= 4 && p.length <= 20)
    .flatMap(p => k.perPn.get(p.replace(/[^0-9A-Za-z]/g, '').toUpperCase()) ?? []));
  const kemiripan = n => {
    const isi = k.trigram[n] ??= trigram(k.baris[n].search_text || '');
    return kata.reduce((maks, t) => Math.max(maks, kemiripanKata(t, isi)), 0);
  };
  const nilai = n => ({ n, b: k.baris[n], pn: kenaPn.has(n), lex: leksikal.get(n) ?? 0, prio: prioritas(k.baris[n], istilah) });
  const depan = (x, y) => y.pn - x.pn || x.prio - y.prio || y.lex - x.lex;

  const kena = [...new Set([...leksikal.keys(), ...kenaPn])].map(nilai).sort(depan);
  let calon = kena.slice(0, batas);
  while (calon.length && calon.length < kena.length && depan(calon[calon.length - 1], kena[calon.length]) === 0) calon = kena.slice(0, calon.length + 1);
  calon.forEach(c => { c.mirip = kemiripan(c.n); });
  if (kena.length < batasMinta && kata.length) {
    const sudah = new Set(kena.map(c => c.n));
    for (let n = 0; n < k.baris.length; n++) {
      if (sudah.has(n)) continue;
      const mirip = kemiripan(n);
      if (mirip >= AMBANG_MIRIP) calon.push({ ...nilai(n), mirip });
    }
  }
  return calon.sort((x, y) => depan(x, y) || y.mirip - x.mirip || urutNama(x.b.doc_name, y.b.doc_name)
    || x.b.page_num - y.b.page_num || urutNama(x.b.title, y.b.title)).slice(0, batas)
    .map(({ b, pn: kenaPart, lex, mirip }) => ({
      id: b.id, kind: b.kind, title: b.title, fig_code: b.fig_code, doc_name: b.doc_name, kategori: b.kategori, page_num: b.page_num,
      storage_path: b.storage_path, part_numbers: b.part_numbers, keywords: b.keywords, caption: b.caption?.slice(0, 400) ?? null,
      width: b.width, height: b.height, focus: b.focus, legend: b.legend?.slice(0, 2000) ?? null,
      pn_hit: kenaPart, lex_rank: enamAngka(lex), trgm_sim: enamAngka(mirip), cos_sim: null,
    }));
}

module.exports = { cariGambar, siapkanGambar };
