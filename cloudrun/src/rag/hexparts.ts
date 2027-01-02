import { deps } from '../deps';
import { qualifyDiscount } from '../promo';
import { isPartBulletin } from './terms';

interface WebPart { pn: string; nama: string; harga: string; foto?: string; link?: string }
interface FotoWeb { pn: string; nama: string; foto: string; link?: string }

const FOTO_RE = /^https:\/\/hexindoparts\.com\/storage\/media\/[A-Za-z0-9_-]{8,80}\.(?:jpe?g|png|webp)$/;
const fotoAman = (v: unknown): string | undefined => (typeof v === 'string' && FOTO_RE.test(v) ? v : undefined);
const linkAman = (slug: unknown): string | undefined =>
  typeof slug === 'string' && /^[a-z0-9-]{3,80}$/.test(slug) ? `https://hexindoparts.com/products/${slug}` : undefined;

function catatFoto(request: object & { meta: { partPhotos?: FotoWeb[] } }, parts: WebPart[] | null): void {
  for (const p of parts ?? []) {
    if (!p.foto) continue;
    const daftar = request.meta.partPhotos ??= [];
    if (daftar.length < 24 && !daftar.some(f => f.pn === p.pn)) daftar.push({ pn: p.pn, nama: p.nama, foto: p.foto, ...(p.link ? { link: p.link } : {}) });
  }
}

const kunciPn = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
export function fotoDiJawaban(fotos: FotoWeb[] | undefined, jawaban: string, maks = 4): FotoWeb[] {
  if (!fotos?.length || !jawaban) return [];
  const teks = kunciPn(jawaban);
  return fotos.filter(f => kunciPn(f.pn).length >= 5 && teks.includes(kunciPn(f.pn))).slice(0, maks);
}

const MAKS_VARIAN = 8;
const URL_CARI = 'https://hexindoparts.com/products?query=';
const BATAS_MS = 2_800;
const CADANGAN_MS = 1_200;
const PARALEL = 6;
const JEDA_ULANG_MS = 350;
let caches = new WeakMap<object, Map<string, WebPart[]>>();
const JEDA_GANGGUAN_MS = 5 * 60_000;
const BATAS_GAGAL_BERUNTUN = 3;
let gagalBeruntun = 0;
let gangguanSampai = 0;
export const situsHargaGangguan = (): boolean => Date.now() < gangguanSampai;

export type HasilWeb = Map<string, WebPart[] | null>;

const rupiah = (n: number): string => `Rp ${Math.round(n).toLocaleString('id-ID')}`;

const cocok = (pn: string, nama: string): boolean => {
  const n = nama.toUpperCase().replace(/\s+/g, ' ').trim();
  return n === pn || (n.startsWith(pn) && /^-?[A-Z]{1,5}$/.test(n.slice(pn.length)));
};

const tanpaStripKcm = (pn: string): string => (/^\d+(?:-\d+)+$/.test(pn) ? pn.replace(/-/g, '') : pn);

export async function fetchHexParts(pn: string, signal?: AbortSignal): Promise<WebPart[]> {
  const asli = pn.toUpperCase().trim();
  const tanpa = asli.replace(/-/g, '');
  const ejaan = tanpa === asli ? [asli] : (tanpaStripKcm(asli) !== asli ? [tanpa, asli] : [asli, tanpa]);
  if (/^YNM\d/.test(asli)) ejaan.push(asli.slice(3));
  if (/^YZ\d{8,}/.test(asli)) ejaan.push(asli.slice(2));
  if (/^\d[0-9A-Z]{4}\d{5}$/.test(asli)) ejaan.push(`${asli.slice(0, 5)}-${asli.slice(5)}`);
  for (const kunci of ejaan) {
    const hasil = await cariSatu(asli, kunci, signal);
    if (hasil.length) return hasil;
  }
  return [];
}

interface DataToko { products?: { data?: Array<{ name?: string; slug?: string; short_description?: string; price?: { amount?: string | number }; base_image?: { path?: string } }> } }

async function ambilToko(kunci: string, signal: AbortSignal): Promise<DataToko> {
  const res = await fetch(URL_CARI + encodeURIComponent(kunci), {
    headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest', 'User-Agent': 'Mozilla/5.0 (HexindoTechnicalAssistant)' },
    signal,
  });
  if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) {
    throw new Error(`HTTP ${res.status} ${res.headers.get('content-type') ?? ''}`.trim());
  }
  return await res.json() as DataToko;
}

function ambilTokoBercadangan(kunci: string, signal: AbortSignal): Promise<DataToko> {
  return new Promise((resolve, reject) => {
    let jalan = 0;
    const kirim = () => {
      jalan++;
      ambilToko(kunci, signal).then(d => { clearTimeout(timer); resolve(d); },
        err => { if (--jalan === 0) { clearTimeout(timer); reject(err); } });
    };
    const timer = setTimeout(kirim, CADANGAN_MS);
    kirim();
  });
}

