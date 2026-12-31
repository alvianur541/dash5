const { bacaKueri, jalankanKueri } = require('./kueri');
const { peringkatKata } = require('./teks');
const { cariGambar, siapkanGambar } = require('./gambar');
const { alamatUtama } = require('../alamat-data');
const { SUPABASE_ANON_KEY } = require('../config');

const KOLOM_DOKUMEN = ['id', 'content', 'metadata'];
const KOLOM_GAMBAR = ['id', 'kind', 'title', 'fig_code', 'doc_name', 'kategori', 'page_num', 'storage_path', 'part_numbers', 'keywords', 'caption', 'width', 'height', 'focus', 'legend', 'model'];
const SUMBER = {
  documents: {
    kolom: new Set(KOLOM_DOKUMEN), ukuran: 300,
    alamat: model => `documents?select=${KOLOM_DOKUMEN}&metadata=cs.${encodeURIComponent(JSON.stringify({ Model: model }))}`,
    olah: baris => ({ baris: baris.map(b => ({ ...b, kecil: b.content.toLowerCase() })) }),
  },
  manual_figures: {
    kolom: new Set([...KOLOM_GAMBAR, 'enabled']), ukuran: 500,
    alamat: model => `manual_figures?select=${KOLOM_GAMBAR},enabled,created_at,fts,search_text&enabled=eq.true&model=eq.${encodeURIComponent(model)}`,
    olah: baris => siapkanGambar(baris.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))),
  },
};
const PERIKSA_VERSI_MS = 5 * 60_000;
const UMUR_TANPA_VERSI_MS = 6 * 3600_000;
const VERSI_SAH_MS = 3600_000;
const TUNGGU_PAKET_BARU_MS = 30 * 60_000;
const TUNGGU_PAKET_MS = 12_000;
const JEDA_GAGAL_MS = 60_000;
const MAKS_MUATAN = 20;
const JALUR_RE = /\/rest\/v1\/(rpc\/[a-z_]+|documents|manual_figures)(?:\?|$)/;

const balas = isi => new Response(JSON.stringify(isi), { status: 200, headers: { 'Content-Type': 'application/json' } });

