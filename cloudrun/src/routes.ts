import { UnitModel, Message, AgentEvent, UNIT_MODELS } from './types';
import type { RAGResult } from './rag/retrieve';
import { crossTravel, travelEvidence } from './rag/travel';
import { kcmDriveComplaint } from './rag/symptom';
import { assemblyPriceTable, assemblyRequest, findAssembly, pnDicek, tambahVarian } from './rag/assembly';
import { mainPumpPlate, motorAssembly } from './rag/parts';
import { searchTechnicalManualMulti, searchEngineManual, extractSearchTerms, extractPartNumber, searchPartsCatalog, searchServiceIntervalParts, findIntervalJobs, stripModelFromQuery, MODELS_WITHOUT_PARTS_CATALOG, findManualTopic, findPerformanceStandard, findComponentWeight, findSpecLines, findCheckAdjustment, findRepairSections, findTighteningProcedure, findTestProcedures, gejalaUntuk, isSymptomQuery, extractCatalogCode, isFaultCode, isPartsQuery, isPartBulletin, hargaWeb, blokHargaWeb, pilihPnHarga, pnChunkTeratas, MINTA_HARGA_RE, KATA_HARGA_RE, adaHarga } from './rag';
import type { HasilWeb } from './rag';
import { modelHasSource } from './constants';
import { Part, VContent, InlineDataPart, callProxy, getText, INTENT_MODEL, toInlineData } from './vertex';
import { analyzeIntent, decomposeAspects, classifyAspect, fastPartsQuery, fastTechnicalQuery, mintaAlasan, tanyaAtribut, tebakNeed, type IntentAnalysis, type Need } from './intent';
import { adalahLaporan, tanyaGejala } from './kasus';
import { ragErrorTemplate, faultCodeNotFoundTemplate, customerFaultCodeTemplate, partsNotFoundTemplate, offTopicTemplate, sessionLang, KIT_HINT, KIT_QUERY_RE, RAG_LABEL, webPelengkap } from './templates';
import type { Lang } from './templates';
import { blokKitSeal, cariKitSeal } from './rag/kitSeal';
import { pnTanpaAkhiran } from './rag/potonganPn';
import { deps, isCustomer, type RerankSource } from './deps';
import { evidenceBlocks, evidenceFor, assembleEvidence, tanpaUlangan, type EvidenceDocument, type Confidence, weakestConfidence } from './evidence';
import { drawingOnlyRequest, questionFor } from './question';
import { adaAnalisaKerusakan, resolveKerusakan, tetapTeknis } from './kerusakan';
import { manualAssemblies, manualTestPoints } from './rag/terms';

export type AgentEventEmit = (event: AgentEvent) => void;

const HISTORY_FULL_TAIL   = 4;
const HISTORY_RECENT_CAP  = 3500;
const HISTORY_OLD_CAP     = 700;
const HISTORY_BUDGET_CHAR = 14000;
const KEY_LINE_RE = /\b(?:[A-Z]{1,3}\d{5,}|\d{7,}|YA\d{6,}|\d+(?:[.,]\d+)?\s?(?:MPa|kPa|bar|psi|V|A|Ω|mm|L|jam|°C|rpm|Nm|kgf))\b|kesimpulan|penyebab|kemungkinan|solusi|rekomendasi|langkah pertama|tidak tercantum|\bPN\b|part number/i;
const TABLE_LINE_RE = /^\s*\|/;

