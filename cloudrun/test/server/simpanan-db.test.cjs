const { suite } = require('../helpers.cjs');
const { buatSimpanan, kunciSimpanan } = require('../../server/simpanan-db');
const { buatAntrean, buatFetchAntre } = require('../../server/antrean-db');

const DASAR = 'https://x.supabase.co/rest/v1/';
const tunggu = ms => new Promise(r => setTimeout(r, ms));
const post = body => ({ method: 'POST', body: JSON.stringify(body), headers: { Authorization: 'Bearer a' } });

module.exports = async function () {
  const { t, done } = suite('Simpanan hasil pencarian database');
  const buat = (opsi = {}) => {
    const panggilan = [];
    const ambil = async (url, o) => { panggilan.push({ url, body: o.body }); await tunggu(15); return (opsi.jawab ?? (n => new Response(JSON.stringify([{ id: n }]), { status: 200, headers: { 'content-type': 'application/json', 'content-range': '0-0/*' } })))(panggilan.length); };
    const antrean = buatAntrean({ maks: 2 });
    const simpanan = buatSimpanan(opsi.simpanan);
    return { panggilan, simpanan, baru: (tanpa, signal) => buatFetchAntre(antrean, { ambil, signal, simpanan: tanpa ? null : simpanan }).fetch };
  };

  const a = buat();
  const url = DASAR + 'rpc/match_documents_keyword_ranked';
  const r1 = await (await a.baru()(url, post({ q: 'swing' }))).json();
  const res2 = await a.baru()(url, post({ q: 'swing' }));
  t(a.panggilan.length === 1 && (await res2.json())[0].id === r1[0].id && res2.headers.get('content-range') === '0-0/*', 'pencarian yang sama dari orang lain dijawab dari simpanan, isi dan kepala sama');
  await a.baru()(url, post({ q: 'travel' }));
  t(a.panggilan.length === 2, 'pencarian berbeda tetap ke database');
  await a.baru(true)(url, post({ q: 'swing' }));
  t(a.panggilan.length === 3, 'akun tanpa simpanan (customer) tidak memakai maupun mengisi simpanan');

  const b = buat();
  await Promise.all([1, 2, 3].map(() => b.baru()(url, post({ q: 'sama' })).then(r => r.json())));
  t(b.panggilan.length === 1, 'tiga pencarian sama yang bersamaan hanya sekali ke database');

  const c = buat({ jawab: n => (n === 1 ? new Response('{"message":"timeout"}', { status: 500 }) : new Response('[{"id":2}]', { status: 200 })) });
  const gagal = await c.baru()(url, post({ q: 'x' }));
  const pulih = await c.baru()(url, post({ q: 'x' }));
  t(gagal.status === 500 && pulih.status === 200 && c.panggilan.length === 2, 'jawaban gagal tidak disimpan');

  const d = buat();
  const ctrl = new AbortController();
  const pemimpin = d.baru(false, ctrl.signal);
  const macet = new AbortController();
  macet.abort();

  const p1 = pemimpin(url, { ...post({ q: 'y' }), signal: macet.signal }).catch(() => {});
  const p2 = d.baru()(url, post({ q: 'y' })).then(r => r.json());
  await p1;
  t((await p2).length === 1, 'yang pertama dibatalkan → yang kedua tetap mendapat jawaban');

  let ke = 0;
  const h = buat({ jawab: () => (++ke === 1 ? new Response('{}', { status: 500 }) : new Response('[{"id":9}]', { status: 200 })) });
  const enam = await Promise.all(Array.from({ length: 6 }, () => h.baru()(url, post({ q: 'w' }))));
  t(h.panggilan.length === 2 && enam.filter(r => r.status === 200).length === 5, 'yang pertama gagal → cukup satu yang mengulang, bukan semuanya');

  const macetSemua = buat({ jawab: () => new Response('{}', { status: 500 }) });
  const awalMacet = Date.now();
  await Promise.all(Array.from({ length: 6 }, () => macetSemua.baru()(url, post({ q: 'v' }))));
  t(macetSemua.panggilan.length === 6 && Date.now() - awalMacet < 300, 'gagal terus → tidak antre mengulang satu per satu');

  const pergi = new AbortController();
  const i1 = buat(), depan = i1.baru()(url, post({ q: 'u' })), ikut = i1.baru(false, pergi.signal)(url, post({ q: 'u' })).catch(err => err.message);
  pergi.abort();
  t(await Promise.race([ikut, depan.then(() => 'terlambat')]) === 'Permintaan dibatalkan' && (await depan).status === 200, 'yang ikut menunggu bisa berhenti sendiri tanpa mengganggu yang pertama');

  const e = buat({ simpanan: { ttlMs: 20 } });
  await e.baru()(url, post({ q: 'z' }));
  await tunggu(40);
  await e.baru()(url, post({ q: 'z' }));
  t(e.panggilan.length === 2, 'simpanan kedaluwarsa → ambil baru');

  const f = buat({ simpanan: { maksEntri: 2 } });
  for (const q of ['1', '2', '3']) await f.baru()(url, post({ q }));
  t(f.simpanan.keadaan().entri === 2, 'jumlah simpanan dibatasi');

  t(kunciSimpanan(DASAR + 'usage_logs?select=*', {}) === null && kunciSimpanan(DASAR + 'chat_sessions?select=*', {}) === null
    && kunciSimpanan(DASAR + 'documents?select=id', { method: 'PATCH' }) === null && kunciSimpanan(DASAR + 'rpc/is_customer', post({})) === null,
  'riwayat chat, catatan pemakaian, dan penulisan data tidak pernah disimpan');
  t(kunciSimpanan(DASAR + 'documents?select=id', {}) !== null && kunciSimpanan(DASAR + 'documents?select=id', {}) !== kunciSimpanan(DASAR + 'documents?select=id', { headers: { Range: '0-9' } }), 'potongan halaman berbeda punya simpanan sendiri');
  const g = buat();
  const hangat = DASAR + 'documents?select=id&content=like.%25zzhangatzz%25&limit=1';
  await g.baru()(hangat, {});
  await g.baru()(hangat, {});
  t(g.panggilan.length === 2, 'pemanasan selalu ke database');
  return done();
};
