import { deps } from './deps';
import type { Message, ManualFigureRef } from './types';

export type { ManualFigureRef };


export interface FigureCandidate {
  id: string; kind: string; title: string; fig_code: string | null; doc_name: string; kategori: string;
  page_num: number; storage_path: string; part_numbers: string[]; keywords: string[]; caption: string;
  width: number; height: number; focus: number[][] | null; legend?: string | null;
  pn_hit: boolean; lex_rank: number; trgm_sim: number; cos_sim: number | null;
}

export type FigureTrigger = 'explicit' | 'followup' | 'pn_auto' | 'auto';

export interface FigureQuery {
  trigger: FigureTrigger; terms: string[]; partNumbers: string[]; hints: Hints;
  asked: boolean;
  fallback?: 'hidrolik' | 'listrik';
  groups?: string[][];
  alt?: FigureQuery;
  model?: string;
}

export interface FigureResult {
  trigger: FigureTrigger;
  figures: ManualFigureRef[];
  more: string[];
  reason?: 'no_match' | 'pn_ambiguous' | 'timeout' | 'error' | 'no_terms';
  sheetFallback?: boolean;
  suggestions?: ManualFigureRef[];
  pnAmbiguousCount?: number;
  items?: string[];
  pool?: FigureCandidate[];
  query?: FigureQuery;
}

interface Hints {
  connector: boolean; sheet: boolean; hydraulic: boolean; electrical: boolean; optional: boolean; exploded: boolean;
  letak?: boolean; kerja?: boolean; wiring?: boolean; parts?: boolean;
  procedure?: boolean; procType?: '' | 'Disassembly' | 'Assembly' | 'Removal and Installation' | 'Pemasangan';
  test?: boolean; fault?: boolean; photo?: boolean; spec?: boolean; upkeep?: boolean; operate?: boolean; gejala?: boolean;
}

export const KATEGORI_WORKSHOP = 'WORKSHOP MANUAL';
export const KATEGORI_TROUBLESHOOTING = 'TROUBLESHOOTING';
export const KATEGORI_OPERATOR = 'OPERATOR MANUAL';
export const KATEGORI_BROCHURE = 'BROCHURE';
const RPC_WORKSHOP = '#workshop';
const RPC_TROUBLESHOOTING = '#troubleshooting';
const RPC_PHOTO = '#foto';
const RPC_OPERATOR = '#operator';
const PROC_RE = /\b(?:bongkar\w*|membongkar|pembongkaran|disassembl\w*|overhaul|rakit|merakit|perakitan|assembl\w*|lepas|melepas\w*|copot\w*|pasang\w*|memasang|pemasangan|removal|remove|install\w*|turunkan|ganti|mengganti|penggantian|replace\w*|langkah|prosedur|procedure|step)\b/i;
const TEST_RE = /\b(?:tes|test\w*|uji|ukur\w*|mengukur|pengukuran|measure\w*|setting|setel\w*|penyetelan|adjust\w*|kalibrasi|engine\s+learning|relief|set\s+pressure|tekanan\s+(?:pilot|pompa|relief|kerja)|stall|drift|cycle\s+time|kecepatan|speed|bocor\w*|leakage|drainage|drain|service\s+menu|menu\s+service|monitoring|p?ngecek\w*|periksa\w*|pemeriksaan\w*)\b/i;
const UPKEEP_RE = /\b(?:perawatan|maintenance|servis\s+berkala|service\s+berkala|ganti\s+oli|oli\s+mesin|level\s+oli|cek\s+oli|grease\w*|gemuk|pelumasan|lumas\w*|interval|kuras\w*|drain\w*|filter\w*|saringan|air\s+cleaner|aki|battery|baterai|radiator|coolant)\b/i;
const FAULT_RE_Q = /\b(?:fault\s*code|kode\s*(?:error|fault|kesalahan)|error\s*code|dtc)\b|\b(?:1[1-9]|20)\d{3}\b/i;

export const MAX_FIGURES = 2;
export const MAX_PHOTO_FIGURES = 30;
export const MAX_SUGGESTIONS = 3;
export const FIGURE_TIMEOUT_MS = Number(process.env.MANUAL_FIGURES_TIMEOUT_MS) || 1500;
export const FIGURE_GRACE_MS = Number(process.env.MANUAL_FIGURES_GRACE_MS) || 250;
const MIN_COS = 0.62;
const VARIANT_WORDS = new Set(['breaker', 'attachment', 'att', 'aux']);

export const FIGURE_INTENT_RE = /\b(?:gambar\w*|g[bm]r|gbar|gmbr|ilustrasi|skema\w*|skematik\w*|schematic\w*|diagram\w*|wiring\w*|circuit\w*|rangkaian\w*|sirkuit\w*|exploded|figure|fig\.|pinout|pin\s*out|penampakan|tampilan|bentuk\w*|tunjuk\w*|tampilk\w*|lihatk\w*|letak\w*|posisi\w*|lokasi\w*|dimana|di\s+mana|dmna|dimna|dmn|cara\s+kerja\w*|prinsip\s+kerja|mekanisme\w*|alur\s+oli|aliran\s+oli|dalaman|daleman|jeroan|foto\w*|photo\w*|cara\s+(?:bongkar|membongkar|pasang|memasang|lepas|melepas|copot|rakit|merakit|ganti|mengganti|setel|menyetel|ukur|mengukur|tes|cek|overhaul|grease|greasing|menggunakan|mengoperasikan|menghidupkan|menyalakan|mematikan)\w*|prosedur\s+(?:bongkar|pasang|lepas|overhaul|tes|pengukuran|penyetelan)\w*|langkah\s+(?:bongkar|pasang|lepas|overhaul)\w*)\b/i;
const VISUAL_WORD_RE = /\b(?:gambar\w*|g[bm]r|gbar|gmbr|ilustrasi|skema\w*|skematik\w*|schematic\w*|diagram\w*|wiring\w*|circuit\w*|rangkaian\w*|sirkuit\w*|exploded|figure|pinout|foto\w*|photo\w*)\b/i;
const FOLLOWUP_RE = /^(?:(?:coba|cb|ada|ad|minta|mana|mna|kirim\w*|tunjuk\w*|tampilk\w*|lihat\w*)\s+)*(?:gambar\w*|g[bm]r|gbar|gmbr|skema\w*|skematik\w*|diagram\w*|circuit\w*|wiring\w*|rangkaian\w*|sirkuit\w*|fotonya|bentuknya|posisinya|letaknya)(?:\s+(?:nya|ny|coba|cb|mana|mna|dimana|dong|donk|ya|yg|yang|itu|tsb|tadi|juga|lagi|aja|saja|ada|ad|gak|nggak|ga|\?))*[\s.!?]*$/i;

