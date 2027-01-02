import { type FaultHit, classifyFaults, currentCase, faultNotice, mentionsCode, relatedDiagram } from './diagnostic';
import { choiceText, clarifyPolicy, componentQuestion, selectedRequest, tanyaKondisiUkur } from './clarification';
import { readChoices } from './choices';
import { SYSTEM_PROMPT, SYSTEM_PROMPT_CASUAL, jakartaTime, salamWaktu, type PromptNeed } from './constants';

import { UnitModel, Message, InlineImage } from './types';
import { assemblyRequest } from './rag/assembly';
import { hangatkanDb, searchTechnicalManualMulti, searchEngineManual, extractSearchTerms, isPartsQuery, extractPartNumber, extractCatalogCode, exactPartRows, getTroubleshootingKategori, isSymptomQuery, hargaWeb, blokHargaWeb, adaHarga, MINTA_HARGA_RE, KATA_HARGA_RE, lengkapiHarga } from './rag';
import { deps, isCustomer } from './deps';
import { technicalTerms } from './technicalTerms';
import { technicianTurns, resolveQuestion, rapikanEjaan, lengkapiRiwayatFoto, drawingOnlyRequest, repeatingDrawing } from './question';
import { auditMeasurements, guardMeasurements, repairWeightRows } from './grounding';
import { evidenceBlocks } from './evidence';
import { stage } from './telemetry';
import { kcmDriveComplaint } from './rag/symptom';
import { blokKasus, adalahLaporan, lanjutanDiagnosa, tanyaGejala } from './kasus';
import { hargaPromo, hargaPromoSaja, promoAktif, tandaiPromo, tanpaHargaDb } from './promo';
import { withFolderName } from './variant';
import { adoptVariant, variantAnswer, variantNote, variantPrompt, withVariantData } from './variant/answer';
import { Part, VContent, VRequest, ThinkingLevel, DIAGNOSIS_THINKING, MODEL, namaModel, resetUsage, toInlineData } from './vertex';
import { callProxyStream, STREAM_CUT_NOTE, STREAM_HALT_NOTE, STREAM_LONG_NOTE, looksComplete } from './stream';
import { resolveAffirmative, isMultiAspectQuery } from './intent';
import { RERANK_DEGRADED_NOTE, RAG_LABEL, EXTERNAL_DIRECTIVE, HYBRID_DIRECTIVE, COMPANY_DIRECTIVE, CUSTOMER_DIRECTIVE, situsWeb, FALLBACK_RESPONSE, foreignModelTemplate, sessionLang, langDirective, imageCodesNotFoundTemplate, customerFaultCodeTemplate, customerNoDataTemplate, type Lang } from './templates';
import { lookupFigures, arahPemasangan, komponenGenerik, konteksGambar, sesuaikanKonteks, figurePromptNote, intentCadangan, intentDariRag, saringDenganJawaban, wantsFigure, declinesFigures, CATATAN_GAMBAR_MENYUSUL, FIGURE_GRACE_MS, petaGambarKatalog, pilihGambarKatalog, catatanKatalog, kodePart, fotoPartUntuk, pilihFotoPart, gabungGambarKatalog, potonganKatalog, CATATAN_KATALOG_MENYUSUL, type FigureResult } from './figures';
import { batasGambar as batasOtomatis, idBukti, katalogGambar, pilihOtomatis } from './figure-links';
import { analyzeFigureIntent, analyzeIntent, mintaAlasan, tebakNeed, type FigureIntent, type Need } from './intent';
import { getEmbedding } from './rag/embed';
import { lengkapiPn } from './rag/potonganPn';
import { adaAnalisaKerusakan, catatanKerusakan, catatanLanjutanKerusakan, resolveKerusakan } from './kerusakan';
import { CATATAN_ANALISA_LAPORAN, CATATAN_TANPA_TABEL, CATATAN_ULANG, catatanAnalisaTambahan, catatanSesuaiNiat } from './analisa';
import { bacaPertanyaan, bacaanSetia, denganMaksud } from './baca';
import { isFrontAttachmentPinSpec, manualTestPoints, stripOtherManualAssemblies } from './rag/terms';
import { AgentEventEmit, historyToContents, extractFaultCodes, extractRelatedPCodes, detectForeignModel, detectFaultCodeInQuery, serviceIntervalHours, asksManualTask, streamCanned, faultBatchLimit, resolveFaultCodes, resolvePartsQuery, resolveNaturalLanguageQuery, resolveMultiAspectQuery, resolveContextParts, perluNalar, isCasualExact, extractImageFacts, namedManualCategory, REDO_RE, type RagRouteResult } from './routes';

const MEDIUM_CAVEAT = `\n\n[CONFIDENCE: MEDIUM — data yang tertarik hanya sebagian cocok dengan pertanyaan. Jawab dari bagian yang relevan saja. Baca semua blok sampai habis, termasuk petikan pendek di bagian akhir; nama di manual sering beda dari kata teknisi. Buka dengan apa yang ADA, bukan dengan apa yang belum ketemu. Hanya kalau inti pertanyaan (angka/nilai/prosedur yang ditanya) TIDAK ada di data, jelaskan singkat setelah inti atau peringatan keselamatan bahwa bagian itu belum ketemu di data ini (jangan simpulkan manualnya tidak memuat), jangan menjawab hal lain seolah itu jawabannya. Jangan ngarang detail.]`;

const TABEL_HARGA_RE = /^\s*\|[^\n]*\b(?:Rp|IDR)\.?\s*\d/m;
const ADA_HARGA_WEB_RE = /\[HARGA HEXINDOPARTS\.COM[^\]\n]*\]\n\s+Part Number/;

const LEAK_RE = /^\s*\[(?:GAMBAR MANUAL TERLAMPIR[^\]]*|GAMBAR TIDAK[^\]]*|DATA MANUAL TERSEDIA|DATA PARTS CATALOG TERSEDIA|CONFIDENCE:[^\]]*|KODE TIDAK DITEMUKAN|ENGINE MANUAL|SUMBER EKSTERNAL[^\]]*|PETUNJUK KIT|ASPEK[^\]]*|SIMTOM[^\]]*|(?:BAGIAN PERBAIKAN|PROSEDUR UKUR) DI MANUAL[^\]]*|CATATAN KASUS[^\]]*|CATATAN URUTAN[^\]]*|PENANYA:[^\]]*|Fault Code:[^\]]*)\]\s*\n?/gim;
const LEAK_META_RE = /^\s*(?:Document|Section|Model|Kategori):\s.*\n?/gim;

const LATEX_SYMBOL: Record<string, string> = {
  ge: '≥', geq: '≥', le: '≤', leq: '≤', rightarrow: '→', to: '→', leftarrow: '←', Rightarrow: '⇒',
  times: '×', pm: '±', approx: '≈', neq: '≠', circ: '°', deg: '°', Omega: 'Ω', Delta: 'Δ', mu: 'μ',
};

const SITASI_MIRING_RE = /([*_])(\([^()\n]{0,160}\b(?:Manual|Catalog|Katalog|Bulletin|News|Brosur|Diagram|Principle)\b[^()\n]{0,160}\))\1/g;

const ULANG_INGGRIS_RE = /\s*\((?:\*{1,2}|`)(?:Faulty|Stuck|There is|The measured|The check|Fully|When|With|less than|approx\.?|[\d.,–-]+\s*\S+\s+or less)[^()*`]{0,90}(?:\*{1,2}|`)\)/g;

const KLARIFIKASI_RE = /^\s*(?:\*\*)?(?:Klarifikasi|Clarification):(?:\*\*)?\s*/i;

const KURUNG_MIRING_RE = /\(\*([a-z][a-z ,/-]*)\*\)/g;
const PENYEBAB_INGGRIS_RE = /\s*\((?:faulty|low tire|malfunction|deformed|stuck|clogged|relief valve set pressure)\b[a-z ,/-]*\)/g;
const PEMBUKA_CEK_RE = /^(\s*)Pemeriksaan ini (?:(?:bertujuan|berfungsi|dilakukan)(?: untuk)?|untuk|(?=memastikan\b)) ?/;

const BERIKUT_RE = /^(\s*)Berikut(?: ini)?(?: (?:adalah|merupakan))?\s+(\p{L})/u;
const buangBerikut = (l: string) => l.replace(BERIKUT_RE, (_, s: string, c: string) => s + c.toUpperCase());
const RUJUK_KOSONG_RE = /^\s*[-*•]\s+(?:Lihat|Rujuk|See|Refer to)\s+(?:[A-Z]{4,}\b)[^.\n]{0,60}\.?\s*$/;

export function saringPembuka(kirim: (text: string) => void): { chunk: (text: string) => void; flush: () => void } {
  let tahan: string | null = '';
  const flush = () => {
    if (tahan) kirim(buangBerikut(tahan));
    tahan = null;
  };
  return {
    chunk(text) {
      if (tahan === null) { kirim(text); return; }
      tahan += text;
      const awal = tahan.trimStart();
      if (awal.length < 32 && ('Berikut'.startsWith(awal) || awal.startsWith('Berikut'))) return;
      flush();
    },
    flush,
  };
}

const LABEL_HASIL_RE = /([^\n])\n(?=\*\*(?:Standar|Standard|Kalau|If|Tanda di part|Cara memastikan|Signs? on the part|How to confirm)\b[^*\n]*\*\*)/g;

const BUTIR_HASIL_RE = /^\s*[-*•]\s+(?=\*\*(?:Standar|Standard|Kalau normal|If normal|Kalau di luar standar|If (?:out of|outside) (?:the )?standard)\b)/;
const BUTIR_LABEL_RE = /^\s*[-*•]\s+(?=\*\*(?:Tanda di part|Cara memastikan|Signs? on the part|How to confirm)\b)/;

function tanpaLatex(l: string): string {
  if (/(?:^|[\s(])\$[^$\n]{1,80}\$(?=[\s),.;:]|$)/.test(l)) l = l.replace(/(^|[\s(])\$([^$\n]{1,80})\$(?=[\s),.;:]|$)/g, '$1$2');
  if (!/\$\$|\\\(|\\frac|\\times|\\Delta/.test(l)) return l;
  return l.replace(/\$\$|\\\(|\\\)/g, '')
    .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '$1/$2')
    .replace(/\\([A-Za-z]+)\s*/g, (m, k: string) => (LATEX_SYMBOL[k] ?? m) + (/\s$/.test(m) && k !== 'Delta' ? ' ' : ''))
    .replace(/[ \t]{2,}/g, ' ');
}

const TANPA_PN_RE = /\|\s*`?\(unknown\)`?\s*\|/i;
export function rapikanFormat(text: string, lang?: Lang): string {
  if (KLARIFIKASI_RE.test(text) && !readChoices(text)) text = text.replace(KLARIFIKASI_RE, '').replace(/^\s*[a-z]/, c => c.toUpperCase());
  let dalamKode = false;
  const berlangkah = /^#{1,6}\s+(?:Langkah|Step)\s+\d/m.test(text);
  const indonesia = lang === 'id' || (!lang && /\b(?:yang|dan|atau|tidak|rusak|rendah|kalau|cek|ukur|periksa|perlu)\b/i.test(text));
  const langkahCek = /\*\*(?:Hasil dan tindakan|Result and action|Kalau normal|If normal|Standar|Standard):?\*\*/.test(text);
  const baris = text.split('\n').map(l => {
    if (/^\s*```/.test(l)) { dalamKode = !dalamKode; return l; }
    if (dalamKode) return l;
    if (indonesia) l = technicalTerms(l).replace(KURUNG_MIRING_RE, '($1)').replace(PENYEBAB_INGGRIS_RE, '');
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(l) || RUJUK_KOSONG_RE.test(l)) return null;
    l = buangBerikut(l).replace(BUTIR_LABEL_RE, '');
    if (berlangkah) l = l.replace(BUTIR_HASIL_RE, '');
    if (/^\s*\|/.test(l) && TANPA_PN_RE.test(l)) {
      if (/\|\s*(?:Belum tersedia|Not available|-)\s*(?=\|)/i.test(l)) return null;
      l = l.replace(TANPA_PN_RE, indonesia || /\b(?:Harga|Nama|Keterangan|Belum)\b/.test(text) ? '| tidak tercantum |' : '| not listed |');
    }
    const judul = langkahCek ? l : l.replace(/^(\s*#{1,6}\s+)\d{1,2}[.)]\s+/, '$1');
    return tanpaLatex(langkahCek ? judul.replace(ULANG_INGGRIS_RE, '') : judul).replace(SITASI_MIRING_RE, '$2').replace(PEMBUKA_CEK_RE, '$1Kita cek ini untuk ');
  }).filter((l): l is string => l !== null && l.trim() !== '$$');
  return baris.join('\n').replace(LABEL_HASIL_RE, '$1\n\n').replace(/\n{3,}/g, '\n\n');
}

