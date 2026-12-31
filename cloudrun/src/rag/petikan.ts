import { STOP_WORDS, batangKata } from './terms';

export interface BarisManual { id: number | string; content: string; metadata?: any }
export interface Petikan { baris: BarisManual; urut: number; judul: string; kolom: string; teks: string }
export interface PetikanNilai extends Petikan { skor: number }

const UKURAN = 900;
const UKURAN_MAKS = 1300;
const SISA_KECIL = 220;
const KEPALA_RE = /^(?:Section|Topic|Model|Kategori|Category|Document(?: Type)?|Catalog|Berlaku|Chapter)\s*:/i;
const JUDUL_RE = /^#{1,5}\s+\S/;

const SUMBER_RE = /^(?:Document|Berlaku)\s*:/i;

const bersih = (s: string) => s.replace(/(<\/th>)\s*<\/tr>/gi, '$1</tr>\n|--|\n').replace(/<t[dh]\b[^>]*>[\s\S]*?<\/t[dh]>/gi, sel => sel.replace(/\s*\n\s*/g, ' ')).replace(/<br\s*\/?>/gi, ' ').replace(/<\/(?:tr|table|thead)>/gi, '\n').replace(/<\/t[dh]>/gi, ' | ').replace(/<[^>]{1,80}>/g, ' ')
  .replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n');

const pola = (sel: string) => sel.trim().toLowerCase().replace(/\d+/g, '#');

const KETERANGAN_KOLOM_RE = /^(?:Format|Parts List)\b/i;
const NILAI_SEL_RE = /^[\d.,±~+-]+$|\bRp\b|\d\s*%|^[±+-]?\d[\d.,]*\s*[a-zA-Z°Ω]|\d{4,}|\bke:|^[A-Z]{1,2}\d+$|\b\d+\/[A-Z]{1,2}\b|^(?=[A-Z0-9-]*\d{3})[A-Z0-9-]{6,}$/;
const GARIS_TABEL_RE = /^[\s|:-]*-{2,}[\s|:-]*$/;
const SEL_JUDUL_MAKS = 40;

function kepalaTabel(baris: string, berikut: string): string {
  if (KETERANGAN_KOLOM_RE.test(baris)) return baris;
  const sel = baris.split('|').map(s => s.trim()).filter(Boolean);
  if (sel.length < 2 || sel.some(s => s.length > SEL_JUDUL_MAKS || NILAI_SEL_RE.test(s))) return '';
  if (!GARIS_TABEL_RE.test(berikut) && berikut.includes('|')) {
    const awal = berikut.split('|').map(s => s.trim()).find(Boolean);
    if (awal && pola(sel[0]) === pola(awal)) return '';
  }
  return baris;
}