const STOP = new Set([
  'gambar', 'gambarnya', 'gbr', 'gbar', 'gmbr', 'foto', 'fotonya', 'photo', 'ilustrasi', 'skema', 'skemanya', 'skematik', 'schematic', 'diagram', 'diagramnya',
  'wiring', 'circuit', 'rangkaian', 'rangkaiannya', 'exploded', 'view', 'figure', 'fig', 'penampakan', 'tampilan', 'wujud', 'seperti', 'kayak', 'kaya', 'bentuk', 'bentuknya',
  'tunjukkan', 'tunjukan', 'tunjukin', 'tampilkan', 'tampilin', 'lihatkan', 'lihat', 'liat', 'letak', 'letaknya', 'posisi', 'posisinya',
  'lokasi', 'lokasinya', 'dimana', 'di', 'mana', 'ada', 'apa', 'minta', 'kirim', 'kirimkan', 'tolong', 'dong', 'donk', 'ya', 'yg', 'yang',
  'itu', 'ini', 'nya', 'dari', 'dan', 'atau', 'untuk', 'utk', 'buat', 'pada', 'ke', 'the', 'of', 'for', 'show', 'me', 'please', 'where',
  'is', 'a', 'an', 'saya', 'aku', 'bisa', 'boleh', 'mau', 'pak', 'bang', 'mas', 'om', 'unit', 'excavator', 'alat', 'tsb', 'tadi', 'juga',
  'unit', 'excavator', 'alat', 'tsb', 'tadi', 'juga', 'lagi', 'aja', 'saja', 'cara', 'baca', 'manual', 'lengkap', 'keseluruhan', 'full', 'semua', 'semuanya', 'seluruh', 'lembar', 'halaman', 'hal',
  'kelistrikan', 'listrik', 'electrical', 'elektrik', 'hidrolik', 'hydraulic', 'hidraulik', 'standard', 'standar', 'optional', 'opsional',
  'konektor', 'connector', 'soket', 'socket', 'pin', 'pinout', 'nomor', 'no', 'part', 'number', 'pn', 'p/n', 'komponen', 'component',
  'berapa', 'brp', 'gimana', 'bagaimana', 'kenapa', 'knp', 'apakah', 'cek', 'check', 'cara', 'how', 'what', 'which',
  'kerja', 'kerjanya', 'bekerja', 'prinsip', 'berfungsi', 'mekanisme', 'mekanismenya', 'alur', 'aliran',
  'terangkan', 'explain', 'works', 'operation', 'operational', 'principle',
  'urai', 'terurai', 'uraian', 'sparepart', 'spare', 'parts', 'katalog', 'catalog', 'dalaman', 'daleman', 'jeroan', 'inner',
  'harga', 'harganya', 'hargany', 'promo', 'promonya', 'promony', 'biaya', 'ongkos',
  'bongkar', 'membongkar', 'pembongkaran', 'bongkarnya', 'disassembly', 'overhaul', 'rakit', 'merakit', 'perakitan', 'assembly',
  'lepas', 'melepas', 'melepaskan', 'copot', 'mencopot', 'pasang', 'memasang', 'pemasangan', 'pasangnya', 'kembali', 'removal', 'remove',
  'install', 'installation', 'turunkan', 'ganti', 'mengganti', 'penggantian', 'replace',
  'langkah', 'langkahnya', 'prosedur', 'prosedurnya', 'procedure', 'step', 'steps', 'tes', 'test', 'uji', 'ukur', 'mengukur', 'pengukuran', 'measure', 'measurement', 'setting', 'setel',
  'menyetel', 'penyetelan', 'adjust', 'adjustment', 'kalibrasi', 'fault', 'code', 'kode', 'error', 'dtc', 'tombol', 'tombolnya', 'saklar',
  'pengecekan', 'pngecekan', 'pengecekannya', 'pengecekanny', 'ngecek', 'pemeriksaan', 'periksa', 'periksanya', 'pengetesan', 'pengujian', 'keunggulan', 'kelebihan',
]);
const STOP_PREFIX_RE = /^(?:gambar|gbr|gbar|gmbr|skema|diagram|foto|letak|posisi|lokasi|bentuk|tampil|tunjuk|kirim|lihat|liat|circuit|wiring|rangkaian|sirkuit|jalur|detail|data|info|penampang|potongan|konstruksi|struktur|prinsip|operasi|komponen|p?ngecek|pemeriksa)\w*$/;
const STOP_UMUM = new Set(['tidak', 'tdk', 'gk', 'mau', 'jalan', 'mati', 'hidup', 'nyala', 'rusak', 'normal', 'lemah', 'lambat', 'kenapa', 'gimana', 'gmn', 'gmna',
  'fungsi', 'fungsinya', 'kerja', 'standar', 'standart', 'nilai', 'ukur', 'ukuran', 'ganti', 'kondisi', 'saat', 'waktu', 'ketika', 'belum', 'masih', 'error',
  'trouble', 'problem', 'masalah', 'keluhan', 'bermasalah', 'sering', 'kadang', 'tiba', 'tolong', 'bantu', 'jelaskan', 'jelasin', 'dari', 'sampai', 'hingga',
  'antara', 'dengan', 'dgn', 'sama', 'tentang', 'soal', 'mengenai', 'akan', 'harus', 'perlu', 'gak', 'apakah', 'kalau', 'klo', 'kalo', 'jika', 'bila',
  'code', 'kode', 'fault', 'rpm', 'naik', 'turun', 'bocor', 'rembes', 'panas', 'overheat', 'susah', 'sulit', 'bunyi', 'getar', 'biasanya', 'gangguan', 'muncul',
  'begini', 'berikut', 'silakan', 'silahkan', 'maaf', 'halo', 'baik', 'oke', 'siap',
  'nama', 'namanya', 'sebutkan', 'disebut', 'artinya', 'istilah', 'kedip', 'berkedip', 'bukan', 'bukannya',
  'maksud', 'maksudnya', 'sekalian', 'mksd', 'reman', 'baru', 'bekas', 'original', 'asli']);
const GENERIK = new Set(['motor', 'sensor', 'switch', 'sw', 'valve', 'relay', 'pompa', 'pump', 'silinder', 'cylinder', 'solenoid', 'controller', 'filter', 'oil',
  'oli', 'tekanan', 'pressure', 'lampu', 'light', 'temp', 'suhu', 'spool', 'control', 'pilot', 'main', 'utama', 'engine', 'mesin', 'air', 'water', 'kabel',
  'konektor', 'unit', 'alarm', 'tombol', 'harness']);
const ALIAS: Array<[RegExp, string]> = [
  [/\b(?:ec\s*-?\s*motor|motor\s*gas|motor\s*governor|governor\s*motor|stepper\s*motor)\b/gi, 'stepping motor'],
  [/\b(?:lampu\s*(?:depan|kerja|sorot|utama|tembak)|head\s*lamps?|headlamps?|headlights?|work\s*lamps?)\b/gi, 'work light'],
  [/\b(?:dinamo\s*cas|cas\s*aki|pengisian\s*aki)\b/gi, 'alternator'],
  [/\b(?:n\s*-?\s*sensor|sensor\s*n|sensor\s*(?:rpm|putaran\s*(?:engine|mesin)))\b/gi, 'engine speed sensor'],
  [/\b(?:hm|hour\s*meter\w*|jam\s+kerja)\b/gi, 'hour meter'],
  [/\b(?:dinamo\s*stater|dinamo\s*starter|stater)\b/gi, 'starter'],
  [/\b(?:pompa\s*injeksi|bospom|supply\s*pump|pompa\s*solar|fuel\s*feed\s*pump)\b/gi, 'fuel feed'],
  [/\b(?:gate\s*lock|lock\s*lever|tuas\s*pengaman)\b/gi, 'pilot shut-off'],
  [/\b(?:sensor\s*udara\s*luar|suhu\s*udara\s*luar|ambient\s*temp\w*)\b/gi, 'open air'],
  [/\b(?:ground\s*line|kabel\s*massa|kabel\s*ground)\b/gi, 'gnd'],
  [/\b(?:relay|relai)\s*(\d{1,2})\s*[-–—]\s*(?:r\s*)?(\d{1,2})\b/gi, 'rear tray'],
  [/\b(?:relay|relai)\s*(\d{1,2})\b/gi, 'relay r$1'],
  [/\bosin\b/gi, 'opsi'],
];
const aliasKan = (text: string): string => ALIAS.reduce((s, [re, ganti]) => s.replace(re, ganti), text);
const HARGA_RE = /\b(?:harg\w*|hrg\w*|price|biaya|promo\w*|diskon|potongan|parts?\s*numb\w*|partnumb\w*|parts?\s*no\b|p\/n|nomor\s*parts?|kode\s*parts?|no\s*parts?)\b/i;
const SPEK_RE = /\b(?:berat\w*|weight|kapasitas\w*|capacity|spesifikasi|spec\w*|volume|dimensi|ukuran|isi\s+oli|liter)\b/i;
const STOP_EXTRA = new Set([
  'coba', 'cb', 'kasih', 'kasi', 'ksh', 'cari', 'carikan', 'cariin', 'dong', 'donk', 'deh', 'sih', 'nih', 'tuh', 'si', 'kok',
  'ga', 'gak', 'nggak', 'ngga', 'udah', 'udh', 'sudah', 'sdh', 'ad', 'sm', 'ama', 'sma', 'trs', 'trus', 'lalu', 'aj', 'ajah',
  'jg', 'jga', 'kya', 'kyk', 'kayak', 'spt', 'sprti', 'gtu', 'gitu', 'bkn', 'msh', 'blm', 'yg', 'dgn', 'utk', 'krn', 'karena', 'soalnya',
  'mna', 'mn', 'dmn', 'dmana', 'dmna', 'dimna', 'mane', 'brpa', 'apaan', 'nya', 'ny', 'dlm', 'dalam', 'pd', 'luar', 'kabin', 'ynit',
]);
const KONEKTOR_TYPO_RE = /^(?:komentor|konektro|konektr|konektornya|conector|konector|kontektor|konetor|konnektor)$/;
const isStop = (w: string): boolean => STOP.has(w) || STOP_EXTRA.has(w) || STOP_UMUM.has(w) || STOP_PREFIX_RE.test(w) || KONEKTOR_TYPO_RE.test(w);
const KATA_KETIK = ['gambar', 'kirim', 'kirimkan', 'saya', 'maksud', 'sekalian', 'data', 'pemasangan', 'pembongkaran', 'pelepasan', 'perakitan',
  'penggantian', 'carikan', 'tampilkan', 'tolong', 'dimana', 'letak', 'posisi', 'lokasi', 'fungsi', 'detail', 'gimana', 'bagaimana', 'cara', 'coba'];
const KATA_PENTING = new Set(['gambar', 'kirimkan', 'pemasangan', 'pembongkaran', 'sekalian', 'maksud']);
const KATA_ASLI = new Set(['kiri', 'kanan', 'dari', 'kata', 'mata', 'cari', 'kira', 'pasang', 'peralatan', 'pemanasan', 'pemasukan', 'pembakaran',
  'lokal', 'letup', 'detik', 'detil', 'fungi', 'sayap', 'saya', 'data', 'date', 'gamma', 'kit', 'seal', 'sayang', 'posisi', 'coba', 'cara']);
