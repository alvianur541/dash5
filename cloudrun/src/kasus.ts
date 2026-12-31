import type { Message } from './types';
import { technicianTurns } from './question';

const UKUR_RE = /\d+(?:[.,]\d+)?\s*(?:mpa|kpa|bar|psi|kgf\/cm2|volt|mv|v|ohm|kohm|Ω|ampere|amper|ma|rpm|min-1|°c|derajat|l\/min|lpm|mm|detik|menit)\b/i;
const TINDAKAN_RE = /\b(?:sudah|udah|sdh|telah|habis)\s+(?:di\s?)?(?:ganti|tukar|cek|periksa|bersih|ukur|lepas|bongkar|setel|adjust|kuras|reset|coba|tes|test)\w*/i;
const HASIL_RE = /\b(?:normal|aman|bagus|baik|bersih|penuh|putus|short|bocor|rembes|macet|longgar|kendor|aus|rusak|mati|nyambung|tidak\s+nyambung|tetap|masih|hilang|muncul|(?:tidak|e?ngga?k?|gak)\s+(?:berubah|(?:ber)?gerak))\b/i;
const KODE_RE = /\b(?:[A-Z]{1,4}\s?:?\s?)?\d{4,6}-\d{1,2}\b/;
const TANYA_RE = /\?|^\s*(?:berapa|brp|apa|apakah|kenapa|knp|mengapa|bagaimana|gimana|cara|dimana|di\s*mana|letak|fungsi|harga|hrg|cek\s+harga|part\s*number|pn)\b/i;
const KELUHAN_RE = /\b(?:e?ngga?k?|nggak|gak|ga|tidak|tdk|tak)\s+(?:bisa|mau|jalan|nyala|hidup|kuat|fungsi|berfungsi)|\b(?:mati|mogok|macet|lambat|lemot|lemah|loyo|ngedrop|drop|bocor|rembes|overheat|panas|bunyi|kasar|getar|asap|error|alarm|warning|trouble|mistrack|drift|stuck|hunting)\b/i;

const KONDISI = /\b(?:saat|ketika|pas|waktu|hanya|cuma|kalau|kalo|klo)\s+(?:(?:oli|mesin|unit|engine|masih|dah|sudah|udah|sdh)\s+){0,3}(?:panas|dingin|maju|mundur|netral|idle|berbeban)\b|\b(?:maju (?:dan|sama) mundur|dua[- ]duanya|dua2nya|kedua arah)\b/i;
const DETAIL_GERAK = /^(?:(?:arm|boom|bucket|swing|travel|steering|lift|tilt)\s+)?(?:(?:lambat|lemah|hanya|cuma)\s+)?(?:naik|turun|masuk|keluar|maju|mundur|kiri|kanan|raise|lower|roll[- ](?:in|out))(?:\s+(?:aja|saja|lambat|lemah))?[.!]?$|^(?:terasa |hanya |cuma )?(?:sepanjang langkah|saat (?:awal gerakan|kombinasi gerakan))[.!]?$/i;
const MAKS_FAKTA = 8;
const MAKS_HURUF = 170;

export const tanyaGejala = (text: string): boolean =>
  /\b(?:gejala\w*|simtom\w*|symptoms?|tanda[- ]tanda|ciri[- ]ciri)\b/i.test(text)
  && /\b(?:kalau|kalo|klo|jika|bila|seandainya|apabila|if)\b/i.test(text);

const rapikan = (s: string): string => s.replace(/\s+/g, ' ').trim().slice(0, MAKS_HURUF);

const potong = (teks: string): string[] =>
  teks.split(/(?<=[.!?;])\s+|\n+/).map(rapikan).filter(k => k.split(' ').length >= 2 || /^dua2nya[.!]?$/i.test(k));

const ANDAI_RE = /^\s*(?:kalau|kalo|klo|jika|bila|misal\w*|seandainya|apabila|if)\b.*\?/i;
const SUDAH_RE = /\b(?:sudah|udah|sdh|dah|telah|tadi|barusan|hasil\w*|terbaca|terukur|diukur|already)\b/i;

const faktaDari = (kalimat: string): boolean =>
  !tanyaGejala(kalimat) && !(ANDAI_RE.test(kalimat) && !SUDAH_RE.test(kalimat)) && (UKUR_RE.test(kalimat) || TINDAKAN_RE.test(kalimat) || KODE_RE.test(kalimat)
  || ((HASIL_RE.test(kalimat) || KONDISI.test(kalimat)) && !TANYA_RE.test(kalimat) && !/\b(?:harga|hrg|promo|pn|part\s*number)\b/i.test(kalimat)));

export const adalahLaporan = (teks: string): boolean => potong(teks).some(faktaDari);