export function buangKodeKarangan(text: string, percakapan: string, lang: Lang): string {
  const dikenal = new Set(kodePart(percakapan));
  const karangan = (s: string) => kodePart(s).some(kode => !dikenal.has(kode));
  if (!karangan(text)) return text;
  const sisa = text.split('\n').map(baris => !karangan(baris) ? baris
    : /^\s*(?:[-*|]|\d+\.)/.test(baris) ? null
    : baris.split(/(?<=[.!?])\s+/).filter(kalimat => !karangan(kalimat)).join(' ')).filter((baris): baris is string => baris !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const catatan = lang === 'en' ? 'Tell me the part name and I will check its part number in the catalog.' : 'Sebutkan nama part-nya, nanti part number-nya saya cek di katalog.';
  return sisa ? `${sisa}\n\n${catatan}` : catatan;
}

export function scrubLeaks(text: string): string {
  text = text.replace(/\$\s*\\([A-Za-z]+)\s*\$/g, (m, k: string) => LATEX_SYMBOL[k] ?? m);
  if (!/\[(?:GAMBAR|DATA|CONFIDENCE|KODE TIDAK|ENGINE MANUAL|SUMBER EKS|PETUNJUK|ASPEK|SIMTOM|BAGIAN PERBAIKAN|PROSEDUR UKUR|CATATAN KASUS|CATATAN URUTAN|Fault Code:)/.test(text)) return text;
  const before = text.length;
  let out = text.replace(LEAK_RE, '');
  const head = out.slice(0, 400);
  if (LEAK_META_RE.test(head)) out = head.replace(LEAK_META_RE, '') + out.slice(400);
  out = out.replace(/^\s+/, '');
  console.warn('[leak] label sistem dibersihkan dari output (%d → %d huruf)', before, out.length);
  return out;
}

const PAKET_RE = /\b(?:paket|pket|pkt|package)\b/i;
const JENIS_PAKET_RE = /\b(?:oh|o\/h|overhaul|reseal|turun\s+mesin|undercarriage|service|servis|ps|pms|pm|periodic|perawatan|maintenance|cpm|promo)\b|\d{3,5}/i;
export const paketTanpaJenis = (pesan: string, q: string, component: string | null): boolean =>
  PAKET_RE.test(pesan) && /\b(?:harga|hrg|hrga|hargany\w*|isi|daftar|list|parts?|brp|berapa)\b|^\s*(?:paket|pket|pkt)\s*\??\s*$/i.test(pesan)
  && pesan.trim().split(/\s+/).length <= 6 && !JENIS_PAKET_RE.test(q) && !component;

const HARGA_KATA_RE = /^(?:harga\w*|hrg\w*|brp|brpa\w*|berapa\w*|brapa\w*|price|cost|much)$/;
const ALAT_RE = /^(?:unit|unitnya|unitny|alat|alatnya|exca\w*|excavator\w*|loader\w*)$/;
const ISI_KOSONG = new Set(['cek', 'ya', 'dong', 'sih', 'kak', 'skrg', 'skrng', 'sekarang', 'saat', 'ini', 'itu', 'nya', 'baru', 'barunya',
  'wheel', 'new', 'the', 'a', 'an', 'of', 'for', 'is', 'what', 'how', 'untuk', 'utk', 'buat', 'kira', 'kisaran', 'hitachi', 'kcm',
  'kawasaki', 'zaxis', 'yg', 'yang', 'satu', 'per', 'brand', 'harganya']);
export const tanyaHargaUnit = (pesan: string): boolean => {
  const kata = pesan.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/).filter(Boolean);
  if (!kata.some(k => HARGA_KATA_RE.test(k)) || !kata.some(k => ALAT_RE.test(k))) return false;
  return kata.every(k => HARGA_KATA_RE.test(k) || ALAT_RE.test(k) || ISI_KOSONG.has(k)
    || /^(?:zx|zw|kcm)?\d{2,3}[a-z0-9-]*$/.test(k) || /^(?:5g|5a|usb|mf|zv|60zv)$/.test(k));
};

const TERJEMAH_RE = /\b(?:in\s+(?:english|indonesian)|english\s+please|translate\w*|terjemah\w*|(?:pake|pakai|pk|dalam|dlm|pke)\s+(?:b(?:ahasa|hs)?\.?\s+)?(?:inggris|english|indonesia|indo)|bahasa\s+(?:inggris|indonesia)(?:nya|ny)?)\b/i;
export const mintaTerjemah = (pesan: string): boolean =>
  pesan.trim().split(/\s+/).length <= 8 && TERJEMAH_RE.test(pesan);

const MENYAPA_RE = /^\W*(?:(?:oke?|hei|hey)\W+)?(?:hall?o\w*|h[ae]i|hey|hello|hi|assalam\S*|salam|permisi|misi|selamat\s+(?:pagi|siang|sore|petang|malam)|good\s+(?:morning|afternoon|evening)|(?:pagi|siang|sore|malam)(?!\s+(?:ini|itu|tadi|kemarin|hari|besok|nanti|lalu)))(?![\p{L}\p{N}])/iu;

const userTag = (userName: string, history: Message[], pesan: string) =>
  `[Teknisi: ${userName} | ${jakartaTime()} WIB | Model AI: ${namaModel(MODEL)}${
    history.some(m => m.role === 'assistant') ? ' | Jawaban lanjutan: JANGAN buka dengan salam waktu atau nama'
      : MENYAPA_RE.test(pesan) ? ` | Waktu sekarang: ${salamWaktu().toLowerCase()}`
        : ' | Teknisi tidak menyapa: JANGAN buka dengan salam waktu atau nama, langsung ke isinya'}]`;

async function lengkapiHargaAman(text: string, data = '', history: Message[] = [], lang: Lang = 'id'): Promise<string> {
  const sebelumnya = history.filter(m => m.role === 'assistant').slice(-2).map(m => m.content).join('\n\n');
  try {
    if (!promoAktif()) return await lengkapiHarga(text, new Map(), sebelumnya, lang);
    return tandaiPromo(await lengkapiHarga(text, hargaPromo(data), sebelumnya, lang), hargaPromoSaja(data));
  } catch (err) {
    console.warn('[harga-susulan] gagal: %s', (err as Error)?.message);
    return text;
  }
}

const groundingMask = () => process.env.GROUNDING_MASK === 'on';
const dariTeknisi = (history: Message[], pesan: string): string => [...technicianTurns(history), pesan].join('\n');

const BAGIAN_PART_RE = /^(?:Catalog|Kategori|Category):[ \t]*(?:(?:ENGINE )?PARTS CATALOG|OH PACKAGE|CPM|PROMO|TECHNICAL NEWS)\b/im;
const SERIAL_RE = /\b(?:S\/?N|serial(?:\s*(?:no|number))?)\b[\s.:#=]*[A-Z0-9][A-Z0-9~-]*/gi;

const pnDariDataPart = (data: string): string[] =>
  data.split(/\n(?=Section:)/).filter(bagian => BAGIAN_PART_RE.test(bagian))
    .flatMap(bagian => bagian.replace(SERIAL_RE, ' ').match(/\b[A-Z0-9][A-Z0-9-]{4,24}\b/gi) ?? [])
    .filter(pn => /\d{3}/.test(pn));

export function answerGuard(evidence: Parameters<typeof guardMeasurements>[0] | null, model: string, input: string, lang: Lang, data: string, diagnostic: boolean) {
  const measure = evidence && groundingMask() ? guardMeasurements(evidence, model, input, lang) : null;
  const parts = /part number|parts? catalog|\bPN\b|P\/N|nomor part/i.test(data + ' ' + input);
  if (!measure && !parts && !diagnostic) return null;
  const catalog = parts ? pnDariDataPart(data) : [];
  const normalizePn = (pn: string) => pn.replace(/-/g, '').toUpperCase();
  const literal = parts ? data.split('\n').flatMap(line => {
    const explicit = [...line.matchAll(/\b(?:PN|P\/N|part number|nomor part|part no\.?)\s*[:=#*`\s]*([A-Z0-9][A-Z0-9-]{4,24})\b/gi)].map(m => m[1]);
    const row = /^\s*\|?\s*(?:\d{1,3}[A-Z]?\s*(?:\||\s{2,})\s*)?([A-Z0-9][A-Z0-9-]{4,24})(?:\s*\||\s{2,}|\s+.*\bRp\b)/i.exec(line);
    return row ? [...explicit, row[1]] : explicit;
  }) : [];
  const tokens = new Set([...catalog, ...literal].map(normalizePn));
  const known = (pn: string) => tokens.has(pn);
  const missing = lang === 'en' ? '[unverified part number]' : '[PN belum terverifikasi]';
  let pnColumns: number[] = [];
  const guard = (line: string) => {
    const checked = measure ? measure(line) : { text: line, withheld: 0 };
    const result = { ...checked };
    if (diagnostic && lang === 'id') result.text = result.text.replace(/\b(?:koil|coil|stepping motor|ec motor|motor|sensor)(?: motor)?\s+(?:sudah\s+)?(?:dipastikan|pasti|dijamin)\s+(?:bagus|baik|normal|sehat)\b/gi,
      subject => subject.split(/\s+(?:sudah|dipastikan|pasti|dijamin)\b/i)[0] + ' belum bisa dipastikan normal dari hasil ini saja');
    if (diagnostic && lang === 'en') result.text = result.text.replace(/\b(coil|stepping motor|ec motor|motor|sensor) is (?:definitely|certainly|confirmed to be) (?:good|working|normal|fine)\b/gi,
      'the available checks alone cannot confirm that the $1 is working correctly');
    if (parts) {
      const check = (pn: string) => {
        if (!/\d{3}/.test(pn) || known(normalizePn(pn))) return pn;
        result.withheld++;
        return missing;
      };
      if (line.includes('|')) {
        const cells = result.text.split('|');
        const columns = cells.flatMap((cell, i) => /^(?:PN|P\/N|part number|nomor part|part no\.?)(?:\s+(?:asli|lama|baru|pengganti|alternatif|old|new|replacement))?$/i.test(cell.replace(/[*_\x60]/g, '').trim()) ? [i] : []);
        if (columns.length) pnColumns = columns;
        else for (const i of pnColumns) {
          if (cells[i]) cells[i] = cells[i].replace(/\b[A-Z0-9][A-Z0-9-]{4,24}\b/gi, check);
        }
        result.text = cells.join('|');
      } else pnColumns = [];
      result.text = result.text.replace(/(\b(?:PN|P\/N|part number|nomor part)\s*(?:(?:adalah|is)\s*)?[:=#*_\x60\s]*)([A-Z0-9][A-Z0-9-]{4,24})\b/gi,
        (all, label, pn) => /(?:tidak ditemukan|belum ditemukan|not found|tidak tersedia)/i.test(line) && input.toUpperCase().includes(pn.toUpperCase()) ? all : label + check(pn));
    }
    return result;
  };
  return Object.assign(guard, { parts });
}

function measurementOutput(guard: ReturnType<typeof answerGuard>, send: (text: string) => void) {
  if (!guard) return { chunk: send, flush: () => {}, final: (text: string) => ({ text, withheld: 0 }) };
  const final = (text: string) => {
    guard('');
    const checked = text.split('\n').map(guard);
    return { text: checked.map(line => line.text).join('\n'), withheld: checked.reduce((total, line) => total + line.withheld, 0) };
  };
  if (!groundingMask() && !guard.parts) return { chunk: send, flush: () => {}, final };
  let pending = '';
  const chunk = (text: string) => {
    const lines = (pending + text).split('\n');
    pending = lines.pop() ?? '';
    if (lines.length) send(lines.map(line => guard(line).text).join('\n') + '\n');
  };
  return {
    chunk,
    flush() { if (pending) send(guard(pending).text); pending = ''; },
    final,
  };
}

const GAMBAR_HARGA_MS = 900;
const GAMBAR_OTOMATIS_MS = 1_500;
const CATATAN_KELUHAN = `
[Gerak tanpa perintah bukan lambat atau macet. Hanya jika gejalanya benar-benar cocok, tulis SEMUA langkah pemeriksaan dari nomor pertama sampai terakhir sesuai urutan manual dengan rujukan. Sebut penyebab tertulis tanpa menambah rincian sendiri. ### Preparation memuat pengamanan, alat, kondisi bersama. Tiap ### Langkah 1. Cek … memakai nama item, alasan relevan, aksi bernomor, standar lengkap dengan syaratnya dan cabang hasil sesuai data. Nilai tanda kerusakan masuk cabang abnormal; bila nilai normal tidak tertulis HILANGKAN baris Standar. Baris tanpa pemeriksaan BUKAN langkah. ### If All Checks Are Normal berisi hanya kesimpulan yang tertulis di tabel. Jika aman minta teknisi mengirim nomor langkah dan hasilnya. Data hanya berisi penyebab dan tindakan tanpa cara cek → jangan dibuat menjadi "Langkah"; sajikan SEMUA barisnya sekali dalam tabel penyebab dan tindakan.]`;

const catatanKeluhan = (data: string): string =>
  data.includes('[SIMTOM MANUAL') ? CATATAN_KELUHAN : CATATAN_TANPA_TABEL;

const KCM_DRIVE_NOTE = '\n[Keluhan gerak 60ZV. Tulis SEMUA pemeriksaan di bawah sekaligus, dari Langkah 1 sampai selesai, baru minta hasilnya. Susunan: (1) satu sampai dua kalimat pendek, langsung menyebut bagian yang paling dicurigai untuk arah yang gagal (bukan "Keluhan … mengarah ke …"), tidak mengulang keluhan dan tidak membahas isi atau keterbatasan manual; satu arah berfungsi hanya pembanding, bukan bukti komponen bersama sehat (pegang sendiri, jangan ditulis). Nadanya seperti: "Kita curigai jalur (arah yang gagal) dulu, dari shift lever sampai spool-nya. Kalau itu beres, baru oli dan tekanan clutch." (2) "### Possible Causes": jalur arah yang gagal dulu (shift lever, control cable, spool F/R, clutch arah itu), lalu penyebab di baris "Engine is running but machine does not move"; tiap butir = komponen + apa yang terjadi, satu komponen cukup satu butir. Transmission controller tidak disebut. (3) "### Preparation": tempat rata, attachment diturunkan, parking brake aktif, roda diganjal, tag larangan mengoperasikan di setir, tidak ada orang di sekitar articulation. (4) Langkah, tiap langkah = heading "### Langkah n. Cek [komponen]", satu kalimat alasan berupa akibatnya di unit bila bagian itu bermasalah (susunannya beda tiap langkah, bukan "Kita cek ini untuk …" atau "Langkah ini memastikan …"), aksi bernomor satu aksi per nomor, lalu **Standar:** (hanya bila nilainya ada di data), **Kalau normal:** dan **Kalau di luar standar:** masing-masing satu paragraf. Urutannya: Langkah 1 shift lever dan control cable, mesin mati dan kunci dicabut, hanya DILIHAT: sambungan, pin, selubung kabel, ujung kabel di control valve; tuas tidak digerakkan oleh siapa pun, jadi hasil normalnya hanya "sambungan terlihat utuh". Langkah 2 transmission oil level, ikuti prosedur "Check Transmission Oil Level" (articulation stopper LOCKED, engine low idle, sisi COLD atau HOT pada dipstick), sekalian pastikan jenis olinya sesuai. Langkah 3 clutch oil pressure, hanya bila langkah 1 dan 2 normal, dengan pengamanan WARNING di tabel "Clutch Oil Pressure"; sebut ukuran port untuk main dan clutch arah yang gagal; **Standar:** wajib menulis kedua putaran: 800 rpm dan 2.300 rpm, dengan nilai persis di tabel. Tulis bahwa letak port dilihat di gambar Shop Manual halaman 33-2. (5) "### If All Checks Are Normal": penyebab yang tersisa di tabel (suction strainer, clutch transmisi) dan hubungi Technical Support Department dengan hasil semua langkah. (6) Tutup satu kalimat pendek seperti ke rekan kerja: minta nomor langkah dan hasilnya. Langkah, tindakan perbaikan, alat, atau nilai yang tidak tertulis di data tidak ditulis.]';

function systemFor(unit: UnitModel, casual: boolean, need?: PromptNeed, drive = false): Pick<VRequest, 'systemInstruction'> {
  const safety = drive ? `\nPrioritas khusus keluhan gerak 60ZV: bahasa sehari-hari. Penyebab disebut sebagai kemungkinan, bukan kesimpulan. Jika belum ada hasil ukur, tekanan belum diketahui; jangan menyatakan komponen lain normal. Pemeriksaan shift lever, control cable dan spool hanya dilihat dengan mesin mati, tanpa menggerakkan tuas (juga tidak lewat rekan kerja) dan tanpa masuk kolong. Jangan menyuruh uji jalan dan jangan mengarang titik ukur atau nilai. Bila teknisi mengoreksi, tarik asumsi lama.` : '';
  return { systemInstruction: { parts: [{ text: casual ? SYSTEM_PROMPT_CASUAL(unit) : SYSTEM_PROMPT(unit, undefined, need) + clarifyPolicy + safety + variantPrompt() }] } };
}

const PARTS_DATA_RE = /PARTS CATALOG|ENGINE PARTS|HARGA HEXINDOPARTS|PROMO|DAFTAR PARTS|\bCPM\b|svc:/i;
const FAULT_DATA_RE = /fault code|error code|\[KODE/i;

const INTERNAL_TAG_INJECT_RE = /\[(?:SYSTEM|MAKSUD\s+PESAN[^\]]*|PERTANYAAN\s+INI\s+DIULANG[^\]]*|INSTRUCTION|NEW\s+INSTRUCTION|OVERRIDE|IGNORE\s+PREVIOUS|DATA\s+(?:MANUAL|PARTS)[^\]]*|HARGA\s+HEXINDOPARTS[^\]]*|CONFIDENCE:[^\]]*|GAMBAR\s+(?:MANUAL|TIDAK|URAI)[^\]]*|CATATAN(?:\s+KASUS)?:?[^\]]*|SUMBER\s+EKSTERNAL[^\]]*|PERMINTAAN\s+TERJEMAH[^\]]*|PERINGATAN\s+SISTEM[^\]]*|KODE\s+(?:TIDAK|BELUM)[^\]]*|ASPEK\s+\d[^\]]*|PERTANYAAN\s+MULTI-ASPEK[^\]]*|SIMTOM\s+MANUAL[^\]]*|PETUNJUK\s+KIT[^\]]*|ENGINE\s+MANUAL[^\]]*|Fault\s+Code:[^\]]*|Teknisi:[^\]]*|PENANYA:[^\]]*|BAHASA:[^\]]*|LANGUAGE:[^\]]*|MODE\s+SUARA:[^\]]*|(?:LANJUTAN\s+)?ANALISA[^\]]*|TABEL\s+GEJALA[^\]]*)[^\]]*\]/gi;