const kerangka = (w: string) => w.replace(/[aiueo]/g, '');
function jarak(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}
function betulkanKata(w: string): string {
  const kecil = w.toLowerCase();
  if (kecil.length < 2 || !/^[a-z]+$/.test(kecil) || KATA_ASLI.has(kecil) || KATA_KETIK.includes(kecil) || isStop(kecil)) return w;
  const akhir = kecil.length > 4 ? (/(?:nya|ny)$/.exec(kecil)?.[0] ?? '') : '';
  const inti = akhir ? kecil.slice(0, -akhir.length) : kecil;
  if (KATA_ASLI.has(inti) || KATA_KETIK.includes(inti)) return w;
  let best = '', nilai = 9;
  for (const kata of KATA_KETIK) {
    if (inti[0] !== kata[0]) continue;
    const sk = kerangka(inti), sc = kerangka(kata);
    let n = 9;
    if (sk.length >= 2 && sk === sc && inti.length < kata.length) n = 0;
    else if (inti.length >= 4 && jarak(inti, kata) <= 1) n = 1;
    else if (KATA_PENTING.has(kata) && sk.length >= 4 && jarak(sk, sc) <= 1) n = 2;
    if (n < nilai) { nilai = n; best = kata; }
  }
  return best ? `${best}${akhir ? 'nya' : ''}` : w;
}
export const normalisasiKetik = (text: string): string => text.replace(/[A-Za-z]+/g, betulkanKata);
const bersihkan = (text: string): string => aliasKan(normalisasiKetik(text));
const SINONIM: Record<string, string[]> = {
  pump: ['pompa'], pompa: ['pump'], silinder: ['cylinder'], cylinder: ['silinder'], tekanan: ['pressure'], pressure: ['tekanan', 'press'],
  kabel: ['wire'], sekring: ['fuse', 'sikring'], sikring: ['fuse', 'sekring'], fuse: ['sekring', 'sikring'], aki: ['battery', 'baterai'], baterai: ['battery'], battery: ['baterai', 'aki'],
  klakson: ['horn'], horn: ['klakson'], lampu: ['light'], light: ['lampu'], saklar: ['switch'], switch: ['saklar'],
  ecu: ['ecf', 'ecm'], ecm: ['ecf', 'ecu'], ecf: ['ecu', 'ecm'], selenoid: ['solenoid'], solenoid: ['selenoid'],
  ground: ['gnd', 'massa', 'earth'], massa: ['gnd', 'ground', 'earth'], gnd: ['ground', 'massa'],
  suhu: ['temp', 'temperature'], temp: ['suhu'], udara: ['air'], air: ['udara'], katup: ['valve', 'spool'], valve: ['katup'],
  kunci: ['key'], key: ['kunci'], kontak: ['switch'], oli: ['oil'], oil: ['oli'], injeksi: ['fuel', 'solar'],
  opsi: ['option', 'options', 'optional', 'opsional'], option: ['opsi', 'optional'], optional: ['opsi', 'option', 'opsional'], opsional: ['opsi', 'optional', 'option'],
};
const sinonimDari = (term: string): string[] => term.includes(' ') ? [] : (SINONIM[term] ?? []);
export const figureSearchTerms = (q: FigureQuery): string[] => [...new Set([...q.terms, ...q.terms.flatMap(sinonimDari)])].slice(0, 20);
const GENERIC_PART_KW = /^(?:gambar urai|exploded view|parts catalog|katalog part|sparepart|kit seal|seal kit.*)$/;
const groupOf = (c: FigureCandidate) => `${c.kategori}|${c.doc_name}|${c.title.replace(/\s+—\s+gambar urai.*$/, '')}`;
const MODEL_TOKEN_RE = /^(?:zx\d+[\w-]*|zw\d+[\w-]*|\d+g|5g|5a|kcm|60zv|hitachi|mf|usb|u)$/i;
const PN_TOKEN_RE = /^(?:#?\d{6,10}|[a-z]{1,3}\d{5,12}[a-z0-9]*|\d{4}-\d{4}(?:-\d{2})?)$/i;

const labelKey = (t: string) => norm(t.replace(/\s+·\s+.*$/, '').replace(/\s*\[\d+\/\d+\]/g, '').replace(/\s*\(\+.*$/, ''));
const norm = (s: string) => ` ${s.toLowerCase().replace(/[^0-9a-z]+/g, ' ').trim()} `;

export function wantsFigure(text: string): boolean { return FIGURE_INTENT_RE.test(normalisasiKetik(text)); }

function hintsOf(text: string): Hints {
  return {
    connector: /\b(?:konektor\w*|connector|soket|socket|pinout|pin\s*out|pin\s+\w+|housing|komentor|konektro|konector|conector|kontektor|konetor)\b/i.test(text),
    sheet: /\b(?:lengkap|keseluruhan|full|semua|seluruh|lembar|overview)\b/i.test(text),
    hydraulic: /\b(?:hidrolik|hydraulic|hidraulik|pompa|pump|silinder|cylinder|spool|control\s*valve|motor\s*(?:swing|travel)|pilot\s*valve|drift|anti\s*-?\s*drift|relief|regen\w*|holding\s*valve|check\s*valve|make\s*-?\s*up)\b/i.test(text),
    electrical: /\b(?:listrik|kelistrikan|electrical|elektrik|wiring|kabel|sekring|fuse|relay|sensor|switch|konektor|connector|harness|lampu|light|stepping|ecf|ecu|ecm|controller|alternator|starter|klakson|horn|wiper|aki|battery|baterai)\b/i.test(text),
    optional: /\b(?:optional|opsional|opsi|options?|breaker|attachment|att\b|aux)/i.test(text),
    exploded: /\b(?:exploded|urai\w*|parts?\s*catalog|katalog)\b/i.test(text),
    letak: /\b(?:letak\w*|lokasi\w*|posisi\w*|dimana|di\s+mana|dmn|dmana|dmna|dimna|mana\s+letak\w*|layout)\b/i.test(text),
    kerja: /\b(?:cara\s+kerja\w*|kerjanya|fungsi\w*|prinsip|operasi\w*|operation|penampang|potongan|konstruksi|struktur|cross\s*section|bagian\s+dalam|isi\s+dalam|mekanisme\w*|alur\s+oli|aliran\s+oli)\b/i.test(text),
    wiring: /\b(?:wiring\w*|kabel\w*|harness|pin\w*|circuit\w*|rangkaian\w*|sirkuit\w*|jalur\w*|skema\w*|schematic\w*|konektor\w*|connector)\b/i.test(text),
    parts: /\b(?:spare\s*part\w*|sparepart\w*|parts?\s*(?:number|no\b)|nomor\s+part|no\.?\s*part|p\/n|pn|seal\s*kit|kit\s*seal|o-?ring|exploded|urai\w*|katalog|catalog|dalaman|daleman|jeroan|inner\s*(?:part\w*|komponen\w*)?|komponen\s+dalam|isi\s+dalam)\b/i.test(text)
      || figurePartNumbers(text).length > 0,
    procedure: PROC_RE.test(text) && !(UPKEEP_RE.test(text) && !/\b(?:bongkar\w*|membongkar|disassembl\w*|overhaul|rakit|merakit|assembl\w*|lepas|melepas\w*|copot\w*|removal|install\w*)\b/i.test(text)),
    procType: /\b(?:bongkar\w*|membongkar|pembongkaran|disassembl\w*|overhaul)\b/i.test(text) ? 'Disassembly'
      : /\b(?:rakit|merakit|perakitan|assembl\w*|pasang\s+kembali)\b/i.test(text) ? 'Assembly'
      : /\b(?:lepas|melepas\w*|copot\w*|removal|remove|turunkan|install\w*)\b/i.test(text) ? 'Removal and Installation'
      : /\b(?:pasang\w*|memasang|pemasangan)\b/i.test(text) ? 'Pemasangan' : '',
    test: TEST_RE.test(text),
    fault: FAULT_RE_Q.test(text),
    photo: /\b(?:foto\w*|photo\w*|penampakan\w*|wujud\w*|seperti\s+apa|kayak\s+apa|kaya\s+apa|tampak\s+(?:depan|samping|belakang|atas)|desain\w*|design|keunggulan\w*|kelebihan\w*)\b/i.test(text),
    spec: /\b(?:spesifikasi|spek|spec\w*|dimensi\w*|ukuran\s+unit|working\s+range|jangkauan\w*|kedalaman\s+gali|kapasitas\s+angkat|lifting\s+capacit\w*|berat\s+operasi|operating\s+weight|ground\s+pressure|perlengkapan\s+standar)\b/i.test(text),
    upkeep: UPKEEP_RE.test(text) && !/\b(?:letak\w*|posisi\w*|lokasi\w*|dimana|di\s+mana|where|wiring\w*|skema\w*|schematic\w*|circuit\w*|rangkaian\w*|sirkuit\w*|konektor\w*|connector)\b/i.test(text),
    operate: /\b(?:cara\s+(?:pakai|menggunakan|mengoperasikan|operasi\w*|menghidupkan|menyalakan|mematikan|mengatur|atur)|tombol\w*|switch|saklar|layar|menu|mode\s+kerja|work\s+mode|setting\s+monitor|jam\s+kerja|hour\s+meter|towing|derek|trailer)\b/i.test(text),
    gejala: /\b(?:kedip\w*|berkedip|mati|tidak|tdk|gak|ga|nggak|ngga|ndak|lemah|lambat|bocor|rembes|panas|overheat|macet|bunyi|getar|error|trouble|rusak|drop|ngedrop|hilang)\b/i.test(text),
  };
}

export function figureTerms(text: string): string[] {
  const words = bersihkan(text).toLowerCase()
    .replace(/[“”"'`?!,;:()[\]{}]/g, ' ')
    .split(/\s+/)
    .map(w => w.replace(/^[^0-9a-z#]+|[^0-9a-z]+$/g, ''))
    .filter(Boolean);
  const allowFaultNum = VISUAL_WORD_RE.test(text) && FAULT_RE_Q.test(text);
  const keep = words
    .filter(w => !isStop(w) && !isStop(w.replace(/nya$|ny$/i, '')) && !MODEL_TOKEN_RE.test(w) && !PN_TOKEN_RE.test(w) && !(allowFaultNum ? /^\d{1,3}(?:-\d+)*$/ : /^\d+(?:-\d+)*$/).test(w) && !w.split('-').every(isStop) && w.length >= 2)
    .map(w => { const s = w.replace(/(?:nya|ny)$/i, ''); return s.length >= 3 && !PN_TOKEN_RE.test(w) ? s : w; });
  const out: string[] = [];
  for (const w of keep) if (!out.includes(w)) out.push(w);
  for (let i = 0; i + 1 < keep.length; i++) {
    const bi = `${keep[i]} ${keep[i + 1]}`;
    if (!out.includes(bi)) out.push(bi);
  }
  const raw = text.replace(/[“”"'`?!,;:()[\]{}]/g, ' ').split(/\s+/).filter(Boolean);
  for (let i = 1; i < raw.length; i++) {
    if (/^[A-H]$/.test(raw[i])) {
      const prev = raw[i - 1].toLowerCase().replace(/[^0-9a-z]+/g, '');
      if (keep.includes(prev)) out.unshift(`${prev} ${raw[i].toLowerCase()}`);
    }
  }
  return [...new Set(out)].slice(0, 12);
}

export function figurePartNumbers(text: string): string[] {
  const out: string[] = [];
  const six = /\b(?:part\w*|pn|p\/n|sparepart\w*|nomor|no\.?\s*part|kode)\b/i.test(text) ? '|\\d{6}' : '';
  const re = new RegExp(`#?\\b(\\d{7,10}|[A-Z]{1,3}\\d{5,12}[A-Z0-9]*|\\d{4}-\\d{4}(?:-\\d{2})?${six})\\b`, 'g');
  for (const m of text.toUpperCase().matchAll(re)) {
    const pn = m[1].replace(/[^0-9A-Z]/g, '');
    if (!/^(?:ZX|ZW)\d/.test(pn) && !out.includes(pn)) out.push(pn);
  }
  return out.slice(0, 6);
}

const FOLLOWUP_BARE_RE = /^(?:(?:cek|coba|cb|cari)\s*(?:lagi|lg|ulang)|ulang\w*)[\s.!?]*$/i;

function rencanaJawaban(history: Message[], hints: Hints): FigureQuery | null {
  const lastAsst = [...history].reverse().find(m => m.role === 'assistant')?.content.slice(0, 600) ?? '';
  if (!lastAsst) return null;
  const pn = figurePartNumbers(lastAsst);
  const t = figureTerms(lastAsst).filter(w => !w.split(' ').every(x => GENERIK.has(x) || GENERIK.has(x.replace(/nya$|ny$/i, '')))).slice(0, 6);
  if (!pn.length && !t.length) return null;
  const h = hintsOf(aliasKan(lastAsst));
  return { trigger: 'followup', terms: t, partNumbers: pn, hints: { ...h, connector: h.connector || hints.connector, sheet: h.sheet || hints.sheet, test: h.test || hints.test, procedure: h.procedure || hints.procedure, procType: h.procType || hints.procType, exploded: h.exploded || hints.exploded, photo: h.photo || hints.photo }, asked: true, fallback: lembarCadangan(h, true, lastAsst) };
}

const LANJUTAN_RE = /\b(?:maksud\w*|bukan|yang|yg|itu|tsb|tadi|juga|jg|nya|ny)\b|\w(?:nya|ny)\b/i;
const NIAT_KEYS = ['procedure', 'procType', 'kerja', 'letak', 'parts', 'exploded', 'test', 'fault', 'connector', 'wiring', 'photo', 'spec', 'upkeep', 'operate'] as const;
const NIAT_KUAT = ['procedure', 'kerja', 'letak', 'parts', 'exploded', 'test', 'fault', 'photo', 'spec', 'upkeep', 'operate'] as const;

export function planFigureQuery(asli: string, history: Message[], autoOnPn = false, auto = false, kedalaman = 0): FigureQuery | null {
  const p = planInti(asli, history, autoOnPn, auto, kedalaman);
  if (!p || p.trigger === 'followup' || p.partNumbers.length) return p;
  const text = bersihkan(asli);
  if (text.split(/\s+/).filter(Boolean).length > 6 || /\b(?:tidak|tdk|gak|ga|nggak|ngga|ndak|mati|lemah|lambat|bocor|panas)\b/i.test(text)) return p;
  const prevUser = [...history].reverse().find(m => m.role === 'user')?.content;
  if (!prevUser) return p;
  const prev = planInti(prevUser, [], autoOnPn, true);
  if (!prev || (!prev.terms.length && !prev.partNumbers.length)) return p;
  const punyaInti = p.terms.some(t => t.includes(' ') || !GENERIK.has(t));
  const niatKuat = NIAT_KUAT.some(k => p.hints[k]);
  if (punyaInti) {
    if (niatKuat || !LANJUTAN_RE.test(text)) return p;
    const hints = { ...p.hints };
    for (const k of NIAT_KEYS) if (prev.hints[k]) (hints as unknown as Record<string, unknown>)[k] = prev.hints[k];
    const tambahan = prev.terms.filter(t => !t.includes(' ') && !p.terms.includes(t));
    return { ...p, terms: [...p.terms, ...tambahan].slice(0, 12), hints };
  }
  if (niatKuat) return p;
  const hints: Hints = { ...prev.hints };
  for (const [k, v] of Object.entries(p.hints)) if (v) (hints as unknown as Record<string, unknown>)[k] = v;
  return { ...p, terms: [...new Set([...prev.terms, ...p.terms])].slice(0, 12), partNumbers: prev.partNumbers, hints, groups: prev.groups };
}

function rencanaPesan(history: Message[], idx: number, kedalaman: number): FigureQuery | null {
  const m = history[idx];
  return m && kedalaman < 2 ? planFigureQuery(m.content, history.slice(0, idx), false, true, kedalaman + 1) : null;
}

function planInti(asli: string, history: Message[], autoOnPn = false, auto = false, kedalaman = 0): FigureQuery | null {
  const text = bersihkan(asli);
  const pns = figurePartNumbers(text);
  const terms = focusTerms(text);
  const hints = hintsOf(text);
  const groups = kelompok(text);
  const lastUser = [...history].reverse().find(m => m.role === 'user')?.content ?? '';
  const redoAfterVisual = FOLLOWUP_BARE_RE.test(text.trim()) && (wantsFigure(bersihkan(lastUser)) || FOLLOWUP_RE.test(bersihkan(lastUser).trim()));
  if (FOLLOWUP_RE.test(text.trim()) || redoAfterVisual || (wantsFigure(text) && terms.length === 0 && pns.length === 0 && !hints.photo && !hints.spec && !hints.sheet)) {
    const prev = history.map((m, idx) => ({ m, idx })).reverse().filter(({ m }) => m.role === 'user')
      .filter(({ m }) => !FOLLOWUP_RE.test(bersihkan(m.content).trim()) && !FOLLOWUP_BARE_RE.test(bersihkan(m.content).trim()))
      .slice(0, 3);
    let bestUser: FigureQuery | null = null;
    for (const { m, idx } of prev) {
      const p = m.content;
      const warisan = rencanaPesan(history, idx, kedalaman);
      const t = warisan?.terms.length ? warisan.terms : figureTerms(p);
      const pn = warisan?.partNumbers.length ? warisan.partNumbers : figurePartNumbers(p);
      if (t.length || pn.length) {
        const h = warisan?.hints ?? hintsOf(bersihkan(p));
        const qUser: FigureQuery = { trigger: 'followup', terms: t, partNumbers: pn, hints: { ...h, connector: h.connector || hints.connector, sheet: h.sheet || hints.sheet, test: h.test || hints.test, procedure: h.procedure || hints.procedure, procType: h.procType || hints.procType, exploded: h.exploded || hints.exploded, photo: h.photo || hints.photo }, asked: true, fallback: lembarCadangan(h, true, p), groups: kelompok(bersihkan(p)) };
        if (pn.length || t.some(w => !w.includes(' ') && !GENERIK.has(w))) {
          const alt = rencanaJawaban(history, hints);
          return alt ? { ...qUser, alt } : qUser;
        }
        bestUser ??= qUser;
      }
    }
    const dariJawaban = rencanaJawaban(history, hints);
    if (dariJawaban && (dariJawaban.partNumbers.length || !bestUser)) return dariJawaban;
    if (bestUser) return dariJawaban ? { ...bestUser, alt: dariJawaban } : bestUser;
    if (FOLLOWUP_RE.test(text.trim()) || redoAfterVisual) return null;
  }
  if (HARGA_RE.test(text) && !VISUAL_WORD_RE.test(text) && !(autoOnPn && pns.length)) return null;
  if (wantsFigure(text) || hints.connector) {
    if (!terms.length && !pns.length && (hints.photo || hints.spec)) {
      return { trigger: 'explicit', terms: ['brosur'], partNumbers: [], hints, asked: true };
    }
    if (!terms.length && !pns.length) {
      if (!VISUAL_WORD_RE.test(text) || hints.hydraulic === hints.electrical) return null;
      return { trigger: 'explicit', terms: [hints.hydraulic ? 'hidrolik' : 'listrik'], partNumbers: [], hints: { ...hints, sheet: true }, asked: true };
    }
    return { trigger: 'explicit', terms, partNumbers: pns, hints, asked: VISUAL_WORD_RE.test(text), fallback: lembarCadangan(hints, VISUAL_WORD_RE.test(text), text), groups };
  }
  if (autoOnPn && pns.length) return { trigger: 'pn_auto', terms: [], partNumbers: pns, hints, asked: false };
  if (auto && terms.length && !HARGA_RE.test(text) && !SPEK_RE.test(text)) return { trigger: 'auto', terms, partNumbers: [], hints, asked: false };
  return null;
}

function kelompok(text: string): string[][] | undefined {
  const bagian = text.split(/\s(?:ke|dan|&|sampai|hingga|to|with|dengan|dgn|sama|vs)\s|,{2,}/i).map(figureTerms).filter(g => g.length);
  return bagian.length >= 2 ? bagian.slice(0, 3) : undefined;
}

function lembarCadangan(h: Hints, asked: boolean, text: string): 'hidrolik' | 'listrik' | undefined {
  if (h.connector || h.exploded) return undefined;
  if (!asked && !/\b(?:circuit|rangkaian|sirkuit)\b/i.test(text)) return undefined;
  if (h.hydraulic && !h.electrical) return 'hidrolik';
  if (h.electrical && !h.hydraulic && asked) return 'listrik';
  return undefined;
}

function focusTerms(text: string): string[] {
  const all = figureTerms(text);
  if (all.filter(t => !t.includes(' ')).length <= 3) return all;
  const re = new RegExp(FIGURE_INTENT_RE.source, 'gi');
  let last: RegExpExecArray | null = null;
  for (let m = re.exec(text); m; m = re.exec(text)) last = m;
  const tail = last ? figureTerms(text.slice(last.index + last[0].length)) : [];
  return tail.length ? tail : all;
}

function bestEntry(entries: string[], terms: string[]): string {
  let best = '', n = -1;
  for (const e of entries) {
    const h = norm(e);
    const k = terms.filter(t => covered(t, h)).length;
    if (k > n) { best = h; n = k; }
  }
  return best;
}

function covered(term: string, hay: string): boolean {
  if (hay.includes(norm(term))) return true;
  if (term.length >= 4 && !term.includes(' ') && hay.includes(norm(`${term}s`))) return true;
  return sinonimDari(term).some(s => hay.includes(norm(s)) || (s.length >= 4 && !s.includes(' ') && hay.includes(norm(`${s}s`))));
}

interface Scored { c: FigureCandidate; score: number; key: string }

const POSISI = new Set(['kiri', 'kanan', 'depan', 'belakang', 'atas', 'bawah', 'sebelah', 'sisi', 'left', 'right', 'front', 'rear']);
const KATA_EN = new Set(['between', 'with', 'from', 'into', 'onto', 'using', 'used', 'the', 'and', 'for', 'that', 'then', 'when', 'while',
  'during', 'after', 'before', 'are', 'not', 'all', 'each', 'both', 'only', 'equipped', 'refer', 'specified', 'other', 'others']);
const judulRingkas = (title: string): string => title.replace(/\s+·\s+.*$/, '').replace(/\s+—\s+langkah\s+\d+:.*?(?=\s\([^()]*\)\s*$|$)/i, '').replace(/\s*\[\d+\/\d+\]/g, '');
const intiJudul = (title: string): string[] => figureTerms(judulRingkas(title))
  .filter(t => !t.includes(' ') && !GENERIK.has(t) && !KATA_EN.has(t) && t.length >= 3 && !/^\d/.test(t));
const semuaJudul = (title: string): string[] => figureTerms(judulRingkas(title)).filter(t => !t.includes(' ') && !KATA_EN.has(t) && t.length >= 3 && !/^\d/.test(t));
const chipKey = (title: string): string => norm(judulRingkas(title).split(/\s+—\s+/)[0].replace(/\s*\(\+.*$/, ''));

function tidakSesuaiNiat(q: FigureQuery, c: FigureCandidate): boolean {
  const buku = c.kategori === KATEGORI_OPERATOR || c.kategori === KATEGORI_BROCHURE;
  if (c.kind === 'photo' && !q.hints.photo && (q.hints.connector || q.hints.wiring || q.hints.kerja || q.hints.procedure || q.hints.gejala)) return true;
  if (buku && q.hints.connector) return true;
  if (buku && q.hints.wiring && !q.hints.operate && !q.hints.upkeep && !q.hints.photo && !q.hints.spec) return true;
  if (q.trigger === 'auto' && q.hints.gejala && c.kategori !== KATEGORI_TROUBLESHOOTING
    && !/operational principle/i.test(c.kategori ?? '') && !/circuit/i.test(c.kategori)) return true;
  return false;
}
const MODEL_JUDUL_RE = /\bZX\s?(\d{2,3})[A-Z]*(?:-\d[A-Z])?\b/gi;

function unitLain(title: string, model?: string): boolean {
  const asal = /^ZX(\d{2,3})/i.exec(model ?? '')?.[1];
  if (!asal) return false;
  const disebut = [...title.matchAll(MODEL_JUDUL_RE)].map(m => m[1]);
  return disebut.length > 0 && !disebut.includes(asal);
}

export interface KonteksGambar { teks: string; jawaban?: string }

export function konteksDariRag(rag: string): string {
  return [...rag.matchAll(/^(?:Section|Chapter|Topic):\s*([^\n]+)/gim)].slice(0, 6).map(m => m[1]).join('\n');
}

export function selectFigures(q: FigureQuery, cands: FigureCandidate[], konteks?: KonteksGambar): FigureResult {
  const base: FigureResult = { trigger: q.trigger, figures: [], more: [] };
  if (!cands.length) return { ...base, reason: 'no_match' };
  const ctxN = konteks ? norm(bersihkan(`${konteks.teks}\n${konteks.jawaban ?? ''}`)) : '';
  const teksN = konteks ? norm(bersihkan(konteks.teks)) : '';
  const jawabN = konteks?.jawaban ? norm(bersihkan(konteks.jawaban)) : '';

  const pnHits = cands.filter(c => c.pn_hit);
  const pnGroups = new Set(pnHits.map(groupOf)).size;
  const pnKeys = q.partNumbers.map(p => ` ${p.toLowerCase()} `);
  const itemsOf = new Map<string, string[]>();
  const partsCtx = !!(q.hints.exploded || q.hints.parts);
  const allSingles = q.terms.filter(t => !t.includes(' '));
  const singles = allSingles.filter(t => !VARIANT_WORDS.has(t));
  const variants = allSingles.filter(t => VARIANT_WORDS.has(t));
  const phrases = q.terms.filter(t => t.includes(' '));
  const variantPhrases = phrases.map(p => p.match(/^([0-9a-z]+) ([a-h])$/)).filter((m): m is RegExpMatchArray => !!m).map(m => [m[1], m[2]] as const);
  const coreSingles = singles.filter(t => !GENERIK.has(t));
  const scored: Scored[] = [];
  const sebagian: Array<{ c: FigureCandidate; cov: number }> = [];
  for (const c of cands) {
    if (c.kind !== 'photo' && unitLain(c.title, q.model)) continue;
    if (!c.pn_hit && tidakSesuaiNiat(q, c)) continue;
    const primary = norm(c.title.replace(/\s*\(\+.*$/, '').replace(/\s+[—-]\s+Hidrolik.*$/, ''));
    const isLayout = c.keywords.includes('letak komponen');
    let hay = isLayout
      ? bestEntry([c.title, ...c.keywords], singles)
      : norm(`${c.title} ${c.keywords.join(' ')} ${c.fig_code ?? ''}`);
    if (c.kind === 'exploded' && c.legend) {
      const entries = c.legend.split(/;\s+/);
      const assyHay = norm(`${c.title} ${c.keywords.filter(k => !GENERIC_PART_KW.test(k)).join(' ')} ${c.fig_code ?? ''}`);
      const rem = singles.filter(t => !covered(t, assyHay));
      const found = entries.filter(e => pnKeys.some(k => norm(e).includes(k))
        || (rem.length > 0 && rem.every(t => covered(t, norm(e)))));
      if (rem.length) hay = `${hay}${bestEntry(entries, rem)}`;
      if (found.length) itemsOf.set(c.storage_path, found.slice(0, 4).map(e => e.slice(0, 160)));
    }
    const capClean = isLayout ? '' : norm((c.caption || '').replace(/Label di gambar:[^.]*\./gi, ''));
    const hit = singles.filter(t => covered(t, hay));
    const hitCap = isLayout ? hit : singles.filter(t => covered(t, hay) || covered(t, capClean));
    const coverage = singles.length ? hit.length / singles.length : 0;
    const phraseHit = phrases.filter(p => covered(p, hay)).length;
    const primaryHit = singles.filter(t => covered(t, primary)).length;
    const isHyd = /hidrolik|hydraulic/i.test(c.title);
    const isOptional = /optional/i.test(c.title);
    const isOp = /operational principle/i.test(c.kategori ?? '');
    const isLogic = isOp && /\((?:control system|controller)\)/i.test(c.title);
    let accept = false;
    let score = 0;
    if (c.pn_hit && pnGroups <= MAX_FIGURES) { accept = true; score += 20; }
    const phraseHitEarly = phrases.some(p => covered(p, hay));
    const coreAllHit = coreSingles.length > 0 && coreSingles.every(t => covered(t, hay));
    const someCoreHit = coreSingles.length === 0 || coreSingles.some(t => covered(t, hay));
    if (singles.length && (
      coverage === 1
      || (!isLayout && singles.length >= 2 && hit.length >= 1 && hitCap.length === singles.length)
      || (!isLayout && coreAllHit && hit.length >= 2)
      || (!isLayout && singles.length >= 3 && hit.length >= 2 && coverage >= 0.65 && someCoreHit)
    )) {
      accept = true; score += coverage * 10;
    }
    if (!accept && c.cos_sim != null && ((q.asked && c.cos_sim >= 0.72) || (c.cos_sim >= MIN_COS && (c.lex_rank > 0 || c.trgm_sim >= 0.6)))) {
      accept = true; score += c.cos_sim * 8;
    }
    if (variantPhrases.some(([base, letter]) => {
      const m = norm(c.title).match(new RegExp(` ${base} ([a-h]) `));
      return m !== null && m[1] !== letter;
    })) accept = false;
    if (q.hints.exploded && c.kind !== 'exploded') accept = false;
    if (accept && !c.pn_hit && singles.length && coreSingles.length === 0 && !phraseHitEarly && primaryHit === 0 && !(isLayout && q.hints.letak)) accept = false;
    if (accept && isOp && !c.pn_hit && phrases.length && !phraseHitEarly && primaryHit < singles.length) accept = false;
    if (q.trigger === 'auto' && !c.pn_hit) {
      const tegas = coverage === 1 && singles.length > 0 && (phraseHitEarly || singles.some(t => !GENERIK.has(t)));
      const kindOk = c.kind === 'component' || c.kind === 'connector' || (partsCtx && c.kind === 'exploded');
      if (!tegas || !kindOk) accept = false;
    }
    const intiC = konteks ? intiJudul(c.title) : [];
    const judulInti = intiC.length ? intiC : konteks ? semuaJudul(c.title) : [];
    const ctxHit = konteks ? judulInti.filter(t => covered(t, ctxN)).length : 0;
    const teksHit = konteks ? judulInti.filter(t => covered(t, teksN)).length : 0;
    const jawabHit = konteks?.jawaban ? judulInti.filter(t => covered(t, jawabN)).length : 0;
    if (konteks?.jawaban && q.trigger === 'auto' && !c.pn_hit && !jawabHit) accept = false;
    if (!accept) {
      const coreChip = coreSingles.filter(t => !POSISI.has(t));
      const coreHit = coreChip.filter(t => hit.includes(t)).length;
      const coreCukup = coreChip.length <= 2 ? coreHit === coreChip.length : coreHit / coreChip.length >= 0.66;
      const ctxOk = !konteks || ctxHit > 0;
      if (coverage >= 0.5 && coreCukup && ctxOk && hit.some(t => !GENERIK.has(t) && covered(t, primary)) && singles.every(t => !GENERIK.has(t) || hit.includes(t)) && (c.kind === 'component' || c.kind === 'connector') && !q.hints.exploded && !(isLogic && !q.hints.kerja)) sebagian.push({ c, cov: coverage });
      continue;
    }
    if (konteks) score += Math.min(teksHit, 2) * 0.8 + Math.min(jawabHit, 2) * 0.25;
    score += phraseHit * 2 + primaryHit * 1.5 + Math.min(c.lex_rank, 1) + variants.filter(v => covered(v, hay)).length;
    if (c.kind === 'connector') score += q.hints.connector ? 4 : -1;
    else if (c.kind === 'component') score += q.hints.connector ? 0 : 2;
    else if (c.kind === 'exploded') score += (partsCtx || itemsOf.has(c.storage_path)) ? 4 : -4;
    else if (c.kind === 'sheet') score += q.hints.sheet ? 5 : -3;
    else if (c.kind === 'tile') score += q.hints.sheet ? 1 : -2;
    else if (c.kind === 'photo') score += q.hints.photo ? 5 + (q.terms.includes('brosur') && /tampak samping|sampul brosur|pembuka brosur/i.test(c.title) ? 1.5 : 0) : 0;
    if (isOp) {
      if (q.hints.connector || q.hints.wiring) score -= 4;
      if (q.hints.letak && !q.hints.connector) score += isLayout ? 3 : -1;
      else if (isLayout && !q.hints.letak) score -= 3;
      if (/^Outline\b/i.test(c.title)) score += 0.5;
      if (q.hints.kerja && !isLayout) score += 2;
      if (isLogic && !q.hints.kerja) score -= 2;
    } else if (/circuit/i.test(c.kategori)) {
      if (q.hints.hydraulic && !q.hints.electrical && !isHyd) score -= 3;
      if (q.hints.electrical && !q.hints.hydraulic && isHyd) score -= 3;
      if (q.hints.kerja && !q.hints.wiring && !q.hints.connector) score -= 1;
    }
    const isWorkshop = c.kategori === KATEGORI_WORKSHOP;
    if (isWorkshop) {
      score += q.hints.procedure ? 4 : -3;
      if (q.hints.procType) {
        const cocok = q.hints.procType === 'Pemasangan'
          ? /^(?:Assembly|Installation)\b/.test(c.title) || / — Installation\b/.test(c.title)
          : c.title.startsWith(q.hints.procType) || (q.hints.procType === 'Removal and Installation' && / — (?:Removal|Installation)\b/.test(c.title));
        score += cocok ? 2 : -1.5;
      }
    }
    if (c.kategori === KATEGORI_TROUBLESHOOTING && (q.hints.test || q.hints.fault)) score += 3;
    if (q.hints.spec) score += c.kategori === KATEGORI_BROCHURE && c.kind === 'sheet' ? 8 : c.kategori === KATEGORI_OPERATOR ? 2 : 0;
    if (c.kategori === KATEGORI_OPERATOR) {
      score += (q.hints.upkeep ? 3 : 0) + (q.hints.operate ? 2 : 0);
      if ((q.hints.kerja || q.hints.wiring || q.hints.connector) && !q.hints.upkeep && !q.hints.operate) score -= 3;
      if (q.hints.hydraulic && /hydraulic|hidrolik/i.test(`${c.title} ${c.keywords.join(' ')}`)) score += 2.5;
      else if (q.hints.hydraulic && /\bB\.\s*ENGINE\b|engine oil/i.test(c.title)) score -= 2.5;
    }
    if (q.hints.upkeep && !isOp && !isHyd && !isWorkshop && c.kategori !== KATEGORI_OPERATOR && c.kategori !== KATEGORI_BROCHURE && !q.hints.electrical) score -= 2;
    if (isOptional && !q.hints.optional) score -= 1.5;
    if (/\b(?:alarm|buzzer)\b/i.test(c.title) && !/\b(?:alarm|buzzer)\b/i.test(q.terms.join(' '))) score -= 0.5;
    score -= Math.min(0.15, c.title.length / 2000);
    const key = primary.replace(/\s+(standard|optional)\s*$/, '');
    scored.push({ c, score, key });
  }

  const usulSebagian = (): ManualFigureRef[] => {
    const kunci = new Set<string>();
    return sebagian.sort((a, b) => b.cov - a.cov || a.c.title.length - b.c.title.length || a.c.title.localeCompare(b.c.title))
      .filter(({ c }) => { const k = labelKey(c.title); if (kunci.has(k)) return false; kunci.add(k); return true; })
      .slice(0, MAX_SUGGESTIONS).map(({ c }) => toRef(c));
  };
  if (!scored.length) {
    if (pnGroups > MAX_FIGURES) return { ...base, reason: 'pn_ambiguous', pnAmbiguousCount: pnGroups };
    const usul = usulSebagian().filter(f => q.hints.optional || !/optional/i.test(f.title));
    return { ...base, reason: 'no_match', ...(usul.length ? { suggestions: usul } : {}) };
  }
  scored.sort((a, b) => b.score - a.score || a.c.title.localeCompare(b.c.title));
  const top = scored[0].score;
  const isPhotoGallery = !!q.hints.photo && scored[0].c.kind === 'photo';
  const maxPick = q.trigger === 'auto' ? 1 : isPhotoGallery ? MAX_PHOTO_FIGURES : MAX_FIGURES;
  const maxDrop = isPhotoGallery ? 4.5 : 2.5;
  const picked: Scored[] = [];
  const more: string[] = [];
  const sisa: FigureCandidate[] = [];
  const backup = (c: FigureCandidate) => (c.kind === 'exploded' && !partsCtx) || (c.kategori === KATEGORI_WORKSHOP && !q.hints.procedure);
  const other = (q.trigger === 'auto' || isPhotoGallery) ? undefined : scored.find(s => s.c.kategori !== scored[0].c.kategori && s.score >= top - 4 && !backup(s.c));
  for (const s of scored) {
    if (isPhotoGallery && s.c.kind !== 'photo') continue;
    if (s.score < top - maxDrop && s !== other) continue;
    if (picked.some(p => p.key === s.key || p.c.storage_path === s.c.storage_path)) continue;
    if (picked.length === 1 && other && s !== other && !picked.includes(other)) {
      picked.push(other);
      more.push(s.c.title);
      continue;
    }
    if (picked.length < maxPick) picked.push(s); else if (s.score >= top - maxDrop) { more.push(s.c.title); sisa.push(s.c); }
  }
  const altExp = !isPhotoGallery && !partsCtx && !picked.some(p => p.c.kind === 'exploded') ? scored.find(x => x.c.kind === 'exploded') : undefined;
  const altWs = !isPhotoGallery && !q.hints.procedure && !picked.some(p => p.c.kategori === KATEGORI_WORKSHOP) ? scored.find(x => x.c.kategori === KATEGORI_WORKSHOP) : undefined;
  for (const alt of [altWs, altExp]) if (alt && !more.includes(alt.c.title)) more.unshift(alt.c.title);
  const dipakai = new Set(picked.map(p => p.c.storage_path));
  const labelDipakai = new Set(picked.map(p => labelKey(p.c.title)));
  const usul = isPhotoGallery
    ? []
    : [...(altExp ? [toRef(altExp.c)] : []), ...sisa.map(toRef), ...usulSebagian()]
        .filter((f, i, a) => f.kind !== 'photo' && !dipakai.has(f.storagePath) && !labelDipakai.has(labelKey(f.title)) && a.findIndex(x => chipKey(x.title) === chipKey(f.title)) === i && (q.hints.optional || !/optional/i.test(f.title)))
        .slice(0, MAX_SUGGESTIONS);
  const items = [...new Set(picked.flatMap(({ c }) => itemsOf.get(c.storage_path) ?? []))].slice(0, 6);
  return {
    ...base,
    figures: picked.map(({ c }) => toRef(c)),
    more: more.slice(0, 8),
    ...(usul.length ? { suggestions: usul } : {}),
    ...(items.length ? { items } : {}),
  };
}

function toRef(c: FigureCandidate): ManualFigureRef {
  return {
    id: c.id,
    title: c.title,
    kind: c.kind as ManualFigureRef['kind'],
    ...(c.fig_code ? { figCode: c.fig_code } : {}),
    docName: c.doc_name,
    kategori: c.kategori,
    pageNum: c.page_num,
    storagePath: c.storage_path,
    ...(c.part_numbers?.length ? { partNumbers: c.part_numbers.slice(0, 12) } : {}),
    width: c.width,
    height: c.height,
    ...(Array.isArray(c.focus) && c.focus.length ? { focus: c.focus.slice(0, 8) } : {}),
    ...(c.legend ? { legend: c.legend.slice(0, 2000) } : {}),
  };
}

const KOLOM_GAMBAR = 'id, kind, title, fig_code, doc_name, kategori, page_num, storage_path, part_numbers, keywords, caption, width, height, focus, legend';

async function ambilLembar(model: string, optional: boolean, jenis: 'hidrolik' | 'listrik' = 'hidrolik'): Promise<FigureCandidate | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const kueri = deps().supabase.from('manual_figures').select(KOLOM_GAMBAR)
      .eq('model', model).eq('kind', 'sheet').eq('enabled', true)
      .ilike('title', jenis === 'hidrolik' ? '%Hydraulic Circuit Diagram%' : '%Electrical Circuit Diagram%').limit(4);
    const res = await Promise.race([Promise.resolve(kueri), new Promise<'timeout'>(r => { timer = setTimeout(() => r('timeout'), FIGURE_TIMEOUT_MS); })]);
    if (res === 'timeout' || (res as { error: unknown }).error) return null;
    const rows = ((res as { data: FigureCandidate[] | null }).data ?? []);
    const pilih = rows.find(r => /optional/i.test(r.title) === optional) ?? rows[0];
    return pilih ?? null;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function rpcTerms(q: FigureQuery, extraTerms: string[] = q.terms): string[] {
  const t = [...extraTerms];
  const niatLain = q.hints.kerja || q.hints.letak || q.hints.procedure || q.hints.test || q.hints.connector || q.hints.wiring;
  if ((q.hints.exploded || (q.hints.parts && !niatLain)) && !t.includes('gambar urai')) t.push('gambar urai');
  if (q.hints.procedure) t.push(RPC_WORKSHOP);
  const procKw = { Disassembly: 'bongkar', Assembly: 'perakitan', 'Removal and Installation': 'lepas pasang', Pemasangan: 'perakitan' } as const;
  if (q.hints.procType) t.push(procKw[q.hints.procType]);
  if (q.hints.test || q.hints.fault) t.push(RPC_TROUBLESHOOTING);
  if (q.hints.photo) t.push(RPC_PHOTO);
  if (q.hints.upkeep || q.hints.operate) t.push(RPC_OPERATOR);
  return t;
}

export async function lookupFigures(model: string, plan: FigureQuery, embedding?: number[] | null): Promise<FigureResult> {
  const q: FigureQuery = { ...plan, model };
  const out = await cariGambar(model, q, embedding);
  if (!out.figures.length && q.alt && out.reason !== 'timeout') {
    const cadangan = await cariGambar(model, { ...q.alt, model }, null);
    if (cadangan.figures.length) return cadangan;
  }
  return out;
}

async function cariGambar(model: string, q: FigureQuery, embedding?: number[] | null): Promise<FigureResult> {
  const t0 = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const jenisLembar = q.fallback ?? (q.hints.hydraulic !== q.hints.electrical && !q.hints.connector && q.trigger !== 'pn_auto' ? (q.hints.hydraulic ? 'hidrolik' : 'listrik') : undefined);
  const lembarPromise = jenisLembar ? ambilLembar(model, q.hints.optional, jenisLembar) : Promise.resolve(null);
  try {
    const pTerms = rpcTerms(q, figureSearchTerms(q));
    const rpc = deps().supabase.rpc('match_manual_figures', {
      p_model: model,
      p_terms: pTerms,
      p_part_numbers: q.partNumbers,
      p_query_embedding: embedding && embedding.length === 3072 ? `[${embedding.join(',')}]` : null,
      p_limit: 30,
    });
    const timeout = new Promise<'timeout'>(r => { timer = setTimeout(() => r('timeout'), FIGURE_TIMEOUT_MS); });
    const res = await Promise.race([Promise.resolve(rpc), timeout]);
    if (res === 'timeout') {
      console.warn('[figures] timeout %dms', FIGURE_TIMEOUT_MS);
      return { trigger: q.trigger, figures: [], more: [], reason: 'timeout' };
    }
    const { data, error } = res as { data: FigureCandidate[] | null; error: { message?: string } | null };
    if (error) {
      console.warn('[figures] rpc error: %s', error.message);
      return { trigger: q.trigger, figures: [], more: [], reason: 'error' };
    }
    let out = selectFigures(q, data ?? []);
    if (q.groups && q.groups.length >= 2 && out.figures.length < q.groups.length) {
      const per = q.groups.map(g => selectFigures({ ...q, terms: g, groups: undefined }, data ?? []).figures[0]).filter((f): f is ManualFigureRef => !!f);
      const unik = per.filter((f, i) => per.findIndex(x => x.storagePath === f.storagePath) === i).slice(0, MAX_FIGURES);
      if (unik.length > out.figures.length) out = { ...out, figures: unik, reason: undefined };
    }
    const lembar = await lembarPromise;
    if (!out.figures.length && out.reason === 'no_match' && q.fallback && lembar) {
      out = { trigger: q.trigger, figures: [toRef(lembar)], more: [], sheetFallback: true, ...(out.suggestions ? { suggestions: out.suggestions } : {}) };
    } else if (lembar && !out.figures.some(f => f.storagePath === lembar.storage_path) && (out.figures.length || out.suggestions?.length || q.trigger !== 'auto')) {
      const usul = [...(out.suggestions ?? []).slice(0, MAX_SUGGESTIONS - 1), toRef(lembar)];
      out = { ...out, suggestions: usul };
    }
    console.info('[figures] trigger=%s terms=%s pn=%s kandidat=%d tampil=%d usul=%d%s%s %dms', q.trigger,
      JSON.stringify(q.terms.slice(0, 6)), q.partNumbers.join(',') || '-', data?.length ?? 0, out.figures.length, out.suggestions?.length ?? 0,
      out.reason ? ` reason=${out.reason}` : '', out.sheetFallback ? ' lembar-penuh' : '', Date.now() - t0);
    return { ...out, pool: data ?? [], query: q };
  } catch (err) {
    console.warn('[figures] gagal: %s', (err as Error)?.message);
    return { trigger: q.trigger, figures: [], more: [], reason: 'error' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function saringUsul(res: FigureResult, konteks: KonteksGambar): FigureResult {
  if (!res.suggestions?.length) return res;
  const ctxN = norm(bersihkan(`${konteks.teks}\n${konteks.jawaban ?? ''}`));
  const usul = res.suggestions.filter(s => s.kind === 'sheet' || semuaJudul(s.title).some(t => covered(t, ctxN)));
  return { ...res, suggestions: usul.length ? usul : undefined };
}

export function sesuaikanKonteks(res: FigureResult | null, konteks: KonteksGambar, gantiGambar: boolean): FigureResult | null {
  if (!res) return res;
  const q = res.query;
  if (!q || !res.pool?.length || res.sheetFallback || (q.groups && q.groups.length >= 2) || q.trigger === 'pn_auto') return saringUsul(res, konteks);
  const baru = selectFigures(q, res.pool, konteks);
  const figures = gantiGambar ? baru.figures : res.figures;
  const lembar = (res.suggestions ?? []).filter(s => s.kind === 'sheet');
  const dipakai = new Set(figures.map(f => f.storagePath));
  const lain = [...(baru.suggestions ?? []), ...(gantiGambar ? [] : baru.figures)]
    .filter((s, i, a) => s.kind !== 'sheet' && !dipakai.has(s.storagePath) && a.findIndex(x => chipKey(x.title) === chipKey(s.title)) === i
      && !figures.some(f => labelKey(f.title) === labelKey(s.title)));
  const usul = [...lain.slice(0, MAX_SUGGESTIONS - lembar.length), ...lembar];
  return saringUsul({
    ...res,
    figures,
    more: baru.more,
    reason: figures.length ? undefined : (baru.reason ?? res.reason),
    suggestions: usul.length ? usul : undefined,
    items: gantiGambar ? baru.items : res.items,
  }, konteks);
}

export function figurePromptNote(r: FigureResult | null, asked: boolean): string {
  if (!r) return '';
  if (r.figures.length) {
    const lines = r.figures.map((f, i) => `${i + 1}. ${f.title} — ${f.kategori}, ${f.docName}, hal. ${f.pageNum}`);
    const skematik = r.figures.some(f => f.kategori === 'Circuit Diagram');
    const photoOnly = r.figures.every(f => f.kind === 'photo');
    let legBudget = 2400;
    const legends = r.figures
      .filter(f => f.legend && f.legend.trim())
      .map(f => {
        if (legBudget <= 100 || !f.legend) return '';
        const perFig = f.kind === 'exploded' ? 1400 : 750;
        const slice = f.legend.slice(0, Math.min(perFig, legBudget));
        legBudget -= slice.length;
        return `\nLegenda resmi ${f.kind === 'exploded' ? 'Parts Catalog' : 'gambar'} (${f.title}): ${slice}`;
      })
      .filter(Boolean)
      .join('');
    return `\n\n[GAMBAR MANUAL TERLAMPIR DI BAWAH JAWABAN (ditampilkan aplikasi, bukan olehmu)]\n${lines.join('\n')}`
      + (r.items?.length ? `\nBaris Parts Catalog yang cocok (format: item NAMA (PN) ×qty → ganti PN baru; kutip apa adanya, sebut nomor item agar teknisi bisa mencarinya di gambar): ${r.items.join(' | ')}` : '')
      + legends
      + (r.suggestions?.length ? `\nGambar lain sudah ditawarkan sebagai tombol di bawah jawaban: ${r.suggestions.map(x => x.title).join('; ')} — sebut teknisi bisa mengetuknya kalau perlu; JANGAN bilang gambar di daftar tombol itu "belum ketemu".` : r.more.length ? `\nKandidat lain yang tidak ditampilkan: ${r.more.join('; ')} — tawarkan kalau relevan; JANGAN bilang gambar itu "belum ketemu".` : '')
      + (r.sheetFallback ? '\nKomponen yang ditanya TIDAK punya potongan gambar sendiri — yang terlampir adalah LEMBAR PENUH diagramnya. Katakan itu terus terang dan sebutkan nama/label yang perlu dicari teknisi di lembar itu (dari data manual), tanpa mengarang letak atau label.' : '')
      + `\nBoleh merujuk "lihat gambar di bawah" satu kali. JANGAN menulis link, URL, atau sintaks gambar markdown.`
      + (photoOnly ? ' Semua foto sudah ditampilkan langsung dalam galeri bersih — cukup tulis 1–2 kalimat pengantar singkat tanpa mengulang daftar/keterangan tiap foto.' : '')
      + (skematik ? ' Gambar dari circuit diagram menunjukkan posisi di rangkaian/skema, BUKAN letak fisik di unit — katakan begitu kalau teknisi menanyakan letak.' : '');
  }
  if (r.suggestions?.length) {
    return `\n\n[GAMBAR BELUM DITAMPILKAN, TAPI DITAWARKAN SEBAGAI TOMBOL DI BAWAH JAWABAN: ${r.suggestions.map(f => f.title).join('; ')}]\n`
      + (asked ? 'Katakan singkat bahwa gambar yang paling mendekati bisa dibuka lewat tombol di bawah jawaban. ' : '')
      + 'JANGAN bilang gambar tidak tersedia, JANGAN menulis link/URL, dan JANGAN mendeskripsikan isi gambar.';
  }
  if (!asked || r.reason === 'timeout' || r.reason === 'error') return '';
  if (r.reason === 'pn_ambiguous') {
    return `\n\n[GAMBAR TIDAK DITAMPILKAN: part number ini muncul di ${r.pnAmbiguousCount} gambar berbeda. Minta teknisi menyebut nama komponen/assembly-nya supaya gambar yang tepat bisa ditampilkan.]`;
  }
  return '\n\n[GAMBAR TIDAK TERSEDIA DI INDEKS GAMBAR untuk permintaan ini. Jawab dengan teks saja dan katakan terus terang gambarnya belum tersedia di arsip gambar unit ini. JANGAN mendeskripsikan gambar seolah-olah terlampir.]';
}

export function extractChunkFigureQuery(ragContent: string, prev: FigureQuery | null): FigureQuery | null {
  if (!ragContent) return null;
  const top = ragContent.split(/\n---\n/).slice(0, 2).join('\n');
  const pns = figurePartNumbers(top).slice(0, 3);
  const secs = [...top.matchAll(/Section:\s*([^\n]+)/gi)].map(m => m[1]).join(' ');
  const terms = figureTerms(secs).filter(t => !GENERIK.has(t)).slice(0, 5);
  const prevPns = new Set(prev?.partNumbers ?? []);
  const prevTerms = new Set(prev?.terms ?? []);
  if (!pns.some(p => !prevPns.has(p)) && !terms.some(t => !prevTerms.has(t))) return null;
  if (!pns.length && !terms.length) return null;
  const hints = prev?.hints ?? hintsOf(secs);
  return { trigger: prev?.trigger ?? 'explicit', terms, partNumbers: pns, hints, asked: true, fallback: prev?.fallback };
}