export function potongPetikan(baris: BarisManual): Petikan[] {
  const semua = bersih(baris.content.replace(/\r/g, '')).split('\n');
  const kepala = semua.find(b => /^(?:Section|Topic)\s*:/i.test(b))?.replace(/^[^:]*:\s*/, '').trim() ?? '';
  const potongan: Array<{ judul: string; kolom: string; isi: string[]; panjang: number }> = [];
  let judul = '';
  let tabel = '';
  let dalamTabel = false;
  let kini = { judul, kolom: '', isi: [] as string[], panjang: 0 };
  const tutup = () => {
    const lalu = potongan.at(-1);
    if (lalu && kini.panjang && kini.panjang < SISA_KECIL && lalu.panjang + kini.panjang <= UKURAN_MAKS) {
      if (kini.kolom && !lalu.kolom && !lalu.isi.includes(kini.kolom)) lalu.kolom = kini.kolom;
      lalu.isi.push(...kini.isi);
      lalu.panjang += kini.panjang;
    } else if (kini.panjang) potongan.push(kini);
    kini = { judul, kolom: '', isi: [], panjang: 0 };
  };
  semua.forEach((mentah, i) => {
    const b = mentah.trim();
    if (!b) { dalamTabel = false; return; }
    if (i < 8 && KEPALA_RE.test(b)) return;
    if (JUDUL_RE.test(b) || KEPALA_RE.test(b)) tabel = '';
    if (JUDUL_RE.test(b)) {
      judul = b.replace(/^#+\s*/, '');
      if (potongan.length || kini.panjang >= SISA_KECIL) tutup();
      else if (!kini.panjang) kini.judul = judul;
    }
    const pipa = b.includes('|') && !JUDUL_RE.test(b);
    const berikut = semua[i + 1] ?? '';
    const bergaris = GARIS_TABEL_RE.test(berikut);
    if (pipa && !GARIS_TABEL_RE.test(b) && (bergaris || !dalamTabel)) {
      const kolom = kepalaTabel(b, berikut);
      if (bergaris || !tabel || (kolom && berikut.trim())) tabel = kolom;
    }
    dalamTabel = pipa;
    for (let sisa = b; sisa;) {
      const ambil = sisa.length <= UKURAN_MAKS ? sisa : sisa.slice(0, sisa.lastIndexOf(' ', UKURAN) > 200 ? sisa.lastIndexOf(' ', UKURAN) : UKURAN);
      if (kini.panjang && kini.panjang + ambil.length > UKURAN) tutup();
      if (pipa && tabel && b !== tabel && !kini.kolom && !kini.isi.includes(tabel)) kini.kolom = tabel;
      kini.isi.push(ambil);
      kini.panjang += ambil.length + 1;
      sisa = sisa.slice(ambil.length).trim();
    }
  });
  tutup();
  return potongan.map((p, urut) => ({ baris, urut, judul: [kepala, p.judul].filter(Boolean).join(' - ').slice(0, 220), kolom: p.kolom, teks: p.isi.join('\n') }));
}

const KATA_RE = /[a-z0-9]+(?:[.-][a-z0-9]+)*/g;

export function kataIndeks(teks: string): string[] {
  const hasil: string[] = [];
  for (const kata of teks.toLowerCase().match(KATA_RE) ?? []) {
    if (kata.length < 2 || STOP_WORDS.has(kata)) continue;
    hasil.push(batangKata(kata));
    if (/[-.]/.test(kata) && !/^\d+\.\d+$/.test(kata)) for (const p of kata.split(/[-.]/)) if (p.length > 2) hasil.push(batangKata(p));
  }
  return hasil;
}

interface Indeks { petikan: Petikan[]; panjang: number[]; rata: number; letak: Map<string, number[]>; isi: Map<string, BarisManual[]> }

const tersimpan = new WeakMap<object, Indeks>();
const JATAH_TF = 64;
const SEKALI_SUSUN = 60;

function* menyusun(baris: readonly BarisManual[]): Generator<undefined, Indeks> {
  const petikan: Petikan[] = [];
  const panjang: number[] = [];
  const letak = new Map<string, number[]>();
  for (const [ke, b] of baris.entries()) {
    if (ke % SEKALI_SUSUN === SEKALI_SUSUN - 1) yield;
    for (const p of potongPetikan(b)) {
      const n = petikan.push(p) - 1;
      const kata = kataIndeks(p.teks);
      const hitung = new Map<string, number>();
      for (const k of [...kata, ...new Set(kataIndeks(p.judul))]) hitung.set(k, (hitung.get(k) ?? 0) + 1);
      for (const [k, jumlah] of hitung) {
        const nilai = n * JATAH_TF + Math.min(jumlah, JATAH_TF - 1);
        const l = letak.get(k);
        if (l) l.push(nilai); else letak.set(k, [nilai]);
      }
      panjang.push(kata.length + 1);
    }
  }
  const isi = new Map<string, BarisManual[]>();
  for (const b of baris) isi.set(b.content, [...(isi.get(b.content) ?? []), b]);
  return { petikan, panjang, rata: panjang.reduce((x, y) => x + y, 0) / (panjang.length || 1), letak, isi };
}

function susun(baris: readonly BarisManual[]): Indeks {
  const ada = tersimpan.get(baris);
  if (ada) return ada;
  const kerja = menyusun(baris);
  let langkah = kerja.next();
  while (!langkah.done) langkah = kerja.next();
  tersimpan.set(baris, langkah.value);
  return langkah.value;
}

export async function siapkanPetikan(baris: readonly BarisManual[] | null | undefined): Promise<void> {
  if (!baris || tersimpan.has(baris)) return;
  const kerja = menyusun(baris);
  let langkah = kerja.next();
  while (!langkah.done) {
    await new Promise(selesai => setImmediate(selesai));
    langkah = kerja.next();
  }
  tersimpan.set(baris, langkah.value);
}

export function cariPetikan(baris: readonly BarisManual[], kueri: string, batas: number, boleh: (b: BarisManual) => boolean = () => true): PetikanNilai[] {
  const { petikan, panjang, rata, letak } = susun(baris);
  const nilai = new Map<number, number>();
  for (const kata of new Set(kataIndeks(kueri))) {
    const l = letak.get(kata);
    if (!l) continue;
    const idf = Math.log(1 + (petikan.length - l.length + 0.5) / (l.length + 0.5));
    for (const x of l) {
      const n = Math.floor(x / JATAH_TF);
      const tf = x % JATAH_TF;
      nilai.set(n, (nilai.get(n) ?? 0) + idf * (tf * 2.2) / (tf + 1.2 * (0.4 + 0.6 * panjang[n] / rata)));
    }
  }
  return [...nilai].filter(([n]) => boleh(petikan[n].baris)).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, batas).map(([n, skor]) => ({ ...petikan[n], skor }));
}

