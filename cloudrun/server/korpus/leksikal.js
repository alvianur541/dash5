const BOBOT_BALIK = { D: 1 / Math.fround(0.1), C: 1 / Math.fround(0.2), B: 1 / Math.fround(0.4), A: 1 };
const HURUF_BOBOT = ['D', 'C', 'B', 'A'];
const ENTRI_RE = /'((?:[^']|'')*)'(?::([0-9A-D,]+))?/g;

function bacaVektor(teks) {
  const entri = [];
  let panjang = 0;
  for (const m of teks.matchAll(ENTRI_RE)) {
    const posisi = m[2] ? m[2].split(',') : [];
    panjang += posisi.length || 1;
    entri.push([m[1].replace(/''/g, "'").replace(/\\\\/g, '\\'), posisi.map(p => {
      const huruf = p[p.length - 1];
      const bobot = HURUF_BOBOT.indexOf(huruf);
      return bobot > 0 ? Number(p.slice(0, -1)) * 4 + bobot : Number(p) * 4;
    })]);
  }
  return { entri, panjang };
}

function buatIndeks(vektor) {
  const sementara = new Map();
  const panjang = new Int32Array(vektor.length);
  vektor.forEach((teks, n) => {
    const v = bacaVektor(teks);
    panjang[n] = v.panjang;
    for (const [kata, posisi] of v.entri) {
      let daftar = sementara.get(kata);
      if (!daftar) sementara.set(kata, daftar = []);
      for (const p of posisi) daftar.push(n, p);
    }
  });
  const indeks = new Map();
  for (const [kata, daftar] of sementara) indeks.set(kata, Int32Array.from(daftar));
  return { indeks, panjang };
}

function bacaIstilah(istilah) {
  return istilah.map(t => t.replace(/[^0-9a-z]+/g, ' ').trim().split(' ').filter(Boolean)).filter(t => t.length);
}

function terpenuhi(cabang, kata, posisi, terlihat) {
  return cabang.some(frasa => frasa.some((w, k) => w === kata
    && frasa.every((x, i) => i === k || terlihat.get(x)?.has(posisi - k + i))));
}

function telusuri(entri, dari, arah, batas, cabang) {
  const terlihat = new Map();
  for (let i = dari; arah > 0 ? i < batas : i >= batas; i += arah) {
    const { kata, posisi } = entri[i];
    let lihat = terlihat.get(kata);
    if (!lihat) terlihat.set(kata, lihat = new Set());
    lihat.add(posisi);
    if (terpenuhi(cabang, kata, posisi, terlihat)) return i;
  }
  return -1;
}

function kepadatan(entri, cabang, panjang) {
  let mulai = 0, ujung = 0, nilai = 0;
  while (mulai < entri.length) {
    const akhir = telusuri(entri, mulai, 1, entri.length, cabang);
    if (akhir < 0 || entri[akhir].posisi <= ujung) break;
    ujung = entri[akhir].posisi;
    const awal = telusuri(entri, akhir, -1, mulai, cabang);
    if (awal < 0) { mulai++; continue; }
    let jumlahBalik = 0;
    for (let i = awal; i <= akhir; i++) jumlahBalik += BOBOT_BALIK[HURUF_BOBOT[entri[i].bobot]];
    const rentang = akhir - awal;
    let sela = ujung - entri[awal].posisi - rentang;
    if (sela < 0) sela = Math.trunc(rentang / 2);
    nilai += (rentang + 1) / jumlahBalik / (1 + sela);
    mulai = awal + 1;
  }
  return Math.fround(nilai / Math.log(panjang + 1));
}

function peringkatLeksikal({ indeks, panjang }, istilah) {
  const cabang = bacaIstilah(istilah);
  const perGambar = new Map();
  for (const kata of new Set(cabang.flat())) {
    const daftar = indeks.get(kata);
    if (!daftar) continue;
    for (let i = 0; i < daftar.length; i += 2) {
      let entri = perGambar.get(daftar[i]);
      if (!entri) perGambar.set(daftar[i], entri = []);
      entri.push({ kata, posisi: daftar[i + 1] >> 2, bobot: daftar[i + 1] & 3 });
    }
  }
  const hasil = new Map();
  for (const [n, entri] of perGambar) {
    entri.sort((a, b) => a.posisi - b.posisi || a.bobot - b.bobot);
    const nilai = kepadatan(entri, cabang, panjang[n]);
    if (nilai > 0) hasil.set(n, nilai);
  }
  return hasil;
}

module.exports = { buatIndeks, peringkatLeksikal };
