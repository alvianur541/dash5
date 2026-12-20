import { type FaultHit, classifyFaults, currentCase, faultNotice, mentionsCode, relatedDiagram } from './diagnostic';
import { choiceText, clarifyPolicy, componentQuestion, selectedRequest } from './clarification';
import { readChoices } from './choices';
import { SYSTEM_PROMPT, SYSTEM_PROMPT_CASUAL, jakartaTime, salamWaktu, type PromptNeed } from './constants';

import { UnitModel, Message, InlineImage } from './types';
import { assemblyRequest } from './rag/assembly';
import { hangatkanDb, searchTechnicalManualMulti, searchEngineManual, extractSearchTerms, isPartsQuery, extractPartNumber, extractCatalogCode, exactPartRows, getTroubleshootingKategori, isSymptomQuery, hargaWeb, blokHargaWeb, adaHarga, MINTA_HARGA_RE, KATA_HARGA_RE, lengkapiHarga } from './rag';
import { deps, isCustomer } from './deps';
import { resolveQuestion, lengkapiRiwayatFoto, drawingOnlyRequest, repeatingDrawing } from './question';
import { auditMeasurements, guardMeasurements, repairWeightRows } from './grounding';
import { evidenceBlocks } from './evidence';
import { stage } from './telemetry';
import { blokKasus, adalahLaporan, tanyaGejala } from './kasus';
import { hargaPromo, promoAktif, tanpaHargaDb } from './promo';
import { Part, VContent, VRequest, ThinkingLevel, DIAGNOSIS_THINKING, MODEL, namaModel, resetUsage, toInlineData } from './vertex';
import { callProxyStream, STREAM_CUT_NOTE, STREAM_HALT_NOTE, STREAM_LONG_NOTE, looksComplete } from './stream';
import { resolveAffirmative, isMultiAspectQuery } from './intent';
import { RERANK_DEGRADED_NOTE, RAG_LABEL, EXTERNAL_DIRECTIVE, HYBRID_DIRECTIVE, COMPANY_DIRECTIVE, CUSTOMER_DIRECTIVE, barisSumberWeb, FALLBACK_RESPONSE, foreignModelTemplate, sessionLang, langDirective, imageCodesNotFoundTemplate, customerFaultCodeTemplate, customerNoDataTemplate, type Lang } from './templates';
import { lookupFigures, arahPemasangan, hangatkanGambar, komponenGenerik, konteksGambar, sesuaikanKonteks, figurePromptNote, intentCadangan, intentDariRag, saringDenganJawaban, wantsFigure, declinesFigures, CATATAN_GAMBAR_MENYUSUL, FIGURE_GRACE_MS, petaGambarKatalog, pilihGambarKatalog, catatanKatalog, kodePart, fotoPartUntuk, pilihFotoPart, gabungGambarKatalog, potonganKatalog, CATATAN_KATALOG_MENYUSUL, type FigureResult } from './figures';
import { analyzeFigureIntent, type FigureIntent } from './intent';
import { getEmbedding } from './rag/embed';
import { isFrontAttachmentPinSpec, manualTestPoints, stripOtherManualAssemblies } from './rag/terms';
import { AgentEventEmit, historyToContents, extractFaultCodes, extractRelatedPCodes, detectForeignModel, detectFaultCodeInQuery, serviceIntervalHours, asksManualTask, streamCanned, faultBatchLimit, resolveFaultCodes, resolvePartsQuery, resolveNaturalLanguageQuery, resolveMultiAspectQuery, isCasualExact, extractImageFacts, namedManualCategory, REDO_RE, type RagRouteResult } from './routes';

const MEDIUM_CAVEAT = `\n\n[CONFIDENCE: MEDIUM — data yang tertarik hanya sebagian cocok dengan pertanyaan. Jawab dari bagian yang relevan saja; kalau inti pertanyaan (angka/nilai/prosedur yang ditanya) TIDAK ada di data, katakan terus terang di kalimat PERTAMA bahwa bagian itu belum ketemu di data ini (jangan simpulkan manualnya tidak memuat), jangan menjawab hal lain seolah itu jawabannya. Jangan ngarang detail.]`;

const TABEL_HARGA_RE = /^\s*\|[^\n]*\b(?:Rp|IDR)\.?\s*\d/m;
const ADA_HARGA_WEB_RE = /\[HARGA HEXINDOPARTS\.COM[^\]\n]*\]\n\s+Part Number/;

const LEAK_RE =/^\s*\[(?:GAMBAR MANUAL TERLAMPIR[^\]]*|GAMBAR TIDAK[^\]]*|DATA MANUAL TERSEDIA|DATA PARTS CATALOG TERSEDIA|CONFIDENCE:[^\]]*|KODE TIDAK DITEMUKAN|ENGINE MANUAL|SUMBER EKSTERNAL[^\]]*|PETUNJUK KIT|ASPEK[^\]]*|SIMTOM[^\]]*|(?:BAGIAN PERBAIKAN|PROSEDUR UKUR) DI MANUAL[^\]]*|CATATAN KASUS[^\]]*|CATATAN URUTAN[^\]]*|PENANYA:[^\]]*|Fault Code:[^\]]*)\]\s*\n?/gim;
const LEAK_META_RE = /^\s*(?:Document|Section|Model|Kategori):\s.*\n?/gim;

