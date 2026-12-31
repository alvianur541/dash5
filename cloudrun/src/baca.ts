import type { Message, UnitModel } from './types';
import { deps, isCustomer } from './deps';
import { analyzeIntent, fastPartsQuery, fastTechnicalQuery, resolveAffirmative, type IntentAnalysis } from './intent';
import { detectFaultCodeInQuery, isCasualExact, serviceIntervalHours, tanyaPerusahaan } from './routes';
import { measurementKeys } from './grounding';
import { technicianTurns, drawingOnlyRequest, repeatingDrawing, resolveQuestion } from './question';
import { KATA_HARGA_RE, extractPartNumber, hangatkanDb, namaManual } from './rag';
import { assemblyRequest } from './rag/assembly';
import { kcmDriveComplaint, mulaiGejala } from './rag/symptom';
import { KANAL_RE } from './clarification';
import { toInlineData } from './vertex';

export type Bacaan = IntentAnalysis;

const kataPolos = (teks: string): string => teks.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const angka = (teks: string): string[] => (teks.replace(/(?<=[a-z]{2})2(?=(?:nya|ny|an)?\b)/gi, '').match(/\d+(?:[.,]\d+)*/g) ?? []).map(a => a.replace(/,/g, '.').replace(/^0+(?=\d)/, ''));

function sekata(a: string, b: string): boolean {
  for (let i = 0; i + 5 <= a.length; i++) if (b.includes(a.slice(i, i + 5))) return true;
  return false;
}

