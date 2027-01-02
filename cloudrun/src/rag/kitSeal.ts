import { deps } from '../deps';
import type { BarisManual } from './petikan';
import type { HasilWeb } from './hexparts';
import { stripModelFromQuery } from './terms';

interface KitSeal { pn: string; nama: string; lokasi: string; kategori: string; qty: string }

const KIT = String.raw`kit[\s;,-]*seal|seal[\s;,-]*kit`;
const KIT_RE = new RegExp(String.raw`\b(?:${KIT}|sil[\s-]*kit|kit[\s-]*sil|sealkid)(?:nya|ny)?\b`, 'i');
const BARIS_KIT_RE = new RegExp(String.raw`^\W*(?:\d{1,3}[A-Z]?\s*(?:\||\s)\s*)?((?=[A-Z0-9-]*\d{3})[A-Z0-9][A-Z0-9-]{4,21})\s*(?:\||\s{2,})\s*((?:${KIT})[^|]*?)\s*(?:\||\s{2,}|$)(.*)$`, 'i');
const KATEGORI_KIT = ['OH PACKAGE', 'PARTS CATALOG', 'ENGINE PARTS CATALOG'];
const MAKS_KIT = 12;

const KELAS: Array<[RegExp, RegExp]> = [
  [/\b(?:cyl\w*|silinder\w*|cilinder\w*)\b/i, /\bCYL/i],
  [/\bmotor\b/i, /\bMOTOR\b/i],
  [/\b(?:pump|pompa)\b/i, /\bPUMP\b/i],
  [/\bcontrol\s*valve\b/i, /\bCONTROL\b.*\bVALVE\b|\bVALVE\b.*\bCONTROL\b/i],
  [/\bregulator\b/i, /\bREG(?:ULATOR)?\b/i],
  [/\b(?:center|centre|rotary)\s*joint\b/i, /\bJOINT\b/i],
];
const BAGIAN = ['boom', 'arm', 'bucket', 'blade', 'swing', 'travel', 'steering', 'lift', 'tilt', 'gear', 'brake', 'master', 'starter', 'adjuster', 'relief', 'priority', 'transmission', 'orbitrol'];

const mintaKitSeal = (teks: string): boolean => KIT_RE.test(teks);

function judulPolos(content: string): string {
  return (content.match(/^Section:\s*(.+)$/m)?.[1] ?? '').replace(/^(?:ENGINE )?(?:OH PACKAGE|PARTS CATALOG)\s*-\s*/i, '').trim();
}

export function barisKitSeal(manual: readonly BarisManual[]): KitSeal[] {
  const out: KitSeal[] = [];
  for (const baris of manual) {
    const kategori = String(baris.metadata?.Kategori ?? '');
    if (!KATEGORI_KIT.includes(kategori)) continue;
    const judul = judulPolos(baris.content);
    let kelompok = '';
    for (const line of baris.content.split(/\r?\n/)) {
      const grup = line.match(/^\s*\[([^\]]{2,60})\]\s*$/)?.[1];
      if (grup) { kelompok = grup.trim(); continue; }
      const m = BARIS_KIT_RE.exec(line);
      if (!m) continue;
      out.push({ pn: m[1].toUpperCase(), nama: m[2].trim(), kategori, qty: m[3].match(/\bqty\s*:?\s*(\d+)/i)?.[1] ?? m[3].match(/^\s*(\d+)\b/)?.[1] ?? '',
        lokasi: kelompok ? `${judul.replace(/\s*\([^)]*\)/g, '')} [${kelompok}]` : judul });
    }
  }
  return out;
}

export function pilihKitSeal(semua: readonly KitSeal[], teks: string): KitSeal[] {
  const tanya = stripModelFromQuery(teks).toLowerCase();
  const bagian = BAGIAN.filter(b => new RegExp(String.raw`\b${b}(?:nya|ny)?\b`).test(tanya));
  const kelas = KELAS.filter(([re]) => re.test(tanya)).map(([, re]) => re);
  if (!bagian.length && !kelas.length) return [];
  const cocok = semua.filter(k => {
    const tempat = `${k.lokasi} ${k.nama}`;
    const inti = k.lokasi.match(/\[([^\]]+)\]$/)?.[1] ?? k.lokasi;
    return (!bagian.length || bagian.some(b => new RegExp(String.raw`\b${b}\b`, 'i').test(`${inti} ${k.nama}`))) && kelas.every(re => re.test(tempat));
  });
  const perPn = new Map<string, KitSeal>();
  for (const k of cocok) if (!perPn.has(k.pn.replace(/-/g, ''))) perPn.set(k.pn.replace(/-/g, ''), k);
  return [...perPn.values()].slice(0, MAKS_KIT);
}

export function cariKitSeal(model: string, teks: readonly string[]): KitSeal[] {
  if (!teks.some(mintaKitSeal)) return [];
  const manual = deps().manual?.(model);
  if (!manual) return [];
  const semua = barisKitSeal(manual);
  for (const t of teks) {
    const hasil = pilihKitSeal(semua, t);
    if (hasil.length) return hasil;
  }
  return [];
}

export function blokKitSeal(kit: readonly KitSeal[], web: HasilWeb): string {
  const ada = new Set(kit.map(k => k.pn));
  const baris = kit.flatMap(k => [
    `  ${k.pn} | ${k.nama} | ${k.qty ? `qty ${k.qty}` : '-'} | ${k.kategori}, ${k.lokasi}`,
    ...(web.get(k.pn) ?? []).filter(v => !ada.has(v.pn.toUpperCase()) && !!ada.add(v.pn.toUpperCase()))
      .map(v => `  ${v.pn.toUpperCase()} | ${v.nama || k.nama} | - | versi lain dari ${k.pn}, tercantum di Hexindoparts.com`),
  ]);
  return `[PETUNJUK KIT: DAFTAR LENGKAP KIT SEAL UNTUK KOMPONEN INI. Tulis SEMUA baris berikut dalam satu tabel, termasuk kit lengkap dan PN berakhiran huruf. Jangan ada yang dilewati, jangan menebak arti akhirannya. Jangan uraikan isi kit satu per satu kecuali diminta.]\n${baris.join('\n')}`;
}