function buatKorpus({ alamat, kunciAnon, sekarang = Date.now } = {}) {
  const muatan = new Map();
  const gagal = new Map();
  const catat = { kena: 0, luput: 0, dimuat: 0, paket: 0 };
  let giliran = Promise.resolve();
  let versi = { nilai: null, dicek: 0, sah: 0, jalan: null };

  const minta = async (ambil, token, jalur, opsi = {}) => {
    const res = await ambil(`${alamat}/rest/v1/${jalur}`, { ...opsi, headers: { apikey: kunciAnon, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } });
    if (!res.ok) throw Object.assign(new Error(`korpus ${jalur.split('?')[0]} ${res.status}`), { status: res.status });
    return res.json();
  };

  const bacaVersi = async (ambil, token) => {
    try { return String(await minta(ambil, token, 'rpc/versi_manual', { method: 'POST', body: '{}' })); } catch { return null; }
  };

  const bacaPaket = async (sumber, model, ambil, token) => {
    const sekali = n => minta(ambil, token, 'rpc/ambil_korpus', { method: 'POST', body: JSON.stringify({ p_sumber: sumber, p_model: model, p_bagian: n }) })
      .catch(err => { if (err.status === 404) return null; throw err; });
    const bagian = n => sekali(n).catch(() => sekali(n));
    const paket = await bagian(0);
    if (!paket?.versi || !paket.baris?.length) return null;
    for (let n = 1; n < paket.jumlah; n++) {
      const lanjut = await bagian(n);
      if (lanjut?.versi !== paket.versi) return null;
      paket.baris.push(...lanjut.baris);
    }
    return paket;
  };

  const muatSemua = async (sumber, model, ambil, token) => {
    const { alamat: jalur, ukuran } = SUMBER[sumber];
    const baris = [];
    for (;;) {
      const lanjut = baris.length ? `&id=gt.${encodeURIComponent(baris[baris.length - 1].id)}` : '';
      const halaman = await minta(ambil, token, `${jalur(model)}&order=id.asc&limit=${ukuran}${lanjut}`);
      baris.push(...halaman);
      if (halaman.length < ukuran) return baris;
    }
  };

  const muat = (sumber, model, { ambil, token }) => {
    const kunci = `${sumber}:${model}`;
    const ada = muatan.get(kunci);
    if (ada?.jalan) return ada.jalan;
    if (sekarang() < (gagal.get(kunci) ?? 0) || (!ada && muatan.size >= MAKS_MUATAN)) return Promise.resolve(false);
    const tempat = ada ?? { isi: null, versi: null, sejak: 0, usangSejak: 0, jalan: null, paket: null };
    muatan.set(kunci, tempat);
    const pasang = (baris, versiBaru) => {
      if (!baris.length) throw new Error(`korpus ${kunci} kosong`);
      Object.assign(tempat, { isi: SUMBER[sumber].olah(baris), versi: versiBaru, sejak: sekarang(), usangSejak: 0 });
      versi = { nilai: versiBaru, dicek: sekarang(), sah: versiBaru === null ? 0 : sekarang(), jalan: null };
      catat.dimuat++;
      return true;
    };
    const perHalaman = async () => {
      const versiAwal = await bacaVersi(ambil, token);
      return pasang(await muatSemua(sumber, model, ambil, token), versiAwal);
    };
    tempat.paket = bacaPaket(sumber, model, ambil, token).then(paket => {
      if (!paket) return false;
      catat.paket++;
      return pasang(paket.baris, paket.versi);
    });
    tempat.jalan = tempat.paket.then(dapat => {
      if (dapat) return true;
      if (tempat.isi && sekarang() - (tempat.usangSejak ||= sekarang()) < TUNGGU_PAKET_BARU_MS) {
        gagal.set(kunci, sekarang() + JEDA_GAGAL_MS);
        return true;
      }
      giliran = giliran.then(perHalaman, perHalaman);
      return giliran;
    }).catch(err => {
      gagal.set(kunci, sekarang() + JEDA_GAGAL_MS);
      if (!tempat.isi) muatan.delete(kunci);
      console.warn('[korpus] %s', err.message);
      return false;
    }).finally(() => { tempat.jalan = null; tempat.paket = null; });
    return tempat.jalan;
  };

  const periksaVersi = sesi => {
    if (versi.jalan || sekarang() - versi.dicek < PERIKSA_VERSI_MS) return;
    versi.jalan = bacaVersi(sesi.ambil, sesi.token).then(nilai => { versi = { nilai: nilai ?? versi.nilai, dicek: sekarang(), sah: nilai === null ? versi.sah : sekarang(), jalan: null }; });
  };

  const usang = tempat => (versi.nilai !== null && tempat.versi !== null && sekarang() - versi.sah < VERSI_SAH_MS
    ? tempat.versi !== versi.nilai : sekarang() - tempat.sejak > UMUR_TANPA_VERSI_MS);

  const buka = (sumber, model, sesi) => {
    const tempat = muatan.get(`${sumber}:${model}`);
    if (!tempat?.isi) { void muat(sumber, model, sesi); return null; }
    periksaVersi(sesi);
    if (usang(tempat)) void muat(sumber, model, sesi);
    return tempat.isi;
  };

  const kenaliRpc = (nama, p) => {
    if (!Array.isArray(p.p_terms)) return null;
    if (nama === 'match_documents_keyword_ranked') {
      const model = p.p_filter?.Model;
      if (typeof model !== 'string' || !Object.values(p.p_filter).every(v => typeof v === 'string')) return null;
      return { sumber: 'documents', model, hitung: isi => peringkatKata(isi.baris, p) };
    }
    if (nama === 'match_manual_figures' && !p.p_query_embedding && typeof p.p_model === 'string') {
      return { sumber: 'manual_figures', model: p.p_model, hitung: isi => cariGambar(isi, p) };
    }
    return null;
  };

  const kenali = (url, opsi) => {
    const teksUrl = String(url);
    const jalur = JALUR_RE.exec(teksUrl)?.[1];
    if (!jalur) return null;
    const metode = (opsi.method || 'GET').toUpperCase();
    const kepala = new Headers(opsi.headers || {});
    if (/pgrst\.object|csv/.test(kepala.get('accept') || '') || kepala.get('prefer') || kepala.get('range')) return null;
    if (jalur.startsWith('rpc/')) return metode === 'POST' && typeof opsi.body === 'string' ? kenaliRpc(jalur.slice(4), JSON.parse(opsi.body)) : null;
    const kueri = metode === 'GET' && bacaKueri(new URL(teksUrl).searchParams, SUMBER[jalur].kolom);
    return kueri ? { sumber: jalur, model: kueri.model, hitung: isi => jalankanKueri(isi.baris, kueri) } : null;
  };

  const kerjakan = (url, opsi, sesi, olah) => {
    try {
      const p = kenali(url, opsi);
      const hasil = p && olah(p, buka(p.sumber, p.model, sesi));
      if (hasil) catat.kena++; else catat.luput++;
      return hasil || null;
    } catch (err) {
      console.warn('[korpus] %s', err.message);
      return null;
    }
  };

  const hitung = (p, isi) => { const hasil = isi && p.hitung(isi); return hasil && balas(hasil); };

  const jawab = (url, opsi = {}, sesi) => kerjakan(url, opsi, sesi, hitung);

  const jawabTunggu = async (url, opsi = {}, sesi, selama = janji => janji) => {
    let paket = null;
    const hasil = kerjakan(url, opsi, sesi, (p, isi) => {
      if (!isi) paket = muatan.get(`${p.sumber}:${p.model}`)?.paket;
      return hitung(p, isi);
    });
    if (hasil || !paket) return hasil;
    let pewaktu;
    const dapat = await selama(Promise.race([paket.catch(() => false), new Promise(r => { pewaktu = setTimeout(r, TUNGGU_PAKET_MS, false); })]));
    clearTimeout(pewaktu);
    return dapat ? jawab(url, opsi, sesi) : null;
  };

  const siapkan = (model, sesi, gambar = true) => Promise.all((gambar ? ['documents', 'manual_figures'] : ['documents'])
    .map(sumber => (muatan.get(`${sumber}:${model}`)?.isi ? true : muat(sumber, model, sesi))));

  const manual = model => muatan.get(`documents:${model}`)?.isi?.baris ?? null;

  return { jawab, jawabTunggu, siapkan, manual, keadaan: () => ({ muatan: [...muatan].filter(([, t]) => t.isi).length, ...catat }) };
}

const korpusDb = buatKorpus({ alamat: alamatUtama(), kunciAnon: SUPABASE_ANON_KEY || 'dash5' });

module.exports = { buatKorpus, korpusDb };
