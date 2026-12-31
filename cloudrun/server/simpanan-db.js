const { createHash } = require('node:crypto');

const TTL_MS = 10 * 60_000;
const MAKS_ENTRI = 300;
const MAKS_HURUF = 16_000_000;
const MAKS_HURUF_SATU = 1_000_000;
const MAKS_IKUT = 2;
const BISA_DISIMPAN_RE = /\/rest\/v1\/(?:rpc\/match_(?:documents(?:_hybrid|_keyword_ranked)?|manual_figures)|documents|manual_figures)(?:\?|$)/;

function kunciSimpanan(url, opsi = {}) {
  const alamat = String(url);
  const metode = (opsi.method || 'GET').toUpperCase();
  if (!BISA_DISIMPAN_RE.test(alamat)) return null;
  if (/\/rpc\//.test(alamat) ? metode !== 'POST' : metode !== 'GET') return null;
  if (opsi.body != null && typeof opsi.body !== 'string') return null;
  const kepala = new Headers(opsi.headers || {});
  return createHash('sha256').update([metode, alamat, kepala.get('accept') || '', kepala.get('prefer') || '', kepala.get('range') || '', opsi.body || ''].join('\n')).digest('base64');
}

function hinggaBatal(janji, signal) {
  if (!signal) return janji;
  return new Promise((resolve, reject) => {
    const batal = () => reject(new Error('Permintaan dibatalkan'));
    if (signal.aborted) return batal();
    signal.addEventListener('abort', batal, { once: true });
    janji.then(resolve, reject).finally(() => signal.removeEventListener('abort', batal));
  });
}

function buatSimpanan({ ttlMs = TTL_MS, maksEntri = MAKS_ENTRI, maksHuruf = MAKS_HURUF } = {}) {
  const isi = new Map();
  const jalan = new Map();
  const catat = { kena: 0, bareng: 0, luput: 0 };
  let huruf = 0;

  const buang = kunci => {
    const e = isi.get(kunci);
    if (!e) return;
    huruf -= e.teks.length;
    isi.delete(kunci);
  };
  const ambil = kunci => {
    const e = isi.get(kunci);
    if (!e) return null;
    if (e.sampai <= Date.now()) { buang(kunci); return null; }
    isi.delete(kunci);
    isi.set(kunci, e);
    return e;
  };
  const taruh = (kunci, e) => {
    if (e.teks.length > MAKS_HURUF_SATU) return;
    buang(kunci);
    isi.set(kunci, { ...e, sampai: Date.now() + ttlMs });
    huruf += e.teks.length;
    while (isi.size > maksEntri || huruf > maksHuruf) buang(isi.keys().next().value);
  };
  const keRespons = e => new Response(e.teks, { status: e.status, headers: e.kepala });

  const lewat = async (kunci, panggil, { signal, tunggu = janji => janji } = {}) => {
    for (let coba = 0; coba < MAKS_IKUT; coba++) {
      const ada = ambil(kunci);
      if (ada) { catat.kena++; return keRespons(ada); }
      const bareng = jalan.get(kunci);
      if (!bareng) break;
      const hasil = await tunggu(hinggaBatal(bareng, signal));
      if (hasil) { catat.bareng++; return keRespons(hasil); }
    }
    catat.luput++;
    let selesai;
    const janji = new Promise(r => { selesai = r; });
    if (!jalan.has(kunci)) jalan.set(kunci, janji);
    let hasil = null;
    try {
      const res = await panggil();
      if (res.status !== 200) return res;
      const kepala = {};
      for (const k of ['content-type', 'content-range']) { const v = res.headers.get(k); if (v) kepala[k] = v; }
      hasil = { teks: await res.text(), status: res.status, kepala };
      taruh(kunci, hasil);
      return keRespons(hasil);
    } finally {
      if (jalan.get(kunci) === janji) jalan.delete(kunci);
      selesai(hasil);
    }
  };

  return { lewat, kosongkan: () => { isi.clear(); huruf = 0; }, keadaan: () => ({ entri: isi.size, huruf, ...catat }) };
}

const simpananDb = buatSimpanan();

module.exports = { simpananDb, buatSimpanan, kunciSimpanan };