const LATEX_SYMBOL: Record<string, string> = {
  ge: '≥', geq: '≥', le: '≤', leq: '≤', rightarrow: '→', to: '→', leftarrow: '←', Rightarrow: '⇒',
  times: '×', pm: '±', approx: '≈', neq: '≠', circ: '°', deg: '°', Omega: 'Ω', Delta: 'Δ', mu: 'μ',
};

const SITASI_MIRING_RE = /([*_])(\([^()\n]{0,160}\b(?:Manual|Catalog|Katalog|Bulletin|News|Brosur|Diagram|Principle)\b[^()\n]{0,160}\))\1/g;

const ULANG_INGGRIS_RE = /\s*\((?:\*{1,2}|`)(?:Faulty|Stuck|There is|The measured|The check|Fully|When|With|less than|approx\.?|[\d.,–-]+\s*\S+\s+or less)[^()*`]{0,90}(?:\*{1,2}|`)\)/g;

function tanpaLatex(l: string): string {
  if (/(?:^|[\s(])\$[^$\n]{1,80}\$(?=[\s),.;:]|$)/.test(l)) l = l.replace(/(^|[\s(])\$([^$\n]{1,80})\$(?=[\s),.;:]|$)/g, '$1$2');
  if (!/\$\$|\\\(|\\frac|\\times|\\Delta/.test(l)) return l;
  return l.replace(/\$\$|\\\(|\\\)/g, '')
    .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '$1/$2')
    .replace(/\\([A-Za-z]+)\s*/g, (m, k: string) => (LATEX_SYMBOL[k] ?? m) + (/\s$/.test(m) && k !== 'Delta' ? ' ' : ''))
    .replace(/[ \t]{2,}/g, ' ');
}

export function rapikanFormat(text: string): string {
  let dalamKode = false;
  const langkahCek = /\*\*(?:Hasil dan tindakan|Result and action):\*\*/.test(text);
  const baris = text.split('\n').map(l => {
    if (/^\s*```/.test(l)) { dalamKode = !dalamKode; return l; }
    if (dalamKode) return l;
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(l)) return null;
    const judul = langkahCek ? l : l.replace(/^(\s*#{1,6}\s+)\d{1,2}[.)]\s+/, '$1');
    return tanpaLatex(langkahCek ? judul.replace(ULANG_INGGRIS_RE, '') : judul).replace(SITASI_MIRING_RE, '$2');
  }).filter((l): l is string => l !== null && l.trim() !== '$$');
  return baris.join('\n').replace(/\n{3,}/g, '\n\n');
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

const userTag = (userName: string, history: Message[]) =>
  `[Teknisi: ${userName} | ${jakartaTime()} WIB | Model AI: ${namaModel(MODEL)}${
    history.some(m => m.role === 'assistant') ? ' | Jawaban lanjutan: JANGAN buka dengan salam waktu atau nama' : ` | Waktu sekarang: ${salamWaktu().toLowerCase()}`}]`;

async function lengkapiHargaAman(text: string, data = '', history: Message[] = [], lang: Lang = 'id'): Promise<string> {
  const sebelumnya = history.filter(m => m.role === 'assistant').slice(-2).map(m => m.content).join('\n\n');
  try { return await lengkapiHarga(text, promoAktif() ? hargaPromo(data) : new Map(), sebelumnya, lang); } catch (err) {
    console.warn('[harga-susulan] gagal: %s', (err as Error)?.message);
    return text;
  }
}

const groundingMask = () => process.env.GROUNDING_MASK !== 'off';

