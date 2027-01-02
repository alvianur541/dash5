const { buatAntrean, buatFetchAntre, jenisPanggilan } = require('../../server/antrean-db');
const { buatSimpanan } = require('../../server/simpanan-db');
const { lookupFigures, runWithDeps, mockDeps, suite } = require('../helpers.cjs');

const jeda = ms => new Promise(r => setTimeout(r, ms));
const TEKS = 'https://db/rest/v1/documents?select=id';
const RPC = 'https://db/rest/v1/rpc/';

function dbTiruan() {
  const mulai = [], buka = [];
  let jalan = 0, puncak = 0;
  const ambil = (url, opsi) => new Promise((resolve, reject) => {
    mulai.push(url); jalan++; puncak = Math.max(puncak, jalan);
    const selesai = fn => () => { jalan--; fn(); };
    buka.push({ ok: selesai(() => resolve(new Response('[]'))), gagal: selesai(() => reject(new Error('putus'))) });
    opsi.signal?.addEventListener('abort', selesai(() => reject(opsi.signal.reason)), { once: true });
  });
  return { ambil, mulai, buka, puncak: () => puncak, jalan: () => jalan };
}

module.exports = async function () {
  const { t, done } = suite('Antrean pencarian database');
  const hidup = setInterval(() => {}, 1000);

  {
    const db = dbTiruan(), a = buatAntrean({ maks: 3 });
    const orang = Array.from({ length: 10 }, (_, i) => buatFetchAntre(a, { mulai: i, ambil: db.ambil }));
    const semua = orang.flatMap((o, i) => Array.from({ length: 4 }, (_, k) => o.fetch(`${TEKS}&o=${i}&k=${k}`)));
    let selesai = 0;
    while (selesai < 40) { await jeda(0); while (selesai < db.buka.length) db.buka[selesai++].ok(); }
    const hasil = await Promise.all(semua);
    t(hasil.every(r => r.status === 200) && db.puncak() === 3, '10 orang × 4 pencarian: semua terlayani, tidak pernah lebih dari 3 sekaligus');
    const urutan = db.mulai.slice(3).map(u => Number(u.match(/o=(\d+)/)[1]));
    t(urutan.every((o, i) => !i || o >= urutan[i - 1]), 'yang bertanya duluan dilayani duluan');
    t(a.keadaan().jalan === 0 && a.keadaan().antre === 0 && a.keadaan().dilayani === 40, 'antrean kosong lagi sesudahnya');

    const db2 = dbTiruan(), b = buatAntrean({ maks: 1 });
    const [p, q] = [buatFetchAntre(b, { mulai: 5, ambil: db2.ambil }), buatFetchAntre(b, { mulai: 5, ambil: db2.ambil })];
    const campur = [p.fetch(TEKS + '&o=1'), q.fetch(TEKS + '&o=2'), p.fetch(TEKS + '&o=1'), q.fetch(TEKS + '&o=2')];
    for (let i = 0; i < 4; i++) { await jeda(0); db2.buka[i].ok(); }
    await Promise.all(campur);
    t(db2.mulai.map(u => u.at(-1)).join('') === '1122', 'datang di milidetik yang sama → dituntaskan satu orang dulu');
  }

  {
    const db = dbTiruan(), a = buatAntrean({ maks: 3 });
    const satu = buatFetchAntre(a, { mulai: 0, ambil: db.ambil }), dua = buatFetchAntre(a, { mulai: 1000, ambil: db.ambil });
    const p = [satu.fetch(RPC + 'match_manual_figures', { body: '{"p_limit":30}' }), satu.fetch(RPC + 'match_manual_figures', { body: '{"p_limit":30}' }),
      satu.fetch(RPC + 'match_manual_figures', { body: '{"p_limit":30}' }), dua.fetch(TEKS)];
    await jeda(0);
    t(db.mulai.length === 3 && db.mulai[2] === TEKS, 'gambar tidak memenuhi semua jalur, satu jalur disisakan untuk teks');
    const teksBaru = dua.fetch(TEKS + '&b=1');
    db.buka[0].ok(); await jeda(0);
    t(db.mulai[3] === TEKS + '&b=1', 'teks pertanyaan yang baru datang didahulukan dari gambar pertanyaan sebelumnya');
    for (let i = 1; i < 5; i++) { db.buka[i].ok(); await jeda(0); }
    await Promise.all([...p, teksBaru]);
    t(db.mulai.length === 5, 'gambar tetap dikerjakan sesudahnya');

    const db2 = dbTiruan(), b = buatAntrean({ maks: 1 }), x = buatFetchAntre(b, { mulai: 0, ambil: db2.ambil });
    const r = [x.fetch(TEKS), x.fetch(RPC + 'match_manual_figures', { body: '{"p_limit":30}' }), x.fetch(RPC + 'figure_catalog', { body: '{"p_model":"ZW140"}' })];
    for (let i = 0; i < 3; i++) { await jeda(0); db2.buka[i].ok(); }
    await Promise.all(r);
    t(db2.mulai[1].endsWith('figure_catalog'), 'daftar gambar milik bersama dimuat sebelum pencarian gambar satuan');
  }

  {
    const db = dbTiruan(), a = buatAntrean({ maks: 1 });
    const o = buatFetchAntre(a, { ambil: db.ambil });
    const rusak = o.fetch(TEKS).catch(e => e.message), sehat = o.fetch(TEKS);
    await jeda(0); db.buka[0].gagal(); await jeda(0); db.buka[1].ok();
    t(await rusak === 'putus' && (await sehat).status === 200, 'pencarian yang gagal melepas jalurnya');
    const cepat = buatFetchAntre(a, { ambil: db.ambil, jalanMaksMs: 30 });
    const macet = await cepat.fetch(TEKS).catch(e => e.name);
    t(macet === 'TimeoutError' && a.keadaan().jalan === 0, 'pencarian yang menggantung diputus dan jalurnya dilepas');
  }

  {
    const db = dbTiruan(), a = buatAntrean({ maks: 1 }), batal = new AbortController();
    const depan = buatFetchAntre(a, { mulai: 0, ambil: db.ambil }), pergi = buatFetchAntre(a, { mulai: 1, signal: batal.signal, ambil: db.ambil });
    const p1 = depan.fetch(TEKS), p2 = pergi.fetch(TEKS).catch(e => e.message);
    const bersama = pergi.fetch(RPC + 'figure_catalog', { body: '{"p_model":"ZW140"}' });
    await jeda(0); batal.abort();
    t(await p2 === 'Permintaan dibatalkan' && db.mulai.length === 1, 'teknisi menekan stop → antreannya dihapus, database tidak dibebani');
    db.buka[0].ok(); await jeda(0); db.buka[1].ok();
    t((await bersama).status === 200, 'data yang dipakai bersama tetap dimuat walau pemintanya pergi');
    await p1;
    const terlambat = await pergi.fetch(TEKS).catch(e => e.message);
    t(terlambat === 'Permintaan dibatalkan', 'permintaan yang sudah dibatalkan tidak masuk antrean');
  }

  {
    const db = dbTiruan(), a = buatAntrean({ maks: 1, antreMaksMs: 40 }), kabar = [];
    const depan = buatFetchAntre(a, { mulai: 0, ambil: db.ambil });
    const belakang = buatFetchAntre(a, { mulai: 1, ambil: db.ambil, kabariMs: 10, onAntre: s => kabar.push(s) });
    const p1 = depan.fetch(TEKS), p2 = belakang.fetch(TEKS).catch(e => e.message);
    await jeda(25);
    t(kabar.join() === 'true', 'menunggu orang lain → teknisi diberi tahu sekali');
    t(await p2 === 'Antrean database terlalu lama' && kabar.join() === 'true,false' && belakang.antreMs() >= 30, 'antre terlalu lama → berhenti dengan rapi, lamanya tercatat');
    db.buka[0].ok(); await p1;
    const sendiri = [], s = buatFetchAntre(a, { ambil: db.ambil, kabariMs: 5, onAntre: x => sendiri.push(x) });
    const q = [s.fetch(TEKS), s.fetch(TEKS)];
    await jeda(25); db.buka[1].ok(); await jeda(0); db.buka[2].ok(); await Promise.all(q);
    t(!sendiri.length, 'sendirian → tidak pernah muncul tulisan antre');
  }

  {
    const db = dbTiruan(), a = buatAntrean({ maks: 3 });
    const satu = buatFetchAntre(a, { ambil: db.ambil }), dua = buatFetchAntre(a, { ambil: db.ambil });
    const hangat = 'https://db/rest/v1/documents?select=id&content=like.%25zzhangatzz%25&limit=1';
    const p1 = satu.fetch(hangat);
    const dilewati = await dua.fetch(hangat);
    t(db.mulai.length === 1 && await dilewati.text() === '[]', 'pemanasan dilewati saat ada orang lain');
    db.buka[0].ok(); await p1;
    t(!jenisPanggilan(RPC + 'match_documents').pemanasan
      && !jenisPanggilan('https://db/rest/v1/documents?select=id&content=ilike.%25relief%25').pemanasan, 'pencarian sungguhan tidak dianggap pemanasan');
    t(jenisPanggilan('https://db/rest/v1/documents?select=id&content=imatch.%5ESection').bersama, 'indeks gejala dikenali sebagai data bersama');
    const kecil = buatAntrean({ maks: 1 }), db2 = dbTiruan();
    const x = buatFetchAntre(kecil, { ambil: db2.ambil }), y = buatFetchAntre(kecil, { ambil: db2.ambil });
    const banyak = [x.fetch(TEKS), x.fetch(TEKS), x.fetch(TEKS)];
    await jeda(0);
    t(!x.ramai() && y.ramai(), 'antrean milik sendiri tidak dianggap ramai, antrean orang lain dianggap ramai');
    for (let i = 0; i < 3; i++) { db2.buka[i].ok(); await jeda(0); }
    await Promise.all(banyak);
    t(!y.ramai(), 'antrean kosong tidak dianggap ramai');
  }

  {
    const db = dbTiruan(), a = buatAntrean({ maks: 2 }), simpanan = buatSimpanan();
    const satu = buatFetchAntre(a, { ambil: db.ambil, simpanan }), dua = buatFetchAntre(a, { ambil: db.ambil, simpanan });
    const p = [satu.fetch(TEKS), dua.fetch(TEKS)];
    const awal = Date.now();
    while (Date.now() - awal < 40) await jeda(5);
    db.buka[0].ok(); await Promise.all(p);
    t(db.mulai.length === 1 && dua.tungguMs().bareng >= 40 && dua.tungguMs().antre === 0 && satu.tungguMs().bareng === 0, 'menunggu pencarian orang lain dicatat terpisah dari antre');

    const db2 = dbTiruan(), b = buatAntrean({ maks: 1 }), o = buatFetchAntre(b, { mulai: 5, ambil: db2.ambil });
    const paket = s => o.fetch(`${RPC}ambil_korpus?s=${s}`, { body: JSON.stringify({ p_sumber: s, p_model: 'ZW140' }) });
    const q = [o.fetch(TEKS), o.fetch(RPC + 'match_manual_figures', { body: '{}' }), paket('manual_figures'), o.fetch(TEKS), paket('documents')];
    for (let i = 0; i < 5; i++) { await jeda(0); db2.buka[i].ok(); }
    await Promise.all(q);
    t(db2.mulai[1].endsWith('=documents') && db2.mulai[2] === TEKS && db2.mulai[3].endsWith('=manual_figures'), 'paket teks paling depan, paket gambar sesudah pertanyaan dan sebelum pencarian gambar');
  }

  {
    const it = { show: 'helpful', purpose: 'cara_kerja', component: 'pilot valve', system: '', partNumbers: [], optional: false, fullSheet: false };
    const lambat = { rpc: () => new Promise(r => setTimeout(() => r({ data: [], error: null }), 3400)) };
    const jalan = async antreGambarMs => {
      const { d } = mockDeps([[]], { supabase: lambat, ...(antreGambarMs ? { antreGambarMs } : {}) });
      return runWithDeps(d, () => lookupFigures('ZX200-5G', it, null));
    };
    const awal = Date.now();
    const [tanpa, dengan] = await Promise.all([jalan(), jalan(() => Math.min(Date.now() - awal, 1000))]);
    t(tanpa.reason === 'timeout' && dengan.reason !== 'timeout', 'waktu antre tidak memakan jatah 3 detik pencarian gambar');
  }
  clearInterval(hidup);
  return done();
};