const RANGKUL = 30;
const DARI_KATA = 30;
const MAKS_PER_BARIS = 2;

function palingCocok(baris: BarisManual, kunci: Set<string>): Petikan[] {
  const kena = (p: Petikan) => { const ada = new Set(kataIndeks(`${p.judul} ${p.teks}`)); let n = 0; for (const k of kunci) if (ada.has(k)) n++; return n; };
  return potongPetikan(baris).map(p => ({ p, n: kena(p) })).sort((a, b) => b.n - a.n).slice(0, 1).map(x => x.p);
}

export function tambahanPetikan(baris: readonly BarisManual[], kueri: string, pertanyaan: string, mirip: string[], boleh: (b: BarisManual) => boolean): Petikan[] {
  const kunci = new Set(kataIndeks(kueri));
  const daftar: Petikan[][] = [kueri, pertanyaan].filter(Boolean).map(q => cariPetikan(baris, q, DARI_KATA, boleh));
  const { isi } = susun(baris);
  daftar.push(mirip.slice(0, 12).flatMap(c => { const b = isi.get(c)?.find(boleh); return b ? palingCocok(b, kunci) : []; }));
  const nilai = new Map<string, { p: Petikan; skor: number }>();
  for (const l of daftar) l.forEach((p, i) => {
    const tanda = `${p.baris.id}:${p.urut}`;
    const ada = nilai.get(tanda) ?? { p, skor: 0 };
    ada.skor += 1 / (RANGKUL + i);
    nilai.set(tanda, ada);
  });
  const jumlah = new Map<BarisManual, number>();
  return [...nilai.values()].sort((a, b) => b.skor - a.skor).map(x => x.p).filter(p => {
    const n = (jumlah.get(p.baris) ?? 0) + 1;
    jumlah.set(p.baris, n);
    return n <= MAKS_PER_BARIS;
  });
}

export function intiBaris(semua: readonly BarisManual[], baris: BarisManual, kueri: string[], batas: number): Petikan[] {
  const nilai = new Map<number, number>();
  for (const q of kueri.filter(Boolean)) cariPetikan(semua, q, UKURAN_MAKS, b => b === baris).forEach((p, i) => nilai.set(p.urut, (nilai.get(p.urut) ?? 0) + p.skor + 1 / (1 + i)));
  let sisa = batas;
  return potongPetikan(baris).map(p => ({ p, n: nilai.get(p.urut) ?? 0 })).sort((a, b) => b.n - a.n || a.p.urut - b.p.urut)
    .filter(({ p }, i) => { const muat = i === 0 || p.teks.length <= sisa; if (muat) sisa -= p.teks.length; return muat; }).map(x => x.p);
}

export function susunPetikan(petikan: Petikan[]): Array<{ id: number | string; content: string; metadata?: any }> {
  const kelompok = new Map<BarisManual, Petikan[]>();
  for (const p of petikan) kelompok.set(p.baris, [...(kelompok.get(p.baris) ?? []), p]);
  return [...kelompok].map(([baris, bagian]) => {
    const sumber = baris.content.split('\n').slice(0, 10).map(b => b.trim()).filter(b => SUMBER_RE.test(b)).map(b => b.slice(0, 260));
    const urut = bagian.sort((a, b) => a.urut - b.urut);
    const kepala = [`Section: ${urut[0].judul}`, `Model: ${baris.metadata?.Model ?? ''}`, `Kategori: ${baris.metadata?.Kategori ?? ''}`, ...sumber].filter(Boolean).join('\n');
    const terlihat = new Set<string>();
    const isi = urut.map((p, i) => {
      if (urut[i - 1]?.urut !== p.urut - 1) terlihat.clear();
      const tambah = p.kolom && !terlihat.has(p.kolom);
      if (tambah) terlihat.add(p.kolom);
      for (const b of p.teks.split('\n')) if (b.includes('|')) terlihat.add(b);
      return tambah ? `${p.kolom}\n${p.teks}` : p.teks;
    });
    return { id: baris.id, metadata: baris.metadata, content: `${kepala}\n\n${isi.join('\n')}` };
  });
}