const JAWABAN_DIAGNOSA_RE = /^#{2,4}\s*(?:Kemungkinan penyebab|Possible causes?|(?:Langkah|Step|Dugaan|Cause) \d|Berikutnya|Next|Yang dikerjakan)/im;
const KEADAAN_RE = /\b(?:(?:ber)?gerak|hidup|nyala|jalan|start|oke?|ada|kosong)\b/i;
const BUKAN_LAPORAN_RE = /^\s*(?:cara|bagaimana|gimana|jelaskan|fungsi|apa\s+(?:itu|fungsi)|berapa|brp|harga|hrg|gambar|foto|kirim|part\s*number|pn|how|what|explain|show)\b/i;
const SAMBUNGAN_RE = /^\s*(?:kalau|kalo|klo)\s+(?:be)?gitu\b|^\s*(?:habis|setelah|sesudah)\s+itu\b/i;
const KATA_UMUM = new Set(['motor', 'valve', 'pump', 'cylinder', 'engine', 'mesin', 'unit', 'swing', 'travel', 'boom', 'bucket', 'steering', 'blade', 'control', 'rusak', 'macet',
  'tidak', 'enggak', 'nggak', 'ngga', 'hidup', 'start', 'jalan', 'gerak', 'bergerak', 'lambat', 'lemah', 'terlalu', 'rendah', 'tinggi', 'saat', 'yang', 'atau', 'dari', 'coba', 'periksa', 'pastikan', 'langsung',
  'kabari', 'hasil', 'hasilnya', 'langkah', 'apakah', 'kondisi', 'dulu', 'sudah', 'masih', 'tetap', 'bisa', 'kalau', 'normal', 'oli', 'tekanan', 'arah', 'sisi', 'satu', 'kedua', 'lalu', 'sampai', 'untuk', 'pada', 'akan', 'juga', 'cuma', 'hanya', 'naik', 'turun', 'sekalian', 'mulai', 'urut', 'nilai', 'terbaca', 'faulty', 'failure', 'with', 'when', 'does']);

export function lanjutanDiagnosa(history: readonly Message[], sekarang: string): boolean {
  if (BUKAN_LAPORAN_RE.test(sekarang) || tanyaGejala(sekarang)) return false;
  if (!HASIL_RE.test(sekarang) && !KELUHAN_RE.test(sekarang) && !KEADAAN_RE.test(sekarang)) return false;
  const jawaban = history.filter(m => m.role === 'assistant' && m.content?.trim()).slice(-2).reverse()
    .find(m => JAWABAN_DIAGNOSA_RE.test(m.content))?.content;
  if (!jawaban) return false;
  if (SAMBUNGAN_RE.test(sekarang) && KEADAAN_RE.test(sekarang)) return true;
  const penyebab = /^#{2,4}\s*(?:Kemungkinan penyebab|Possible causes?)[^\n]*\n([\s\S]*?)(?=^#{2,4}\s|(?![\s\S]))/im.exec(jawaban)?.[1] ?? '';
  const judul = [...jawaban.matchAll(/^#{2,4}\s*(?:(?:Langkah|Step|Dugaan|Cause) \d|Berikutnya|Next|Yang dikerjakan)[^\n]*/gim)].map(m => m[0]).join(' ');
  const kata = (s: string) => (s.toLowerCase().match(/[a-z]{4,}/g) ?? []).map(w => w.replace(/(?<=...)(?:nya|ny)$/, '')).filter(w => w.length >= 4 && !KATA_UMUM.has(w));
  const dibahas = new Set(kata([penyebab, judul, jawaban.slice(-260)].join(' ')));
  return kata(sekarang).some(w => dibahas.has(w));
}

interface CatatanKasus { keluhan: string; fakta: string[] }

export function catatKasus(history: Message[], sekarang: string): CatatanKasus {
  const lalu = technicianTurns(history).slice(-12);
  const keluhan = rapikan(lalu.find(u => KELUHAN_RE.test(u) && !UKUR_RE.test(u) && !TANYA_RE.test(u)) ?? '');
  const kini = rapikan(sekarang).toLowerCase();
  const seen = new Set<string>();
  const fakta = lalu.flatMap(potong).filter(k => (faktaDari(k) || (keluhan && DETAIL_GERAK.test(k))) && k !== keluhan && k.toLowerCase() !== kini)
    .filter(k => !seen.has(k.toLowerCase()) && !!seen.add(k.toLowerCase()))
    .slice(-MAKS_FAKTA);
  return { keluhan, fakta };
}

export function blokKasus(history: Message[], sekarang: string): string {
  const { keluhan, fakta } = catatKasus(history, sekarang);
  if (!fakta.length) return '';
  return `\n\n[CATATAN KASUS — rangkuman ucapan teknisi di sesi ini; ini klaim teknisi, BUKAN data manual]\n`
    + (keluhan ? `Keluhan awal: ${keluhan}\n` : '')
    + `Sudah dilaporkan teknisi (urut waktu):\n${fakta.map((f, i) => `${i + 1}. ${f}`).join('\n')}\n`
    + 'Jika teknisi mengoreksi hasil, abaikan nilai lama yang dikoreksi. Jangan samakan hasil saat dingin dan panas atau arah maju dan mundur. Jika ada hasil bertentangan tanpa koreksi, tanyakan satu kondisi pembeda terlebih dahulu. Pakai catatan ini untuk memegang kasusnya: jangan menyuruh ulang yang sudah dilaporkan, sebut hanya dugaan yang bisa dicoret berdasarkan kriteria manual dan kondisi uji yang cocok, hubungkan hasil-hasil itu satu sama lain, dan lanjut dari titik terakhir.';
}
