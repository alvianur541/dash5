const { kunciSimpanan } = require('./simpanan-db');

const angka = (nilai, bawaan, min) => { const n = Number(nilai); return Number.isFinite(n) && n >= min ? n : bawaan; };

const DB_MAKS_SERENTAK = Math.floor(angka(process.env.DB_MAKS_SERENTAK, 2, 1));
const DB_JALAN_MAKS_MS = angka(process.env.DB_JALAN_MAKS_MS, 12_000, 1000);
const DB_ANTRE_MAKS_MS = angka(process.env.DB_ANTRE_MAKS_MS, 60_000, 1000);
const TUNDA_GAMBAR_MS = 5_000;
const TUNDA_KATALOG_MS = 2_500;
const KABARI_ANTRE_MS = 1_500;

function jenisPanggilan(url, badan = '') {
  const alamat = String(url);
  const paket = /\/rpc\/ambil_korpus(?:[?#]|$)/.test(alamat);
  const gambar = paket ? /"manual_figures"/.test(badan) : /\/(?:rpc\/(?:match_manual_figures|figure_catalog)|manual_figures)(?:[?#]|$)/.test(alamat);
  return {
    gambar,
    paket,
    bersama: /\/rpc\/figure_catalog(?:[?#]|$)|[?&]content=imatch/.test(alamat),
    pemanasan: /[?&]content=like\.[^&]*zzhangatzz/.test(alamat),
  };
}

const duluan = (a, b) => a.urut - b.urut || a.pemilik.nomor - b.pemilik.nomor || a.nomor - b.nomor;

function buatAntrean({ maks = DB_MAKS_SERENTAK, antreMaksMs = DB_ANTRE_MAKS_MS } = {}) {
  const tunggu = [];
  const berjalan = new Map();
  let jalan = 0, jalanGambar = 0, nomor = 0;
  const maksGambar = Math.max(1, maks - 1);
  const catat = { dilayani: 0, ditolak: 0, antre_terlama_ms: 0, antre_terpanjang: 0 };

  const maju = () => {
    while (jalan < maks) {
      let i = -1;
      tunggu.forEach((t, k) => {
        if (t.gambar && jalanGambar >= maksGambar) return;
        if (i < 0 || duluan(t, tunggu[i]) < 0) i = k;
      });
      if (i < 0) return;
      tunggu.splice(i, 1)[0].mulai();
    }
  };

  const masuk = (pemilik, urut, { signal, gambar = false } = {}) => new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Permintaan dibatalkan'));
    const sejak = Date.now();
    const lepasSinyal = () => { clearTimeout(pewaktu); signal?.removeEventListener('abort', batal); };
    const keluar = pesan => {
      const i = tunggu.indexOf(tugas);
      if (i < 0) return;
      tunggu.splice(i, 1);
      lepasSinyal();
      reject(new Error(pesan));
    };
    const batal = () => keluar('Permintaan dibatalkan');
    const tugas = { pemilik, urut, gambar, nomor: nomor++, mulai: () => {
      lepasSinyal();
      jalan++;
      if (gambar) jalanGambar++;
      berjalan.set(pemilik, (berjalan.get(pemilik) || 0) + 1);
      catat.dilayani++;
      catat.antre_terlama_ms = Math.max(catat.antre_terlama_ms, Date.now() - sejak);
      let lepas = false;
      resolve(() => {
        if (lepas) return;
        lepas = true;
        jalan--;
        if (gambar) jalanGambar--;
        const sisa = berjalan.get(pemilik) - 1;
        if (sisa > 0) berjalan.set(pemilik, sisa); else berjalan.delete(pemilik);
        maju();
      });
    } };
    const pewaktu = setTimeout(() => { catat.ditolak++; keluar('Antrean database terlalu lama'); }, antreMaksMs);
    signal?.addEventListener('abort', batal, { once: true });
    tunggu.push(tugas);
    maju();
    catat.antre_terpanjang = Math.max(catat.antre_terpanjang, tunggu.length);
  });

  const adaLain = pemilik => tunggu.some(t => t.pemilik !== pemilik) || [...berjalan.keys()].some(p => p !== pemilik);

  const ramai = pemilik => tunggu.length >= maks * 2 && adaLain(pemilik);

  return { masuk, adaLain, ramai, keadaan: () => ({ maks, jalan, antre: tunggu.length, ...catat }) };
}

let nomorPemilik = 0;

function buatFetchAntre(antrean, { signal, mulai = Date.now(), tunda = 0, onAntre, ambil = fetch, jalanMaksMs = DB_JALAN_MAKS_MS, kabariMs = KABARI_ANTRE_MS, simpanan = null, korpus = null } = {}) {
  const pemilik = { nomor: nomorPemilik++ };
  const ukur = () => {
    let jumlah = 0, sejak = 0, total = 0;
    return {
      masuk: () => { if (!jumlah++) sejak = Date.now(); },
      keluar: () => { if (!--jumlah) total += Date.now() - sejak; },
      ms: () => total + (jumlah ? Date.now() - sejak : 0),
      kosong: () => !jumlah,
    };
  };
  const teks = ukur(), gambar = ukur(), bareng = ukur(), muat = ukur();
  const selama = pengukur => async janji => {
    pengukur.masuk();
    try { return await janji; } finally { pengukur.keluar(); }
  };
  let pewaktu = null, dikabari = false;

  const periksa = () => {
    pewaktu = null;
    if (teks.kosong() || dikabari || signal?.aborted) return;
    if (!antrean.adaLain(pemilik)) { pewaktu = setTimeout(periksa, kabariMs); return; }
    dikabari = true;
    onAntre?.(true);
  };
  const selesaiTeks = () => {
    teks.keluar();
    if (!teks.kosong()) return;
    clearTimeout(pewaktu);
    pewaktu = null;
    if (dikabari) { dikabari = false; if (!signal?.aborted) onAntre?.(false); }
  };

  const urutan = ({ paket, gambar: g, bersama }) => {
    if (paket) return g ? mulai + TUNDA_KATALOG_MS : 0;
    return mulai + tunda + (!g ? 0 : bersama ? TUNDA_KATALOG_MS : TUNDA_GAMBAR_MS);
  };

  const fetchAntre = async (url, opsi = {}) => {
    const jenis = jenisPanggilan(url, opsi.body);
    const dariKorpus = await korpus?.(url, opsi, selama(jenis.gambar ? gambar : muat));
    if (dariKorpus) return dariKorpus;
    if (jenis.pemanasan && antrean.adaLain(pemilik)) return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    const kunci = simpanan && !jenis.pemanasan && !jenis.bersama ? kunciSimpanan(url, opsi) : null;
    return kunci ? simpanan.lewat(kunci, () => jalankan(url, opsi, jenis), { signal, tunggu: jenis.gambar ? undefined : selama(bareng) }) : jalankan(url, opsi, jenis);
  };

  const jalankan = async (url, opsi, jenis) => {
    const catatan = jenis.gambar ? gambar : jenis.pemanasan ? null : teks;
    catatan?.masuk();
    if (catatan === teks && !pewaktu && !dikabari) pewaktu = setTimeout(periksa, kabariMs);
    let lepas;
    try {
      lepas = await antrean.masuk(pemilik, urutan(jenis),
        { signal: jenis.bersama ? undefined : signal, gambar: jenis.gambar });
    } finally {
      if (catatan === teks) selesaiTeks(); else catatan?.keluar();
    }
    const batas = AbortSignal.timeout(jalanMaksMs);
    try {
      return await ambil(url, { ...opsi, signal: opsi.signal ? AbortSignal.any([opsi.signal, batas]) : batas });
    } finally {
      lepas();
    }
  };

  return { fetch: fetchAntre, antreMs: () => teks.ms(), antreGambarMs: () => gambar.ms(), tungguMs: () => ({ antre: teks.ms(), bareng: bareng.ms(), muat: muat.ms() }), ramai: () => antrean.ramai(pemilik) };
}

const antreanDb = buatAntrean();

module.exports = { antreanDb, buatAntrean, buatFetchAntre, jenisPanggilan };