function condenseOld(text: string, cap: number): string {
  if (text.length <= cap) return text;
  const lines = text.split('\n').map(l => l.trim()).filter(l => l && !/^[-=*_]{3,}$/.test(l) && !/^\|?\s*:?-{2,}/.test(l))
    .map(l => TABLE_LINE_RE.test(l) ? l.split('|').map(c => c.trim()).filter(Boolean).join(' · ') : l)
    .filter(l => !TABLE_LINE_RE.test(l) || KEY_LINE_RE.test(l));
  const keep: string[] = [];
  const seen = new Set<string>();
  let used = 0;
  const push = (l: string) => {
    const clean = l.replace(/^#+\s*/, '').replace(/\*\*/g, '');
    if (seen.has(clean)) return true;
    if (used + clean.length + 1 > cap) return false;
    seen.add(clean);
    keep.push(clean); used += clean.length + 1; return true;
  };
  for (const l of lines) if (KEY_LINE_RE.test(l) && !push(l)) break;
  for (const l of lines) if (!KEY_LINE_RE.test(l) && !push(l)) break;
  if (keep.length === 0) return text.slice(0, cap) + '…';
  return keep.join('\n') + '\n…[ringkasan pesan lama]';
}

export function historyToContents(history: Message[], window = 20): VContent[] {
  const recent = history.slice(-window).filter(m => m.content?.trim());
  const tailStart = Math.max(0, recent.length - HISTORY_FULL_TAIL);
  const out = recent.map((m, i) => {
    const raw = m.content;
    const text = i >= tailStart
      ? (raw.length > HISTORY_RECENT_CAP ? condenseOld(raw, HISTORY_RECENT_CAP) : raw)
      : (m.role === 'user' ? raw.slice(0, HISTORY_OLD_CAP) : condenseOld(raw, HISTORY_OLD_CAP));
    return { role: m.role === 'user' ? 'user' : 'model', text };
  });
  let total = out.reduce((s, c) => s + c.text.length, 0);
  while (total > HISTORY_BUDGET_CHAR && out.length > 2) {
    const dropped = out.shift()!;
    total -= dropped.text.length;
    if (out[0]?.role === 'model') { total -= out[0].text.length; out.shift(); }
  }
  return out.map(c => ({ role: c.role as 'user' | 'model', parts: [{ text: c.text }] as Part[] }));
}

export async function extractFaultCodes(imageParts: InlineDataPart[]): Promise<string[]> {
  const SYS_PROMPT = `OCR fault code specialist untuk Hitachi/KCM heavy equipment monitor display.
Format output: 1 baris, comma-separated codes, atau "NONE".

Rules:
- Include letter prefix kalau visible (ENG:, W:, CA, dll). Contoh: "ENG:00436-04, W:1208, CA2769"
- Suffix \`-XX\` di-include kalau visible (mis. \`13006-02\`)
- Tidak ada kode visible → "NONE"
- Duplikat kode di image → list sekali saja
- Ragu/tidak yakin baca → SKIP kode itu (better miss daripada salah baca)
- Bukan fault code (mis. operating hour, tanggal, time) → JANGAN include
- Layar Air Conditioner / A/C menampilkan kode angka 1-2 digit (mis. 51) → tulis dengan awalan AC:, contoh "AC:51"`;

  const res = await callProxy({
    contents: [{
      role: 'user',
      parts: [
        ...imageParts,
        { text: 'Extract semua fault code dari image ini. Format: comma-separated atau NONE.' },
      ],
    }],
    systemInstruction: { parts: [{ text: SYS_PROMPT }] },
    generationConfig: { maxOutputTokens: 150, temperature: 0, thinkingConfig: { thinkingLevel: 'minimal' } },
  }, false, INTENT_MODEL);

  const raw = getText(res.candidates?.[0]?.content?.parts ?? []).trim();
  if (!raw || raw.toUpperCase() === 'NONE') return [];
  return [...new Set(raw.split(',').map(c => c.trim()).filter(c => isFaultCode(c) || /^A\/?C\s*:?\s*\d{1,2}$/i.test(c)))].slice(0, 15);
}

export async function extractImageFacts(imageParts: InlineDataPart[]): Promise<{ pns: string[]; component: string; topic: string }> {
  const SYS_PROMPT = `Baca foto komponen/area alat berat Hitachi/KCM untuk pencarian katalog.
Output TEPAT 2 baris:
PN: <SEMUA part number / kode part yang tercetak jelas (label, nameplate, atau daftar/estimasi part), dipisah koma, maks 15, atau NONE>
COMPONENT: <nama komponen/area yang tampak, bahasa Inggris istilah parts catalog, 2-6 kata; beberapa komponen berbeda → maks 4 dipisah koma; atau NONE>
- PN hanya yang berlabel P/N, PART NO, atau jelas berformat part number (mis. YA00002098, 4651654), termasuk kode oli/pelumas/coolant (mis. HTCDH1C, HAPDH1P) dan kode bersufiks (mis. 4249339-F, YA00006560HP). JANGAN tulis serial number, tanggal, barcode, fault code, harga, qty, atau nomor yang ragu dibaca.
- COMPONENT contoh: "hydraulic main pump regulator", "fuse relay box controller", "swing motor", "piston, connecting rod, main bearing, injection pump". Foto bukan komponen alat berat → NONE.
- Jika foto berisi teks soal teknis, tabel spesifikasi, atau halaman manual (bukan komponen fisik) dan COMPONENT=NONE, tambahkan baris ke-3 opsional: TOPIC: <2-8 kata kunci teknis Inggris manual, mis. "track sag adjustment specification", atau NONE>.`;
  const res = await callProxy({
    contents: [{ role: 'user', parts: [...imageParts, { text: 'Isi dua baris PN dan COMPONENT untuk foto ini.' }] }],
    systemInstruction: { parts: [{ text: SYS_PROMPT }] },
    generationConfig: { maxOutputTokens: 400, temperature: 0, thinkingConfig: { thinkingLevel: 'minimal' } },
  }, false, INTENT_MODEL);
  const raw = getText(res.candidates?.[0]?.content?.parts ?? []);
  const pnLine = raw.match(/PN:\s*(.*)/i)?.[1]?.trim() ?? '';
  const compLine = raw.match(/COMPONENT:\s*(.*)/i)?.[1]?.trim() ?? '';
  const topicLine = raw.match(/TOPIC:\s*(.*)/i)?.[1]?.trim() ?? '';
  const pns = /^none$/i.test(pnLine) ? [] : pnLine.split(',').map(c => extractCatalogCode(c)).filter((c): c is string => !!c);
  const component = /^none$/i.test(compLine) ? '' : compLine.replace(/[^\p{L}\p{N} ,/-]/gu, '').trim().slice(0, 90);
  const topic = /^none$/i.test(topicLine) ? '' : topicLine.replace(/[^\p{L}\p{N} ,/-]/gu, '').trim().slice(0, 90);
  return { pns: [...new Set(pns)].slice(0, 15), component, topic };
}



export function extractRelatedPCodes(content: string, searchTerms: string[]): string[] {
  const lines = content.split('\n');
  const pCodes: string[] = [];
  const P_CODE_RE = /\bP\d{4}\b/gi;
  for (const line of lines) {
    const lineUpper = line.toUpperCase();
    const isRelevant = searchTerms.some(t => t.length >= 4 && lineUpper.includes(t.toUpperCase()));
    if (isRelevant) {
      const matches = [...line.matchAll(P_CODE_RE)].map(m => m[0].toUpperCase());
      pCodes.push(...matches);
    }
  }
  return [...new Set(pCodes)].slice(0, 3);
}

const isRerankError = (msg?: string): boolean => !!msg && msg.toLowerCase().includes('rerank');

const OTHER_MODEL_RE = /\b(?:ZX|ZW|EX|PC|SK|CAT|WA|D|KCM|ZAXIS[\s-]?)\s?\d{2,4}(?:[A-Z]{1,4}|\s+(?:USB|MF|LC|ZV|U)\b)?(?:-\d[A-Z]?)?\b/gi;

const BAGIAN_UNIT_RE = /^([A-Z]+)[\s-]*(\d+)\s*([A-Z]*)\s*-?\s*(\d?[A-Z]?)$/;

function singkatanDari(pendek: string, utuh: string): boolean {
  const [a, b] = [pendek, utuh].map(s => BAGIAN_UNIT_RE.exec(s.toUpperCase().replace(/^ZAXIS/, 'ZX')));
  return !!a && !!b && a[1] === b[1] && a[2] === b[2] && b[3].startsWith(a[3]) && b[4].startsWith(a[4]);
}

export function detectForeignModel(query: string, activeModel: string): string | null {
  const norm = (s: string) => s.toUpperCase().replace(/[\s-]/g, '').replace(/^ZAXIS/, 'ZX');
  const active = norm(activeModel);
  for (const m of query.matchAll(OTHER_MODEL_RE)) {
    const hit = m[0].trim();
    const n = norm(hit);
    if (active === n || singkatanDari(hit, activeModel)) continue;
    if (UNIT_MODELS.some(s => norm(s) === n)) return hit;
    if (/\d{2,}/.test(n)) return hit;
  }
  return null;
}

export type RagRouteResult =
  | { type: 'rag_found';  content: string; dataLabel: string; priceTable?: string; web?: boolean; confidence?: Confidence; aspectConfidence?: Array<{ aspect: string; status: 'found' | 'missing'; confidence: Confidence; sources: Array<RerankSource | undefined> }>; rerankDegraded?: boolean; evidence?: EvidenceDocument[]; rerankSource?: RerankSource }
  | { type: 'rag_canned'; text: string; gangguan?: boolean }
  | { type: 'google_search'; mode: 'casual' | 'technical' | 'company' };

export function streamCanned(text: string, onChunk: (text: string) => void): string {
  const CHUNK_SIZE = 80;
  for (let i = 0; i < text.length; i += CHUNK_SIZE) {
    onChunk(text.slice(i, i + CHUNK_SIZE));
  }
  return text;
}

const EMBEDDED_FAULT_CODE_RE = /\b([A-Z]{1,3}\s*:?\s*(?:(?=[0-9A-F]*\d)[0-9A-F]{4,6}-[0-9A-F]{1,4}|\d{2,6}-[0-9A-F]{1,4}|\d{4,6})|\d{3,6}-[0-9A-F]{1,4})\b/gi;

export function detectFaultCodeInQuery(trimmed: string) {
  const turns = trimmed.split('\nLanjutan teknisi: ');
  for (const turn of turns.reverse()) {
    const text = turn.replace(/\b(?:s\/?n|serial(?:\s*(?:number|no)(?:nya|ny)?)?|no\.?\s*seri|nomor\s*seri)\b\s*[:#.-]?\s*[\w-]+/gi, ' ');
    const matches = isFaultCode(text) ? [text.trim()] : [...text.matchAll(EMBEDDED_FAULT_CODE_RE)]
      .map(m => {
        const code = m[1].trim();
        const prose = /^(?:dan|and|cek|ada|the|dgn|di)\s+(\d[\da-f-]*)$/i.exec(code);
        return prose ? (prose[1].includes('-') ? prose[1] : '') : code;
      })
      .filter(isFaultCode);
    const seen = new Set<string>();
    const codes = matches.filter(code => {
      const key = code.toUpperCase().replace(/[\s:]/g, '');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (codes.length) return { isFaultCode: true, faultQuery: codes[0], codes };
  }
  return { isFaultCode: false, faultQuery: trimmed, codes: [] as string[] };
}

async function augmentWithEngineManual(
  tmContent: string,
  tmEvidence: EvidenceDocument[] | undefined,
  faultQuery: string,
  model: UnitModel,
  emit: AgentEventEmit = () => {},
): Promise<{ content: string; evidence: EvidenceDocument[] }> {
  const baseEvidence = tmEvidence ?? evidenceBlocks(tmContent);
  const pCodes = extractRelatedPCodes(tmContent, extractSearchTerms(faultQuery));
  if (pCodes.length === 0) return { content: tmContent, evidence: baseEvidence };
  emit({ type: 'tool_call', tool: 'search_engine_manual' });
  try {
    const emResult = await searchEngineManual(pCodes, model);
    emit({ type: 'tool_result', tool: 'search_engine_manual', found: emResult.hasResults });
    if (!emResult.hasResults) return { content: tmContent, evidence: baseEvidence };
    const emEvidence = emResult.evidence ?? evidenceBlocks(emResult.content);
    return {
      content: `${tmContent}\n\n---\n\n[ENGINE MANUAL]\n${emResult.content}`,
      evidence: [...baseEvidence, ...emEvidence],
    };
  } catch (err) {
    console.warn('[augmentWithEngineManual] 2nd-pass skipped:', err instanceof Error ? err.message : String(err));
    return { content: tmContent, evidence: baseEvidence };
  }
}

async function resolveFaultCodeQuery(
  faultQuery: string,
  model: UnitModel,
  emit: AgentEventEmit = () => {},
  lang: Lang = 'id',
): Promise<Exclude<RagRouteResult, { type: 'google_search' }>> {
  emit({ type: 'tool_call', tool: 'search_technical_manual' });
  const ragResult = await searchTechnicalManualMulti(extractSearchTerms(faultQuery), model);
  emit({ type: 'tool_result', tool: 'search_technical_manual', found: ragResult.hasResults });

  if (ragResult.ragError) {
    const errMsg = ragErrorTemplate(ragResult.ragError, lang);
    if (errMsg) return { type: 'rag_canned', text: errMsg, gangguan: true };
  }

  if (!ragResult.hasResults) {
    const text = isCustomer() ? customerFaultCodeTemplate(faultQuery, model, lang) : faultCodeNotFoundTemplate(faultQuery, model, lang);
    return { type: 'rag_canned', text };
  }

  const augmented = await augmentWithEngineManual(ragResult.content, ragResult.evidence, faultQuery, model, emit);
  return {
    type: 'rag_found',
    content: augmented.content,
    evidence: augmented.evidence,
    dataLabel: RAG_LABEL.manual,
    confidence: ragResult.confidence,
    rerankSource: ragResult.rerankSource,
    rerankDegraded: isRerankError(ragResult.ragError),
  };
}

export function faultBatchLimit(count: number, lang: Lang): string | null {
  if (count <= 15) return null;
  return lang === 'en' ? 'Please send up to 15 fault codes at a time so each one can be checked in the manual.' : 'Kirim maksimal 15 fault code per pesan agar setiap kode bisa dicek di manual.';
}

export async function resolveFaultCodes(inputCodes: string[], model: UnitModel, emit: AgentEventEmit, lang: Lang): Promise<RagRouteResult> {
  const codes = [...new Set(inputCodes)];
  if (codes.length === 1) return resolveFaultCodeQuery(codes[0], model, emit, lang);
  const limit = faultBatchLimit(codes.length, lang);
  if (limit) return { type: 'rag_canned', text: limit };
  const results: Awaited<ReturnType<typeof resolveFaultCodeQuery>>[] = [];
  for (let i = 0; i < codes.length; i += 3) {
    results.push(...await Promise.all(codes.slice(i, i + 3).map(code => resolveFaultCodeQuery(code, model, emit, lang)
      .catch(() => ({ type: 'rag_canned' as const, gangguan: true, text: lang === 'en' ? `Could not complete the manual search for ${code}.` : `Pencarian manual untuk ${code} belum berhasil.` })))));
  }
  const found = results.filter(r => r.type === 'rag_found');
  const blocks = results.map((r, i) => `[Fault Code: ${codes[i]}]\n${r.type === 'rag_found' ? r.content : r.text}`);
  if (!found.length) return { type: 'rag_canned', text: results.map(r => r.type === 'rag_canned' ? r.text : '').join('\n\n'),
    gangguan: results.some(r => r.type === 'rag_canned' && r.gangguan) };
  return {
    type: 'rag_found',
    dataLabel: RAG_LABEL.manual,
    content: blocks.join('\n\n'),
    evidence: found.flatMap(r => r.evidence ?? evidenceBlocks(r.content)),
    confidence: weakestConfidence(found.map(r => r.confidence)),
    rerankSource: found.find(r => r.rerankSource)?.rerankSource,
    rerankDegraded: found.some(r => r.rerankDegraded),
  };
}

export const SERVICE_INTERVAL_RE = /\b(\d{3,5})\s*(?:jam|hm|h(?:our)?r?|hours?)\b|\b(?:servis|service|maintenance|perawatan|pm|ps|pms|paket|pket|pkt)\s*(\d{3,5})\b/i;

const ASKS_VOLUME_RE = /\b(?:berapa|brp|brpa|brapa|berpa)\s+(?:liter|ltr|l)\b|\b(?:liter|ltr)(?:nya|ny)?\s+(?:berapa|brp|brpa|brapa)\b|\b(?:how\s+many\s+liters?|volume)\b/i;

export function serviceIntervalHours(query: string): string | null {
  const turns = query.split('\nLanjutan teknisi: ');
  for (const turn of turns.reverse()) {
    const interval = turn.match(SERVICE_INTERVAL_RE);
    if (isSymptomQuery(turn) || asksManualTask(turn)) return null;
    if (!interval) {
      if (ASKS_VOLUME_RE.test(turn)) return null;
      continue;
    }
    const schedule = /\b(?:cpm|jadwal|schedule|servis|service|maintenance|perawatan|parts?|ganti|diganti|replace\w*|paket|pket|pkt|ps|pm|pms)\b/i.test(turn);
    if (interval[2] || schedule || turn.trim() === interval[0]) return interval[1] ?? interval[2];
    return null;
  }
  return null;
}

export const asksManualTask = (query: string): boolean =>
  /\b(?:cara\s+(?:kerja|cek|ukur|pasang|bongkar)|how\s+(?:to|do|does)|fungsi\w*|prosedur|procedure|diagnos\w*|pengecekan|pemeriksaan|tekanan|pressure|torque|torsi|clearance|kapasitas|capacity|diameter|voltage|tegangan|wiring|pinout)\b/i.test(query);

export function extractCpmPartsForInterval(content: string, hours: number): string {
  const lines = content.split('\n');

  const headerLine = lines.find(l => /\b500hr\b/.test(l) && /\b1000hr\b/.test(l));
  if (!headerLine) return '';

  const intervals = Array.from(headerLine.matchAll(/(\d+)hr/g), m => parseInt(m[1]));
  const colIdx = intervals.indexOf(hours);
  if (colIdx < 0) return '';

  const parts: string[] = [];

  const qtyCount = intervals.length;
  for (const line of lines) {
    if (!line.trim()) continue;
    const fields = line.trim().split(/\s{2,}/);
    if (fields.length < qtyCount + 2) continue;
    if (!/^\d+$/.test(fields[0])) continue;

    const vals = fields.slice(fields.length - qtyCount);
    if (!vals.every(v => v === '-' || /^\d+$/.test(v))) continue;
    const head = fields.slice(1, fields.length - qtyCount);
    let desc: string, pn: string;
    if (head.length >= 2) {
      desc = head[0];
      pn   = head.slice(1).join(' ');
    } else {
      const toks = head[0].split(/\s+/);
      pn   = toks.pop() ?? '';
      desc = toks.join(' ');
    }
    const qty = vals[colIdx];
    if (!qty || qty === '-') continue;

    parts.push(`${pn} | ${desc} | qty:${qty}`);
  }

  return parts.join('\n');
}

export const REDO_RE = /\b(?:cek|coba|cb|cari)\s*(?:lagi|lg|ulang)\b|\bcoba\s+cari\b|\blebih\s+(?:dalam|detail|teliti)\b/i;

const REFERS_BACK_RE = /\b(?:ini|itu|tsb|tersebut|tadi|td|di\s*atas|d\s*atas|yg\s*d\w*|yang\s+di|sesuai|semua|smua|lagi|lg|list\w*|daftar\w*)\b/i;

export const isPromoPriceLine = (line: string): boolean =>
  line.includes('|') && (line.match(/Rp\s?[\d.]{3,}/g) ?? []).length >= 2;

async function jawabAssembly(request: NonNullable<ReturnType<typeof assemblyRequest>>, result: Awaited<ReturnType<typeof findAssembly>>, lang: Lang, emit: AgentEventEmit): Promise<RagRouteResult> {
  const { evidence, pns } = result;
  const web: HasilWeb = new Map();
  let items = result.items;
  if (request.price) {
    emit({ type: 'thinking', message: 'Mengecek harga di hexindoparts.com…' });
    const dicek = pnDicek(items);
    const mentah = await hargaWeb(dicek, dicek.length);
    items = tambahVarian(items, mentah);
    for (const item of items) {
      const pn = item.pn.toUpperCase();
      const matches = mentah.get(pn);
      if (matches !== undefined) web.set(pn, matches?.filter(m => m.pn.toUpperCase().replace(/-/g, '') === pn.replace(/-/g, '')) ?? null);
    }
  }
  if (request.reman) {
    const reman = items.filter(item => item.condition === 'Reman');
    if (!reman.length) {
      const gagal = pns.some(pn => web.get(pn.toUpperCase()) === null);
      const nama = items[0].label;
      const catatan = gagal
        ? (lang === 'en' ? `The reman version of ${nama} could not be confirmed because the price check failed. New parts:` : `Versi reman ${nama} belum bisa dipastikan karena cek harga online gagal. PN barunya:`)
        : (lang === 'en' ? `No reman version of ${nama} is listed in the current promo or on Hexindoparts.com. New parts:` : `Versi reman ${nama} belum tercantum di daftar promo maupun Hexindoparts.com. PN barunya:`);
      return { type: 'rag_found', dataLabel: RAG_LABEL.parts, confidence: 'high', evidence,
        priceTable: `${catatan}\n\n${assemblyPriceTable(items, web, lang, true)}`,
        content: [catatan, assembleEvidence(evidence), blokHargaWeb(web)].filter(Boolean).join('\n\n') };
    }
    const hanya: HasilWeb = new Map(reman.map(item => [item.pn.toUpperCase(), web.get(item.pn.toUpperCase()) ?? []]));
    const buang = new Set(items.filter(item => !reman.includes(item)).map(item => item.pn));
    const bukti = evidence.map(doc => ({ ...doc, content: doc.content.split('\n').filter(line => !line.split('|').some(sel => buang.has(sel.trim()))).join('\n') }));
    return { type: 'rag_found', dataLabel: RAG_LABEL.parts, confidence: 'high', evidence: bukti,
      priceTable: assemblyPriceTable(reman, web, lang, true),
      content: [assembleEvidence(bukti), blokHargaWeb(hanya)].filter(Boolean).join('\n\n') };
  }
  const scope = '[Tampilkan semua varian PN item yang dipilih. Hanya gunakan baris item, abaikan PN lain di judul section dan riwayat. Jangan meminta varian sebelum memberi daftar.]';
  return { type: 'rag_found', dataLabel: RAG_LABEL.parts, confidence: 'high', evidence,
    priceTable: request.price ? assemblyPriceTable(items, web, lang, request.showAll) : undefined,
    content: [scope, assembleEvidence(evidence), blokHargaWeb(web)].filter(Boolean).join('\n\n') };
}

const catatanUtuh = (model: string, utuh: EvidenceDocument[]): string => utuh.length
  ? `[PN ASSEMBLY LENGKAP dari daftar part Hexindo untuk ${model}. Tulis PN ini lebih dulu, lalu komponen penyusunnya dari katalog di bawah. Ingatkan cocokkan S/N unit sebelum order.]\n${assembleEvidence(utuh)}`
  : `[Katalog ${model} tidak memuat satu PN untuk komponen ini dalam keadaan utuh. Sampaikan itu dalam satu kalimat pendek, lalu tabelkan komponen penyusunnya yang ada di data. Jangan menyebut salah satu komponen sebagai assembly lengkap.]`;

export async function resolvePartsQuery(
  trimmed: string,
  history: Message[],
  model: UnitModel,
  emit: AgentEventEmit = () => {},
  precomputedOpt?: string,
): Promise<RagRouteResult> {
  const latestTurn = trimmed.split('\nLanjutan teknisi: ').at(-1)?.trim() || trimmed;
  const pnLiteral = extractPartNumber(latestTurn);
  const hasLiteralPN = !!pnLiteral;
  const kodeQuery = [...new Set(latestTurn.split(/[\s,;/()]+/).map(tok => extractCatalogCode(tok))
    .filter((c): c is string => !!c && /\d/.test(c) && !/^(?:ZX|ZW)\d/.test(c)))];
  if (pnLiteral && !kodeQuery.includes(pnLiteral)) kodeQuery.unshift(pnLiteral);
  if (kodeQuery.length && kodeQuery.every(isPartBulletin)) {
    emit({ type: 'tool_call', tool: 'search_technical_manual' });
    const evidence = new Map<string, EvidenceDocument>();
    const missing: string[] = [];
    let gagal = false;
    for (let i = 0; i < kodeQuery.length; i += 6) {
      const batch = kodeQuery.slice(i, i + 6);
      const hits = await Promise.all(batch.map(code => searchPartsCatalog(code, model)));
      hits.forEach((hit, index) => {
        if (!hit.hasResults) missing.push(batch[index]);
        if (hit.ragError) gagal = true;
        for (const doc of hit.evidence ?? []) evidence.set(doc.content, doc);
      });
    }
    emit({ type: 'tool_result', tool: 'search_technical_manual', found: evidence.size > 0 });
    const lang = sessionLang(trimmed, history, deps().langHint);
    if (!evidence.size && gagal) return { type: 'rag_canned', text: ragErrorTemplate('parts', lang), gangguan: true };
    const absent = !missing.length ? '' : lang === 'en' ? `Part Bulletin ${missing.join(', ')} was not found in the Technical News for ${model}.`
      : `Part Bulletin ${missing.join(', ')} belum ketemu di Technical News untuk ${model}.`;
    if (!evidence.size) return { type: 'rag_canned', text: absent };
    const docs = [...evidence.values()];
    return { type: 'rag_found', content: [absent, assembleEvidence(docs)].filter(Boolean).join('\n\n'),
      evidence: docs, dataLabel: RAG_LABEL.manual, confidence: missing.length ? 'medium' : 'high' };
  }
  const request = !kodeQuery.length && assemblyRequest(trimmed, history, model);
  let utuh: EvidenceDocument[] | null = null;
  if (request) {
    const lang = sessionLang(latestTurn, history, deps().langHint);
    emit({ type: 'tool_call', tool: 'search_parts_catalog' });
    const result = await findAssembly(request, model).catch(err => {
      console.warn('[parts] assembly lookup:', (err as Error).message);
      return null;
    });
    emit({ type: 'tool_result', tool: 'search_parts_catalog', found: !!result?.pns.length });
    if (!result) return { type: 'rag_canned', text: ragErrorTemplate('assembly', lang), gangguan: true };
    const { evidence, pns } = result;
    if (!pns.length && (request.price || request.reman)) return { type: 'rag_canned', text: lang === 'en'
      ? `I couldn't verify a matching assembly for ${model}. Can you share the part number or a photo of the identification plate?`
      : `PN ${request.reman ? 'reman ' : ''}untuk komponen lengkap ini belum bisa saya pastikan di katalog ${model}. Ada PN atau foto pelat identifikasinya?` };
    const daftarSaja = pns.length > 0 && !request.price && result.items.every(item => item.listed);
    if (pns.length && !daftarSaja) return jawabAssembly(request, result, lang, emit);
    utuh = daftarSaja ? evidence : [];
  }
  const plate = !kodeQuery.length && mainPumpPlate(latestTurn, history.filter(m => m.role === 'user').at(-1)?.content);
  const isLongQuery  = trimmed.split(/\s+/).length >= 4;
  let searchQuery    = hasLiteralPN ? latestTurn : trimmed;
  let usedOptimized  = false;

  const intervalHours = hasLiteralPN ? null : serviceIntervalHours(trimmed)
    ?? (!SERVICE_INTERVAL_RE.test(trimmed) && precomputedOpt ? serviceIntervalHours(precomputedOpt) : null);
  if (plate) {
    searchQuery = 'main pump valve plate';
  } else if (intervalHours) {
    searchQuery = `${intervalHours} hour service maintenance schedule parts`;
  } else if (!hasLiteralPN && (precomputedOpt !== undefined || isLongQuery)) {
    const fast = precomputedOpt === undefined && !REFERS_BACK_RE.test(trimmed) ? fastPartsQuery(trimmed) : null;
    const opt = precomputedOpt !== undefined
      ? precomputedOpt
      : fast ?? (await analyzeIntent(trimmed, history, undefined, model)).optimizedQuery;
    const optWords = opt?.trim().split(/\s+/).length ?? 0;
    if (opt && opt !== trimmed && optWords >= 3) {
      searchQuery = opt;
      usedOptimized = true;
    }
  }

  const prevAnswer = REFERS_BACK_RE.test(trimmed)
    ? ([...history].reverse().find(m => m.role !== 'user')?.content ?? '')
        .split('\n').filter(l => !l.trim().startsWith('|')).join('\n').slice(0, 800)
    : '';
  emit({ type: 'tool_call', tool: 'search_parts_catalog' });
  const literalPN = kodeQuery[0] ?? null;
  const webPromise = kodeQuery.length ? hargaWeb(kodeQuery) : null;
  const kit = kodeQuery.length || intervalHours ? [] : cariKitSeal(model, [latestTurn, trimmed, searchQuery]);
  const kitPromise = kit.length ? hargaWeb(kit.map(k => k.pn)) : null;
  const partsLimit = REDO_RE.test(trimmed) || /\b(?:semua|smua|lengkap|list\w*|daftar\w*|paket|package|overhaul\w*|reseal\w*|oh)\b/i.test(trimmed) ? 12 : 9;
  const ragResult = intervalHours
    ? await searchServiceIntervalParts(searchQuery, model)
    : await searchPartsCatalog(searchQuery, model, usedOptimized, partsLimit, `${trimmed}\n${prevAnswer}`);
  emit({ type: 'tool_result', tool: 'search_parts_catalog', found: ragResult.hasResults });
  if (plate && !ragResult.hasResults) {
    const lang = sessionLang(latestTurn, history, deps().langHint);
    if (ragResult.ragError) return { type: 'rag_canned', text: ragErrorTemplate('parts', lang), gangguan: true };
    return { type: 'rag_canned', text: lang === 'en'
      ? `I couldn't verify the main pump valve plate PN in the ${model} catalog. Can you share the pump nameplate or the item number on the drawing?`
      : `PN valve plate main pump belum bisa saya pastikan di katalog ${model}. Bisa kirim foto pelat identitas pompa atau nomor item pada gambar urai?` };
  }
  const webHasil: HasilWeb = webPromise ? await webPromise : new Map();
  const kitWeb: HasilWeb = kitPromise ? await kitPromise : new Map();
  const dasarPn = kodeQuery.length === 1 && !ragResult.content.toUpperCase().includes(kodeQuery[0]) ? pnTanpaAkhiran(kodeQuery[0]) : null;
  if (dasarPn) {
    const [dasar, webDasar] = await Promise.all([searchPartsCatalog(dasarPn, model), hargaWeb([dasarPn])]);
    if (dasar.hasResults) {
      const tersedia = adaHarga(webHasil, kodeQuery[0]);
      const note = `[PN \`${kodeQuery[0]}\` tidak tertulis di katalog ${model}, tetapi PN dasarnya \`${dasarPn}\` ada. ${tersedia
        ? 'Versi berakhiran ini tercantum di Hexindoparts.com: tampilkan keduanya dalam satu tabel beserta harganya, lalu sarankan cocokkan S/N unit.'
        : 'Versi berakhiran ini juga belum terlihat di Hexindoparts.com: katakan begitu, lalu tampilkan PN dasarnya.'} Jangan menebak arti akhirannya.]`;
      return { ...dasar, type: 'rag_found', dataLabel: RAG_LABEL.parts, evidence: dasar.evidence,
        content: [note, blokHargaWeb(new Map([...webDasar, ...(adaHarga(webDasar, dasarPn) ? [] : webHasil)])), dasar.content].filter(Boolean).join('\n\n') };
    }
  }
  const kodeSaja = (t: string) => t.trim().split(/\s+/).every(tok => !!extractCatalogCode(tok));
  const previous = history.filter(m => m.role === 'user').at(-1)?.content ?? '';
  const percakapanHarga = KATA_HARGA_RE.test(previous) || kodeSaja(previous);
  const asksPN = /\b(?:part\s*(?:number|no)|p\/?n|nomor\s*part)\b/i.test(latestTurn);
  const mintaHarga = KATA_HARGA_RE.test(latestTurn) || (!asksPN && (MINTA_HARGA_RE.test(latestTurn)
    || (percakapanHarga && latestTurn.split(/\s+/).length <= 8)));
  if (kit.length && mintaHarga) for (const [pn, v] of kitWeb) webHasil.set(pn, v);
  else if (!intervalHours && mintaHarga && !kodeQuery.length) {
    const jawabanLalu = [...history].reverse().find(m => m.role === 'assistant')?.content ?? '';
    let pns = pilihPnHarga(ragResult.hasResults ? ragResult.content : '', [trimmed, searchQuery], plate ? '' : jawabanLalu);
    if (!pns.length && ragResult.hasResults) pns = pnChunkTeratas(ragResult.content);
    if (pns.length) {
      emit({ type: 'thinking', message: 'Mengecek harga di hexindoparts.com…' });
      for (const [pn, v] of await hargaWeb(pns)) webHasil.set(pn, v);
    }
  }
  const webLiteral = blokHargaWeb(webHasil);
  const adaHargaWeb = adaHarga(webHasil);

  if (!ragResult.hasResults && adaHargaWeb) {
    const note = literalPN
      ? `[CATATAN: PN \`${literalPN}\` belum ketemu di katalog ${model}, tapi terdaftar di hexindoparts.com. Sajikan nama + harganya, dan sebut jelas bahwa kecocokan PN ini untuk ${model} belum terverifikasi dari katalog unit.]`
      : '[CATATAN: Harga untuk PN dari jawaban sebelumnya, dicek di hexindoparts.com.]';
    return { type: 'rag_found', content: `${note}\n\n${webLiteral}`, dataLabel: RAG_LABEL.parts };
  }

  const jadwal = intervalHours && !extractCpmPartsForInterval(ragResult.content, parseInt(intervalHours))
    ? await findIntervalJobs(model, parseInt(intervalHours)) : null;
  if (!ragResult.hasResults && jadwal) {
    return { type: 'rag_found', content: jadwal.content, dataLabel: RAG_LABEL.manual, confidence: 'high', evidence: evidenceBlocks(jadwal.content) };
  }

  if (!ragResult.hasResults && utuh?.length) {
    return { type: 'rag_found', content: catatanUtuh(model, utuh), dataLabel: RAG_LABEL.parts, confidence: 'high', evidence: utuh };
  }

  if (!ragResult.hasResults && ragResult.ragError) {
    return { type: 'rag_canned', text: ragErrorTemplate('parts', sessionLang(latestTurn, history, deps().langHint)), gangguan: true };
  }

  if (!ragResult.hasResults) {
    if (MODELS_WITHOUT_PARTS_CATALOG.has(model)) {
      const wmResult = await searchTechnicalManualMulti([trimmed], model, 3, 'WORKSHOP MANUAL');
      if (wmResult.hasResults) {
        const note = `[CATATAN: Parts Catalog ${model} belum lengkap. Info di bawah dari Workshop Manual — PN mungkin disebut inline tapi tidak terstruktur. Sampaikan dgn bahasa lapangan (JANGAN pakai kata "ter-ingest"/"knowledge base"), minta cocokkan ke katalog fisik.]\n\n`;
        return { type: 'rag_found', content: note + wmResult.content, dataLabel: RAG_LABEL.parts, confidence: wmResult.confidence };
      }
    }
    return { type: 'rag_canned', text: partsNotFoundTemplate(extractPartNumber(latestTurn) ?? latestTurn, model, sessionLang(latestTurn, history, deps().langHint)) };
  }

  let finalContent = ragResult.content;
  if (intervalHours) {
    const hours    = parseInt(intervalHours);
    const partsList = extractCpmPartsForInterval(ragResult.content, hours);
    if (partsList) {
      const cpmPNs = partsList.split('\n')
        .map(l => l.split('|')[0].trim())
        .filter(pn => pn.length >= 4);
      const promoLines = [...new Set(
        ragResult.content.split('\n')
          .map(l => l.trim())
          .filter(l => isPromoPriceLine(l) && cpmPNs.some(pn => l.includes(pn))),
      )];
      const periodeLines = [...new Set(
        Array.from(ragResult.content.matchAll(/Periode Promo\s*:[^\n]*/gi), m => m[0].trim()),
      )];

      const cpmHeader = `⚠️ PARTS WAJIB GANTI ${hours} JAM (Periodic Maintenance):\n${partsList}\n\nGunakan PERSIS PN di atas. JANGAN substitusi dengan PN lain dari training.`;
      const webCpm = blokHargaWeb(await hargaWeb(cpmPNs));

      finalContent = [
        cpmHeader,
        webCpm,
        promoLines.length > 0 ? `--- HARGA PROMO (khusus PN di atas) ---\n${[...periodeLines, ...promoLines].join('\n')}` : '',
      ].filter(Boolean).join('\n\n');
    } else {
      finalContent = [jadwal?.content, ...ragResult.content.split('\n\n---\n\n').slice(0, 6)].filter(Boolean).join('\n\n---\n\n');
    }
  } else if (kit.length) {
    finalContent = `${blokKitSeal(kit, kitWeb)}\n\n${finalContent}`;
  } else if (KIT_QUERY_RE.test(trimmed) && /svc:K/i.test(finalContent)) {
    finalContent = `${KIT_HINT}\n\n${finalContent}`;
  }
  if (webLiteral && !intervalHours) finalContent = `${webLiteral}\n\n${finalContent}`;
  if (utuh) finalContent = `${catatanUtuh(model, utuh)}\n\n${finalContent}`;
  const bukti = jadwal ? evidenceBlocks(finalContent) : ragResult.evidence ?? evidenceBlocks(ragResult.content);

  return { type: 'rag_found', content: finalContent, dataLabel: RAG_LABEL.parts, confidence: ragResult.confidence, rerankDegraded: isRerankError(ragResult.ragError), rerankSource: ragResult.rerankSource, evidence: utuh?.length ? [...utuh, ...bukti] : bukti };
}

const CASUAL_EXACT = new Set([
  'halo', 'hallo', 'hai', 'hi', 'hei', 'hey', 'helo',
  'pagi', 'siang', 'sore', 'malam',
  'selamat pagi', 'selamat siang', 'selamat sore', 'selamat malam',
  'halo pagi', 'halo siang', 'halo sore', 'halo malam',
  'assalamualaikum', 'salam',
  'ok', 'oke', 'okay', 'okey', 'oks', 'sip', 'siap', 'oke siap', 'siap komandan',
  'mantap', 'mantul', 'keren', 'bagus', 'nice', 'good',
  'makasih', 'makasi', 'makasih banyak', 'makasih ya', 'terima kasih', 'terimakasih', 'terima kasih banyak', 'trims', 'tengkyu',
  'thanks', 'thank you', 'thanks a lot', 'thx', 'tq',
  'ya', 'iya', 'yoi', 'betul', 'benar', 'baik', 'noted', 'paham', 'ngerti',
  'oke makasih', 'oke makasih ya', 'ok thanks', 'oke terima kasih', 'siap makasih', 'siap terima kasih',
  'bye', 'dadah', 'sampai jumpa',
  'test', 'tes', 'tets', 'testing', 'tes tes', 'test test', 'cek', 'cek cek', 'ping', 'p', 'halo halo', 'coba', 'tes dulu', 'test dulu',
]);

export function isCasualExact(s: string): boolean { return CASUAL_EXACT.has(normalizeCasual(s)); }

const PERUSAHAAN_RE = /\b(?:hexindo(?!\s*parts)|hitachi\s+construction|hitachi\s+cm\b|hitachicm|landcros|consite|global\s*e-?\s*service|kawasaki\s+(?:construction|kcm))/i;
const INFO_PERUSAHAAN_RE = /\b(?:alamat\w*|almt|cabang\w*|kantor\w*|lokasi\w*|di\s*mana|dimana|dmn|dmna|kontak|contact|telepon|telpon|telp|tlp|whatsapp|wa|email|website|situs|jam\s+(?:buka|kerja|operasional)|profil|sejarah|didirikan|direktur|apa\s+itu|siapa|layanan|program|aplikasi|address|branch\w*|office|phone|where)\b/i;
const NAMA_LAYANAN_RE = /\b(?:landcros|consite|global\s*e-?\s*service)\b/i;
export function tanyaPerusahaan(s: string): boolean {
  return PERUSAHAAN_RE.test(s) && (INFO_PERUSAHAAN_RE.test(s) || NAMA_LAYANAN_RE.test(s));
}

function normalizeCasual(s: string): string {
  return s.toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const MANUAL_NAMES: Array<[RegExp, string]> = [
  [/\bbro(?:s|a|ch)?u?re?\b/i, 'BROSUR MANUAL'],
  [/\boperator'?s?\s*manual\b|buku\s+operator/i, 'OPERATOR MANUAL'],
  [/\b(?:d[i ]*)?(?:workshop|shop)\s*(?:manual|kanual)\b/i, 'WORKSHOP MANUAL'],
  [/\bengine\s*manual\b/i, 'ENGINE MANUAL'],
  [/operational\s*principle/i, 'OPERATIONAL PRINCIPLE'],
  [/circuit\s*diagram|wiring\s*diagram|diagram\s*kelistrikan/i, 'Circuit Diagram'],
  [/technical\s*news|service\s*bulletin|\bbuletin\b/i, 'TECHNICAL NEWS'],
  [/\bsales\s*manual\b/i, 'SALES MANUAL'],
  [/\b(?:troubleshooting\s+manual|manual\s+troubleshooting)\b/i, 'TROUBLESHOOTING'],
  [/\btechnical\s+manual\b/i, 'TECHNICAL MANUAL'],
  [/\bengine parts? [ck]atalog\b/i, 'ENGINE PARTS CATALOG'],
  [/\b(?:parts? [ck]atalog|katalog parts?)\b/i, 'PARTS CATALOG'],
];

export function namedManualCategory(text: string): string | undefined {
  for (const turn of text.split('\nLanjutan teknisi: ').reverse()) {
    const hit = MANUAL_NAMES.find(([pattern]) => pattern.test(turn));
    if (hit) return hit[1];
  }
}

export function docKategoriFor(text: string, model: UnitModel): { kategori: string; available: boolean } | null {
  let kategori = namedManualCategory(text);
  if (!kategori && /prinsip\s*kerja/i.test(text)) kategori = 'OPERATIONAL PRINCIPLE';
  if (!kategori && /konsumsi\s*(?:bahan\s*bakar|solar|bbm)|pemakaian\s*(?:solar|bbm|bahan\s*bakar)|fuel\s*consumption|\bliter\s*per\s*jam\b|\bl\/(?:jam|hour|h)\b/i.test(text)) kategori = 'FUEL CONSUMPTION';
  if (!kategori) return null;
  if ((kategori === 'OPERATIONAL PRINCIPLE' || kategori === 'TROUBLESHOOTING') && !modelHasSource(model, kategori) && modelHasSource(model, 'TECHNICAL MANUAL')) kategori = 'TECHNICAL MANUAL';
  return { kategori, available: modelHasSource(model, kategori) };
}

const UNIT_FEATURE_RE = /\b(?:kelebihan\w*|keunggulan\w*|unggulan|advantages?|strengths?|selling\s+points?|(?:foto|penampakan|desain|bentuk)\s+(?:unit\w*|excavator\w*|alat\s+berat|zx\d[\w-]*))\b/i;
export function unitFeatureIntent<T extends { searchType: string; shouldSearch: boolean; optimizedQuery: string }>(text: string, intent: T): T {
  if (intent.shouldSearch || !UNIT_FEATURE_RE.test(text)) return intent;
  return { ...intent, searchType: 'technical', shouldSearch: true, optimizedQuery: 'features advantages design brochure' };
}

export const perluNalar = (teks: string, history: Message[]): boolean =>
  !isCustomer() && !isPartsQuery(teks) && (mintaAlasan(teks) || adaAnalisaKerusakan(history));

const fotoLama = (): InlineDataPart | undefined => deps().fotoLalu ? toInlineData(deps().fotoLalu!) : undefined;

const langsung = (optimizedQuery: string, need: IntentAnalysis['need']): IntentAnalysis =>
  ({ searchType: 'technical', shouldSearch: true, optimizedQuery, need, component: '', assembly: '', photo: false, question: '', asks: [], repeat: false });
const MINTA_NALAR: ReadonlySet<Need> = new Set(['analysis', 'damage', 'finding']);

export async function resolveNaturalLanguageQuery(
  trimmed: string,
  history: Message[],
  model: UnitModel,
  emit: AgentEventEmit = () => {},
  niat?: IntentAnalysis | null,
): Promise<RagRouteResult> {
  if (isCasualExact(trimmed)) {
    console.info('[intent] sapaan terdeteksi deterministik — analyzeIntent dilewati');
    return { type: 'google_search', mode: 'casual' };
  }

  if (tanyaPerusahaan(trimmed)) {
    console.info('[intent] info perusahaan terdeteksi deterministik — web');
    return { type: 'google_search', mode: 'company' };
  }

  const resolved = questionFor(trimmed, history, model);
  const keluhanBaru = isSymptomQuery(resolved.text) && !isPartsQuery(resolved.text);
  const topikTeknisBaru = (resolved.userContext.length === 0 || resolved.userContext.every(u => isSymptomQuery(u) && !isPartsQuery(u)))
    && !isPartsQuery(resolved.text)
    && (keluhanBaru || /\b(?:fungsi\w*|cara\s+kerja\w*|prinsip|mekanisme|alur|bagaimana|kenapa|mengapa|letak|posisi|lokasi|berat|diameter|panjang|lebar|tinggi|tekanan|pressure|torque|torsi|clearance|kapasitas|capacity|displacement|wiring|skema|schematic|circuit|diagram|rangkaian|prosedur|bongkar|pasang|adjust|stel|ukur|pengecekan|pngecekan|pemeriksaan|periksa)\b/i.test(resolved.text));
  const intentHistory = topikTeknisBaru ? (resolved.userContext.length ? history.slice(-2) : []) : history;
  const topic = resolved.manualTopic;
  const terbaca = !!niat?.question;
  const nalar = terbaca ? MINTA_NALAR.has(niat!.need) : perluNalar(resolved.raw, history);
  const fastTech = !terbaca && !topic && !resolved.functionComponent && !resolved.userContext.length && !resolved.acceptedOffer
    && !keluhanBaru && !isPartsQuery(resolved.raw) && !adalahLaporan(resolved.raw) && !tanyaGejala(resolved.raw)
    ? fastTechnicalQuery(resolved.raw) : null;
  const drive = kcmDriveComplaint(model, resolved.text);
  const rawIntent = drive ? langsung('transmission forward reverse machine does not move', niat?.need === 'result' ? 'result' : 'complaint')
    : topic && !nalar ? langsung(topic.query, niat?.need ?? (topic.purpose === 'cara_kerja' ? 'explain' : tebakNeed(resolved.raw)))
    : resolved.functionComponent && !nalar ? langsung(`${resolved.functionComponent} function`, niat?.need ?? 'explain')
    : fastTech ? langsung(fastTech, 'fact')
    : niat ?? await analyzeIntent(nalar ? resolved.raw : resolved.text, nalar ? history : intentHistory, fotoLama(), model);
  const coercedIntent = !terbaca && (topikTeknisBaru || nalar) && rawIntent.searchType === 'parts'
    ? { ...rawIntent, searchType: 'technical' as const, shouldSearch: true, optimizedQuery: resolved.text }
    : rawIntent;
  const intent = { ...unitFeatureIntent(resolved.text, coercedIntent) };
  if (!intent.shouldSearch && intent.searchType !== 'company'
    && (tetapTeknis(resolved.raw) || (resolved.userContext.length > 0 && drawingOnlyRequest(resolved.raw)))) {
    console.info('[intent] %s dibatalkan, pertanyaan tetap teknis', intent.searchType);
    Object.assign(intent, { searchType: 'technical', shouldSearch: true, optimizedQuery: resolved.text });
  }
  if (intent.searchType === 'company') return { type: 'google_search', mode: 'company' };
  if (intent.searchType === 'off_topic') return { type: 'rag_canned', text: offTopicTemplate(trimmed, history, deps().langHint, model) };
  if (!intent.shouldSearch) return { type: 'google_search', mode: 'casual' };

  if ((intent.need === 'finding' && !adaAnalisaKerusakan(history)) || (intent.need === 'result' && !history.some(m => m.role === 'assistant'))) intent.need = 'complaint';
  deps().niat = { need: intent.need, photo: intent.photo };
  console.info('[intent] need=%s cari=%s', intent.need, intent.optimizedQuery);
  if (!isCustomer() && (intent.need === 'damage' || intent.need === 'finding')) {
    return resolveKerusakan(intent, model, emit, sessionLang(resolved.raw, history, deps().langHint));
  }
  const keluhan = intent.need === 'complaint' || intent.need === 'result';

  if (intent.searchType === 'parts') {
    return resolvePartsQuery(trimmed, history, model, emit, intent.optimizedQuery);
  }

  const optimized = stripModelFromQuery(intent.optimizedQuery?.trim() ?? '');
  const rewrittenAssemblies = manualAssemblies(optimized);
  const wrongAssembly = resolved.assembly && rewrittenAssemblies.some(a => a !== resolved.assembly);
  const original = manualAssemblies(resolved.raw).length ? resolved.raw : [...resolved.userContext, resolved.raw].join(' ');
  const explicitPoints = manualTestPoints(resolved.raw);
  const points = explicitPoints.length ? explicitPoints : manualTestPoints(resolved.userContext.at(-1) ?? '');
  const wrongPoint = manualTestPoints(optimized).some(p => !points.includes(p) && points.some(w => w.split(' ')[0] === p.split(' ')[0]));
  const baseQuery = wrongAssembly || wrongPoint || optimized.split(/\s+/).length < 2 ? stripModelFromQuery(original) : optimized;
  const scopedQuery = resolved.assembly && !manualAssemblies(baseQuery).includes(resolved.assembly)
    ? `${resolved.assembly} ${baseQuery}` : baseQuery;
  const cross = crossTravel(resolved.text);
  const query = cross ? 'both tracks move when only one travel lever is operated'
    : [...points.filter(p => !manualTestPoints(scopedQuery).includes(p)), scopedQuery].join(' ');
  emit({ type: 'tool_call', tool: 'search_technical_manual' });
  const prevUser = trimmed.split(/\s+/).length < 4 ? (resolved.userContext.at(-1) ?? '') : '';
  const complaint = resolved.text;
  const requestedDoc = docKategoriFor(trimmed, model) ?? (namedManualCategory(resolved.text) ? docKategoriFor(resolved.text, model) : null);
  const preferred = topic?.kategori ?? (UNIT_FEATURE_RE.test(trimmed) ? 'BROSUR MANUAL' : null);
  const doc = requestedDoc ?? (preferred ? { kategori: preferred, available: modelHasSource(model, preferred) } : null);
  const exactTopic = topic && doc?.kategori === topic.kategori ? findManualTopic(topic, model) : null;
  if (topic?.bucketReseal && !requestedDoc) {
    const exact = await exactTopic;
    if (exact?.confidence !== 'high' || !exact.evidence?.length || !/bucket cylinder/i.test(exact.content)) {
      emit({ type: 'tool_result', tool: 'search_technical_manual', found: false });
      return { type: 'rag_canned', text: sessionLang(resolved.raw, history, deps().langHint) === 'en'
        ? 'I could not verify both bucket cylinder disassembly and assembly. Please provide the relevant Workshop Manual pages.'
        : 'Bagian pembongkaran dan perakitan bucket cylinder belum bisa saya verifikasi bersama. Bisa kirim halaman Workshop Manual yang sesuai?' };
    }
    emit({ type: 'tool_result', tool: 'search_technical_manual', found: true });
    const scope = '[Pekerjaan: reseal bucket cylinder, bukan daftar harga atau pelepasan unit. Ringkas tahapan menurut urutan nomor di Workshop Manual. Contoh memakai arm; kecualikan tahap khusus arm dan ikuti pengecualian bucket. Teks kolom bercampur: jangan berikan torsi, ukuran atau jumlah dari kolom yang ambigu. Jangan klaim khusus pabrikan bila tidak tertulis. Cantumkan sumber dan batas cakupan.]';
    return { type: 'rag_found', dataLabel: RAG_LABEL.manual, content: scope + '\n\n' + assembleEvidence(exact.evidence), evidence: exact.evidence, confidence: exact.confidence };
  }
  if (topic?.matchFigureHeading && exactTopic) {
    const exact = await exactTopic;
    if (exact?.confidence === 'high' && exact.evidence?.length) {
      emit({ type: 'tool_result', tool: 'search_technical_manual', found: true });
      const condition = topic.subheading && /only machine with optional parts equipped/i.test(exact.content)
        ? '[CATATAN KASUS: Bedakan fungsi katup dari pembatas aliran opsional. Jangan anggap perlengkapan opsional terpasang.]\n\n' : '';
      return { type: 'rag_found', dataLabel: RAG_LABEL.manual, content: condition + assembleEvidence(exact.evidence), evidence: exact.evidence, confidence: exact.confidence };
    }
  }
  const symptomPromise = gejalaUntuk(model, [query, complaint], complaint, `${trimmed} ${query} ${prevUser}${keluhan ? ' malfunction' : ''}`);
  if (drive && !doc) {
    const sections = await symptomPromise;
    if (sections.some(c => c.includes('Engine is running but machine does not move'))) {
      const evidence = sections.map(c => evidenceFor(c, 'symptom'));
      const note = '[Tabel Operator Manual membahas unit tidak bergerak secara umum, bukan khusus satu arah. Utamakan keselamatan.]\n[Koreksi konfigurasi: menurut Shop Manual 2009 dan Parts Catalog, shift lever 60ZV menggerakkan spool F/R dan spool kecepatan di transmission control valve lewat control cable. Solenoid hanya untuk clutch cut-off. Jangan bahas transmission controller, LED, atau solenoid F/R; bila teknisi memastikan unitnya memakai controller, katakan manual yang tersedia tidak memuatnya.]';
      emit({ type: 'tool_result', tool: 'search_technical_manual', found: true });
      return { type: 'rag_found', dataLabel: RAG_LABEL.manual, content: note + '\n[Gerak satu arah bukan pengukuran. Jangan menyimpulkan komponen bekerja atau gugur. Bedakan kemungkinan dari fakta. Sebut penyebab di tabel sebagai kemungkinan. Jangan instruksikan perpindahan tuas atau pengujian aktif selain syarat ukur yang tertulis di tabel Clutch Oil Pressure.]\n\n' + assembleEvidence(evidence), evidence, confidence: 'medium' };
    }
  }
  const extrasPromise = cross ? Promise.resolve([] as const) : Promise.all([
    findPerformanceStandard(model, `${trimmed} ${query} ${prevUser}`, ''),
    findComponentWeight(model, resolved.text, ''),
    findSpecLines(model, `${trimmed} ${query}`, ''),
    drive ? null : findCheckAdjustment(model, `${trimmed} ${query} ${prevUser}`, ''),
    findRepairSections(model, trimmed, history, ''),
    findTighteningProcedure(model, resolved.text, ''),
  ]);
  let ragResult = await exactTopic;
  if (!ragResult && doc?.available) ragResult = await searchTechnicalManualMulti([query], model, 4, doc.kategori);
  let docNote = '';
  if (doc && (!ragResult || !ragResult.hasResults || ragResult.confidence === 'low')) {
    docNote = doc.available
      ? `[CATATAN: Teknisi minta dicek di ${doc.kategori}. Dokumen itu tersedia untuk ${model}, tetapi pencarian belum menemukan bagian yang cukup relevan. Jelaskan keterbatasan pencarian dan sebut sumber lain jika dipakai.]\n\n`
      : `[CATATAN: ${doc.kategori} memang tidak dimuat untuk ${model} — sampaikan itu singkat, lalu jawab dari data di bawah.]\n\n`;
    if (topic && !requestedDoc) docNote = '';
    ragResult = null;
  }
  const matchedSource = requestedDoc && ragResult?.hasResults ? requestedDoc.kategori : null;
  const inRequestedSource = (content: string) => !matchedSource || evidenceFor(content).source === matchedSource;
  if (!ragResult) ragResult = await searchTechnicalManualMulti([query], model, REDO_RE.test(trimmed) || niat?.repeat ? 7 : 4);
  const [[perfRaw, beratRaw, nilai, caRaw, repair, kencang], symptoms] = await Promise.all([extrasPromise, symptomPromise]);
  const simtom = symptoms.filter(inRequestedSource);
  if (repair?.grup && ragResult.hasResults) {
    const lain = (c: string) => evidenceFor(c).source !== 'WORKSHOP MANUAL';
    ragResult = { ...ragResult, content: ragResult.content.split('\n\n---\n\n').filter(lain).join('\n\n---\n\n'), evidence: ragResult.evidence?.filter(e => e.source !== 'WORKSHOP MANUAL') };
  }
  if (cross && !simtom.length && (!ragResult.ragError || ragResult.hasResults)) {
    const evidence = (ragResult.evidence ?? evidenceBlocks(ragResult.content)).filter(e => travelEvidence(e.content));
    if (!evidence.some(e => travelEvidence(e.content) === 'match')) {
      emit({ type: 'tool_result', tool: 'search_technical_manual', found: evidence.length > 0 });
      const note = '[Batas bukti: belum ditemukan prosedur manual yang cocok untuk gerak tanpa perintah pada sisi travel lain. Referensi sistem hanya konteks, bukan prosedur. Jangan terapkan prosedur lambat/mistrack. Buka dengan hentikan operasi secara aman, jauhkan orang dan rujuk teknisi berwenang sesuai prosedur setempat; jangan merinci manuver, urutan parkir atau cara shutdown. Larangan mencoba ulang tanpa syarat, bukan hanya saat ada orang. Bedakan gerak yang tampak karena terbawa gerakan unit dari gerak bertenaga tanpa perintah. Belum ada bukti tekanan atau penyebab tertentu: jangan mendahulukan satu komponen. Minta paling banyak satu pengamatan yang sudah ada, jangan asumsikan arah atau hasil.]';
      return { type: 'rag_found', content: docNote + note + '\n\n' + assembleEvidence(evidence), dataLabel: RAG_LABEL.manual, evidence, confidence: 'low', rerankDegraded: isRerankError(ragResult.ragError) };
    }
  }
  const separator = '\n\n---\n\n';
  const rapat = (c: string) => c.replace(/\s+/g, ' ').trim();
  const have = new Set(ragResult.content.split(separator).map(rapat));
  const testContext = [...simtom, ragResult.content].join('\n');
  const ukur = simtom.length || keluhan || isSymptomQuery(resolved.text)
    ? await findTestProcedures(model, simtom.length ? simtom.join('\n') : testContext, testContext, `${resolved.text} ${query}`) : null;
  const simtomNote = !drive && simtom.length
    ? `[SIMTOM MANUAL PALING MIRIP: ${simtom.map(c => `"${c.split('\n')[0].replace(/^Section:\s*/, '').replace(/\r/g, '').trim()}"`).join(', ')} — Utamakan Preparation dan tabel gejala ini. Bedakan pemeriksaan tunggal dan kombinasi. Jangan perluas kesimpulan pilot pump ke main pump atau komponen lain. Bila hanya mirip, jelaskan bedanya dan minta konfirmasi sebelum menerapkan prosedur.]\n\n`
    : '';
  const included = (content: string) => content.split(separator).every(c => inRequestedSource(c.trim()));
  const repairNote = repair && included(repair.content)
    ? `[BAGIAN PERBAIKAN DI MANUAL ${model}: ${repair.titles.map(t => `"${t}"`).join(', ')} — data di bawah memuat isinya sebagian. Jangan bilang prosedur perbaikan tidak tercantum.]\n\n`
    : '';
  const ukurNote = ukur && included(ukur.content)
    ? `[PROSEDUR UKUR DI MANUAL ${model}: ${ukur.titles.map(t => `"${t}"`).join(', ')} — Hanya untuk langkah yang merujuknya dan kondisi yang bisa dipenuhi. Bila prasyarat gagal, tunda tes itu dan ikuti cabang manual yang sesuai.]\n\n`
    : '';
  const extraParts = [...new Set([...simtom, repair?.content ?? null, ukur?.content ?? null, kencang, perfRaw, beratRaw, nilai, caRaw]
    .flatMap(c => c ? c.split(separator).map(part => part.trim()) : []))]
    .filter(c => c && !have.has(rapat(c)) && inRequestedSource(c));
  const extra = extraParts.join(separator);
  if (extra) {
    ragResult = {
      ...ragResult,
      content: [extra, ragResult.content].filter(Boolean).join(separator),
      hasResults: true,
      evidence: [...extraParts.flatMap(c => evidenceBlocks(c)), ...(ragResult.evidence ?? evidenceBlocks(ragResult.content))],
      confidence: !ragResult.confidence || ragResult.confidence === 'low' ? 'medium' : ragResult.confidence,
      ragError: isRerankError(ragResult.ragError) ? ragResult.ragError : undefined,
    };
  }
  const notes = docNote + simtomNote + repairNote + ukurNote;
  emit({ type: 'tool_result', tool: 'search_technical_manual', found: ragResult.hasResults });

  if (ragResult.ragError) {
    const errMsg = ragErrorTemplate(ragResult.ragError, sessionLang(trimmed, history, deps().langHint));
    if (errMsg) return { type: 'rag_canned', text: errMsg, gangguan: true };
  }

  if (!ragResult.hasResults) return { type: 'google_search', mode: 'technical' };
  const pelengkap = webPelengkap();
  if (ragResult.confidence === 'low' && !extra && !nilai && pelengkap === 'off') return { type: 'google_search', mode: 'technical' };
  const web = ragResult.confidence === 'low' ? pelengkap !== 'off' : ragResult.confidence === 'medium' && pelengkap === 'medium';
  const evidence = tanpaUlangan(ragResult.evidence ?? evidenceBlocks(ragResult.content));
  return {
    type: 'rag_found', content: notes + assembleEvidence(evidence), evidence,
    dataLabel: RAG_LABEL.manual, confidence: ragResult.confidence, web,
    rerankDegraded: isRerankError(ragResult.ragError), rerankSource: ragResult.rerankSource,
  };
}

export async function resolveContextParts(
  q: string,
  pesan: string,
  history: Message[],
  model: UnitModel,
  emit: AgentEventEmit = () => {},
): Promise<RagRouteResult> {
  const [niat, parts] = await Promise.all([
    analyzeIntent(pesan, history, fotoLama(), model),
    resolvePartsQuery(q, history, model, emit),
  ]);
  return niat.searchType === 'technical' && niat.need !== 'fact' ? resolveNaturalLanguageQuery(q, history, model, emit, niat) : parts;
}

const MULTI_ASPECT_TM_TOP    = 3;
const MULTI_ASPECT_PARTS_TOP = 6;

export async function resolveMultiAspectQuery(
  trimmed: string,
  history: Message[],
  model: UnitModel,
  emit: AgentEventEmit = () => {},
  terbaca?: IntentAnalysis | null,
): Promise<RagRouteResult> {
  emit({ type: 'thinking', message: 'Memecah query jadi beberapa aspek…' });
  const resolved = questionFor(trimmed, history, model);
  const bacaNiat = !isCustomer() && (mintaAlasan(resolved.raw) || !tanyaAtribut(resolved.raw));
  const [subs, niat] = await Promise.all([
    terbaca ? terbaca.asks : decomposeAspects(resolved.text, history),
    terbaca ? terbaca : bacaNiat ? analyzeIntent(resolved.raw, history, fotoLama(), model) : null,
  ]);
  if (subs.length < 2 || niat?.need === 'damage' || niat?.need === 'finding') return resolveNaturalLanguageQuery(trimmed, history, model, emit, niat);
  if (niat) deps().niat = { need: niat.need, photo: niat.photo };

  emit({ type: 'thinking', message: `Mencari ${subs.length} aspek paralel…` });

  const empty: RAGResult = { content: '', hasResults: false };
  const leadingScope = /^([^,;\n]{1,90})[,;]/.exec(trimmed)?.[1] ?? '';
  const namesOnly = MANUAL_NAMES.some(([pattern]) => pattern.test(leadingScope) &&
    /^(?:(?:cek|lihat|di|dari|menurut|berdasarkan|in|from|the|according to)\s*)*$/i.test(leadingScope.replace(pattern, '').trim()));
  const sharedDoc = namesOnly ? docKategoriFor(leadingScope, model) : null;
  const perAspect = await Promise.all(subs.map(async sub => {
    const kind  = classifyAspect(sub);
    const clean = stripModelFromQuery(sub);
    const doc = docKategoriFor(sub, model) ?? sharedDoc;
    const wantTm    = kind !== 'parts';
    const wantParts = kind !== 'spec';
    const target = kind === 'parts' && assemblyRequest(sub, [], model);
    let scopedPns: string[] | undefined;
    const [tm, parts] = await Promise.all([
      wantTm && (!doc || doc.available) ? (async () => {
        emit({ type: 'tool_call', tool: 'search_technical_manual' });
        const [r, spec, standard, weight, tightening, adjustment, repair] = await Promise.all([
          searchTechnicalManualMulti([clean], model, MULTI_ASPECT_TM_TOP, doc?.kategori).catch(() => empty),
          findSpecLines(model, clean, '').catch(() => null),
          findPerformanceStandard(model, clean, ''),
          findComponentWeight(model, clean, ''),
          findTighteningProcedure(model, clean, ''),
          findCheckAdjustment(model, clean, ''),
          findRepairSections(model, clean, [], ''),
        ]);
        const separator = '\n\n---\n\n';
        const tests = isSymptomQuery(clean) && r.hasResults ? await findTestProcedures(model, r.content, r.content, clean) : null;
        const literalSpec = [...new Set([weight, standard, spec, tightening, adjustment, repair?.content, tests?.content].flatMap(c => c?.split(separator) ?? []))]
          .filter(c => c && !r.content.includes(c) && (!doc || evidenceFor(c).source === doc.kategori)).join(separator);
        const merged = literalSpec
          ? { ...r, content: [literalSpec, r.content].filter(Boolean).join('\n\n---\n\n'), hasResults: true,
              evidence: [...evidenceBlocks(literalSpec), ...(r.evidence ?? evidenceBlocks(r.content))], confidence: r.confidence ?? 'medium' as Confidence }
          : r;
        emit({ type: 'tool_result', tool: 'search_technical_manual', found: merged.hasResults });
        return merged;
      })() : Promise.resolve(empty),
      wantParts ? (async () => {
        emit({ type: 'tool_call', tool: 'search_parts_catalog' });
        if (target) {
          const hit = await findAssembly(target, model).catch(() => null);
          scopedPns = hit?.pns ?? [];
          emit({ type: 'tool_result', tool: 'search_parts_catalog', found: scopedPns.length > 0 });
          if (!hit?.pns.length) return empty;
          return { content: assembleEvidence(hit.evidence), evidence: hit.evidence, hasResults: true, confidence: 'high' } as RAGResult;
        }
        const r = await searchPartsCatalog(sub, model, false, MULTI_ASPECT_PARTS_TOP, sub).catch(() => empty);
        emit({ type: 'tool_result', tool: 'search_parts_catalog', found: r.hasResults });
        return r;
      })() : Promise.resolve(empty),
    ]);
    return { sub, kind, tm, parts, scopedPns };
  }));

  let blokHarga = '';
  if (KATA_HARGA_RE.test(trimmed)) {
    const explicitPrices = perAspect.some(a => KATA_HARGA_RE.test(a.sub));
    const pns = [...new Set(perAspect.flatMap(a => {
      if (explicitPrices && !KATA_HARGA_RE.test(a.sub)) return [];
      if (!a.parts.hasResults || !a.parts.content) return [];
      const literal = extractPartNumber(a.sub);
      if (literal) return [literal];
      if (a.scopedPns) return a.scopedPns;
      const assembly = motorAssembly(a.sub);
      if (assembly) {
        const exact = a.parts.content.split(/\n(?=Section:)/i)
          .filter(chunk => chunk.split('\n')[0].trim().toUpperCase() === 'SECTION: ' + assembly)
          .flatMap(chunk => [...chunk.matchAll(/^[ \t]*\w+[ \t]*\|[ \t]*([A-Z0-9-]{5,})[ \t]*\|[ \t]*MOTOR;OIL[ \t]*\|/gim)].map(m => m[1]));
        if (exact.length) return exact;
      }
      const selected = pilihPnHarga(a.parts.content, [a.sub]);
      return selected.length ? selected : pnChunkTeratas(a.parts.content, 4);
    }))].slice(0, perAspect.some(a => a.scopedPns) ? 40 : 14);
    if (pns.length) {
      emit({ type: 'thinking', message: 'Mengecek harga di hexindoparts.com…' });
      blokHarga = blokHargaWeb(await hargaWeb(pns));
    }
  }

  const blocks: string[] = [];
  const missing: string[] = [];
  const evidence = new Map<string, EvidenceDocument>();
  const aspectConfidence: Array<{ aspect: string; status: 'found' | 'missing'; confidence: Confidence; sources: Array<RerankSource | undefined> }> = [];
  perAspect.forEach((a, idx) => {
    const hits = [a.tm, a.parts].filter(r => r.hasResults && r.content);
    aspectConfidence.push({ aspect: a.sub, status: hits.length ? 'found' : 'missing',
      confidence: weakestConfidence(hits.map(r => r.confidence)), sources: hits.map(r => r.rerankSource) });
    if (!hits.length) { missing.push(a.sub); return; }
    const fresh: EvidenceDocument[] = [];
    for (const r of hits) for (const d of r.evidence ?? evidenceBlocks(r.content)) {
      const prior = evidence.get(d.content);
      if (prior) { prior.aspects = [...(prior.aspects ?? []), a.sub]; continue; }
      const tagged = { ...d, aspects: [a.sub] };
      evidence.set(d.content, tagged);
      fresh.push(tagged);
    }
    blocks.push(`[ASPEK ${idx + 1}/${subs.length}: ${a.sub}]\n${fresh.length ? assembleEvidence(fresh) : 'Gunakan sumber yang sama pada aspek sebelumnya; bukti ini juga relevan untuk aspek ini.'}`);
  });

  console.info('[multi-aspect] %d aspek (%s) → %d blok, %d chunk unik, %d tanpa data',
    subs.length, perAspect.map(a => a.kind).join('/'), blocks.length, evidence.size, missing.length);

  if (blocks.length === 0) return resolveNaturalLanguageQuery(trimmed, history, model, emit);

  const directive =
    `[PERTANYAAN MULTI-ASPEK — ${subs.length} aspek: ${subs.map((s, i) => `(${i + 1}) ${s}`).join(', ')}]\n` +
    `WAJIB jawab SEMUA aspek, satu bagian per aspek dengan heading sendiri, urutan sesuai nomor. ` +
    `Harga hanya untuk semua varian item yang diminta per aspek, tanpa part lain di section yang sama. Berat hanya untuk komponen yang diminta, jangan beri berat assembly induk sebagai pembanding. Harga katalog dicek per PN melalui hasil Hexindoparts, ketiadaan promo tidak berarti harga normal tidak ada. ` +
    `Data tiap aspek ada di blok [ASPEK n/${subs.length}]. Aspek yang datanya ada tapi kamu lewati = jawaban tidak lengkap.` +
    (missing.length ? ` Aspek berikut belum ketemu di manual yang dicek: ${missing.join('; ')} — katakan singkat belum ketemu (jangan simpulkan manual ${model} tidak memuatnya) dan sarankan satu istilah lain untuk ditanyakan ulang; jangan dikarang.` : '');

  return { type: 'rag_found', content: `${directive}\n\n${blokHarga ? `${blokHarga}\n\n=====\n\n` : ''}${blocks.join('\n\n=====\n\n')}`, dataLabel: RAG_LABEL.manual, evidence: [...evidence.values()], aspectConfidence, confidence: weakestConfidence(aspectConfidence.map(a => a.confidence)), rerankDegraded: perAspect.some(a => isRerankError(a.tm.ragError) || isRerankError(a.parts.ragError)) };
}
