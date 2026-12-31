const KATA_RE = /[\p{L}\p{N}]+/gu;

function trigram(teks) {
  const hasil = [];
  for (const [kata] of teks.toLowerCase().matchAll(KATA_RE)) {
    const huruf = [' ', ' ', ...kata, ' '];
    for (let i = 0; i + 2 < huruf.length; i++) hasil.push(huruf[i] + huruf[i + 1] + huruf[i + 2]);
  }
  return hasil;
}

const mirip = (sama, a, b) => Math.fround(sama / (a + b - sama));

function kemiripanKata(cari, isi) {
  const dicari = new Set(cari);
  const ada = isi.map(t => dicari.has(t));
  let unikCari = 0;
  const diIsi = new Set(isi);
  for (const t of dicari) if (diIsi.has(t)) unikCari++;
  if (!unikCari) return 0;
  const total = dicari.size;
  const terakhir = new Map();
  let bawah = -1, unik = 0, sama = 0, terbaik = 0;
  for (let i = 0; i < isi.length; i++) {
    const t = isi[i];
    if (bawah >= 0 || ada[i]) {
      if (!terakhir.has(t)) { unik++; if (ada[i]) sama++; }
      terakhir.set(t, i);
    }
    if (!ada[i]) continue;
    if (bawah === -1) { bawah = i; unik = 1; }
    const bawahLama = bawah;
    let nilai = mirip(sama, total, unik), samaCoba = sama, unikCoba = unik;
    for (let b = bawahLama; b <= i; b++) {
      const coba = mirip(samaCoba, total, unikCoba);
      if (coba > nilai) { nilai = coba; unik = unikCoba; bawah = b; sama = samaCoba; }
      if (terakhir.get(isi[b]) === b) { unikCoba--; if (ada[b]) samaCoba--; }
    }
    if (nilai > terbaik) terbaik = nilai;
    for (let b = bawahLama; b < bawah; b++) if (terakhir.get(isi[b]) === b) terakhir.delete(isi[b]);
  }
  return terbaik;
}

module.exports = { kemiripanKata, trigram };