export function answerGuard(evidence: Parameters<typeof guardMeasurements>[0] | null, model: string, input: string, lang: Lang, data: string, diagnostic: boolean) {
  const measure = evidence && guardMeasurements(evidence, model, input, lang);
  const parts = /part number|parts? catalog|\bPN\b|P\/N|nomor part/i.test(data + ' ' + input);
  if (!measure && !parts && !diagnostic) return null;
  const catalog = parts ? potonganKatalog(data).flatMap(c => c.pns) : [];
  const normalizePn = (pn: string) => pn.replace(/-/g, '').toUpperCase();
  const literal = parts ? (data.match(/\b[A-Z0-9][A-Z0-9-]{4,24}\b/gi) ?? []).filter(v => /\d{3}/.test(v)) : [];
  const tokens = new Set([...catalog, ...literal].map(normalizePn));
  const known = (pn: string) => tokens.has(pn);
  const missing = lang === 'en' ? '[unverified part number]' : '[PN belum terverifikasi]';
  let pnColumns: number[] = [];
  const guard = (line: string) => {
    const checked = measure ? measure(line) : { text: line, withheld: 0 };
    const result = { text: groundingMask() ? checked.text : line, withheld: checked.withheld };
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

function systemFor(unit: UnitModel, casual: boolean, need?: PromptNeed): Pick<VRequest, 'systemInstruction'> {
  return { systemInstruction: { parts: [{ text: casual ? SYSTEM_PROMPT_CASUAL(unit) : SYSTEM_PROMPT(unit, undefined, need) + clarifyPolicy }] } };
}

const PARTS_DATA_RE = /PARTS CATALOG|ENGINE PARTS|HARGA HEXINDOPARTS|PROMO|DAFTAR PARTS|\bCPM\b|svc:/i;
const FAULT_DATA_RE = /fault code|error code|\[KODE/i;

const INTERNAL_TAG_INJECT_RE = /\[(?:SYSTEM|INSTRUCTION|NEW\s+INSTRUCTION|OVERRIDE|IGNORE\s+PREVIOUS|DATA\s+(?:MANUAL|PARTS)[^\]]*|HARGA\s+HEXINDOPARTS[^\]]*|CONFIDENCE:[^\]]*|GAMBAR\s+(?:MANUAL|TIDAK|URAI)[^\]]*|CATATAN(?:\s+KASUS)?:?[^\]]*|SUMBER\s+EKSTERNAL[^\]]*|PERMINTAAN\s+TERJEMAH[^\]]*|PERINGATAN\s+SISTEM[^\]]*|KODE\s+(?:TIDAK|BELUM)[^\]]*|ASPEK\s+\d[^\]]*|PERTANYAAN\s+MULTI-ASPEK[^\]]*|SIMTOM\s+MANUAL[^\]]*|PETUNJUK\s+KIT[^\]]*|ENGINE\s+MANUAL[^\]]*|Fault\s+Code:[^\]]*|Teknisi:[^\]]*|PENANYA:[^\]]*|BAHASA:[^\]]*|LANGUAGE:[^\]]*|MODE\s+SUARA:[^\]]*)[^\]]*\]/gi;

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
const WANTS_DETAIL_RE = /\b(?:cara\s*kerja|caranya|bagaimana|gimana|kenapa|knp|mengapa|jelas\w*|fungsi\w*|prosedur|urutan|langkah\w*|detail\w*|rinci\w*|analisa\w*|analisis)\b/i;

const NEW_PROBLEM_RE = /\b(?:(?:ngga?k?|nggak|gak|ga|tidak|tdk|tak)\s+(?:bisa|mau|jalan|nyala|hidup|kuat)|mati\w*|mogok|macet|lambat|lemot|bocor|overheat\w*|panas|rusak|error|trouble|alarm|bunyi)\b/i;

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
  const [hits, web] = await Promise.all([Promise.all(codes.map(c => exactPartRows(c, model))), hargaWeb(codes)]);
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

