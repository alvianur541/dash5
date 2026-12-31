const { bacaAtau, bacaDaftar, cocokLike, polaRegex } = require('./pola');

const teksDari = (baris, kolom) => (kolom === 'content' ? baris.content : baris[kolom] ?? '');
const kecilDari = (baris, kolom) => (kolom === 'content' ? baris.kecil : String(baris[kolom] ?? '').toLowerCase());

function saringTeks(kolom, operator, nilai) {
  if (operator === 'ilike') {
    const cocok = cocokLike(nilai, true);
    return cocok && (b => cocok(kecilDari(b, kolom)));
  }
  if (operator === 'like') {
    const cocok = cocokLike(nilai, false);
    return cocok && (b => cocok(teksDari(b, kolom)));
  }
  if (operator === 'imatch') {
    const re = polaRegex(nilai);
    return re && (b => re.test(teksDari(b, kolom)));
  }
  if (operator === 'eq') return b => String(teksDari(b, kolom)) === nilai;
  if (operator === 'neq') return b => String(teksDari(b, kolom)) !== nilai;
  if (operator === 'in') {
    const daftar = bacaDaftar(nilai);
    if (!daftar) return null;
    const isi = new Set(daftar);
    return b => isi.has(String(teksDari(b, kolom)));
  }
  if (operator === 'ov') {
    if (!/^\{[^"\\{}]*\}$/.test(nilai)) return null;
    const isi = new Set(nilai.slice(1, -1).split(',').filter(Boolean));
    return b => Array.isArray(b[kolom]) && b[kolom].some(x => isi.has(x));
  }
  return null;
}

function saringMetadata(nilai) {
  let minta;
  try { minta = JSON.parse(nilai); } catch { return null; }
  if (!minta || typeof minta !== 'object' || Array.isArray(minta)) return null;
  const pasangan = Object.entries(minta);
  if (!pasangan.every(([, v]) => typeof v === 'string')) return null;
  return { minta, cocok: b => pasangan.every(([k, v]) => b.metadata?.[k] === v) };
}

function bacaKueri(params, kolomSah) {
  const saringan = [];
  let model = null, kolom = null, batas = Infinity;
  for (const [kunci, nilai] of params) {
    if (kunci === 'select') {
      kolom = nilai.split(',').map(s => s.trim());
      if (!kolom.every(k => kolomSah.has(k))) return null;
    } else if (kunci === 'limit') {
      if (!/^\d+$/.test(nilai)) return null;
      batas = Number(nilai);
    } else if (kunci === 'order') {
      if (nilai !== 'id.asc') return null;
    } else if (kunci === 'or') {
      const cabang = bacaAtau(nilai)?.map(c => (kolomSah.has(c.kolom) ? saringTeks(c.kolom, c.operator, c.nilai) : null));
      if (!cabang?.length || cabang.some(c => !c)) return null;
      saringan.push(b => cabang.some(c => c(b)));
    } else {
      const titik = nilai.indexOf('.');
      const operator = nilai.slice(0, titik), isi = nilai.slice(titik + 1);
      if (kunci === 'metadata' && operator === 'cs') {
        const m = saringMetadata(isi);
        if (!m) return null;
        model ??= m.minta.Model ?? null;
        saringan.push(m.cocok);
      } else if (kunci === 'metadata->>Kategori' && operator === 'in') {
        const daftar = bacaDaftar(isi);
        if (!daftar) return null;
        saringan.push(b => daftar.includes(b.metadata?.Kategori));
      } else {
        if (!kolomSah.has(kunci)) return null;
        if (kunci === 'model' && operator === 'eq') model = isi;
        const f = saringTeks(kunci, operator, isi);
        if (!f) return null;
        saringan.push(f);
      }
    }
  }
  return kolom && model ? { model, kolom, batas, saringan } : null;
}

function jalankanKueri(baris, { kolom, batas, saringan }) {
  const hasil = [];
  for (const b of baris) {
    if (hasil.length >= batas) break;
    if (saringan.every(f => f(b))) hasil.push(Object.fromEntries(kolom.map(k => [k, b[k] ?? null])));
  }
  return hasil;
}

module.exports = { bacaKueri, jalankanKueri };