async function cariSatu(asli: string, kunci: string, signal?: AbortSignal): Promise<WebPart[]> {
  signal?.throwIfAborted();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), BATAS_MS);
  const lepas = () => ctrl.abort();
  signal?.addEventListener('abort', lepas);
  try {
    const data = await ambilTokoBercadangan(kunci, ctrl.signal);
    return (data.products?.data ?? [])
      .filter(p => p.name && cocok(kunci, p.name) && Number(p.price?.amount) > 0)
      .slice(0, MAKS_VARIAN)
      .map(p => {
        const foto = fotoAman(p.base_image?.path);
        const link = linkAman(p.slug);
        return {
          pn: kunci === asli ? p.name!.trim() : asli + p.name!.trim().toUpperCase().slice(kunci.length),
          nama: namaAman(p.short_description),
          harga: rupiah(Number(p.price!.amount)),
          ...(foto ? { foto } : {}),
          ...(link ? { link } : {}),
        };
      });
  } finally {
    clearTimeout(timer);
    ctrl.abort();
    signal?.removeEventListener('abort', lepas);
  }
}

const namaAman = (s: unknown) => Array.from(String(s ?? ''), c => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? ' ' : c)).join('')
  .replace(/\(?(?:https?:\/\/|www\.)[^\s)]*\)?/gi, '')
  .replace(/[|`*_~<>[\]#\\]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, 80);

export async function hargaWeb(pns: string[], maks = MAKS_PN_OH): Promise<HasilWeb> {
  const hasil: HasilWeb = new Map();
  const request = deps();
  const cari = request.webPrice;
  let cache = caches.get(request);
  if (!cache) { cache = new Map(); caches.set(request, cache); }
  const daftar = [...new Set(pns.map(p => p.toUpperCase().trim()).filter(p => p.length >= 4 && !isPartBulletin(p)))].slice(0, maks);
  if (!cari || !daftar.length) return hasil;
  const t0 = Date.now();
  if (situsHargaGangguan()) {
    for (const pn of daftar) { const c = cache.get(pn); hasil.set(pn, c ?? null); if (c) catatFoto(request, c); }
    console.info('[hexparts] %d PN dilewati: situs gangguan (%ds lagi)', daftar.length, Math.ceil((gangguanSampai - t0) / 1000));
    return hasil;
  }
  let gagal = 0;
  const satu = async (pn: string): Promise<void> => {
    const c = cache.get(pn);
    if (c) { hasil.set(pn, c); catatFoto(request, c); return; }
    for (let coba = 1; coba <= 2; coba++) {
      if (request.aborted?.()) { hasil.set(pn, null); return; }
      try {
        const v = await cari(pn);
        cache.set(pn, v);
        hasil.set(pn, v);
        catatFoto(request, v);
        return;
      } catch (err) {
        console.warn('[hexparts] %s gagal (coba %d): %s', pn, coba, (err as Error)?.message);
        if (coba === 1 && !request.aborted?.()) await new Promise(r => setTimeout(r, JEDA_ULANG_MS));
      }
    }
    gagal++;
    hasil.set(pn, null);
  };
  const antre = [...daftar];
  await Promise.all(Array.from({ length: Math.min(PARALEL, antre.length) }, async () => {
    for (let pn = antre.shift(); pn; pn = antre.shift()) await satu(pn);
  }));
  const dijawab = [...hasil.values()].filter(v => v !== null).length;
  if (dijawab) gagalBeruntun = 0;
  else if (gagal && !request.aborted?.()) {
    gagalBeruntun += gagal;
    if (gagalBeruntun >= BATAS_GAGAL_BERUNTUN) {
      gangguanSampai = Date.now() + JEDA_GANGGUAN_MS;
      gagalBeruntun = 0;
      console.warn('[hexparts] situs tidak merespons %d PN beruntun — cek harga dilewati %d menit', BATAS_GAGAL_BERUNTUN, JEDA_GANGGUAN_MS / 60_000);
    }
  }
  console.info('[hexparts] %d PN → %d ketemu, %d gagal (%dms)', daftar.length,
    [...hasil.values()].filter(v => v?.length).length, gagal, Date.now() - t0);
  return hasil;
}

export function resetHargaWebCache(): void { caches = new WeakMap(); gagalBeruntun = 0; gangguanSampai = 0; }

export const adaHarga = (hasil: HasilWeb, pn?: string): boolean =>
  pn ? !!hasil.get(pn.toUpperCase())?.length : [...hasil.values()].some(v => v?.length);

export function blokHargaWeb(hasil: HasilWeb): string {
  if (!hasil.size) return '';
  const entri = [...hasil.entries()];
  const kosong = entri.filter(([, v]) => v && !v.length).map(([pn]) => pn);
  const gagal = entri.filter(([, v]) => v === null).map(([pn]) => pn);
  const baris = entri.flatMap(([, v]) => v ?? []).map(p => `  ${p.pn.padEnd(22)} | ${p.nama.padEnd(30)} | ${p.harga}`);
  const head = baris.length ? `\n  Part Number            | Description                    | Harga\n${baris.join('\n')}` : '';
  const tidakAda = kosong.length ? `\n  Dicek, TIDAK ADA di hexindoparts.com: ${kosong.join(', ')}` : '';
  const error = !gagal.length ? ''
    : situsHargaGangguan()
      ? `\n  GAGAL dicek — situs hexindoparts.com sedang gangguan (tidak bisa diakses beberapa menit terakhir; kirim ulang TIDAK membantu, jangan menyuruh teknisi kirim ulang): ${gagal.join(', ')}`
      : `\n  GAGAL dicek (hexindoparts.com sedang tidak merespons): ${gagal.join(', ')}`;
  return `[HARGA HEXINDOPARTS.COM — harga terkini toko online resmi Hexindo]${head}${tidakAda}${error}`;
}

const ASSY_RE = /\b(?:ASM|ASSY|ASS'Y|ASSEMBLY|ASSEMBLE)\b/;
const INTERNAL_RE = /\b(?:kit|seal\w*|sealkit|brush|armature|yoke|bearing|bushing|o-?ring|gasket|internal\w*|dalam|isi\w*|komponen\w*|component\w*|parts?\s+list|rincian|detail|semua|all|repair|overhaul|rekondisi)\b/i;
const BUKAN_KATA = new Set(['harga', 'hargany', 'hargannya', 'harganya', 'price', 'prices', 'berapa', 'brp', 'berpa', 'cek', 'check', 'ada', 'ngga', 'nggak', 'gak', 'tidak', 'part', 'parts', 'number', 'nomor', 'unit', 'model', 'yang', 'untuk', 'buat', 'dan', 'atau', 'klo', 'kalau', 'kalo', 'dong', 'tolong', 'coba', 'minta', 'info', 'hexindoparts', 'com', 'web', 'website', 'the', 'for', 'and', 'what', 'how', 'much', 'cost', 'biaya', 'catalog', 'katalog', 'list', 'daftar', 'semua']);
export const MINTA_HARGA_RE = /\b(?:harga\w*|harg\w*|hrga\w*|hrg\w*|hraga\w*|price\w*|prise|berapa|brapa|brpa|brp|berpa|biaya|cost)\b|hexindo\s*parts?/i;

const OH_BARIS_RE = /^\s*(\d{1,3})\s{2,}([A-Z0-9][A-Z0-9-]{4,21})\s{2,}(\S.*?)\s{2,}(?:\d+|-)(?:\s{2,}\S.*)?\s*$/;
const KCM_BARIS_RE = /^\s*(\d{1,3}[A-Z]?)\s+(\d{5}-\d{5}(?:-\d+)?)\s{2,}(\S.*?)\s{2,}\d/;
const KCM_JUDUL_RE = /^\s{6,}([A-Z][A-Z ,&/.()-]{3,40}?)\s*$/;
function judulKcm(line: string): string | null {
  const m = line.match(KCM_JUDUL_RE);
  return m && !/\d/.test(m[1]) && !/^(?:PART|SYM|BOL|REMARKS|UNIT|SERIAL)/.test(m[1].trim()) ? m[1].trim() : null;
}

function selBaris(line: string): string[] {
  if (line.includes('|')) return line.split('|').map(x => x.trim());
  const m = line.match(KCM_BARIS_RE);
  return m ? [m[1], m[2], m[3].trim()] : [];
}

const PN_SEL_RE = /^(?=[A-Z0-9 .-]*\d)[A-Z0-9][A-Z0-9 .-]{2,21}[A-Z0-9]$/;
const PN_JAWABAN_RE = /`([A-Z0-9][A-Z0-9-]{3,21})`/g;

function jarak(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return d[b.length];
}

const kataCocok = (k: string, w: string): boolean =>
  w === k || (k.length >= 4 && w.startsWith(k)) || (w.length >= 3 && k.startsWith(w))
  || (k.length >= 6 && w.length >= 6 && jarak(k, w) <= 2);

const kataDari = (t: string): string[] => t.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const KOMPONEN_UTAMA_RE = /\b(?:KIT|ASSY|ASM|ASS'Y)\b/i;

function komponenBaris(line: string): string | null {
  return line.match(/\[([A-Za-z][A-Za-z0-9 ;&/.-]{2,40})\]\s*$/)?.[1].trim() ?? null;
}

const skorNama = (kunci: string[], kata: string[]): number => {
  let n = 0;
  for (const k of kunci) {
    if (kata[0] && kataCocok(k, kata[0])) n += 3;
    else if (kata.some(w => kataCocok(k, w))) n += 1;
  }
  return n;
};

export function pnChunkTeratas(content: string, maks = 8): string[] {
  const pertama = content.split('\n\n---\n\n')[0] ?? '';
  const out: string[] = [];
  for (const line of pertama.split('\n')) {
    const sel = selBaris(line);
    const pn = sel.find(x => PN_SEL_RE.test(x));
    if (pn && /\d/.test(pn) && !out.includes(pn)) out.push(pn);
    if (out.length >= maks) break;
  }
  return out;
}

const SINONIM: Array<[RegExp, string[]]> = [
  [/^(?:nipp?le|nepp?le|nepel|niple|nepple|nippel)$/, ['valve', 'fitting', 'nipple']],
  [/^(?:harness|harnes|kabel|wiring)$/, ['harness', 'cable', 'wire']],
  [/^(?:bearing|laher|bantalan)$/, ['bearing', 'metal']],
  [/^(?:selang)$/, ['hose']],
  [/^(?:baut)$/, ['bolt']],
  [/^(?:mur)$/, ['nut']],
  [/^(?:pin|pen)$/, ['pin']],
  [/^(?:busing|bushing|bosh|bos)$/, ['bushing']],
  [/^(?:saringan)$/, ['filter', 'element']],
  [/^(?:sil|seal|sealkit)$/, ['seal']],
  [/^(?:oring|o-ring)$/, ['ring', 'o-ring']],
  [/^(?:sealkit|sealkid|silkit|sielkit|selkit)$/, ['seal', 'kit']],
  [/^(?:crankshaft|cranksh?aft|cranksfat|crankshat|krenk\w*|kruk\w*|crank\w*)$/, ['crankshaft', 'cr', 'shf', 'crank']],
  [/^(?:camshaft|camsh?aft|nok\w*)$/, ['camshaft', 'cam']],
  [/^(?:belakang|blkg|blakang|belakng|rear)$/, ['rear', 'rr']],
  [/^(?:depan|dpn|front)$/, ['front', 'fr']],
  [/^(?:kiri)$/, ['lh', 'left']],
  [/^(?:kanan)$/, ['rh', 'right']],
  [/^(?:atas)$/, ['upper', 'upr']],
  [/^(?:bawah)$/, ['lower', 'lwr']],
];
function denganSinonim(kunci: string[]): string[] {
  const out = [...kunci];
  for (const k of kunci) for (const [re, alt] of SINONIM) if (re.test(k)) for (const a of alt) if (!out.includes(a)) out.push(a);
  return out;
}

const MAKS_PN_OH = 40;
function itemPaketOh(content: string, kunci: string[]): string[] {
  let best: { skor: number; pns: string[] } = { skor: 0, pns: [] };
  for (const blok of content.split(/\n-{3,}\n/)) {
    const judul = blok.match(/^Section:\s*OH PACKAGE - (?!Indeks)(.+)$/m)?.[1];
    if (!judul) continue;
    const skor = skorNama(kunci.filter(k => !/^(?:paket|package|overhaul|reseal|oh)$/.test(k)), kataDari(judul));
    const pns = blok.split('\n').map(l => l.match(OH_BARIS_RE)?.[2]).filter((x): x is string => !!x);
    if (skor > best.skor && pns.length) best = { skor, pns };
  }
  return best.skor >= 2 && OH_KATA_RE.test(kunci.join(' ')) ? best.pns : [];
}
const OH_KATA_RE = /\b(?:overhaul\w*|oh|reseal\w*|paket|package|turun|rekondisi)\b/;

export function pilihPnHarga(content: string, teks: string[], jawabanSebelumnya = '', maks = 20): string[] {
  const frasa = teks.join(' , ').split(/\s*(?:,|;|\bdan\b|&|\+)\s*/i).map(f => f.trim()).filter(f => kataDari(f).some(w => w.length >= 3 && !BUKAN_KATA.has(w) && !MINTA_HARGA_RE.test(w)));
  if (frasa.length >= 2 && frasa.length <= 6 && teks.join(' ').includes(',')) {
    const daftar = [...new Set(frasa)].map(f => pilihPnHargaSatu(content, [f], '', maks));
    const out: string[] = [];
    for (let i = 0; out.length < maks && daftar.some(d => i < d.length); i++) {
      for (const d of daftar) if (d[i] && !out.includes(d[i]) && out.length < maks) out.push(d[i]);
    }
    if (out.length) return out;
  }
  return pilihPnHargaSatu(content, teks, jawabanSebelumnya, maks);
}

function pilihPnHargaSatu(content: string, teks: string[], jawabanSebelumnya = '', maks = 20): string[] {
  const kunci = denganSinonim([...new Set(kataDari(teks.join(' ')).filter(w => w.length >= 3 && !BUKAN_KATA.has(w) && !MINTA_HARGA_RE.test(w) && !/^\d+$/.test(w)))]);
  const skor = new Map<string, { n: number; nama: string; komp: number; grup: string; cocokNama?: boolean }>();
  if (kunci.length) {
    let skorSection = 0;
    let judulKata: string[] = [];
    for (const line of content.split('\n')) {
      const judul = line.match(/^Section:\s*(.+)$/i);
      if (judul) { judulKata = kataDari(judul[1].replace(/^PROMO Q\d FY\d{4}\s*-\s*|^\d+\s*-\s*/i, '')); skorSection = skorNama(kunci, judulKata); continue; }
      const jk = judulKcm(line);
      if (jk) { judulKata = kataDari(jk); skorSection = skorNama(kunci, judulKata); continue; }
      const sel = selBaris(line);
      const i = sel.findIndex(x => PN_SEL_RE.test(x));
      if (i < 0 || !sel[i + 1]) continue;
      const kataNama = kataDari(sel[i + 1]);
      const nama = skorNama(kunci, kataNama);
      const tag = komponenBaris(line);
      const kataKomp = tag ? kataDari(tag) : judulKata;
      const skorKomp = tag ? skorNama(kunci, kataKomp) : skorSection;
      const sisa = kunci.filter(k => !kataNama.some(w => kataCocok(k, w)));
      const komp = sisa.length ? skorKomp : -1;
      const n = nama * 2 + (skorKomp >= 3 ? 1 + (KOMPONEN_UTAMA_RE.test(sel[i + 1]) ? 2 : 0) : 0);
      if (n > 0 && n > (skor.get(sel[i])?.n ?? 0)) skor.set(sel[i], { n, nama: sel[i + 1].toUpperCase(), komp, grup: kataKomp.join(' '), cocokNama: nama > 0 });
    }
  }
  if ([...skor.values()].some(v => v.komp >= 3)) {
    for (const [pn, v] of skor) if (v.komp === 0) skor.delete(pn);
  }
  const oh = itemPaketOh(content, kunci);
  if (oh.length) return oh.slice(0, MAKS_PN_OH);
  const assy = [...skor.entries()].filter(([, v]) => v.cocokNama && ASSY_RE.test(v.nama));
  const setujuIsi = /komponen internal|internal (?:parts|components)/i.test(jawabanSebelumnya.slice(-400))
    && /^(?:ok\w*|oke\w*|ya\w*|iya|boleh|lanjut\w*|gas|siap|mau|yes|sip|listkan|tampilkan)\b/i.test((teks[0] ?? '').trim());
  if (assy.length && !setujuIsi && !INTERNAL_RE.test(teks.join(' '))) {
    return assy.sort((a, b) => b[1].n - a[1].n).slice(0, 3).map(([pn]) => pn);
  }
  if (!setujuIsi && !INTERNAL_RE.test(teks.join(' '))) {
    const target = [...new Set(kataDari(teks[0] ?? '').filter(w => w.length >= 3 && !BUKAN_KATA.has(w) && !MINTA_HARGA_RE.test(w)))].sort().join(' ');
    const exact = [...skor.entries()].filter(([, v]) => kataDari(v.nama).sort().join(' ') === target);
    if (exact.length) return exact.slice(0, maks).map(([pn]) => pn);
  }
  const perNama = new Map<string, number>();
  const dariData = [...skor.entries()].sort((a, b) => b[1].n - a[1].n)
    .filter(([, v]) => { const k = `${v.nama}|${v.grup}`; const c = (perNama.get(k) ?? 0) + 1; perNama.set(k, c); return c <= 3; })
    .map(([pn]) => pn);
  const priceOnly = kataDari(teks[0] ?? '').every(w => BUKAN_KATA.has(w) || MINTA_HARGA_RE.test(w)
    || /^(?:ini|itu|tadi|tsb|tersebut|di|atas|yg|aja|saja|ulang|lagi|betul|benar|ad|koq|kok|please|its|it|these|those|total|berapa)$/.test(w));
  const dariJawaban = dariData.length || !priceOnly ? [] : [...jawabanSebelumnya.matchAll(PN_JAWABAN_RE)].map(m => m[1]).filter(p => /\d/.test(p) && !/^(?:ZX|ZW)\d/.test(p));
  return [...new Set([...dariData, ...dariJawaban])].slice(0, maks);
}

const KETIK_RE = /Ketik PN untuk cek|(?:type|enter|send) (?:the )?(?:PN|part number) to check/i;
const RP_RE = /\b(?:Rp|IDR)\.?\s*\d[\d.,]*/i;
const RP_GLOBAL_RE = /\b(?:Rp|IDR)\.?\s*\d[\d.,]*/gi;
const BELUM_RE = /\|\s*(?:Belum tersedia|Tidak tersedia|Not (?:yet )?available)\s*\|/i;
const TAWAR_CEK_RE = /^\s*(?:\*|_)?(?:ketik|kirim|sebut)\b[^\n]*\b(?:pn|part\s*number|nomor\s*part|partnumber)\b[^\n]*\b(?:cek|harga)\w*[^\n]*$/i;
const PRICE_HEADER_RE = /^(?:harga|price|unit price|cost|amount|total)(?:\s|$)/i;
const KLAIM_TANPA_HARGA_RE = /\b(?:belum\s+(?:sempat\s+)?(?:ditarik|dicek|ada|muncul|tersedia|kebaca|terbaca|ketemu)|tidak\s+(?:ada|tersedia|muncul|ketemu)|gak\s+ada|ngga\s+ada|tidak\s+bisa\s+(?:ditarik|dicek))\b[^.?!\n]*\bharga|\bharga\w*[^.?!\n]*\b(?:belum\s+(?:sempat\s+)?(?:ditarik|dicek|muncul|ada|kebaca|terbaca|ketemu|tersedia)|tidak\s+(?:muncul|tersedia|ada)|gak\s+ada|ngga\s+ada)|\b(?:ketik|kirim|sebut)\b[^.?!\n]*\b(?:pn|part\s*number|nomor\s*part)\b[^.?!\n]*\b(?:cek|harga)/i;
const KLAIM_LAIN_RE = new RegExp([
  String.raw`\b(?:tidak|belum)\s+(?:terdaftar|tercantum|tercatat|terdata)\b[^.?!\n]*\b(?:harga|promo|price)|\b(?:harga|promo)\w*[^.?!\n]*\b(?:tidak|belum)\s+(?:terdaftar|tercantum|tercatat|terdata)\b`,
  String.raw`\bparts?\s*counter\b`,
  String.raw`\bprices?\b[^.?!\n]*\b(?:not\s+(?:registered|listed|found|included|in\s+(?:the|our)\s+(?:price\s*list|promo|data)))|\bnot\s+(?:registered|listed|found)\b[^.?!\n]*\b(?:price|promo)`,
].join('|'), 'i');
const klaim = (k: string) => KLAIM_TANPA_HARGA_RE.test(k) || KLAIM_LAIN_RE.test(k) || /\bprice\b[^.?!]*\b(?:not (?:yet )?available|unavailable|not (?:checked|retrieved))\b/i.test(k);
const KALIMAT_RE = /.+?(?:[.?!]+(?=\s|$)\s*|$)/g;
const SAMBUNG_AWAL_RE = /^(\s*)(?:namun|tapi|tetapi|akan tetapi|however|but)\s*,?\s*(\S)/i;
function buangKlaimTanpaHarga(text: string): string {
  let lepas = false;
  return text.split('\n').map(l => {
    if (l.trim().startsWith('|')) { lepas = false; return l; }
    const kal = l.match(KALIMAT_RE)?.filter(Boolean) ?? [l];
    const sisa = kal.map(k => {
      if (!klaim(k) || /Belum tersedia\b/.test(k) && /\|/.test(k)) return k;
      const potong = k.replace(/,\s*(?:tapi|namun|but)\b.*?[.?!]*(\s*)$/i, '.$1').replace(/^([^,(]+),\s*(?:dan|and)\b.*?[.?!]*(\s*)$/i, '$1.$2');
      return potong !== k && !klaim(potong) && potong.split('(').length === potong.split(')').length ? potong : '';
    }).filter(Boolean);
    const berubah = sisa.join('') !== kal.join('');
    const baris = berubah ? sisa.join('').trim() : l;
    const awalKalimat = berubah || (lepas && baris.trim() !== '');
    if (baris.trim()) lepas = berubah && !sisa.length;
    else if (berubah) lepas = true;
    return awalKalimat ? baris.replace(SAMBUNG_AWAL_RE, (_, s: string, c: string) => s + c.toUpperCase()) : baris;
  }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
function buangHargaProsaTakSah(line: string, sah: (d: string) => boolean): string {
  const nilai = (s: string) => [...s.matchAll(RP_GLOBAL_RE)].map(m => sah(m[0].replace(/\D/g, '')));
  const kal = line.match(KALIMAT_RE)?.filter(Boolean) ?? [line];
  return kal.map(k => {
    const v = nilai(k);
    if (v.every(Boolean)) return k;
    if (!v.some(Boolean)) return '';
    const [, tanda = '', spasi = ''] = k.match(/([.?!。！？]*)(\s*)$/) ?? [];
    const sisa = k.replace(/[.?!。！？]*\s*$/, '').split(/(?<=[,，、])\s*/).filter(p => nilai(p).every(Boolean));
    const isi = sisa.join(' ').replace(/[,，、]\s*$/, '');
    return isi ? `${isi}${tanda || '.'}${spasi}` : '';
  }).join('').trim();
}

function barisSebelumnya(text: string): Array<{ pn: string; qty: number; shown: string }> {
  const out: Array<{ pn: string; qty: number; shown: string }> = [];
  let qtyCol: number | undefined;
  for (const line of text.split('\n')) {
    if (!line.trim().startsWith('|')) { qtyCol = undefined; continue; }
    const cells = line.split('|').map(c => c.replace(/[*`]/g, '').trim());
    if (!RP_RE.test(line)) {
      const q = cells.findIndex(c => /^(qty|jumlah|jml|quantity)$/i.test(c));
      if (q >= 0) qtyCol = q;
      continue;
    }
    const pn = cells.find(c => PN_SEL_RE.test(c) && /\d/.test(c));
    const rp = cells.map(c => c.match(RP_RE)?.[0]).find(Boolean);
    if (!pn || !rp) continue;
    out.push({ pn: pn.toUpperCase(), qty: qtyCol != null ? Number(cells[qtyCol]?.replace(/\D/g, '')) || 1 : 1, shown: rp.replace(/\D/g, '') });
  }
  return out;
}