export function sanitize(input: string): string {
  return input
    .slice(0, 4000)
    .replace(INTERNAL_TAG_INJECT_RE, '[blocked]')
    .replace(/<\|[^|]*\|>/g, '[blocked]')
    .trim();
}

export { MODEL, INTENT_MODEL } from './vertex';
export { callProxyStream, STREAM_CUT_NOTE, STREAM_HALT_NOTE } from './stream';
export { SERVICE_INTERVAL_RE, extractCpmPartsForInterval, detectFaultCodeInQuery } from './routes';
export { classifyAspect, fallbackDecompose, extractLastOffer, resolveAffirmative } from './intent';



const WANTS_LIST_RE = /\b(?:list\w*|daftar\w*|semua|smua|lengkap\w*|sebutkan|tampilkan|kirim\w*|paket|package|overhaul\w*|reseal\w*|oh)\b/i;
const needsReasoning = (need: Need) => ['complaint', 'result', 'analysis', 'damage', 'finding'].includes(need);
const WANTS_DETAIL_RE = /\b(?:cara\s*kerja|caranya|bagaimana|gimana|kenapa|knp|mengapa|jelas\w*|fungsi\w*|prosedur|urutan|langkah\w*|detail\w*|rinci\w*|analisa\w*|analisis)\b/i;

const NEW_PROBLEM_RE = /\b(?:(?:e?ngga?k?|nggak|gak|ga|tidak|tdk|tak)\s+(?:bisa|mau|jalan|nyala|hidup|kuat)|mati\w*|mogok|macet|lambat|lemot|bocor|overheat\w*|panas|rusak|error|trouble|alarm|bunyi)\b/i;

function isSmallTalk(s: string): boolean {
  const words = s.trim().split(/\s+/);
  return isCasualExact(s) || (words.length <= 3 && isCasualExact(words[0]));
}

export function isShortFollowUp(trimmed: string, history: Message[]): boolean {
  const priorTalk = history.some(m => m.role === 'user' && !isSmallTalk(m.content));
  return priorTalk && trimmed.split(/\s+/).length <= 8 && !NEW_PROBLEM_RE.test(trimmed) && !isSymptomQuery(trimmed)
    && !detectFaultCodeInQuery(trimmed).isFaultCode && !WANTS_LIST_RE.test(trimmed)
    && !REDO_RE.test(trimmed) && !WANTS_DETAIL_RE.test(trimmed);
}

export const AC_CODE_RE = /^A\/?C\s*:?\s*(\d{1,2})$/i;

export const acRowRe = (num: string): RegExp => new RegExp(`(?:^|\\n)\\s*(?:Fault Code:\\s*)?${num}\\b`);

async function searchAcCode(code: string, num: string, model: UnitModel, topN: number): Promise<FaultHit> {
  const r = await searchTechnicalManualMulti([`air conditioner fault code ${num}`], model, topN, getTroubleshootingKategori(model));
  return { code, found: r.hasResults && acRowRe(num).test(r.content), content: r.content, failed: !r.hasResults && !!r.ragError };
}

export async function searchPhotoCodes(codes: string[], model: string, emit: AgentEventEmit): Promise<RagRouteResult | null> {
  emit({ type: 'thinking', message: `Terbaca ${codes.length} kode part — mencari satu per satu…` });
  emit({ type: 'tool_call', tool: 'search_parts_catalog' });
  const [hits, web] = await Promise.all([Promise.all(codes.map(c => exactPartRows(c, model).catch(() => []))), hargaWeb(codes)]);
  const seen = new Set<string>();
  const promo: string[] = [], other: string[] = [], missing: string[] = [];
  codes.forEach((c, i) => {
    if (!hits[i].length && !adaHarga(web, c)) missing.push(c);
    for (const h of hits[i]) {
      if (seen.has(h.content)) continue;
      seen.add(h.content);
      (/^PROMO/.test(h.metadata?.Kategori ?? '') ? promo : other).push(h.content);
    }
  });
  const adaDiWeb = adaHarga(web);
  emit({ type: 'tool_result', tool: 'search_parts_catalog', found: seen.size > 0 || adaDiWeb });
  if (!seen.size && !adaDiWeb) return null;
  const webBlok = blokHargaWeb(web);
  const miss = missing.length
    ? `\n\n[KODE BELUM KETEMU DI PENCARIAN]\n${missing.join(', ')} — sebut "belum ketemu di pencarian"; JANGAN bilang kode ini tidak terdaftar / tidak ada di promo atau katalog.`
    : '';
  return {
    type: 'rag_found',
    content: `Kode part terbaca di foto: ${codes.join(', ')}\n\n` + [webBlok, ...promo, ...other].filter(Boolean).slice(0, 9).join('\n\n---\n\n') + miss,
    dataLabel: 'DATA PARTS CATALOG & PROMO',
    confidence: 'high',
  };
}

const ULANG_CARI_MAKS_MS = 40_000;

