const { suite } = require('../helpers.cjs');
const { buatKorpus } = require('../../server/korpus');
const { buatIndeks, peringkatLeksikal } = require('../../server/korpus/leksikal');
const { kemiripanKata, trigram } = require('../../server/korpus/trigram');
const { cocokLike, polaRegex } = require('../../server/korpus/pola');
const { buatAntrean, buatFetchAntre } = require('../../server/antrean-db');

const DASAR = 'https://x.supabase.co';
const dekat = (a, b) => Math.abs(a - b) < 1e-5;

const DOKUMEN = [
  { id: 1, content: 'Section: TROUBLESHOOTING - Swing\nSwing motor relief pressure 34.3 MPa', metadata: { Model: 'ZW140', Kategori: 'TROUBLESHOOTING' } },
  { id: 2, content: 'Section: PUMP\nMain pump (relief) 50% "A", ok', metadata: { Model: 'ZW140', Kategori: 'WORKSHOP MANUAL' } },
  { id: 3, content: 'Section: BROSUR\nswing motor brochure', metadata: { Model: 'ZW140', Kategori: 'BROSUR MANUAL' } },
];
const gambar = (id, isi) => ({ id, kind: 'component', title: 'x', fig_code: null, doc_name: 'WM', kategori: 'WORKSHOP MANUAL', page_num: 1, storage_path: id, part_numbers: [], keywords: [], caption: 'c'.repeat(900), width: 1, height: 1, focus: null, legend: null, model: 'ZW140', enabled: true, created_at: '2026-01-01', fts: '', search_text: '', ...isi });
const GAMBAR = [
  gambar('a', { title: 'Swing Motor', fts: "'swing':1A 'motor':2A 'drainage':3A 'swing':9C 'motor':14C", search_text: 'swing motor drainage' }),
  gambar('b', { title: 'Pump', kategori: 'TROUBLESHOOTING', fts: "'motor':1A 'swing':2A 'pump':5B 'valve':7C", search_text: 'motor swing pump', part_numbers: ['4610138'] }),
];

function sumber({ versi = 'v1', dokumen = DOKUMEN, paket = null } = {}) {
  const s = { panggilan: [], versi, dokumen, gagal: false, paket };
  s.ambil = async (url, opsi) => {
    const u = String(url);
    s.panggilan.push(u);
    if (s.gagal) return new Response('x', { status: 500 });
    if (u.includes('ambil_korpus')) return new Response(JSON.stringify(await s.paket?.(JSON.parse(opsi.body)) ?? null));
    if (u.includes('versi_manual')) return s.versi ? new Response(JSON.stringify(s.versi)) : new Response('{}', { status: 404 });
    const p = new URL(u).searchParams;
    const lebih = p.get('id')?.slice(3);
    const baris = u.includes('manual_figures') ? GAMBAR : s.dokumen;
    return new Response(JSON.stringify(baris.filter(b => lebih === undefined || b.id > (typeof b.id === 'number' ? Number(lebih) : lebih)).map(b => ({ ...b }))));
  };
  s.sesi = { token: 't', ambil: s.ambil };
  return s;
}