export async function lengkapiHarga(text: string, promo: Map<string, Set<string>> = new Map(), sebelumnya = '', lang: 'id' | 'en' = 'id'): Promise<string> {
  text = qualifyDiscount(text);
  const failed = situsHargaGangguan()
    ? (lang === 'en' ? 'Price site unavailable' : 'Situs harga gangguan')
    : (lang === 'en' ? 'Check failed, please resend' : 'Gagal dicek, kirim ulang');
  const kosong = lang === 'en' ? 'Not available' : 'Belum tersedia';
  const baris = text.split('\n');
  const angka = (s: string) => s.replace(/\D/g, '');
  const rupiah = (d: string) => `Rp ${Number(d).toLocaleString('id-ID')}`;
  const semuaPromo = new Set([...promo.values()].flatMap(s => [...s]));
  const rpDi = (c: string) => [...c.matchAll(RP_GLOBAL_RE)].map(m => angka(m[0]));
  type Row = { i: number; pn?: string; cells: string[]; prices: number[]; table: number };
  const rows: Row[] = [];
  const prosa: number[] = [];
  const heads = new Map<number, Map<number, string>>();
  let priceCols: number[] = [];
  let table = -1;
  let diTabel = false;
  baris.forEach((line, i) => {
    if (!line.trim().startsWith('|')) {
      priceCols = []; diTabel = false;
      if (RP_RE.test(line)) prosa.push(i);
      return;
    }
    if (!diTabel) { diTabel = true; table++; }
    const cells = line.split('|');
    const headers = RP_RE.test(line) ? [] : cells.flatMap((c, n) => PRICE_HEADER_RE.test(c.replace(/[*`]/g, '').trim()) ? [n] : []);
    if (headers.length) {
      priceCols = headers;
      heads.set(table, new Map(cells.map((c, n) => [n, c.replace(/[*`]/g, '').trim().toLowerCase()])));
      return;
    }
    if (cells.every(c => !c.trim() || /^:?-+:?$/.test(c.trim()))) return;
    const prices = [...new Set([...priceCols, ...cells.flatMap((c, n) => RP_RE.test(c) || KETIK_RE.test(c) || BELUM_RE.test(`|${c}|`) ? [n] : [])])];
    if (!prices.length) return;
    const pn = cells.filter((_, n) => !prices.includes(n)).map(c => c.replace(/[*`]/g, '').trim()).find(c => PN_SEL_RE.test(c) && /\d/.test(c));
    rows.push({ i, pn, cells, prices, table });
  });
  if (!rows.length && !prosa.length) return text;
  const perluWeb = [...new Set(rows.filter(r => r.pn && !r.prices.every(n => {
    const v = rpDi(r.cells[n] ?? '');
    return !r.cells[n]?.trim() || (v.length > 0 && v.every(x => promo.get(r.pn!.toUpperCase())?.has(x)));
  })).map(r => r.pn!))];
  const web = perluWeb.length ? await hargaWeb(perluWeb) : new Map();
  let verified = false;
  const sah = new Set(semuaPromo);
  const jumlah = new Map<string, bigint>();
  const kolTotal = new Set<string>();
  const tambah = (k: string, d: string) => jumlah.set(k, (jumlah.get(k) ?? 0n) + BigInt(d || '0'));
  for (const r of rows.filter(r => r.pn)) {
    const pn = r.pn!.toUpperCase();
    const hp = promo.get(pn) ?? new Set<string>();
    const v = web.get(pn);
    const pas = v?.find((w: { pn: string }) => w.pn.toUpperCase() === pn);
    const webD = pas ? angka(pas.harga) : '';
    if (pas) verified = true;
    const head = heads.get(r.table);
    const qtyCol = head ? [...head].find(([, h]) => /^(qty|jumlah|jml|quantity)$/.test(h))?.[0] : undefined;
    const qty = qtyCol != null ? Number(angka(r.cells[qtyCol] ?? '')) || 1 : 1;
    let normalDiisi = false;
    const totalCols = r.prices.filter(n => /^(?:sub\s*-?total|total|jumlah(?:\s+harga)?|amount)\b/.test(head?.get(n) ?? ''));
    let satuan: string | null = null;
    for (const n of r.prices) {
      if (totalCols.includes(n)) continue;
      const cell = r.cells[n] ?? '';
      const isPromoCol = /promo|disc|diskon/.test(head?.get(n) ?? '');
      const nilai = rpDi(cell);
      let akhir: string | null = null;
      if (nilai.length && nilai.every(x => hp.has(x) || (!isPromoCol && x === webD))) akhir = nilai[0];
      else if (isPromoCol) {
        if (!cell.trim() && !KETIK_RE.test(cell)) continue;
        const p = [...hp].sort((a, b) => Number(a) - Number(b))[0];
        if (p && hp.size > 1) { r.cells[n] = ` ${rupiah(p)} `; akhir = p; } else r.cells[n] = ' - ';
      } else if (!cell.trim() && normalDiisi) continue;
      else {
        r.cells[n] = ` ${v == null ? failed : pas ? pas.harga : kosong} `;
        akhir = webD || null;
      }
      if (!isPromoCol) normalDiisi = true;
      if (akhir) { sah.add(akhir); tambah(`${r.table}:${n}`, akhir); tambah(`${r.table}:${n}:q`, String(BigInt(akhir) * BigInt(qty))); }
      if (akhir && (!satuan || isPromoCol)) satuan = akhir;
    }
    for (const n of totalCols) {
      if (!satuan) { r.cells[n] = ` ${failed} `; continue; }
      const sub = String(BigInt(satuan) * BigInt(qty));
      r.cells[n] = ` ${rupiah(sub)} `;
      sah.add(sub); tambah(`${r.table}:${n}`, sub);
      kolTotal.add(`${r.table}:${n}`);
    }
    baris[r.i] = r.cells.join('|');
  }
  for (const k of jumlah.keys()) sah.add(String(jumlah.get(k)));
  const lalu = rows.some(r => !r.pn) && sebelumnya ? barisSebelumnya(sebelumnya) : [];
  const totalLalu = { normal: 0n, promo: 0n, shown: 0n };
  if (lalu.length) {
    const webLalu = await hargaWeb([...new Set(lalu.map(l => l.pn))]);
    for (const l of lalu) {
      const hp = [...(promo.get(l.pn) ?? [])].map(Number).sort((a, b) => a - b);
      const w = webLalu.get(l.pn)?.find(x => x.pn.toUpperCase() === l.pn);
      const shown = BigInt(l.shown), q = BigInt(l.qty);
      const normal = hp.length > 1 ? BigInt(hp[hp.length - 1]) : w ? BigInt(angka(w.harga) || '0') || shown : shown;
      const pr = hp.length ? BigInt(hp[0]) : shown;
      totalLalu.normal += normal * q; totalLalu.promo += pr * q; totalLalu.shown += shown * q;
    }
    Object.values(totalLalu).forEach(v => sah.add(String(v)));
  }
  for (const r of rows.filter(r => !r.pn)) {
    const label = r.cells.filter((_, n) => !r.prices.includes(n)).join(' ').toLowerCase();
    const barisTotal = /total|jumlah|grand|hemat/.test(label);
    const hitung = !barisTotal ? 0n : /promo|diskon|disc|hemat/.test(label) ? totalLalu.promo : /normal|hexindoparts/.test(label) ? totalLalu.normal : totalLalu.shown;
    for (const n of r.prices) {
      const cell = r.cells[n] ?? '';
      const kunci = `${r.table}:${n}`;
      if (kolTotal.has(kunci) && cell.trim()) { r.cells[n] = cell.replace(/(?:Rp|IDR)\.?\s*\d[\d.,]*/i, rupiah(String(jumlah.get(kunci)))); continue; }
      if (!(cell.trim() && !rpDi(cell).every(x => sah.has(x)) || KETIK_RE.test(cell))) continue;
      r.cells[n] = ` ${lalu.length && hitung > 0n ? rupiah(String(hitung)) : failed} `;
    }
    baris[r.i] = r.cells.join('|');
  }
  for (const i of prosa) baris[i] = buangHargaProsaTakSah(baris[i], d => sah.has(d));
  let out = baris.join('\n');
  if (verified || rows.some(r => r.prices.some(n => RP_RE.test(r.cells[n] ?? '')))) out = buangKlaimTanpaHarga(out);
  if (!KETIK_RE.test(out)) out = out.split('\n').filter(l => !TAWAR_CEK_RE.test(l)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return out;
}