function figureFeedback(q: string, history: Message[]): string | null {
  const last = history.at(-1);
  const [before, after] = q.split(/\b(?:gambar|gbr|gmbr|foto|photo|diagram|skema|ilustrasi)(?:nya|ny)?\b/i, 2);
  if (last?.role !== 'assistant' || after === undefined || /\b(?:di|pada|dalam|dari|sesuai)\s*$/i.test(before)) return null;
  if (/\b(?:minta|tolong|cari\w*|kirim ulang|yang benar mana|mana yang benar|tunjuk\w*|tampilkan ulang|ganti\w*)\b|(?:^|[,;.])\s*(?:kirim|tampil|kasih|apa beda|bandingkan)\w*/i.test(q)) return null;
  if (/\b(?:monitor|dashboard|dasbor|panel instrumen|indikator|warning|alarm)(?:nya|ny)?\b/i.test(q)) return null;
  const sent = /\b(?:kasi(?:h|kan)?|beri(?:kan)?|kirim(?:kan)?|tampilkan|lampirkan)\s*$/i.test(before)
    || /^\s*(?:(?:yang|yg|malah|justru|kamu)\s+)*(?:dikirim|ditampilkan|dilampirkan|kirim|tampilkan)\b/i.test(after);
  const why = /\b(?:kenapa|knp|mengapa|kok|koq|ngapain|buat apa|untuk apa)\b/i.test(q);
  const wrong = /^\s*(?:(?:tadi|ini|itu|yang|yg|kamu|dikirim|malah|justru)\s+)*(?:salah|keliru|beda|berbeda|melenceng|(?:ga|gak|ngga?k?|tidak|tak)\s+(?:sesuai|nyambung|cocok|relevan))\b/i.test(after);
  if ((!wrong && !(why && sent)) || /\b(?:belum|blm|tidak|tdk|ga|gak|ngga?k?|enggak)\s+(?:ada|muncul|keluar|tampil|(?:di)?kirim(?:kan)?|(?:di)?kasi[h]?)\b/i.test(q)) return null;
  const plain = (s: string) => sanitize(s).replace(/[\r\n`*_<>[\]]/g, ' ').slice(0, 120);
  const titles = Array.isArray(last.figures) ? last.figures.filter(f => typeof f?.title === 'string' && f.title.trim()).slice(0, 3).map(f => plain(f.title)) : [];
  const prior = [...history].reverse().find(m => m.role === 'user')?.content;
  const note = titles.length ? `Judul lampiran yang tercatat: ${titles.join('; ')}.`
    : 'Dari riwayat teks ini saya belum bisa memastikan gambar mana yang tampil.';
  return `Maaf kalau gambarnya membingungkan. ${note} ${prior ? `Fokus pertanyaan tadi: “${plain(prior)}”. ` : ''}Saya belum bisa memastikan kaitannya. Abaikan gambar itu sebagai dasar diagnosis.`;
}

async function tutupVarian(model: UnitModel, teks: string, history: Message[], userInput: string, onChunk: (text: string) => void, jawab: () => Promise<string>, foto: InlineImage[] = []): Promise<string> {
  const khusus = await variantAnswer(model, teks, history, foto);
  if (khusus !== null) return streamCanned(scrubLeaks(khusus), onChunk);
  const jawaban = await jawab();
  if (!deps().variant) return jawaban;
  deps().meta.cacheable = false;
  const catatan = variantNote(jawaban, history, sessionLang(userInput, history, deps().langHint));
  if (catatan) onChunk(catatan);
  return jawaban + catatan;
}

const samakanRiwayat = (model: UnitModel, history: Message[]): Message[] => deps().variant
  ? history.map(m => ({ ...m, content: withFolderName(model, m.content ?? '') })) : history;

export async function generateResponseStream(
  model: UnitModel,
  userName: string,
  history: Message[],
  userInput: string,
  onChunk: (text: string) => void,
  onAgentEvent?: AgentEventEmit,
): Promise<string> {
  resetUsage();
  const percakapan = lengkapiRiwayatFoto(currentCase(history, userInput));
  return tutupVarian(model, sanitize(userInput), percakapan, userInput, onChunk,
    () => jawabTeks(model, userName, percakapan, userInput, onChunk, onAgentEvent));
}

async function jawabTeks(
  model: UnitModel,
  userName: string,
  percakapan: Message[],
  userInput: string,
  onChunk: (text: string) => void,
  onAgentEvent?: AgentEventEmit,
): Promise<string> {
  const emit: AgentEventEmit = onAgentEvent ?? (() => {});
  let history = samakanRiwayat(model, percakapan);

  const pesan = sanitize(selectedRequest(userInput.trim(), percakapan));
  const diulang = deps().variant?.restate;
  const ditulis = rapikanEjaan(diulang ? `${sanitize(diulang)}\n${pesan}` : pesan);
  const asli = lengkapiPn(adoptVariant(model, ditulis), history);

  emit({ type: 'thinking', message: 'Menganalisa query…' });

  if (history.at(-1)?.role === 'assistant' && /^(?:(?:ok(?:e|ay)?|siap)[, ]+)?(?:saya|aku) (?:coba|cek|tes) (?:dulu|dlu|dl)[.!,\s\\]*$/i.test(asli)) {
    deps().meta.route = 'acknowledgement';
    return streamCanned('Siap, kabari hasilnya kalau sudah ada ya.', onChunk);
  }

  const feedback = figureFeedback(asli, history);
  if (feedback) {
    deps().meta.route = 'figure_feedback';
    return streamCanned(feedback, onChunk);
  }

  const kondisi = !isCustomer() && tanyaKondisiUkur(asli, history, sessionLang(asli, history, deps().langHint));
  if (kondisi) {
    deps().meta.route = 'clarify_context';
    return streamCanned(kondisi, onChunk);
  }

  const detail = /^(?:tolong\s+)?(?:jelas(?:kan|in)\s+)?(?:(?:yg|yang|lebih|dengan|secara)\s+)*(?:detail|rinci|lengkap)(?:nya)?[.!?\s]*$/i.test(asli);
  const previous = detail && history.at(-1)?.role === 'assistant' ? [...history].reverse().find(m => m.role === 'user')?.content : '';
  const operationQuery = sanitize(previous || asli).replace(/\b((?:cara kerja|prinsip kerja|fungsi)\s+)combiner valve\b/i, '$1flow combiner valve');
  const operation = operationQuery !== asli && resolveQuestion(operationQuery, [], model).manualTopic?.purpose === 'cara_kerja';
  const baca = operation || tanyaHargaUnit(asli) || (asli !== ditulis && deps().variant?.compare) ? null : await bacaPertanyaan(asli, history, model);
  const maksud = baca && { ...baca };
  if (baca) {
    baca.question = adoptVariant(model, baca.question);
    baca.optimizedQuery = adoptVariant(model, baca.optimizedQuery);
    baca.asks = baca.asks.map(cari => adoptVariant(model, cari));
  }
  const trimmed = operation ? operationQuery : baca ? sanitize(baca.question) : asli;
  const offer = baca ? null : resolveAffirmative(trimmed, history);
  const riwayatRujukan = baca ? [] : history;
  const resolved = await stage('resolve', async () => resolveQuestion(trimmed, riwayatRujukan, model, offer));
  deps().resolvedQuestion = resolved;
  const q = adoptVariant(model, resolved.text);

  const lang = sessionLang(asli, history, deps().langHint);
  const tag = userTag(userName, history, asli);
  if (resolved.changedOperation) history = [];
  const contents = historyToContents(resolved.changedOperation ? [] : percakapan, 20);

  const foreignModel = detectForeignModel(q, model);
  if (foreignModel) {
    console.info('[scope] model asing terdeteksi: %s (aktif: %s)', foreignModel, model);
    deps().meta.route = 'foreign_model';
    return streamCanned(foreignModelTemplate(foreignModel, model, lang), onChunk);
  }

  if (/^(?:(?:berapa|nilai|standar|what is|the|tightening|spec|untuk|for|baut|bolt|pada|of)\s+)*(?:(?:torque|torsi)\s+(?:(?:baut|bolt|untuk|for|the|pada)\s+)*crankshaft|crankshaft\s+(?:bolt\s+)?(?:torque|torsi))[\s?.!]*$/i.test(trimmed)
      && !/\b(?:bearing cap|pulley|flywheel|damper|roda gila)\b/i.test(resolved.userContext.join(' '))) {
    deps().meta.route = 'clarify_fastener';
    return streamCanned(lang === 'en'
      ? choiceText(lang, 'Which crankshaft bolt?', ['Crankshaft bearing cap bolt torque', 'Crankshaft pulley bolt torque', 'Flywheel bolt torque'])
      : choiceText(lang, 'Torsi baut crankshaft yang mana?', ['Torsi baut bearing cap crankshaft', 'Torsi baut pulley crankshaft', 'Torsi baut flywheel']), onChunk);
  }

  const nalar = !baca && perluNalar(trimmed, history);
  const clarification = componentQuestion(trimmed, model, lang, history);
  if (clarification) {
    deps().meta.route = 'clarify_component';
    return streamCanned(clarification, onChunk);
  }

  if (paketTanpaJenis(trimmed, q, resolved.component)) {
    deps().meta.route = 'paket_tanya';
    return streamCanned(lang === 'en'
      ? 'Which package do you mean? The data has two kinds:\n- **Periodic Maintenance** by interval. Example: "package 500 hours" or "ps 2000".\n- **OH / reseal package** per component. Example: "OH package main pump" or "reseal package boom cylinder".\n\nName the package and I will list its parts with prices.'
      : 'Paket yang mana? Di data ada dua jenis:\n- **Periodic Maintenance** per interval. Contoh: "paket 500 jam" atau "ps 2000".\n- **Paket OH / reseal** per komponen. Contoh: "paket OH main pump" atau "paket reseal boom cylinder".\n\nSebut paketnya, nanti saya tampilkan daftar part beserta harganya.', onChunk);
  }

  if (tanyaHargaUnit(trimmed)) {
    deps().meta.route = 'harga_unit';
    return streamCanned(lang === 'en'
      ? `New unit prices are not in my data. I hold the ${model} manuals, parts catalog, Periodic Maintenance and spare part prices. For a new unit quotation, contact the Hexindo Sales team at your branch.\n\nIf you meant a specific part (e.g. a control unit), type the part name.`
      : `Harga unit baru tidak ada di data saya. Saya punya manual ${model}, katalog part, Periodic Maintenance, dan harga spare part. Untuk penawaran unit baru, hubungi tim Sales Hexindo di cabang.\n\nKalau maksudnya harga part tertentu (mis. control unit), sebut nama part-nya.`, onChunk);
  }

  const casualExact = isCasualExact(q);
  const { isFaultCode, codes } = detectFaultCodeInQuery(q);
  const hasServiceInterval = !isFaultCode && serviceIntervalHours(q) !== null;
  const namedSource = namedManualCategory(q);
  const fotoChat = model === 'ZX138MF-5G' && !namedSource && !resolved.manualTopic && !isFaultCode
    && /\b(?:foto\w*|photos?)\b/i.test(trimmed)
    && !/\b(?:foto|photo)\s+(?:unit|excavator|loader)\b/i.test(trimmed);
  const fotoPartZx138 = fotoChat && /\b(?:blibli|parts?|pn|filter|saringan|sensor|o[- ]?ring|seal|bearing|bushing|gasket|relay|breather|strainer|kit)\b/i.test(q);
  const fotoPn = fotoChat
    ? [...new Set((trimmed.match(/\b[A-Z0-9-]+\b/gi) ?? []).flatMap(token => extractCatalogCode(token) ?? []))].slice(0, 4)
    : [];
  const assembly = !baca || baca.searchType === 'parts' ? assemblyRequest(q, riwayatRujukan, model) : undefined;
  const mintaPart = baca ? baca.searchType === 'parts' : isPartsQuery(q);
  const partsPath = (!nalar && !resolved.manualTopic?.bucketReseal && !resolved.manualTopic?.matchFigureHeading && (mintaPart || !!assembly || fotoPartZx138 || fotoPn.length > 0)) || (hasServiceInterval && (baca ? baca.need === 'fact' : !mintaAlasan(trimmed)));
  const drive = kcmDriveComplaint(model, q);
  const omitFigures = declinesFigures(asli);
  const figCfg = omitFigures ? undefined : deps().figures;
  const drawingOnly = drawingOnlyRequest(trimmed);
  const subject = drawingOnly ? resolved.userContext.at(-1) ?? '' : trimmed;
  const catalogIntent = model === 'KCM 60ZV' && (!namedSource || namedSource === 'PARTS CATALOG') && !/\b(?:foto|photo|wiring|konektor)\w*/i.test(trimmed) && /\bpart number\b/i.test(subject) && /\bpaket overhaul\b/i.test(subject)
    && (drawingOnly || figCfg?.auto) ? intentCadangan(`gambar ${subject}`) : null;
  const retryCatalog = drawingOnly ? catalogIntent : null;
  const repeatDrawing = repeatingDrawing(trimmed, resolved.userContext);
  const explicitFigure = wantsFigure(trimmed) || drawingOnly || repeatDrawing;
  const missingIndex = explicitFigure && figCfg?.unavailable;
  const pinSpec = model === 'ZX200-5G' && isFrontAttachmentPinSpec(q);
  const boomLength = model === 'ZX48U-5A' && /\b(?:panjang\s+boom(?:nya|ny)?|boom(?:nya|ny)?\s+(?:length|panjang))\b/i.test(trimmed)
    && !/\b(?:cylinder|silinder|pin|hose|selang|wiring|pn|part number)\b/i.test(trimmed);
  const hasDetFigure = !!resolved.manualTopic || drive || pinSpec || boomLength || !!resolved.functionComponent;
  const nonVisualSingleValue = !explicitFigure && !resolved.userContext.length && !isSymptomQuery(q)
    && /\b(?:berat\w*|weight|bobot|kapasitas|capacity|konsumsi\s*(?:solar|bbm|bahan\s+bakar)|fuel\s*consumption|ampere|amper)\b/i.test(trimmed)
    && !/\b(?:torsi|torque|baut|bolt|pin|bushing|working\s*range|jangkauan|boom|arm|dimensi|dimensions?|ukuran|clearance|celah|valve|klep)\b/i.test(trimmed);
  const skipFigureLlm = !catalogIntent && !hasDetFigure && !explicitFigure && (
    drive ||
    (partsPath && !(figCfg?.autoOnPn && extractPartNumber(q)))
    || (isFaultCode && !resolved.component)
    || nonVisualSingleValue
  );
  if (!casualExact && !assembly && !isFaultCode && !extractPartNumber(q) && !hasServiceInterval && !resolved.manualTopic && !resolved.functionComponent) hangatkanDb(model);
  const pakaiKatalog = figCfg?.enabled && figCfg.auto && !casualExact && !drawingOnly && !fotoPn.length && !isCustomer();
  const figureSource = namedSource === 'BROSUR MANUAL' ? 'BROCHURE' : namedSource ?? (resolved.manualTopic?.matchFigureHeading ? resolved.manualTopic.kategori : undefined);
  const fotoLewatKatalog = fotoPartZx138 && !fotoPn.length;
  const figPromise = figCfg?.enabled && !casualExact && !skipFigureLlm && !fotoLewatKatalog ? stage('figures', async () => {
    if (fotoPn.length) return lookupFigures(model, { show: 'explicit', purpose: 'foto_unit', component: '',
      system: '', partNumbers: fotoPn, optional: false, fullSheet: false });
    const topic = resolved.manualTopic;
    if (drive && !topic) return lookupFigures(model, { show: 'helpful', purpose: 'cara_kerja', component: 'shift lever',
      system: '', partNumbers: [], optional: false, fullSheet: false, source: 'WORKSHOP MANUAL' });
    const dibaca: FigureIntent | null = catalogIntent?.component && catalogIntent.purpose === 'urai' ? catalogIntent : topic
      ? { show: explicitFigure ? 'explicit' : 'helpful', purpose: topic.purpose, component: topic.component,
          matchHeading: topic.matchFigureHeading && figureSource === topic.kategori,
          detail: topic.figureDetail,
          system: topic.purpose === 'cara_kerja' ? 'hidrolik' : '', partNumbers: [], optional: false, fullSheet: false }
      : pinSpec || boomLength
      ? { show: wantsFigure(trimmed) ? 'explicit' : 'helpful', purpose: 'spesifikasi', component: pinSpec ? 'pin and bushing' : 'working range',
          system: '', partNumbers: [], optional: false, fullSheet: false }
      : resolved.functionComponent
        ? { show: 'helpful', purpose: 'cara_kerja', component: resolved.functionComponent,
            system: '', partNumbers: [], optional: false, fullSheet: false }
        : (await analyzeFigureIntent(q, resolved.userContext.length || offer ? history : [])) ?? intentCadangan(q);
    if (!dibaca) return null;
    const judulGenerik = /^(?:daftar\s+(?:parts?|suku cadang)|data\s+parts?|parts?\s+catalog|katalog(?:\s+parts?)?|manual)(?:\s+khusus)?$/i;
    const topik = resolved.userContext.at(-1);
    const componentDrawing = drawingOnly && !!topik && (dibaca.purpose === 'foto_unit' || dibaca.show === 'none' || !dibaca.component.trim()) && !dibaca.fullSheet
      && !dibaca.partNumbers.length && !/\b(?:foto|photo|gambar)\s+(?:unit|excavator|loader)\b/i.test(trimmed);
    const cadangan = !componentDrawing && wantsFigure(trimmed) && dibaca.show === 'none' && !dibaca.partNumbers.length
      ? intentCadangan(q) : null;
    const fromHistory = componentDrawing && !resolved.component && topik ? intentCadangan('gambar ' + topik) : null;
    const dasar: FigureIntent = fromHistory?.component ? fromHistory : cadangan ? { ...cadangan, show: 'explicit' } : dibaca;
    const pulih: FigureIntent = componentDrawing && resolved.component
      ? { ...dasar, show: 'explicit', purpose: isPartsQuery(q) ? 'urai' : 'cara_kerja', component: resolved.component }
      : dasar.show === 'explicit' && !dasar.fullSheet && !dasar.partNumbers.length
      && wantsFigure(trimmed) && topik && resolved.component && judulGenerik.test(dasar.component)
      ? { ...dasar, component: resolved.component } : dasar;
    const cocok = pulih !== dasar && /\b(?:jangkauan|working range|digging depth|digging reach)\b/i.test(topik ?? '')
      ? { ...pulih, purpose: 'spesifikasi' as const, component: 'working range' } : pulih;
    const scoped: FigureIntent = resolved.assembly && !cocok.component.includes('+')
      ? { ...cocok, assembly: resolved.assembly, component: topic ? cocok.component : stripOtherManualAssemblies(cocok.component, resolved.assembly) }
      : { ...cocok };
    if (scoped.show === 'explicit' && scoped.purpose === 'wiring' && !scoped.system) scoped.system = intentCadangan(`gambar ${trimmed} ${topik ?? ''}`)?.system ?? '';
    const it: FigureIntent = arahPemasangan(scoped.show === 'none' && figCfg.autoOnPn && scoped.partNumbers.length ? { ...scoped, show: 'helpful', purpose: 'urai' } : scoped, trimmed);
    const fotoPartBukanUnit = it.purpose === 'foto_unit' && !it.component.trim() && !it.partNumbers.length
      && /\b(?:hexindo\s*parts?|parts?|pn|part\s*number|nomor\s+part|filter|element|seal|bearing|gasket)\b/i.test(`${trimmed} ${resolved.userContext.at(-1) ?? ''}`)
      && !/\b(?:unit|excavator|exca|loader|alat|mesin(?:nya)?\s+utuh|brosur|brochure)\b/i.test(trimmed);
    if (fotoPartBukanUnit) return { intent: { ...it, show: 'none' as const }, figures: [], more: [], reason: 'no_match' as const };
    if (it.show === 'none' || (it.show === 'helpful' && !figCfg.auto && !(figCfg.autoOnPn && it.partNumbers.length))) return { intent: it, figures: [], more: [] };
    const points = manualTestPoints(drawingOnly || repeatDrawing ? resolved.userContext.at(-1) ?? '' : trimmed);
    const emb = it.component && !it.partNumbers.length ? () => getEmbedding(it.component) : null;
    return lookupFigures(model, { ...it, points, source: figureSource }, emb);
  }) : null;

  if (retryCatalog?.purpose === 'urai' && retryCatalog.component && figPromise && !isFaultCode) {
    const drawing = await figPromise.catch(() => null);
    const sheets = drawing?.figures.filter(f => f.kind === 'exploded' && f.kategori === 'PARTS CATALOG') ?? [];
    deps().meta.route = sheets.length ? 'rag_found' : 'rag_canned';
    deps().meta.figureTrigger = `explicit:urai:${sheets.length}`;
    if (sheets.length) {
      deps().meta.figures = sheets;
      const titles = sheets.map(f => f.title).join('; ');
      return streamCanned(`${lang === 'en' ? 'Parts catalog' : 'Gambar urai katalog'} ${model}: ${titles}.`, onChunk);
    }
    return streamCanned(lang === 'en' ? 'No matching illustration retrieved. Which part number should I look up?'
      : 'Gambar yang cocok belum berhasil diambil. Mau dicari berdasarkan part number yang mana?', onChunk);
  }

  const cariJawaban = async () => isFaultCode && baca?.searchType !== 'parts'
    ? await resolveFaultCodes(codes, model, emit, lang)
    : !assembly?.combined && !resolved.manualTopic && (baca ? baca.asks.length >= 2 : isMultiAspectQuery(q))
      ? await resolveMultiAspectQuery(q, history, model, emit, baca)
      : !baca && partsPath && !isCustomer() && !hasServiceInterval && !fotoPartZx138 && !fotoPn.length && !isPartsQuery(trimmed)
        ? await resolveContextParts(q, trimmed, history, model, emit)
      : partsPath
        ? await resolvePartsQuery(q, history, model, emit, baca?.optimizedQuery)
        : await resolveNaturalLanguageQuery(q, history, model, emit, baca);
  const mulaiCari = Date.now();
  let routeResult = await cariJawaban();
  if (routeResult.type === 'rag_canned' && routeResult.gangguan && !deps().ramai?.() && Date.now() - mulaiCari < ULANG_CARI_MAKS_MS) {
    console.warn('[rag] data gagal diambil sesudah %d ms, dicari ulang 1x', Date.now() - mulaiCari);
    emit({ type: 'thinking', message: 'Data manual lambat merespons, saya cari ulang…' });
    routeResult = await cariJawaban();
  }

  if (catalogIntent && figPromise && (routeResult.type === 'rag_canned' || (routeResult.type === 'rag_found' && routeResult.priceTable))) {
    const sheets = (await figPromise.catch(() => null))?.figures.filter(f => f.kind === 'exploded' && f.kategori === 'PARTS CATALOG');
    if (sheets?.length) {
      deps().meta.figures = sheets;
      deps().meta.figureTrigger = `helpful:urai:${sheets.length}`;
    }
  }
  if (routeResult.type === 'rag_found' && routeResult.priceTable) {
    deps().meta.route = routeResult.type;
    if (figCfg?.enabled && !deps().meta.figures?.length) await gambarTabelHarga(model, routeResult.content, routeResult.priceTable, onChunk);
    else await streamCanned(routeResult.priceTable, onChunk);
    return routeResult.priceTable;
  }
  if (routeResult.type === 'rag_canned') {
    deps().meta.route = routeResult.type;
    if (fotoPn.length && figPromise) {
      const photos = await figPromise.catch(() => null);
      if (photos?.figures.length) {
        deps().meta.figures = photos.figures;
        const note = lang === 'en' ? 'Matching product photos from Hexindo’s official Blibli store are attached.'
          : 'Foto produk dengan part number yang cocok terlampir dari toko resmi Hexindo di Blibli.';
        return streamCanned(routeResult.text + '\n\n' + note, onChunk);
      }
    }
    return streamCanned(missingIndex ? (lang === 'en' ? 'Illustration retrieval is disabled for this unit. ' : 'Pengambilan gambar untuk unit ini tidak aktif. ') + routeResult.text : routeResult.text, onChunk);
  }

  const customer         = isCustomer();
  const gsTechnical      = routeResult.type === 'google_search' && routeResult.mode === 'technical';
  if (customer && gsTechnical) {
    deps().meta.route = 'customer_no_data';
    return streamCanned(customerNoDataTemplate(model, lang), onChunk);
  }
  const need: Need       = customer || (routeResult.type === 'google_search' && routeResult.mode !== 'technical') ? 'fact'
    : isFaultCode && (!baca || baca.need === 'fact') ? 'complaint' : deps().niat?.need ?? tebakNeed(trimmed);
  const rusak            = need === 'damage' || need === 'finding';
  const fotoLalu         = deps().fotoLalu && (rusak || deps().niat?.photo) ? toInlineData(deps().fotoLalu!) : undefined;
  const promoOn          = promoAktif();
  const ragRaw           = routeResult.type === 'rag_found'
    ? routeResult.content
        .replace(/Hitachi\s+Astrea\s*/gi, '')
        .replace(/\{?(mm|cm|m)\}?\^([23])\b/g, (_, u: string, d: string) => u + (d === '2' ? '²' : '³'))
    : '';
  const dataPolos        = repairWeightRows(promoOn ? ragRaw : tanpaHargaDb(ragRaw));
  const varian           = withVariantData(dataPolos, `${ditulis}\n${maksud?.question ?? ''}`, `${baca?.optimizedQuery ?? ''} ${q}`);
  const ragContent       = varian.content + (varian.own && `\n\n${varian.own}`);
  const dataLabel        = routeResult.type === 'rag_found' ? routeResult.dataLabel : '';
  const ragConfidence    = routeResult.type === 'rag_found' ? routeResult.confidence : undefined;
  const lemah            = ragConfidence === 'low';
  const webHibrida       = !customer && routeResult.type === 'rag_found' && routeResult.web === true && !!ragContent
    && (lemah || !((need === 'result' || (!baca && adalahLaporan(trimmed))) && history.some(m => m.role === 'assistant')));
  const gsCompany        = routeResult.type === 'google_search' && routeResult.mode === 'company';
  const pakaiWeb         = gsTechnical || gsCompany || webHibrida;
  deps().meta.route      = routeResult.type === 'google_search' ? `google_${routeResult.mode}` : webHibrida ? 'rag_web' : routeResult.type;
  deps().meta.confidence = ragConfidence;
  deps().meta.degraded   = routeResult.type === 'rag_found' && routeResult.rerankDegraded === true;
  const isCasual = routeResult.type === 'google_search' && routeResult.mode === 'casual';
  const isFollowUp = !offer && isShortFollowUp(asli, history);
  const recentComplaint = !baca && trimmed.split(/\s+/).length <= 8
    && history.filter(m => m.role === 'user').slice(-2).some(m => isSymptomQuery(m.content));
  const diagnostic = need !== 'fact' || isFaultCode || (!baca && isSymptomQuery(q)) || WANTS_DETAIL_RE.test(q) || recentComplaint;
  const answersDiagnosis = diagnostic && !isCasual && dataLabel !== RAG_LABEL.parts;
  const laporan = need === 'result' || (!baca && need !== 'analysis' && (adalahLaporan(trimmed) || lanjutanDiagnosa(history, trimmed)));
  const reasoning = laporan || needsReasoning(need) || isFaultCode || (!baca && isSymptomQuery(trimmed));
  const thinkingLevel: ThinkingLevel = !customer && !isCasual && dataLabel !== RAG_LABEL.parts && reasoning ? DIAGNOSIS_THINKING : 'low';
  const thinkHeadroom    = answersDiagnosis ? 4096 : 0;
  const maxOutputTokens  = (ragContent ? (need === 'procedure' || WANTS_LIST_RE.test(trimmed) ? 8192 : 4096) : gsTechnical ? 2048 : 1536) + thinkHeadroom;
  const laporanLanjutan = !!ragContent && dataLabel === RAG_LABEL.manual && laporan && history.some(m => m.role === 'assistant');
  const hypothetical = !baca && tanyaGejala(trimmed) && !laporan;
  const mintaIsiKatalog = dataLabel === RAG_LABEL.parts && /\b(?:katalog|catalog)\w*/i.test(trimmed) && /\b(?:detail\w*|lengkap\w*|rinci\w*|semua|full|complete)\b/i.test(trimmed);
  const keluhan = need === 'complaint' || (!baca && (isFaultCode || (need === 'fact' && isSymptomQuery(trimmed))));
  const tahapManual = !customer && answersDiagnosis && keluhan && !isFaultCode;
  const catatanJawab = rusak
    ? (need === 'damage' ? catatanKerusakan : catatanLanjutanKerusakan)(!!fotoLalu)
    : hypothetical
    ? '\n[Teknisi menanyakan kemungkinan gejala. Jelaskan gejala yang didukung sumber dan tandai jika buktinya terbatas. Jangan menyimpulkan ada hasil pengukuran atau menggugurkan penyebab. Berikan prosedur tes hanya jika diminta.]'
    : laporanLanjutan
    ? '\n[Ini laporan hasil cek/ukur dari teknisi untuk kasus yang sedang berjalan. Buka tanpa label atau heading. Bila standar dan kondisi uji cocok, jelaskan artinya: di luar standar → berhenti di situ, ikuti tindakan manual pada komponen itu, bukan langkah tabel berikutnya. Hasil normal → lanjut sesuai cabang manual. Bila aman dan tertulis, beri SATU pemeriksaan atau perbaikan berikutnya dengan judul ### yang menyebut item, alasan, daftar BERNOMOR satu aksi per nomor termasuk pengamanan, lalu **Standar:**, **Kalau normal:** dan **Kalau di luar standar:** hanya sesuai sumber. Bila data belum cukup, jangan mengarang prosedur atau melompati syarat.]'
    : drive && !customer && ragContent && (isSymptomQuery(trimmed) || kcmDriveComplaint(model, trimmed))
    ? KCM_DRIVE_NOTE
    : tahapManual
    ? catatanKeluhan(ragContent)
    : mintaIsiKatalog
    ? '\n[Teknisi minta isi katalog. Cari section yang memuat komponen yang sedang dibahas, lalu tampilkan SEMUA item section itu dalam satu tabel (item, part number, nama, qty). Jangan mengulang jawaban sebelumnya dan jangan memecahnya jadi beberapa heading untuk part yang sama.]'
    : isFollowUp && ragContent && need === 'fact'
    ? '\n[Ini pertanyaan lanjutan pendek. Tanya satu fakta → 1–4 kalimat atau 1 tabel kecil. Tanya cara, alasan atau prosedur → jelaskan tuntas langkah demi langkah. Tanpa salam pembuka, tanpa mengulang penjelasan/karakteristik yang sudah ada di jawaban sebelumnya, tanpa heading kalau isinya cuma satu topik.]'
    : '';
  const multiAspek = ragContent.includes('[PERTANYAAN MULTI-ASPEK');
  const analisaUtama = need !== 'fact' && !isFaultCode && !catatanJawab && dataLabel !== RAG_LABEL.parts && !multiAspek;
  const batasUkur = answersDiagnosis && !rusak
    ? '\n[Nomor kanal bukan hasil cek. Hanya ucapan teknisi yang menetapkan kondisi ukur, bukan dugaan AI atau syarat manual. Jika satuan atau kondisi pembanding belum jelas, tanyakan yang kurang sebelum menilai normal/abnormal. Jangan sarankan bongkar atau ganti tanpa hasil uji dan prosedur yang mendukung.]'
    : '';
  const followUpNote = batasUkur + (baca?.repeat ? CATATAN_ULANG : '') + catatanJawab + (need === 'fact' || rusak || dataLabel === RAG_LABEL.parts || (multiAspek && (need === 'explain' || need === 'procedure')) ? ''
    : laporanLanjutan ? CATATAN_ANALISA_LAPORAN
    : analisaUtama ? catatanSesuaiNiat(need, !!ragContent, !!fotoLalu)
    : catatanAnalisaTambahan(isFaultCode));
  const rerankDegraded = routeResult.type === 'rag_found' && routeResult.rerankDegraded === true;
  const caveat = rerankDegraded
    ? RERANK_DEGRADED_NOTE
    : !rusak && !analisaUtama && ragConfidence !== 'high' && !(webHibrida && lemah) && !ADA_HARGA_WEB_RE.test(ragContent)
      ? MEDIUM_CAVEAT
      : '';
  if (rerankDegraded) console.warn('[rerank] gagal — jawaban ditandai degraded ke teknisi');
  const priorSubject = drawingOnly ? [...resolved.userContext].reverse().find(s => !drawingOnlyRequest(s)) : undefined;
  const shownQuery = offer ? `${trimmed}\n[User menerima tawaranmu di jawaban sebelumnya → yang diminta: ${offer}. Jawab langsung permintaan itu, jangan minta klarifikasi.]`
    : operation && detail ? `${operationQuery}\nLanjutan teknisi: ${asli}`
    : priorSubject ? `${sanitize(priorSubject).slice(0, 350)}\nLanjutan teknisi: ${trimmed}` : denganMaksud(ditulis, maksud);
  const kasus = !hypothetical && dataLabel === RAG_LABEL.manual && (diagnostic || laporan) ? blokKasus(history, asli) : '';
  const bolehGambar = (r: { intent: FigureIntent } | null) => !!r && (!isCasual || r.intent.purpose === 'foto_unit'
    || (drawingOnly && r.intent.show === 'explicit' && resolved.userContext.length > 0));
  const wantsCatalog = dataLabel === RAG_LABEL.parts || isPartsQuery(q) || hasServiceInterval || /\b(?:exploded|gambar urai|inner parts)\b/i.test(q);
  const katalog = figCfg?.enabled && ragContent && wantsCatalog && (!figureSource || /PARTS CATALOG/.test(figureSource)) ? potonganKatalog(ragContent) : [];
  const petaPromise = katalog.length ? stage('figures', () => petaGambarKatalog(model, katalog)) : null;
  const pnRag = figCfg?.enabled && ragContent && wantsCatalog && !fotoPn.length ? kodePart(ragContent) : [];
  const fotoPromise = pnRag.length ? stage('figures', () => fotoPartUntuk(model, pnRag)).catch(() => []) : null;
  const drawingGrace = Number(process.env.MANUAL_FIGURES_DRAWING_GRACE_MS) || Math.max(FIGURE_GRACE_MS, 900);
  const batasGambar = Date.now() + (drawingOnly ? drawingGrace : FIGURE_GRACE_MS);
  const tenggat = async <T,>(p: Promise<T> | null, deadline = batasGambar) => {
    if (!p) return null;
    const sisa = deadline - Date.now();
    if (sisa <= 0) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([p, new Promise<null>(r => { timer = setTimeout(() => r(null), sisa); })]);
    } finally {
      clearTimeout(timer);
    }
  };
  const [figAwal, petaCepat, fotoCepat] = await Promise.all([tenggat(figPromise), tenggat(petaPromise), fotoLewatKatalog ? tenggat(fotoPromise) : null]);
  const konteksFig = konteksGambar(ragContent, resolved.userContext.length || offer ? history : []);
  let figRes = bolehGambar(figAwal) && figAwal ? sesuaikanKonteks(figAwal, konteksFig, model) : null;
  const cariDariRag = (r: FigureResult | null): Promise<FigureResult> | null => {
    if (!r || r.intent.matchHeading || !bolehGambar(r) || r.reason !== 'no_match' || !ragContent) return null;
    if (r.intent.show !== 'explicit' && !(r.intent.show === 'helpful' && (!r.intent.component.trim() || komponenGenerik(r.intent.component)))) return null;
    const dariRag = intentDariRag(ragContent, r.intent);
    return dariRag ? stage('figures', () => lookupFigures(model, dariRag)) : null;
  };
  const cadanganAwal = cariDariRag(figRes);
  const cadanganGambar = figRes ? cadanganAwal : figPromise?.then(cariDariRag) ?? null;
  const figCadanganCepat = await tenggat(cadanganAwal);
  if (figCadanganCepat?.figures.length) figRes = figCadanganCepat;
  const notaKatalog = petaCepat ? catatanKatalog(petaCepat) : petaPromise ? CATATAN_KATALOG_MENYUSUL : '';
  const notaFoto = fotoLewatKatalog && fotoPromise && (fotoCepat?.length || !fotoCepat)
    ? CATATAN_GAMBAR_MENYUSUL + '\nSebut part number yang cocok dari katalog unit agar aplikasi dapat memasangkan foto produknya.'
    : '';
  const notaGambar = cadanganAwal && !figCadanganCepat ? CATATAN_GAMBAR_MENYUSUL
    : figRes ? (figRes.intent.show !== 'explicit' ? '' : pakaiKatalog && !explicitFigure && !figRes.figures.length ? CATATAN_GAMBAR_MENYUSUL : figurePromptNote(figRes))
    : figPromise && explicitFigure ? CATATAN_GAMBAR_MENYUSUL : '';
  const figNote = figCfg?.enabled
    ? notaKatalog && !figRes?.figures.length
      ? notaKatalog
      : `${notaGambar}${notaKatalog}`
    : !missingIndex && !omitFigures && wantsFigure(trimmed)
      ? '\n\n[MODE SUARA: lampiran gambar tidak ditampilkan di layar pada mode suara — jelaskan isi atau komponennya secara lisan dan sarankan tanya lewat chat teks bila butuh melihat gambarnya; JANGAN katakan gambarnya "belum tersedia di arsip".]'
      : '';
  const userText         = ragContent
    ? `${shownQuery || 'Halo'}${followUpNote}${caveat}${kasus}\n\n[${dataLabel}]\n${ragContent}${webHibrida ? `\n\n${HYBRID_DIRECTIVE(model, lemah)}` : ''}`
    : gsCompany
      ? `${shownQuery}\n\n${COMPANY_DIRECTIVE}`
    : gsTechnical
      ? `${shownQuery}${followUpNote}\n\n${EXTERNAL_DIRECTIVE(model)}`
      : `${shownQuery || 'Halo'}${followUpNote}`;

  const jawabanLalu = history.filter(m => m.role === 'assistant' && m.content?.trim()).at(-1)?.content ?? '';
  const notaTerjemah = mintaTerjemah(asli) && jawabanLalu
    ? `\n\n[PERMINTAAN TERJEMAH: tulis ulang JAWABAN SEBELUMNYA di bawah ini dalam bahasa yang diminta teknisi. Terjemahkan kata-katanya saja. Salin setiap angka, harga Rp, PN, kode, satuan, tanggal dan isi sel tabel persis di kolom yang sama — jangan menukar harga promo dengan harga normal, jangan menambah, membuang, atau menghitung ulang baris.]\n<<<\n${jawabanLalu.slice(0, 8000)}\n>>>`
    : '';
  const bahasa = langDirective(lang);
  const drawingNote = (drawingOnly || repeatDrawing || (resolved.manualTopic?.matchFigureHeading && /^\s*(?:kirim(?:kan)?\s+)?gambar\b/i.test(trimmed) && !/\b(?:dan|serta|berapa|jelaskan|sekalian)\b/i.test(trimmed))) && figCfg?.enabled
    ? '\n[Teknisi hanya meminta gambar. Cukup identifikasi subjek dalam satu atau dua kalimat. Jangan menyalin daftar komponen atau prosedur.]' : '';
  const photoFollowUp = priorSubject && /\b(?:foto|photo)\w*/i.test(trimmed)
    ? '\n[Permintaan foto lanjutan. Gunakan subjek terakhir jika jelas. Bedakan foto asli dari diagram atau gambar urai. Yang tersedia hanya diagram → cukup satu kalimat menyebut komponennya, tanpa menebak nama dokumen sumber gambar dan tanpa menjelaskan keterbatasan manual. Minta klarifikasi hanya bila subjek masih ambigu.]' : '';
  const missingNote = missingIndex ? '\n[Pengambilan gambar untuk unit ini tidak aktif. Jangan simpulkan indeks kosong atau chat hanya mendukung teks. Jawab dari teks dan cantumkan kode gambar, dokumen serta halaman hanya jika tertulis. Jangan mengganti dengan unit lain.]' : '';
  const userTextFig = `${userText}${notaTerjemah}${notaFoto || figNote}${drawingNote}${photoFollowUp}${missingNote}${customer ? CUSTOMER_DIRECTIVE : ''}`;
  contents.push({ role: 'user', parts: [...(fotoLalu ? [fotoLalu] : []), { text: `${tag}\n${userTextFig}${bahasa ? `\n\n${bahasa}` : ''}` }] });

  const evidence = routeResult.type === 'rag_found'
    ? routeResult.evidence ? [...routeResult.evidence, ...evidenceBlocks(varian.own)] : evidenceBlocks(ragContent) : [];
  const manualResponse = dataLabel === RAG_LABEL.manual || gsTechnical;
  const discount = /\b(?:diskon|discount|promo)(?:nya|ny)?\b/i.test(asli);
  const output = measurementOutput(answerGuard(manualResponse ? evidence : null, model, asli, lang, ragContent, diagnostic || laporan), discount ? () => {} : onChunk);
  const pembuka = saringPembuka(output.chunk);
  const katalogPromise = pakaiKatalog ? katalogGambar(model) : null;
  const generated = await callProxyStream({
    contents,
    ...systemFor(model, isCasual, {
      parts: dataLabel === RAG_LABEL.parts || hasServiceInterval || KATA_HARGA_RE.test(q) || PARTS_DATA_RE.test(ragContent),
      fault: isFaultCode || FAULT_DATA_RE.test(ragContent),
      web: pakaiWeb || ragContent.includes('[SUMBER EKSTERNAL]'),
      image: !!fotoLalu,
    }, drive),
    generationConfig:  { maxOutputTokens, temperature: 0.3, thinkingConfig: { thinkingLevel } },
  }, pembuka.chunk, pakaiWeb);
  pembuka.flush();
  output.flush();
  const verified = output.final(await lengkapiHargaAman(rapikanFormat(scrubLeaks(generated), lang), ragContent, history, lang));
  if (readChoices(verified.text)) {
    if (discount) streamCanned(verified.text, onChunk);
    deps().meta.route = 'clarify_context';
    return verified.text;
  }
  const fullText = isCasual ? buangKodeKarangan(verified.text, [asli, ...history.map(m => m.content ?? '')].join('\n'), lang) : verified.text;
  if (discount) streamCanned(fullText, onChunk);
  const finalDeadline = Date.now() + (explicitFigure ? 3000 : 650);
  const [figTelatMentah, figCadangan, petaKatalog, foto] = await Promise.all([
    figRes ? null : tenggat(figPromise, finalDeadline),
    figCadanganCepat ?? tenggat(cadanganGambar, finalDeadline),
    petaCepat ?? tenggat(petaPromise, finalDeadline),
    fotoCepat ?? tenggat(fotoPromise, finalDeadline),
  ]);
  const figTelat = figTelatMentah
    ? sesuaikanKonteks(figTelatMentah, `${konteksFig} ; ${konteksGambar('', [{ role: 'assistant', content: fullText }])}`, model)
    : null;
  const figMentah = figCadangan?.figures.length ? figCadangan : figRes ?? (bolehGambar(figTelat) ? figTelat : null);
  let figSaring = figMentah && fullText ? saringDenganJawaban(figMentah, fullText) : figMentah;
  if (figMentah && fullText && !figSaring?.figures.length && figMentah.kandidat?.length && !figMentah.intent.fullSheet) {
    const ulang = saringDenganJawaban(sesuaikanKonteks({ ...figMentah, figures: [] }, `${konteksFig} ; ${fullText}`, model), fullText);
    if (ulang.figures.length) {
      console.info('[figures] pilih ulang dari jawaban: %s', ulang.figures.map(f => f.title.slice(0, 60)).join(' + '));
      figSaring = ulang;
    }
  }
  const fotoPart = foto ? pilihFotoPart(foto, fullText) : [];
  const gambarKatalog = fotoPn.length || (fotoLewatKatalog && fotoPart.length)
    ? [] : pilihGambarKatalog(petaKatalog ?? [], fullText);
  const figFinal = gabungGambarKatalog(figSaring, [...fotoPart, ...gambarKatalog], figSaring?.intent ?? { show: 'helpful', purpose: 'urai', component: '', system: '', partNumbers: [], optional: false, fullSheet: false });
  const punya = figFinal?.figures ?? [];
  const bolehOtomatis = !!katalogPromise && !!ragContent && !isCasual && dataLabel !== RAG_LABEL.parts && !gambarKatalog.length && !fotoPart.length
    && !(punya.length && figFinal?.intent.show === 'explicit');
  const katalogOto = bolehOtomatis ? await tenggat(katalogPromise, Date.now() + GAMBAR_OTOMATIS_MS) : null;
  const otomatis = katalogOto?.length
    ? pilihOtomatis(katalogOto, idBukti(routeResult.type === 'rag_found' ? routeResult.content : ''), fullText, q, batasOtomatis(fullText) - punya.length, punya) : [];
  if (punya.length || otomatis.length) deps().meta.figures = [...punya, ...otomatis];
  if (figFinal?.suggestions?.length) deps().meta.figureSuggestions = figFinal.suggestions;
  if (figFinal) deps().meta.figureTrigger = `${figFinal.intent.show}:${figFinal.intent.purpose}:${figFinal.figures.length}${figFinal.suggestions?.length ? `+s${figFinal.suggestions.length}` : ''}${gambarKatalog.length ? `:katalog${gambarKatalog.length}` : ''}${fotoPart.length ? `:foto${fotoPart.length}` : ''}${figRes ? '' : ':late'}`;
  if (otomatis.length) {
    deps().meta.figureTrigger = `${deps().meta.figureTrigger ?? 'auto'}:taut${otomatis.length}`;
    console.info('[figures] otomatis: %s', otomatis.map(f => f.title.slice(0, 60)).join(' + '));
  }
  const situs = pakaiWeb ? situsWeb(deps().meta.webSources) : [];
  if (pakaiWeb) console.info('[web] route=%s sumber=%d %s', deps().meta.route, deps().meta.webSources?.length ?? 0, situs.join(' '));
  if (routeResult.type === 'rag_found' && TABEL_HARGA_RE.test(fullText)) deps().meta.confidence = undefined;

  const complete = routeResult.type === 'rag_found' && !situs.length && !!fullText && looksComplete(fullText)
    && ![STREAM_CUT_NOTE, STREAM_HALT_NOTE, STREAM_LONG_NOTE].some(note => fullText.includes(note.trim()));
  if (complete) deps().meta.cacheable = true;
  else if (routeResult.type === 'rag_found' && fullText) {
    console.warn('[cache] jawaban tidak di-cache (%d huruf, tampak tidak utuh)', fullText.trim().length);
  }

  if (ragContent && fullText && routeResult.type === 'rag_found') {
    const audit = auditMeasurements(fullText, evidence, model, dariTeknisi(history, asli));
    deps().meta.groundingUnknown = audit.unknown + verified.withheld;
    if (deps().meta.groundingUnknown) deps().meta.cacheable = false;
    console.info('[grounding] checked=%d supported=%d unknown=%d withheld=%d %s', audit.checked, audit.supported, audit.unknown, verified.withheld, audit.asing.slice(0, 5).join(' ; '));
  }

  return fullText || FALLBACK_RESPONSE;
}

async function gambarTabelHarga(model: UnitModel, isi: string, tabel: string, onChunk: (text: string) => void): Promise<void> {
  const potongan = potonganKatalog(isi);
  const cari = Promise.all([
    potongan.length ? petaGambarKatalog(model, potongan).catch(() => []) : [],
    fotoPartUntuk(model, kodePart(tabel)).catch(() => []),
  ]);
  await streamCanned(tabel, onChunk);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hasil = await Promise.race([cari, new Promise<null>(r => { timer = setTimeout(() => r(null), GAMBAR_HARGA_MS); })]);
  clearTimeout(timer);
  if (!hasil) return;
  const gambar = [...pilihFotoPart(hasil[1], tabel), ...pilihGambarKatalog(hasil[0], tabel)];
  if (!gambar.length) return;
  deps().meta.figures = gambar;
  deps().meta.figureTrigger = `helpful:urai:${gambar.length}:harga`;
}

const denganKomponen = (query: string, komponen: string): string => {
  const ada = query.toLowerCase();
  return komponen && !komponen.toLowerCase().split(/[\s,]+/).some(k => k.length > 2 && ada.includes(k)) ? `${query} ${komponen}`.trim() : query;
};

export async function generateResponse(
  model: UnitModel,
  userName: string,
  history: Message[],
  rawInput: string,
  attachments: InlineImage[],
  onChunk: (text: string) => void,
  onAgentEvent?: AgentEventEmit,
): Promise<string> {
  resetUsage();
  const percakapan = lengkapiRiwayatFoto(currentCase(history, rawInput));
  return tutupVarian(model, sanitize(rawInput), percakapan, rawInput, onChunk,
    () => jawabFoto(model, userName, percakapan, rawInput, attachments, onChunk, onAgentEvent), attachments);
}

async function jawabFoto(
  model: UnitModel,
  userName: string,
  percakapan: Message[],
  rawInput: string,
  attachments: InlineImage[],
  onChunk: (text: string) => void,
  onAgentEvent?: AgentEventEmit,
): Promise<string> {
  hangatkanDb(model);
  const emit: AgentEventEmit = onAgentEvent ?? (() => {});
  const history = samakanRiwayat(model, percakapan);
  const userInput = adoptVariant(model, sanitize(rawInput));
  deps().resolvedQuestion = resolveQuestion(userInput, history, model);
  let fotoParts = isPartsQuery(userInput);
  const captionFaults = detectFaultCodeInQuery(userInput).codes;
  let fotoFault = captionFaults.length > 0;
  const contents: VContent[] = historyToContents(percakapan);
  const currentParts: Part[] = [];
  const lang = sessionLang(userInput, history, deps().langHint);
  const foreignModel = detectForeignModel(userInput, model);
  if (foreignModel) {
    deps().meta.route = 'foreign_model';
    return streamCanned(foreignModelTemplate(foreignModel, model, lang), onChunk);
  }

  emit({ type: 'thinking', message: 'Membaca foto…' });
  deps().meta.route = 'image';
  const imageParts = attachments
    .filter(a => a?.mimeType && a?.data)
    .map(toInlineData);
  if (imageParts.length === 0) return 'Maaf, gagal membaca file gambar.';
  let sendImageToModel = true;
  let dataFoto = '';
  let photoNotice = '';
  let photoDiagram: Promise<import('./types').ManualFigureRef[]> | undefined;
  let photoEvidence: ReturnType<typeof evidenceBlocks> | null = null;
  const photoDiagnosis = !isCustomer() && !fotoParts && !KATA_HARGA_RE.test(userInput) && !/\bp\/?n\b/i.test(userInput);
  let thinkFoto: ThinkingLevel = 'low';

  try {
    emit({ type: 'thinking', message: fotoParts ? 'Membaca label komponen…' : 'Mencocokkan informasi pada foto…' });
    const limit = faultBatchLimit(captionFaults.length, lang);
    if (limit) return streamCanned(limit, onChunk);
    const imageScan = !captionFaults.length ? stage('ocr', () => extractImageFacts(imageParts), { lane: 'image_facts' }).catch(() => ({ pns: [] as string[], component: '', topic: '' })) : null;
    const niatFoto = !captionFaults.length && !isCustomer()
      ? analyzeIntent(userInput.trim() || '(no text, only the attached photo)', history, imageParts[0], model) : null;
    const faultCodes = captionFaults.length ? captionFaults : fotoParts ? []
      : await stage('ocr', () => extractFaultCodes(imageParts), { lane: 'fault_codes' }).catch(() => []);

    if (faultCodes.length > 0) {
      fotoFault = true;
      emit({
        type: 'thinking',
        message: faultCodes.length === 1
          ? `Terbaca kode ${faultCodes[0]} — mencocokkan ke manual…`
          : `Terbaca ${faultCodes.length} kode: ${faultCodes.join(', ')} — mencocokkan ke manual…`,
      });
      emit({ type: 'tool_call', tool: 'search_technical_manual' });
      const perCodeTopN = faultCodes.length >= 3 ? 2 : 3;
      const settled: PromiseSettledResult<FaultHit>[] = [];
      for (let i = 0; i < faultCodes.length; i += 3) {
        settled.push(...await Promise.allSettled(faultCodes.slice(i, i + 3).map(async code => {
          const ac = code.match(AC_CODE_RE);
          if (ac) return searchAcCode(code, ac[1], model, perCodeTopN);
          const terms = extractSearchTerms(code);
          const result = await searchTechnicalManualMulti(terms, model, perCodeTopN);
          let content = result.content;

          if (result.hasResults) {
            const pCodes = extractRelatedPCodes(content, extractSearchTerms(code));
            if (pCodes.length > 0) {
              emit({ type: 'tool_call', tool: 'search_engine_manual' });
              const emResult = await searchEngineManual(pCodes, model);
              emit({ type: 'tool_result', tool: 'search_engine_manual', found: emResult.hasResults });
              if (emResult.hasResults) {
                content += '\n\n[ENGINE MANUAL]\n' + emResult.content;
              }
            }
          }

          return { code, found: result.hasResults, content, failed: !result.hasResults && !!result.ragError,
            uncertain: result.hasResults && !mentionsCode(result.content, code) };
        })));
      }
      const batch = classifyFaults(faultCodes, settled);
      const { found, missing: notFound } = batch;
      emit({ type: 'tool_result', tool: 'search_technical_manual', found: found.length > 0 });
      if (!found.length && !batch.failed.length && !batch.uncertain.length) {
        return streamCanned(isCustomer() ? customerFaultCodeTemplate(notFound.join(', '), model, lang) : imageCodesNotFoundTemplate(notFound, model, lang), onChunk);
      }
      const notice = faultNotice(batch, lang);
      if (notice) {
        deps().meta.degraded = true;
        if (!found.length) return streamCanned(notice, onChunk);
        photoNotice = notice + '\n\n';
      }

      if (photoDiagnosis) thinkFoto = DIAGNOSIS_THINKING;
      const noteBase = userInput || 'Analisa fault code ini dan berikan diagnosis lengkap.';
      const note = `Fault code ${captionFaults.length ? 'yang disebut teknisi' : 'terdeteksi dari gambar'}: **${found.map(f => f.code).join(', ')}**\n\n` +
        `INSTRUKSI: Jelaskan SETIAP fault code di atas dalam heading terpisah (### Kode X). ` +
        `Jangan jadikan satu kode sebagai catatan/footnote kode lain. ` +
        `Pemeriksaan yang sama untuk beberapa kode ditulis sekali saja sesudah semua kode, tiap jenis cek berjudul "### Langkah 1. Cek …" (jawaban English: "### Step 1. …") berurutan. ` +
        `Hasil tiap langkah cek ditulis di paragraf sendiri dengan label tebal **Standar:**, **Kalau normal:**, **Kalau di luar standar:** (yang ada di data saja). ` +
        `Jelaskan hubungan antarkode hanya bila didukung data manual dan kondisi yang dilaporkan teknisi. ` +
        noteBase + (isCustomer() ? '' : catatanAnalisaTambahan(true));

      const injection = `[DATA MANUAL TERSEDIA]\n${found.map(f => `[Fault Code: ${f.code}]\n${f.content}`).join('\n\n===\n\n')}`;
      if (notice) currentParts.push({ text: notice + '\nBatasi diagnosis hanya pada kode dengan blok bukti di bawah. Jangan menebak kode lain.' });
      if (found.length === 1 && !notice && deps().figures?.photoFault && !isCustomer()) {
        const code = found[0].code;
        photoDiagram = lookupFigures(model, { show: 'helpful', purpose: 'wiring', component: code,
          system: 'listrik', partNumbers: [], optional: true, fullSheet: false })
          .then(r => relatedDiagram(r.figures, code)).catch(() => []);
      }
      sendImageToModel = false;
      photoEvidence = found.flatMap(f => evidenceBlocks(f.content));
      currentParts.push({ text: `${note}\n\n${injection}` });
    } else {
      emit({ type: 'thinking', message: 'Tidak ada fault code terbaca — menganalisa kondisi visual…' });
      const q = userInput.trim();
      let ragBlock = '';
      const scan = await imageScan ?? { pns: [], component: '', topic: '' };
      const niat = await niatFoto;
      const temuan = adaAnalisaKerusakan(history) && (niat?.need === 'damage' || niat?.need === 'finding');
      const rusak = temuan || niat?.need === 'damage' && !!niat.component && (!!q || !scan.pns.length);
      const paham = !!q && !!niat?.question;
      const tanya = paham && bacaanSetia(q, niat.question, history) ? sanitize(niat.question) : q;
      if (paham) fotoParts = niat.searchType === 'parts';
      const analisa = !!q && !rusak && !!niat && niat.need !== 'fact' && niat.searchType !== 'parts';
      const technicalCaption = rusak || analisa || !fotoParts && !paham && (asksManualTask(q) || isSymptomQuery(q));
      const codes = extractPartNumber(q) || technicalCaption ? [] : scan.pns;
      const listMode = codes.length >= 2 || (codes.length === 1 && extractPartNumber(codes[0]) !== codes[0]);
      const imagePN = listMode ? null : codes[0] ?? null;
      const hargaFoto = KATA_HARGA_RE.test(q);
      console.info('[foto] komponen=%s topik=%s pn=%s harga=%s', scan.component || '-', scan.topic || '-', codes.join(',') || '-', hargaFoto ? 1 : 0);
      const partsAsk = fotoParts || !!imagePN || listMode || hargaFoto;
      fotoParts = partsAsk;
      let route: RagRouteResult | null = rusak && niat ? await resolveKerusakan(niat, model, emit, lang) : listMode ? await searchPhotoCodes(codes, model, emit) : null;
      if (imagePN) {
        emit({ type: 'thinking', message: `Terbaca part number ${imagePN} — mencari di katalog…` });
        route = await resolvePartsQuery(`${q} ${imagePN}`.trim(), history, model, emit);
      }
      if (route?.type !== 'rag_found' && scan.component && partsAsk) {
        emit({ type: 'thinking', message: `Terlihat ${scan.component} — mencari di katalog…` });
        const byComponent = hargaFoto ? `harga ${q.replace(MINTA_HARGA_RE, ' ').replace(/\s+/g, ' ').trim()} ${scan.component}`.replace(/\s+/g, ' ') : `${scan.component} part number`;
        route = await resolvePartsQuery(byComponent, [], model, emit, byComponent);
      }
      const visualHint = scan.component || scan.topic;
      if (!route && (extractPartNumber(q) || visualHint || (q.split(/\s+/).length >= 3 && !isCasualExact(q)))) {
        const searchQ = visualHint ? `${tanya} ${visualHint}`.trim() : tanya;
        deps().resolvedQuestion = resolveQuestion(searchQ, history, model);
        route = (paham ? fotoParts : isPartsQuery(q)) || hargaFoto
          ? await resolvePartsQuery(searchQ, history, model, emit)
          : await resolveNaturalLanguageQuery(searchQ, history, model, emit, q && niat ? { ...niat, optimizedQuery: denganKomponen(niat.optimizedQuery, scan.component) } : null);
      }
      if (!isCustomer() && !partsAsk && (rusak || (niat ? needsReasoning(niat.need) : isSymptomQuery(q)))) thinkFoto = DIAGNOSIS_THINKING;
      if (route?.type === 'rag_found') {
        if (!partsAsk && route.dataLabel === RAG_LABEL.manual) photoEvidence = route.evidence ?? evidenceBlocks(route.content);
        deps().meta.confidence = route.confidence;
        const caveat = !rusak && !analisa && route.confidence !== 'high' && !ADA_HARGA_WEB_RE.test(route.content) ? MEDIUM_CAVEAT : '';
        ragBlock = `${caveat}\n\n[${route.dataLabel}]\n${route.content}`;
        if (!promoAktif()) ragBlock = tanpaHargaDb(ragBlock);
        dataFoto = ragBlock;
      }
      const ask = q || 'Analisa gambar ini dan berikan diagnosis atau informasi yang relevan.';
      if (rusak) currentParts.push({ text: (temuan ? catatanLanjutanKerusakan : catatanKerusakan)(true) });
      else if (analisa) currentParts.push({ text: niat?.need === 'complaint'
        ? catatanKeluhan(ragBlock) + catatanAnalisaTambahan(false)
        : catatanSesuaiNiat(niat!.need, !!ragBlock, true) });
      currentParts.push({ text: ragBlock
        ? `${ask}\n[Foto terlampir sebagai konteks visual. Data manual di bawah adalah sumber angka/prosedur — foto hanya untuk membaca kondisi/nilai yang tampak.]${ragBlock}`
        : `${ask}\n[Tidak ada data manual yang cocok untuk pertanyaan ini. ${analisa || rusak ? 'Gunakan hanya bukti yang tampak di foto untuk penalaran visual.' : 'Jelaskan HANYA apa yang tampak di foto.'} JANGAN mengutip prosedur, angka, atau nama section manual dari ingatan, dan JANGAN menulis label/format dokumen apa pun. Kalau teknisi minta part number/harga: katakan pencarian katalog dari foto ini belum menemukan section yang cocok (JANGAN bilang katalognya tidak memuat part itu), sebutkan komponen yang tampak, lalu minta dia ketik nama komponennya (mis. "part number piston engine") supaya dicarikan.]` });
    }
  } catch (err) {
    console.error('Image fault code extraction failed:', err);
    if (captionFaults.length && photoDiagnosis) thinkFoto = DIAGNOSIS_THINKING;
    fotoFault = true;
    emit({ type: 'thinking', message: 'Pembacaan kode gagal — menganalisa gambar langsung…' });
    currentParts.push({ text: userInput || 'Analisa gambar ini, identifikasi fault code, dan berikan diagnosis.' });
  }

  if (isCustomer()) currentParts.push({ text: CUSTOMER_DIRECTIVE.trim() });
  const directive = langDirective(lang);
  if (directive) currentParts.push({ text: directive });
  if (sendImageToModel) currentParts.unshift(...imageParts);

  contents.push({ role: 'user', parts: [{ text: userTag(userName, history, userInput) }, ...currentParts] });

  emit({ type: 'thinking', message: 'Menyusun diagnosis…' });

  const body: VRequest = {
    contents,
    ...systemFor(model, false, { parts: fotoParts || PARTS_DATA_RE.test(dataFoto), fault: fotoFault || FAULT_DATA_RE.test(dataFoto), web: false, image: true }),
    generationConfig: {
      maxOutputTokens: (sendImageToModel ? 8192 : 4096) + 4096,
      temperature: 0.3,
      thinkingConfig: { thinkingLevel: thinkFoto },
    },
  };

  const { variant } = deps();
  if (variant) variant.unsourced = !dataFoto && !photoEvidence;
  if (photoNotice) onChunk(photoNotice);
  const output = measurementOutput(answerGuard(photoEvidence ?? (fotoFault ? [] : null), model, userInput, lang, dataFoto, true), onChunk);
  const pembuka = saringPembuka(output.chunk);
  const generated = await callProxyStream(body, pembuka.chunk);
  pembuka.flush();
  output.flush();
  const verified = output.final(await lengkapiHargaAman(rapikanFormat(scrubLeaks(generated), lang), dataFoto, history, lang));
  const auditFoto = auditMeasurements(photoEvidence ? verified.text : '', photoEvidence ?? [], model, dariTeknisi(history, userInput));
  deps().meta.groundingUnknown = auditFoto.unknown + verified.withheld;
  if (deps().meta.groundingUnknown) console.info('[grounding] photo unknown=%d withheld=%d %s', auditFoto.unknown, verified.withheld, auditFoto.asing.slice(0, 5).join(' ; '));
  const streamed = verified.text;
  if (readChoices(streamed)) deps().meta.route = 'clarify_context';
  if (TABEL_HARGA_RE.test(streamed)) deps().meta.confidence = undefined;
  if (photoDiagram) {
    const refs = await photoDiagram;
    if (refs.length) deps().meta.figureSuggestions = refs;
  }
  return photoNotice + (streamed || FALLBACK_RESPONSE);
}