module.exports = async function () {
  const { t, done } = suite('Pencarian manual dari memori server');

  const idx = buatIndeks(["'swing':1A,9C 'motor':2A,14C 'drainage':3A", "'motor':1A 'swing':2A 'pump':5B 'valve':7C", "'main':3C,10C 'pump':4C,11C 'relief':20C", "'it':1 'boom':4"]);
  const ACUAN = [
    [['swing motor', 'swing', 'motor'], [1.33947, 1.24267, 0, 0]],
    [['swing motor'], [0.558111, 0, 0, 0]],
    [['main pump', 'valve'], [0, 0.124267, 0.223244, 0]],
    [['boom'], [0, 0, 0, 0.0910239]],
  ];
  for (const [istilah, harap] of ACUAN) {
    const r = peringkatLeksikal(idx, istilah);
    t(harap.every((h, n) => dekat(r.get(n) ?? 0, h)), `nilai kata sama dengan PostgreSQL: ${istilah.join(' | ')}`);
  }
  const MIRIP = [['swing', 'swing motor assembly', 1], ['swing motr', 'swing motor assembly', 0.818182], ['relif valve', 'main relief valve · mdaz-12', 0.666667], ['pump', 'bucket cylinder', 0], ['kompresor', 'compressor clutch', 0.5], ['travel motor', 'motor for travel device travel', 0.8125]];
  t(MIRIP.every(([a, b, h]) => dekat(kemiripanKata(trigram(a), trigram(b)), h)), 'kemiripan kata sama dengan pg_trgm');

  t(cocokLike('%main%pump%', true)('x main pump y') && !cocokLike('main%', true)('x main') && cocokLike('%50\\%%', true)('a 50% b') && !cocokLike('%50\\%%', true)('a 500 b'), 'pola ilike termasuk tanda % asli');
  t(cocokLike('a_b', true) === null && polaRegex('\\mpump') === null && polaRegex('[[:blank:]|(]x').test('\tx'), 'pola yang tidak dikenal diserahkan ke database');

  const s = sumber();
  const k = buatKorpus({ alamat: DASAR, kunciAnon: 'a' });
  const kata = (istilah, model = 'ZW140') => [`${DASAR}/rest/v1/rpc/match_documents_keyword_ranked`, { method: 'POST', body: JSON.stringify({ p_terms: istilah, p_filter: { Model: model }, p_numeric: true, p_match_count: 5 }) }];
  t(k.jawab(...kata(['swing motor']), s.sesi) === null, 'sebelum data termuat, pencarian tetap ke database');
  await k.siapkan('ZW140', s.sesi);
  const r = await k.jawab(...kata(['swing motor', 'swing']), s.sesi).json();
  t(r.map(x => x.id).join() === '1,3' && r[0].score === 16 && r[1].score === 7, 'peringkat dan skor kata kunci sesuai rumus database');
  const ambil = async cari => { const j = k.jawab(`${DASAR}/rest/v1/documents?${new URLSearchParams(cari)}`, {}, s.sesi); return j && (await j.json()).map(x => x.id).join(); };
  const dasar = { select: 'id,content,metadata', metadata: 'cs.{"Model":"ZW140"}' };
  t(await ambil({ ...dasar, content: 'ilike.%RELIEF%', limit: '1' }) === '1', 'saringan ilike dan limit');
  t(await ambil({ ...dasar, or: '(content.ilike."Section: PUMP%",content.ilike.%brochure%)' }) === '2,3', 'saringan or dengan nilai berkutip');
  t(await ambil({ ...dasar, content: 'imatch.^Section:[^\\n]*(pump)' }) === '2', 'saringan imatch');
  t(await ambil({ ...dasar, 'metadata->>Kategori': 'in.("BROSUR MANUAL",PROMO)' }) === '3', 'saringan kategori');
  t(await ambil({ ...dasar, content: 'fts.pump' }) === null && await ambil({ select: 'id', content: 'ilike.%a%' }) === null, 'operator asing atau tanpa unit diserahkan ke database');

  const cari = p => k.jawab(`${DASAR}/rest/v1/rpc/match_manual_figures`, { method: 'POST', body: JSON.stringify({ p_model: 'ZW140', p_terms: [], p_part_numbers: [], p_query_embedding: null, p_limit: 30, ...p }) }, s.sesi);
  const g = await cari({ p_terms: ['swing motor', 'swing', 'motor'] }).json();
  t(g.map(x => x.id).join() === 'b,a' && g[1].lex_rank === 1.33947 && g[0].caption.length === 400 && !('fts' in g[0]), 'gambar: prioritas kategori, nilai, dan panjang keterangan');
  t((await cari({ p_terms: ['swing motor'], p_part_numbers: ['461-0138'] }).json())[0].pn_hit === true, 'gambar: nomor part didahulukan');
  t(cari({ p_terms: ['x'], p_query_embedding: '[1]' }) === null, 'pencarian vektor tetap di database');

  let jam = 0;
  const s2 = sumber();
  const k2 = buatKorpus({ alamat: DASAR, kunciAnon: 'a', sekarang: () => jam });
  t(k2.manual('ZW140') === null, 'baris manual belum ada sebelum dimuat');
  await k2.siapkan('ZW140', s2.sesi, false);
  t(k2.manual('ZW140').length > 0 && k2.manual('UNIT LAIN') === null, 'baris manual unit siap dipakai sesudah dimuat');
  const jumlah = () => s2.panggilan.filter(u => u.includes('/documents?')).length;
  const awal = jumlah();
  jam = 6 * 60_000;
  k2.jawab(...kata(['swing']), s2.sesi);
  await new Promise(x => setTimeout(x, 10));
  k2.jawab(...kata(['swing']), s2.sesi);
  await new Promise(x => setTimeout(x, 10));
  t(jumlah() === awal, 'data yang tidak berubah tidak diunduh ulang');
  s2.versi = 'v2';
  s2.paket = () => (jam < 13 * 60_000 ? null : { versi: 'v2', baris: s2.dokumen });
  s2.dokumen = [...DOKUMEN, { id: 4, content: 'swing baru', metadata: { Model: 'ZW140', Kategori: 'TROUBLESHOOTING' } }];
  const putar = async (k, s) => { for (let i = 0; i < 3; i++) { k.jawab(...kata(['swing']), s.sesi); await new Promise(x => setTimeout(x, 10)); } };
  jam += 6 * 60_000;
  await putar(k2, s2);
  t(jumlah() === awal && (await k2.jawab(...kata(['swing baru']), s2.sesi).json())[0]?.id !== 4, 'data berubah tapi paketnya belum jadi: tetap memakai yang lama, database tidak dibaca per halaman');
  jam += 2 * 60_000;
  await putar(k2, s2);
  t((await k2.jawab(...kata(['swing baru']), s2.sesi).json())[0].id === 4, 'data manual yang ditambah langsung ikut terbaca');

  const s4 = sumber({ paket: async () => { await new Promise(x => setTimeout(x, 30)); return { versi: 'v1', baris: DOKUMEN.map(b => ({ ...b })) }; } });
  const k4 = buatKorpus({ alamat: DASAR, kunciAnon: 'a' });
  let ditunggu = 0;
  const selama = async p => { const awal4 = Date.now(); try { return await p; } finally { ditunggu += Date.now() - awal4; } };
  const bareng4 = await Promise.all([1, 2, 3].map(() => k4.jawabTunggu(...kata(['swing']), s4.sesi, selama)));
  t(bareng4.every(Boolean) && s4.panggilan.length === 1 && ditunggu >= 75, 'pertanyaan pertama menunggu paket sekali muat, tidak menyerbu database, dan waktu tunggunya tercatat');

  const pecah = { versi: 'v1', jumlah: 3 };
  let gagalSekali = true;
  const s7 = sumber({ paket: b => { if (b.p_bagian === 1 && gagalSekali) { gagalSekali = false; throw new Error('putus'); } return { ...pecah, baris: [{ ...DOKUMEN[b.p_bagian] }] }; } });
  const k7 = buatKorpus({ alamat: DASAR, kunciAnon: 'a' });
  await k7.siapkan('ZW140', s7.sesi, false);
  t((await k7.jawab(...kata(['swing motor', 'swing', 'pump']), s7.sesi).json()).length === 3 && s7.panggilan.every(u => u.includes('ambil_korpus')) && s7.panggilan.length === 4, 'paket dibaca per bagian, bagian yang putus diulang');

  const s8 = sumber({ paket: b => ({ versi: b.p_bagian ? 'v2' : 'v1', jumlah: 2, baris: [{ ...DOKUMEN[b.p_bagian] }] }) });
  const k8 = buatKorpus({ alamat: DASAR, kunciAnon: 'a' });
  await k8.siapkan('ZW140', s8.sesi, false);
  t((await k8.jawab(...kata(['swing motor', 'swing', 'pump']), s8.sesi).json()).length === 3, 'bagian beda versi tidak pernah dicampur');

  const s9 = sumber({ paket: () => { throw new Error('lambat'); } });
  const k9 = buatKorpus({ alamat: DASAR, kunciAnon: 'a' });
  const warn9 = console.warn;
  console.warn = () => {};
  const siap9 = await k9.siapkan('ZW140', s9.sesi, false);
  console.warn = warn9;
  t(siap9[0] === false && s9.panggilan.every(u => u.includes('ambil_korpus')), 'paket gagal diambil: dicoba lagi nanti, database tidak dibebani baca per halaman');

  const s5 = sumber();
  const k5 = buatKorpus({ alamat: DASAR, kunciAnon: 'a' });
  t(await k5.jawabTunggu(...kata(['swing']), s5.sesi) === null, 'paket tidak ada: langsung ke database');
  await k5.siapkan('ZW140', s5.sesi, false);
  t(k5.jawab(...kata(['swing']), s5.sesi) !== null, 'paket tidak ada: manual tetap dimuat per halaman');

  let jam6 = 0;
  const s6 = sumber();
  const k6 = buatKorpus({ alamat: DASAR, kunciAnon: 'a', sekarang: () => jam6 });
  await k6.siapkan('ZW140', s6.sesi, false);
  s6.versi = null;
  s6.dokumen = [...DOKUMEN, { id: 4, content: 'swing baru', metadata: { Model: 'ZW140', Kategori: 'TROUBLESHOOTING' } }];
  for (const jamKe of [5, 7, 8]) { jam6 = jamKe * 3600_000; await putar(k6, s6); }
  t((await k6.jawab(...kata(['swing baru']), s6.sesi).json())[0].id === 4, 'cek versi gagal terus: manual lama tidak dipakai tanpa batas umur');

  const s3 = sumber();
  s3.gagal = true;
  const k3 = buatKorpus({ alamat: DASAR, kunciAnon: 'a' });
  const warn = console.warn;
  console.warn = () => {};
  await k3.siapkan('ZW140', s3.sesi, false);
  console.warn = warn;
  const n3 = s3.panggilan.length;
  t(k3.jawab(...kata(['swing']), s3.sesi) === null && s3.panggilan.length === n3, 'gagal memuat: kembali ke database, tidak diulang terus');

  let keDb = 0;
  const lewat = korpus => buatFetchAntre(buatAntrean({ maks: 1 }), { korpus, ambil: async () => { keDb++; return new Response('[]'); } }).fetch;
  await lewat((u, o) => k.jawab(u, o, s.sesi))(...kata(['swing']));
  t(keDb === 0, 'jawaban dari memori tidak masuk antrean database');
  await lewat(null)(...kata(['swing']));
  t(keDb === 1, 'akun tanpa hak teknisi tidak memakai data bersama');
  return done();
};