function mirip(a: string, b: string): boolean {
  if (a === b || a.startsWith(b) || b.startsWith(a) || sekata(a, b)) return true;
  if (Math.abs(a.length - b.length) > 3 || Math.min(a.length, b.length) < 4) return false;
  let baris = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const baru = [i];
    for (let j = 1; j <= b.length; j++) baru[j] = Math.min(baru[j - 1] + 1, baris[j] + 1, baris[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    baris = baru;
  }
  return baris[b.length] <= Math.ceil(Math.max(a.length, b.length) / 3);
}

const KATA_ISYARAT = new Set(['yang', 'yg', 'ini', 'itu', 'tadi', 'dan', 'atau', 'dengan', 'untuk', 'buat', 'dari', 'kalau', 'klo', 'kalo', 'jika', 'maksud', 'maksudnya',
  'maksudku', 'kenapa', 'knp', 'bagaimana', 'gimana', 'gmna', 'bgmn', 'apa', 'apakah', 'coba', 'cek', 'lagi', 'terus', 'trus', 'lalu', 'dong', 'donk', 'aja', 'saja', 'bisa',
  'tolong', 'jelaskan', 'boleh', 'mau', 'lanjut', 'lanjutkan', 'oke', 'siap', 'silakan', 'mungkin', 'ada', 'enggak', 'yes', 'yep', 'sure', 'okay', 'please', 'kasih', 'lebih', 'detail', 'lengkap', 'langkah', 'selanjutnya', 'sudah', 'udah', 'belum', 'tidak', 'nggak', 'gak', 'iya', 'the', 'and', 'what', 'how', 'why']);

const kata = (teks: string): string[] => teks.toLowerCase().match(/[a-z]{3,}/g) ?? [];
const terbawa = (asal: string[], bacaan: string): boolean => asal.some(w => kata(bacaan).some(x => mirip(w, x)));

function pokokTetap(asli: string, bacaan: string): boolean {
  if (KATA_HARGA_RE.test(asli) && !KATA_HARGA_RE.test(bacaan)) return false;
  const komponen = resolveQuestion(asli, [], '').component;
  return !komponen || terbawa(kata(komponen), bacaan);
}

export function pesanTerbawa(asli: string, bacaan: string): boolean {
  const isi = kata(asli).filter(w => !KATA_ISYARAT.has(w));
  return !isi.length || terbawa(isi, bacaan);
}

const ARAH: ReadonlyArray<readonly [RegExp, string, RegExp, string]> = [
  [/\b(?:kiri|left|lh)(?:nya|ny)?\b/gi, 'left', /\b(?:kanan|right|rh)(?:nya|ny)?\b/gi, 'right'],
  [/\b(?:maju|forward)(?:nya|ny)?\b/gi, 'forward', /\b(?:mundur|reverse|backward)(?:nya|ny)?\b/gi, 'reverse'],
  [/\b(?:naik|raise|raising)(?:nya|ny)?\b/gi, 'raise', /\b(?:turun|lower|lowering)(?:nya|ny)?\b(?!\s+roller)/gi, 'lower'],
  [/\broll[ -]?in\b/gi, 'roll-in', /\broll[ -]?out\b/gi, 'roll-out'],
];
const ada = (pola: RegExp, teks: string): boolean => teks.search(pola) >= 0;
const arahTerbalik = (asli: string, bacaan: string): boolean => ARAH.some(([a, , b]) =>
  ada(a, asli) !== ada(b, asli) && ada(a, bacaan) !== ada(b, bacaan) && ada(a, asli) !== ada(a, bacaan));

export const luruskanArah = (asli: string, cari: string): string => ARAH.reduce((teks, [a, namaA, b, namaB]) => {
  if (ada(a, asli) === ada(b, asli)) return teks;
  return ada(a, asli) ? (ada(a, teks) ? teks : teks.replace(b, namaA)) : (ada(b, teks) ? teks : teks.replace(a, namaB));
}, cari);

const TIDAK_BEKERJA_RE = /\b(?:tidak|tdk|tak|gak?|gk|e?ngga?k?|belum|blm|not|won'?t|can'?t|doesn'?t)\s+(?:(?:bisa|mau|dapat|can)\s+)?(?:(?:ber|di)?(?:gerak|jalan|putar|fungsi|nyala|hidup|start)\w*|maju|mundur|naik|turun|keluar|masuk|bisa|mau|mov\w*|rotat\w*|work\w*|operat\w*)\b/i;
const GANGGUAN_RE = /\b(?:tidak|tdk|tak|gak?|gk|e?ngga?k?|belum|blm|tanpa|gagal|mati|macet|mogok|hilang|rusak|sulit|susah|masalah|gangguan|kerusakan|keluhan|kendala|penyebab\w*|trouble\w*|not?|won'?t|can'?t|doesn'?t|fail\w*|stuck|without|inoperative|unmoving)\b/i;

const KATA_HUBUNG_RE = /^(?:saat|ketika|waktu|selagi|sedang|pada|terjadi|terasa|terdapat|mengalami|unit|mesin|engine|gejala|bagian|area|harus|perlu|dilakukan|when|while|during)$/;
const semuaTerbawa = (asli: string, bacaan: string): boolean =>
  kata(bacaan).every(w => w.length < 4 || KATA_ISYARAT.has(w) || KATA_HUBUNG_RE.test(w) || GANGGUAN_RE.test(w) || kata(asli).some(x => mirip(x, w)));

export function bacaanSetia(asli: string, bacaan: string, history: readonly Message[]): boolean {
  if (!bacaan || bacaan.length > Math.max(600, asli.length * 3)) return false;
  if (asli === bacaan) return true;
  const laporan = [asli, ...technicianTurns(history)];
  const awal = measurementKeys(asli);
  const akhir = measurementKeys(bacaan);
  if (awal.some(k => !akhir.includes(k))) return false;
  if (akhir.length) {
    const diketahui = new Set(laporan.flatMap(measurementKeys));
    if (akhir.some(k => !diketahui.has(k))) return false;
  }
  if (awal.length || akhir.length || /\d+[.,]\d+/.test(asli)) {
    for (const syarat of [/\b(?:full stroke|tuas penuh)\b/i, /\b(?:netral|neutral)\b/i, /\b(?:high|fast) idle\b/i, /\blow idle\b/i]) {
      if (syarat.test(bacaan) ? !laporan.some(t => syarat.test(t)) : syarat.test(asli)) return false;
    }
  }
  const hasil = new Set(angka(bacaan));
  if (angka(asli).some(a => !hasil.has(a))) return false;
  const dikenal = new Set([asli, ...history.map(m => m.content ?? '')].flatMap(angka));
  if (arahTerbalik(asli, bacaan) || (TIDAK_BEKERJA_RE.test(asli) && !GANGGUAN_RE.test(bacaan))) return false;
  return [...hasil].every(a => dikenal.has(a)) && pokokTetap(asli, bacaan);
}

export function perluDibaca(asli: string, history: Message[], model: UnitModel): boolean {
  if (!asli || isCustomer()) return false;
  if (isCasualExact(asli) && !resolveAffirmative(asli, history)) return false;
  if (detectFaultCodeInQuery(asli).isFaultCode || extractPartNumber(asli) || serviceIntervalHours(asli) || tanyaPerusahaan(asli)) return false;
  const lalu = history.filter(m => m.role === 'user' && m.content?.trim()).map(m => m.content);
  if (drawingOnlyRequest(asli) || repeatingDrawing(asli, lalu) || kcmDriveComplaint(model, asli)) return false;
  if (lalu.length) return true;
  const { manualTopic, functionComponent } = resolveQuestion(asli, [], model);
  return !manualTopic && !functionComponent && !assemblyRequest(asli, [], model) && !fastTechnicalQuery(asli) && !fastPartsQuery(asli);
}

export async function bacaPertanyaan(asli: string, history: Message[], model: UnitModel): Promise<Bacaan | null> {
  if (!perluDibaca(asli, history, model)) return null;
  hangatkanDb(model);
  mulaiGejala(model, asli);
  const hasil = await bacaPesan(asli, history, model);
  if (hasil ? (hasil.need !== 'complaint' && hasil.need !== 'result') || hasil.asks.length > 1 || !semuaTerbawa(asli, hasil.question) : history.length) deps().gejalaAwal = undefined;
  return hasil;
}

async function bacaPesan(asli: string, history: Message[], model: UnitModel): Promise<Bacaan | null> {
  const foto = deps().fotoLalu;
  const gambar = foto ? toInlineData(foto) : undefined;
  let hasil = await analyzeIntent(asli, history, gambar, model);
  if (history.length && hasil.searchType === 'technical' && KANAL_RE.test(asli.trim())) {
    hasil.question = asli;
    if (hasil.need === 'result') hasil.need = 'complaint';
  }
  if (hasil.question && history.length && !resolveAffirmative(asli, history)
    && !(bacaanSetia(asli, hasil.question, history) && pesanTerbawa(asli, hasil.question))) {
    console.warn('[baca] pesan tidak terbawa, dibaca ulang tanpa giliran AI: %s', hasil.question.slice(0, 160));
    hasil = await analyzeIntent(asli, history.filter(m => m.role === 'user'), gambar, model);
  }
  if (!hasil.question) return null;
  if (!bacaanSetia(asli, hasil.question, history)) {
    console.warn('[baca] ditolak, isi pesan berubah: %s', hasil.question.slice(0, 160));
    deps().meta.baca = `ditolak: ${hasil.question.slice(0, 160)}`;
    if (history.length) return null;
    hasil.question = asli;
    hasil.optimizedQuery = asli;
    hasil.asks = [];
  }
  hasil.optimizedQuery = luruskanArah(asli, hasil.optimizedQuery);
  hasil.asks = hasil.asks.map(cari => luruskanArah(asli, cari));
  if (hasil.searchType === 'technical') {
    hasil.question = namaManual(hasil.question, model);
    hasil.optimizedQuery = namaManual(hasil.optimizedQuery, model);
    hasil.asks = hasil.asks.map(cari => namaManual(cari, model));
  }
  deps().niat = { need: hasil.need, photo: hasil.photo };
  deps().meta.baca ??= `${hasil.question.slice(0, 160)} > ${[hasil.optimizedQuery, ...hasil.asks].join(' + ').slice(0, 160)}`;
  deps().meta.niat = `${hasil.searchType}/${hasil.need}`;
  console.info('[baca] %s/%s%s | %s | cari=%s%s', hasil.searchType, hasil.need, hasil.repeat ? '/ulang' : '', hasil.question.slice(0, 200), hasil.optimizedQuery,
    hasil.asks.length ? ` | ${hasil.asks.join(' + ')}` : '');
  return hasil;
}

export function denganMaksud(asli: string, bacaan: Bacaan | null): string {
  if (!bacaan || kataPolos(asli) === kataPolos(bacaan.question)) return asli;
  return `${asli}\n[MAKSUD PESAN sesudah dibaca bersama percakapan: ${bacaan.question} Jawab maksud itu langsung, tanpa menyebut tag ini.]`;
}