export async function generateResponseStream(
  model: UnitModel,
  userName: string,
  history: Message[],
  userInput: string,
  onChunk: (text: string) => void,
  onAgentEvent?: AgentEventEmit,
): Promise<string> {
  resetUsage();
  history = lengkapiRiwayatFoto(currentCase(history, userInput));
  const emit: AgentEventEmit = onAgentEvent ?? (() => {});

  const trimmed = sanitize(selectedRequest(userInput.trim(), history));

  emit({ type: 'thinking', message: 'Menganalisa query…' });

  const offer = resolveAffirmative(trimmed, history);
  const resolved = await stage('resolve', async () => resolveQuestion(trimmed, history, model, offer));
  deps().resolvedQuestion = resolved;
  const q = resolved.text;

  const lang = sessionLang(trimmed, history, deps().langHint);
  const tag = userTag(userName, history);
  if (resolved.changedOperation) history = [];
  const contents = historyToContents(history, 20);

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

  const clarification = componentQuestion(trimmed, model, lang, history);
  if (clarification) {
    deps().meta.route = 'clarify_component';
    return streamCanned(clarification, onChunk);
  }

  if (paketTanpaJenis(trimmed, q, resolved.component)) {
    deps().meta.route = 'paket_tanya';
    return streamCanned(lang === 'en'
      ? 'Which package do you mean? The data has two kinds:\n- **Periodic Maintenance** by interval — type e.g. "package 500 hours" or "ps 2000".\n- **OH / reseal package** per component — type e.g. "OH package main pump" or "reseal package boom cylinder".\n\nName the package and I will list its parts with prices.'
      : 'Paket yang mana? Di data ada dua jenis:\n- **Periodic Maintenance** per interval — ketik mis. "paket 500 jam" atau "ps 2000".\n- **Paket OH / reseal** per komponen — ketik mis. "paket OH main pump" atau "paket reseal boom cylinder".\n\nSebut paketnya, nanti saya tampilkan daftar part beserta harganya.', onChunk);
  }

  if (tanyaHargaUnit(trimmed)) {
    deps().meta.route = 'harga_unit';
    return streamCanned(lang === 'en'
      ? `New unit prices are not in my data — I hold the ${model} manuals, parts catalog, Periodic Maintenance and spare part prices. For a new unit quotation, contact the Hexindo Sales team at your branch.\n\nIf you meant a specific part (e.g. a control unit), type the part name.`
      : `Harga unit baru tidak ada di data saya — yang saya pegang manual ${model}, katalog part, Periodic Maintenance, dan harga spare part. Untuk penawaran unit baru, hubungi tim Sales Hexindo di cabang.\n\nKalau maksudnya harga part tertentu (mis. control unit), sebut nama part-nya.`, onChunk);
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
  const assembly = assemblyRequest(q, history, model);
  const partsPath = (!resolved.manualTopic?.bucketReseal && !resolved.manualTopic?.matchFigureHeading && (isPartsQuery(q) || !!assembly || fotoPartZx138 || fotoPn.length > 0)) || hasServiceInterval;
  const omitFigures = declinesFigures(trimmed);
  const figCfg = omitFigures ? undefined : deps().figures;
  const drawingOnly = drawingOnlyRequest(trimmed);
  const repeatDrawing = repeatingDrawing(trimmed, resolved.userContext);
  const explicitFigure = wantsFigure(trimmed) || drawingOnly || repeatDrawing;
  const missingIndex = explicitFigure && figCfg?.unavailable;
  const pinSpec = model === 'ZX200-5G' && isFrontAttachmentPinSpec(q);
  const boomLength = model === 'ZX48U-5A' && /\b(?:panjang\s+boom(?:nya|ny)?|boom(?:nya|ny)?\s+(?:length|panjang))\b/i.test(trimmed)
    && !/\b(?:cylinder|silinder|pin|hose|selang|wiring|pn|part number)\b/i.test(trimmed);
  const hasDetFigure = !!resolved.manualTopic || pinSpec || boomLength || !!resolved.functionComponent;
  const nonVisualSingleValue = !explicitFigure && !resolved.userContext.length && !isSymptomQuery(q)
    && /\b(?:berat\w*|weight|bobot|kapasitas|capacity|konsumsi\s*(?:solar|bbm|bahan\s+bakar)|fuel\s*consumption|ampere|amper)\b/i.test(trimmed)
    && !/\b(?:torsi|torque|baut|bolt|pin|bushing|working\s*range|jangkauan|boom|arm|dimensi|dimensions?|ukuran|clearance|celah|valve|klep)\b/i.test(trimmed);
  const skipFigureLlm = !hasDetFigure && !explicitFigure && (
    (partsPath && !(figCfg?.autoOnPn && extractPartNumber(q)))
    || (isFaultCode && !resolved.component)
    || nonVisualSingleValue
  );
  if (!casualExact && !assembly && !isFaultCode && !extractPartNumber(q) && !hasServiceInterval && !resolved.manualTopic && !resolved.functionComponent) hangatkanDb(model);
  if (figCfg?.enabled && !casualExact && !skipFigureLlm) hangatkanGambar(model);
  const figureSource = namedSource === 'BROSUR MANUAL' ? 'BROCHURE' : namedSource ?? (resolved.manualTopic?.matchFigureHeading ? resolved.manualTopic.kategori : undefined);
  const fotoLewatKatalog = fotoPartZx138 && !fotoPn.length;
  const figPromise = figCfg?.enabled && !casualExact && !skipFigureLlm && !fotoLewatKatalog ? stage('figures', async () => {
    if (fotoPn.length) return lookupFigures(model, { show: 'explicit', purpose: 'foto_unit', component: '',
      system: '', partNumbers: fotoPn, optional: false, fullSheet: false });
    const topic = resolved.manualTopic;
    const dibaca: FigureIntent | null = topic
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
    const scoped = resolved.assembly && !cocok.component.includes('+')
      ? { ...cocok, assembly: resolved.assembly, component: topic ? cocok.component : stripOtherManualAssemblies(cocok.component, resolved.assembly) }
      : cocok;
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

  const routeResult = isFaultCode
    ? await resolveFaultCodes(codes, model, emit, lang)
    : !resolved.manualTopic && isMultiAspectQuery(q)
      ? await resolveMultiAspectQuery(q, history, model, emit)
      : partsPath
        ? await resolvePartsQuery(q, history, model, emit)
        : await resolveNaturalLanguageQuery(q, history, model, emit);

  if (routeResult.type === 'rag_found' && routeResult.priceTable) {
    deps().meta.route = routeResult.type;
    return streamCanned(routeResult.priceTable, onChunk);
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
    return streamCanned(missingIndex ? (lang === 'en' ? 'Manual illustrations are not indexed for this unit yet. ' : 'Ilustrasi manual unit ini belum tersedia di indeks. ') + routeResult.text : routeResult.text, onChunk);
  }

  const customer         = isCustomer();
  const gsTechnical      = routeResult.type === 'google_search' && routeResult.mode === 'technical';
  if (customer && gsTechnical) {
    deps().meta.route = 'customer_no_data';
    return streamCanned(customerNoDataTemplate(model, lang), onChunk);
  }
  const promoOn          = promoAktif();
  const ragRaw           = routeResult.type === 'rag_found'
    ? routeResult.content
        .replace(/Hitachi\s+Astrea\s*/gi, '')
        .replace(/\{?(mm|cm|m)\}?\^([23])\b/g, (_, u: string, d: string) => u + (d === '2' ? '²' : '³'))
    : '';
  const ragContent       = repairWeightRows(promoOn ? ragRaw : tanpaHargaDb(ragRaw));
  const dataLabel        = routeResult.type === 'rag_found' ? routeResult.dataLabel : '';
  const ragConfidence    = routeResult.type === 'rag_found' ? routeResult.confidence : undefined;
  const lemah            = ragConfidence === 'low';
  const webHibrida       = !customer && routeResult.type === 'rag_found' && routeResult.web === true && !!ragContent
    && (lemah || !(adalahLaporan(trimmed) && history.some(m => m.role === 'assistant')));
  const gsCompany        = routeResult.type === 'google_search' && routeResult.mode === 'company';
  const pakaiWeb         = gsTechnical || gsCompany || webHibrida;
  deps().meta.route      = routeResult.type === 'google_search' ? `google_${routeResult.mode}` : webHibrida ? 'rag_web' : routeResult.type;
  deps().meta.confidence = ragConfidence;
  deps().meta.degraded   = routeResult.type === 'rag_found' && routeResult.rerankDegraded === true;
  const isCasual = routeResult.type === 'google_search' && routeResult.mode === 'casual';
  const isFollowUp = !offer && isShortFollowUp(trimmed, history);
  const recentComplaint = trimmed.split(/\s+/).length <= 8
    && history.filter(m => m.role === 'user').slice(-2).some(m => isSymptomQuery(m.content));
  const diagnostic = isFaultCode || isSymptomQuery(q) || WANTS_DETAIL_RE.test(q) || recentComplaint;
  const answersDiagnosis = diagnostic && !isCasual && dataLabel !== RAG_LABEL.parts;
  const thinkingLevel: ThinkingLevel = answersDiagnosis ? DIAGNOSIS_THINKING : 'low';
  const thinkHeadroom    = answersDiagnosis ? 4096 : 0;
  const maxOutputTokens  = (ragContent ? (WANTS_LIST_RE.test(trimmed) ? 8192 : 4096) : gsTechnical ? 2048 : 1536) + thinkHeadroom;
  const laporan = adalahLaporan(trimmed);
  const laporanLanjutan = !!ragContent && dataLabel === RAG_LABEL.manual && laporan && history.some(m => m.role === 'assistant');
  const hypothetical = tanyaGejala(trimmed) && !laporan;
  const followUpNote = hypothetical
    ? '\n[Teknisi menanyakan kemungkinan gejala. Jelaskan gejala yang didukung sumber dan tandai jika buktinya terbatas. Jangan menyimpulkan ada hasil pengukuran atau menggugurkan penyebab. Berikan prosedur tes hanya jika diminta.]'
    : laporanLanjutan
    ? '\n[Ini laporan hasil cek/ukur dari teknisi untuk kasus yang sedang berjalan. JANGAN menjawab dalam paragraf panjang. Pakai bentuk ini, tanpa heading: satu kalimat pembuka pendek; lalu butir **Arti hasil:** bedakan hasil yang teramati dan batas kesimpulannya. Nyatakan dugaan gugur atau menguat hanya bila kriteria manual terpenuhi. Jika kondisi uji belum jelas, minta satu konfirmasi sebelum langkah lain; lalu **Langkah berikutnya — nama pemeriksaannya** sebagai daftar BERNOMOR, satu aksi per nomor, rinci dan berurutan: persiapan dan keselamatan, posisi unit/switch/engine, apa yang dilepas atau dipasang, titik ukur, cara mengukur, lamanya, dengan nilai standar dari data di langkah yang memakainya; lalu **Hasil & artinya:** satu butir untuk tiap hasil yang dijelaskan sumber (hasil → penyebab dan tindakannya, atau lanjut ke mana); jangan menyimpulkan arti hasil yang tidak tertulis. Cukup SATU pemeriksaan berikutnya. Jangan mengulang langkah atau penjelasan yang sudah diberikan.]'
    : !customer && answersDiagnosis && ragContent && (isFaultCode || isSymptomQuery(trimmed))
    ? '\n[Prioritaskan pembeda yang mengubah keputusan. Uraikan cek yang bisa dilakukan sekarang, hasil normal vs menyimpang dan langkah lanjut dari manual. Tunda tes yang prasyaratnya belum terpenuhi.]'
    : isFollowUp && ragContent
    ? '\n[Ini pertanyaan lanjutan pendek. Jawab intinya dalam ≤ 8 kalimat atau 1 tabel kecil; boleh diawali satu kalimat pengantar singkat yang natural. Tanpa salam pembuka, tanpa mengulang penjelasan/karakteristik yang sudah ada di jawaban sebelumnya, tanpa heading kalau isinya cuma satu topik.]'
    : '';
  const rerankDegraded = routeResult.type === 'rag_found' && routeResult.rerankDegraded === true;
  const caveat = rerankDegraded
    ? RERANK_DEGRADED_NOTE
    : ragConfidence !== 'high' && !(webHibrida && lemah) && !ADA_HARGA_WEB_RE.test(ragContent)
      ? MEDIUM_CAVEAT
      : '';
  if (rerankDegraded) console.warn('[rerank] gagal — jawaban ditandai degraded ke teknisi');
  const priorSubject = drawingOnly ? [...resolved.userContext].reverse().find(s => !drawingOnlyRequest(s)) : undefined;
  const shownQuery = offer ? `${trimmed}\n[User menerima tawaranmu di jawaban sebelumnya → yang diminta: ${offer}. Jawab langsung permintaan itu, jangan minta klarifikasi.]`
    : priorSubject ? `${sanitize(priorSubject).slice(0, 350)}\nLanjutan teknisi: ${trimmed}` : trimmed;
  const kasus = !hypothetical && dataLabel === RAG_LABEL.manual && (diagnostic || laporan) ? blokKasus(history, trimmed) : '';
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
    : figRes ? (figRes.intent.show === 'explicit' ? figurePromptNote(figRes) : '')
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
  const notaTerjemah = mintaTerjemah(trimmed) && jawabanLalu
    ? `\n\n[PERMINTAAN TERJEMAH: tulis ulang JAWABAN SEBELUMNYA di bawah ini dalam bahasa yang diminta teknisi. Terjemahkan kata-katanya saja. Salin setiap angka, harga Rp, PN, kode, satuan, tanggal dan isi sel tabel persis di kolom yang sama — jangan menukar harga promo dengan harga normal, jangan menambah, membuang, atau menghitung ulang baris.]\n<<<\n${jawabanLalu.slice(0, 8000)}\n>>>`
    : '';
  const bahasa = langDirective(lang);
  const drawingNote = (drawingOnly || repeatDrawing || (resolved.manualTopic?.matchFigureHeading && /^\s*(?:kirim(?:kan)?\s+)?gambar\b/i.test(trimmed) && !/\b(?:dan|serta|berapa|jelaskan|sekalian)\b/i.test(trimmed))) && figCfg?.enabled
    ? '\n[Teknisi hanya meminta gambar. Cukup identifikasi subjek dalam satu atau dua kalimat. Jangan menyalin daftar komponen atau prosedur.]' : '';
  const photoFollowUp = priorSubject && /\b(?:foto|photo)\w*/i.test(trimmed)
    ? '\n[Permintaan foto lanjutan. Gunakan subjek terakhir jika jelas. Bedakan foto asli dari diagram atau gambar urai. Jika hanya diagram yang tersedia, jelaskan batasnya. Minta klarifikasi hanya bila subjek masih ambigu.]' : '';
  const missingNote = missingIndex ? '\n[Indeks ilustrasi manual unit ini belum tersedia. Sebutkan keterbatasan ini secara singkat. Jawab dari teks dan cantumkan kode gambar, dokumen serta halaman hanya jika tertulis. Jangan mengganti dengan unit lain.]' : '';
  const userTextFig = `${userText}${notaTerjemah}${notaFoto || figNote}${drawingNote}${photoFollowUp}${missingNote}${customer ? CUSTOMER_DIRECTIVE : ''}`;
  contents.push({ role: 'user', parts: [{ text: `${tag}\n${userTextFig}${bahasa ? `\n\n${bahasa}` : ''}` }] });

  const evidence = routeResult.type === 'rag_found' ? routeResult.evidence ?? evidenceBlocks(ragContent) : [];
  const manualResponse = dataLabel === RAG_LABEL.manual || gsTechnical;
  if (manualResponse && !customer) {
    const sources = evidence.filter(d => d.model === model && d.document && d.page && ragContent.includes(d.content)).slice(0, 4);
    if (sources.length) contents.at(-1)!.parts.push({ text: 'Untuk klaim yang didukung, kutip halaman yang sesuai. Jangan anggap rentang seri sudah cocok tanpa identitas unit. Referensi sesuai urutan bukti: ' +
      JSON.stringify(sources.map(d => ({ document: d.document, section: d.section, page: d.page, revision: d.revision, serialRange: d.serialRange }))) });
  }
  const output = measurementOutput(answerGuard(manualResponse ? evidence : null, model, trimmed, lang, ragContent, diagnostic || laporan), onChunk);
  const generated = await callProxyStream({
    contents,
    ...systemFor(model, isCasual, {
      parts: dataLabel === RAG_LABEL.parts || hasServiceInterval || KATA_HARGA_RE.test(q) || PARTS_DATA_RE.test(ragContent),
      fault: isFaultCode || FAULT_DATA_RE.test(ragContent),
      web: pakaiWeb || ragContent.includes('[SUMBER EKSTERNAL]'),
      image: false,
    }),
    generationConfig:  { maxOutputTokens, temperature: 0.3, thinkingConfig: { thinkingLevel } },
  }, output.chunk, pakaiWeb);
  output.flush();
  const verified = output.final(await lengkapiHargaAman(rapikanFormat(scrubLeaks(generated)), ragContent, history, lang));
  if (readChoices(verified.text)) {
    deps().meta.route = 'clarify_context';
    return verified.text;
  }
  const jawaban = verified.text;
  const finalDeadline = Date.now() + (explicitFigure ? 3000 : 650);
  const [figTelatMentah, figCadangan, petaKatalog, foto] = await Promise.all([
    figRes ? null : tenggat(figPromise, finalDeadline),
    figCadanganCepat ?? tenggat(cadanganGambar, finalDeadline),
    petaCepat ?? tenggat(petaPromise, finalDeadline),
    fotoCepat ?? tenggat(fotoPromise, finalDeadline),
  ]);
  const figTelat = figTelatMentah
    ? sesuaikanKonteks(figTelatMentah, `${konteksFig} ; ${konteksGambar('', [{ role: 'assistant', content: jawaban }])}`, model)
    : null;
  const figMentah = figCadangan?.figures.length ? figCadangan : figRes ?? (bolehGambar(figTelat) ? figTelat : null);
  let figSaring = figMentah && jawaban ? saringDenganJawaban(figMentah, jawaban) : figMentah;
  if (figMentah && jawaban && !figSaring?.figures.length && figMentah.kandidat?.length && !figMentah.intent.fullSheet) {
    const ulang = saringDenganJawaban(sesuaikanKonteks({ ...figMentah, figures: [] }, `${konteksFig} ; ${jawaban}`, model), jawaban);
    if (ulang.figures.length) {
      console.info('[figures] pilih ulang dari jawaban: %s', ulang.figures.map(f => f.title.slice(0, 60)).join(' + '));
      figSaring = ulang;
    }
  }
  const fotoPart = foto ? pilihFotoPart(foto, jawaban) : [];
  const gambarKatalog = fotoPn.length || (fotoLewatKatalog && fotoPart.length)
    ? [] : pilihGambarKatalog(petaKatalog ?? [], jawaban);
  const figFinal = gabungGambarKatalog(figSaring, [...fotoPart, ...gambarKatalog], figSaring?.intent ?? { show: 'helpful', purpose: 'urai', component: '', system: '', partNumbers: [], optional: false, fullSheet: false });
  if (figFinal?.figures.length) deps().meta.figures = figFinal.figures;
  if (figFinal?.suggestions?.length) deps().meta.figureSuggestions = figFinal.suggestions;
  if (figFinal) deps().meta.figureTrigger = `${figFinal.intent.show}:${figFinal.intent.purpose}:${figFinal.figures.length}${figFinal.suggestions?.length ? `+s${figFinal.suggestions.length}` : ''}${gambarKatalog.length ? `:katalog${gambarKatalog.length}` : ''}${fotoPart.length ? `:foto${fotoPart.length}` : ''}${figRes ? '' : ':late'}`;
  const sumberWeb = pakaiWeb && jawaban ? barisSumberWeb(deps().meta.webSources, lang) : '';
  if (sumberWeb) onChunk(`\n\n${sumberWeb}`);
  const fullText = sumberWeb ? `${jawaban.trimEnd()}\n\n${sumberWeb}` : jawaban;
  if (pakaiWeb) console.info('[web] route=%s sumber=%d %s', deps().meta.route, deps().meta.webSources?.length ?? 0, sumberWeb);
  if (routeResult.type === 'rag_found' && TABEL_HARGA_RE.test(fullText)) deps().meta.confidence = undefined;

  const complete = routeResult.type === 'rag_found' && !sumberWeb && !!fullText && looksComplete(fullText)
    && ![STREAM_CUT_NOTE, STREAM_HALT_NOTE, STREAM_LONG_NOTE].some(note => fullText.includes(note.trim()));
  if (complete) deps().meta.cacheable = true;
  else if (routeResult.type === 'rag_found' && fullText) {
    console.warn('[cache] jawaban tidak di-cache (%d huruf, tampak tidak utuh)', fullText.trim().length);
  }

  if (ragContent && fullText && routeResult.type === 'rag_found') {
    const audit = auditMeasurements(fullText, evidence, model);
    deps().meta.groundingUnknown = groundingMask() ? audit.unknown + verified.withheld : Math.max(audit.unknown, verified.withheld);
    if (deps().meta.groundingUnknown) deps().meta.cacheable = false;
    console.info('[grounding] checked=%d supported=%d unknown=%d would_block=%d blocked=%d', audit.checked, audit.supported, audit.unknown, verified.withheld, groundingMask() ? verified.withheld : 0);
  }

  return fullText || FALLBACK_RESPONSE;
}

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
  history = lengkapiRiwayatFoto(currentCase(history, rawInput));
  hangatkanDb(model);
  const emit: AgentEventEmit = onAgentEvent ?? (() => {});
  const userInput = sanitize(rawInput);
  deps().resolvedQuestion = resolveQuestion(userInput, history, model);
  let fotoParts = isPartsQuery(userInput);
  const captionFaults = detectFaultCodeInQuery(userInput).codes;
  let fotoFault = captionFaults.length > 0;
  const contents: VContent[] = historyToContents(history);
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
  let thinkFoto: ThinkingLevel = DIAGNOSIS_THINKING;

  try {
    emit({ type: 'thinking', message: fotoParts ? 'Membaca label komponen…' : 'Mencocokkan informasi pada foto…' });
    const limit = faultBatchLimit(captionFaults.length, lang);
    if (limit) return streamCanned(limit, onChunk);
    const imageScan = !captionFaults.length ? stage('ocr', () => extractImageFacts(imageParts), { lane: 'image_facts' }).catch(() => ({ pns: [] as string[], component: '', topic: '' })) : null;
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
            uncertain: result.hasResults && (result.confidence === 'low' || !mentionsCode(result.content, code)) };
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

      const noteBase = userInput || 'Analisa fault code ini dan berikan diagnosis lengkap.';
      const note = `Fault code ${captionFaults.length ? 'yang disebut teknisi' : 'terdeteksi dari gambar'}: **${found.map(f => f.code).join(', ')}**\n\n` +
        `INSTRUKSI: Jelaskan SETIAP fault code di atas dalam heading terpisah (## Kode X). ` +
        `Jangan jadikan satu kode sebagai catatan/footnote kode lain. ` +
        `Jelaskan hubungan antarkode hanya bila didukung data manual dan kondisi yang dilaporkan teknisi. ` +
        noteBase;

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
      const technicalCaption = !fotoParts && (asksManualTask(q) || isSymptomQuery(q));
      const codes = extractPartNumber(q) || technicalCaption ? [] : scan.pns;
      const listMode = codes.length >= 2 || (codes.length === 1 && extractPartNumber(codes[0]) !== codes[0]);
      const imagePN = listMode ? null : codes[0] ?? null;
      const hargaFoto = KATA_HARGA_RE.test(q);
      console.info('[foto] komponen=%s topik=%s pn=%s harga=%s', scan.component || '-', scan.topic || '-', codes.join(',') || '-', hargaFoto ? 1 : 0);
      const partsAsk = fotoParts || !!imagePN || listMode || hargaFoto;
      fotoParts = partsAsk;
      let route: RagRouteResult | null = listMode ? await searchPhotoCodes(codes, model, emit) : null;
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
        const searchQ = visualHint ? `${q} ${visualHint}`.trim() : q;
        deps().resolvedQuestion = resolveQuestion(searchQ, history, model);
        route = isPartsQuery(q) || hargaFoto
          ? await resolvePartsQuery(searchQ, history, model, emit)
          : await resolveNaturalLanguageQuery(searchQ, history, model, emit);
      }
      if (route?.type === 'rag_found' && partsAsk && (route.dataLabel === RAG_LABEL.parts || listMode)) thinkFoto = 'low';
      if (route?.type === 'rag_found') {
        if (!partsAsk && route.dataLabel === RAG_LABEL.manual) photoEvidence = route.evidence ?? evidenceBlocks(route.content);
        deps().meta.confidence = route.confidence;
        const caveat = route.confidence !== 'high' && !ADA_HARGA_WEB_RE.test(route.content) ? MEDIUM_CAVEAT : '';
        ragBlock = `${caveat}\n\n[${route.dataLabel}]\n${route.content}`;
        if (!promoAktif()) ragBlock = tanpaHargaDb(ragBlock);
        dataFoto = ragBlock;
      }
      const ask = q || 'Analisa gambar ini dan berikan diagnosis atau informasi yang relevan.';
      currentParts.push({ text: ragBlock
        ? `${ask}\n[Foto terlampir sebagai konteks visual. Data manual di bawah adalah sumber angka/prosedur — foto hanya untuk membaca kondisi/nilai yang tampak.]${ragBlock}`
        : `${ask}\n[Tidak ada data manual yang cocok untuk pertanyaan ini. Jelaskan HANYA apa yang tampak di foto. JANGAN mengutip prosedur, angka, atau nama section manual dari ingatan, dan JANGAN menulis label/format dokumen apa pun. Kalau teknisi minta part number/harga: katakan pencarian katalog dari foto ini belum menemukan section yang cocok (JANGAN bilang katalognya tidak memuat part itu), sebutkan komponen yang tampak, lalu minta dia ketik nama komponennya (mis. "part number piston engine") supaya dicarikan.]` });
    }
  } catch (err) {
    console.error('Image fault code extraction failed:', err);
    deps().meta.degraded = true;
    return streamCanned(lang === 'en' ? 'Image lookup failed. Please type the code or retry.' : 'Pencarian dari foto gagal. Ketik kode atau coba kirim ulang.', onChunk);
  }

  if (isCustomer()) currentParts.push({ text: CUSTOMER_DIRECTIVE.trim() });
  const directive = langDirective(lang);
  if (directive) currentParts.push({ text: directive });
  if (sendImageToModel) currentParts.unshift(...imageParts);

  contents.push({ role: 'user', parts: [{ text: userTag(userName, history) }, ...currentParts] });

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

  if (photoNotice) onChunk(photoNotice);
  const output = measurementOutput(answerGuard(photoEvidence ?? (fotoFault ? [] : null), model, userInput, lang, dataFoto, true), onChunk);
  const generated = await callProxyStream(body, output.chunk);
  output.flush();
  const verified = output.final(await lengkapiHargaAman(rapikanFormat(scrubLeaks(generated)), dataFoto, history, lang));
  if (verified.withheld) {
    deps().meta.groundingUnknown = verified.withheld;
    console.info('[grounding] photo withheld=%d', verified.withheld);
  }
  const streamed = verified.text;
  if (readChoices(streamed)) deps().meta.route = 'clarify_context';
  if (TABEL_HARGA_RE.test(streamed)) deps().meta.confidence = undefined;
  if (photoDiagram) {
    const refs = await photoDiagram;
    if (refs.length) deps().meta.figureSuggestions = refs;
  }
  return photoNotice + (streamed || FALLBACK_RESPONSE);
}
