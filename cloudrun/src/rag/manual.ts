import type { ManualTopic } from '../question';
import { evidenceDocument, evidenceFor, registerEvidence } from '../evidence';
import { capRerankPayload, computeConfidence, rerankDocs } from './rerank';
import { RAGResult, type SearchResult, gatherCandidates, rankAndSelect, sb, wantsNumeric } from './retrieve';
import { SYMPTOM_RE, escapeLike, isFaultCode, isFrontAttachmentPinSpec, manualTerms } from './terms';
import type { UnitModel } from '../types';


const TROUBLESHOOTING_KATEGORI_BY_MODEL: Record<string, string> = {
  'ZX200-5G': 'TROUBLESHOOTING',
  'KCM 60ZV': 'WORKSHOP MANUAL',
  'ZW140': 'TROUBLESHOOTING',
};

const DEFAULT_TROUBLESHOOTING_KATEGORI = 'TECHNICAL MANUAL';

export function getTroubleshootingKategori(model: string): string {
  return TROUBLESHOOTING_KATEGORI_BY_MODEL[model] ?? DEFAULT_TROUBLESHOOTING_KATEGORI;
}

export async function findManualTopic(topic: ManualTopic, model: string): Promise<RAGResult | null> {
  if (!topic.heading || !sb()) return null;
  try {
    const headings = topic.relatedHeading ? [topic.heading, topic.relatedHeading] : [topic.heading];
    const groups = await Promise.all(headings.map(async heading => {
      const prefix = `Section: ${heading}`;
      const { data, error } = await sb().from('documents').select('id, content, metadata')
        .contains('metadata', { Model: model, Kategori: topic.kategori })
        .ilike('content', `${prefix}%`).limit(4);
      if (error) return [];
      return (data ?? []).filter((d: SearchResult) => d.metadata?.Model === model && d.metadata?.Kategori === topic.kategori
        && d.content.toLowerCase().startsWith(prefix.toLowerCase())
        && (topic.component !== 'make-up valve' || /make[- ]up valve/i.test(d.content)));
    }));
    const rows: SearchResult[] = groups.flat();
    if (!rows.length) return null;
    registerEvidence(rows);
    return { hasResults: true, content: rows.map((d: SearchResult) => d.content).join('\n\n---\n\n'), confidence: groups.every(g => g.length) ? 'high' : 'medium',
      evidence: rows.map((d: SearchResult) => evidenceDocument(d)) };
  } catch {
    return null;
  }
}

export async function searchTechnicalManualMulti(
  queries: string[],
  model: string,
  topN = 4,
  forceKategori?: string,
): Promise<RAGResult> {
  if (!sb() || queries.length === 0) return { content: '', hasResults: false };
  queries = queries.map(manualTerms);

  const primaryQuery = queries[0].trim();
  const faultCode    = isFaultCode(primaryQuery);
  const strictFilter: Record<string, string> = forceKategori
    ? { Model: model, Kategori: forceKategori }
    : faultCode
      ? { Model: model, Kategori: getTroubleshootingKategori(model) }
      : { Model: model };

  const { rankedDocs, allDocs, usedLooseFallback, embedFailed, embedError, msCari } =
    await gatherCandidates(queries, model, faultCode, strictFilter);

  if (allDocs.length === 0) return { content: '', hasResults: false, ...(embedFailed ? { ragError: embedError } : {}) };

  return rankAndSelect(primaryQuery, allDocs, rankedDocs, wantsNumeric(primaryQuery), usedLooseFallback, topN, msCari);
}

const ENGINE_MANUAL_MODELS: ReadonlySet<string> = new Set<UnitModel>(['ZX48U-5A', 'ZX65USB-5A', 'ZX138MF-5G', 'ZX200-5G']);

export async function searchEngineManual(
  pCodes: string[],
  model: string,
  topN = 2,
): Promise<RAGResult> {
  if (!sb() || !ENGINE_MANUAL_MODELS.has(model) || pCodes.length === 0) {
    return { content: '', hasResults: false };
  }

  const filter = { Model: model, Kategori: 'ENGINE MANUAL' };
  const seen = new Set<string>();
  const allDocs: string[] = [];

  const kwSettled = await Promise.allSettled(
    pCodes.map(pCode =>
      sb().from('documents').select('id, content, metadata')
        .ilike('content', `%${escapeLike(pCode)}%`)
        .contains('metadata', filter)
        .limit(4),
    ),
  );

  for (const r of kwSettled) {
    if (r.status !== 'fulfilled') continue;
    for (const d of r.value.data ?? []) {
      if (!d?.content || seen.has(d.content)) continue;
      seen.add(d.content);
      registerEvidence([d]);
      allDocs.push(d.content);
    }
  }

  if (allDocs.length === 0) return { content: '', hasResults: false };

  const { docs: top, error: rerankErr, source } = await rerankDocs(pCodes[0], capRerankPayload(allDocs), topN);
  const { confidence, topScore } = computeConfidence(top, source);
  const effectiveConfidence = rerankErr && confidence === 'high' ? 'medium' : confidence;
  console.info('[confidence] em tier=%s%s topScore=%s pool=%d',
    effectiveConfidence, rerankErr ? ' (rerank GAGAL — skor semu)' : '', topScore.toFixed(2), top.length);
  return {
    content: top.map(t => t.content).join('\n\n---\n\n'),
    hasResults: top.length > 0,
    confidence: effectiveConfidence,
    topScore,
    evidence: top.map(t => ({ ...evidenceFor(t.content), score: t.score, score_source: source })),
    rerankSource: source,
    ...(rerankErr ? { ragError: rerankErr } : {}),
  };
}

const PERF_TOPICS: Array<{ re: RegExp; term: string }> = [
  { re: /cycle\s*time|waktu\s*siklus/i, term: 'Cycle Time' },
  { re: /\bdrift\b|turun\s+sendiri|melorot/i, term: 'Drift' },
  { re: /travel\s*speed|kecepatan\s*travel|track\s*revolution|putaran\s*track/i, term: 'Travel' },
  { re: /swing\s*speed|kecepatan\s*swing|swing\s*revolution|putaran\s*swing/i, term: 'Swing' },
];

const PERF_SECTION_RE = '^Section: (PERFORMANCE STANDARD|STANDARD - Operational Performance Standard)';
const PIN_SPEC_SECTION_RE = '^Section: MAINTENANCE STANDARD - FRONT ATTACHMENT PIN & BUSHING';

export async function findPerformanceStandard(model: string, topicText: string, have: string): Promise<string | null> {
  const pinSpec = model === 'ZX200-5G' && isFrontAttachmentPinSpec(topicText);
  const topic = pinSpec ? 'Pin and Bushing' : PERF_TOPICS.find(t => t.re.test(topicText))?.term;
  if (!topic || !sb()) return null;
  try {
    const { data } = await sb().from('documents').select('id, content, metadata')
      .contains('metadata', pinSpec ? { Model: model, Kategori: 'WORKSHOP MANUAL' } : { Model: model })
      .filter('content', 'imatch', pinSpec ? PIN_SPEC_SECTION_RE : PERF_SECTION_RE)
      .ilike('content', `%${escapeLike(topic)}%`)
      .limit(2);
    registerEvidence(data ?? []);
    const fresh = (data ?? []).filter((d: { content?: string }) => d?.content && !have.includes(d.content));
    if (!fresh.length) return null;
    console.info('[perf] %d tabel standar (%s) ditambahkan', fresh.length, topic);
    return fresh.map((d: { content: string }) => d.content).join('\n\n---\n\n');
  } catch {
    return null;
  }
}

const WEIGHT_Q_RE = /\b(?:berat\w*|weight|bobot|massa)\b/i;
const WEIGHT_STOP = new Set([
  'dan', 'dn', 'and', 'harga', 'harganya', 'hargany', 'price', 'berapa', 'brp', 'berat', 'beratnya', 'weight', 'bobot', 'massa', 'nya', 'kg', 'ton', 'unit', 'total', 'dari', 'untuk',
  'utk', 'yang', 'yg', 'itu', 'ini', 'ada', 'apa', 'the', 'of', 'saja', 'aja', 'kira', 'sekitar', 'cek', 'tolong', 'di',
  'pada', 'buat', 'assy', 'assembly', 'komponen', 'kah', 'sih', 'dong', 'ya', 'is', 'what', 'how', 'much', 'heavy',
]);
const WEIGHT_ID_EN: Record<string, string> = { pompa: 'pump', silinder: 'cylinder', kabin: 'cab', mesin: 'engine', rangka: 'frame', tangki: 'tank', transmisi: 'transmission' };

export function weightComponent(text: string): string | null {
  const m = WEIGHT_Q_RE.exec(text);
  if (!m) return null;
  const tokens = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(Boolean);
  const pick = (ws: string[]) => {
    const out: string[] = [];
    for (const w of ws) {
      if (WEIGHT_STOP.has(w) || /\d/.test(w)) { if (out.length) break; continue; }
      out.push(WEIGHT_ID_EN[w] ?? w);
      if (out.length === 3) break;
    }
    return out;
  };
  let words = pick(tokens(text.slice(m.index + m[0].length)));
  if (!words.length) words = pick(tokens(text.slice(0, m.index)).reverse()).reverse();
  return words.length ? words.join(' ') : null;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const SPEC_UNIT = '(?:MPa|kPa|bar|psi|kgf/cm|L/min|N·m|Nm|kgf·m|mm|cm3|cm³|mL|L|kg|rpm|min-1|min⁻¹|km/h|V|Ω|ohm|mA|Ah|A|°C|kW)';
const SPEC_ATTRS = [
  { re: /\brelief\b/i, line: 'relief[^\\n]{0,40}?pressure|relief valve set', word: 'relief' },
  { re: /\bcharg(?:e|ing)\b/i, line: 'charg(?:e|ing)[^\\n]{0,30}?pressure|low[- ]pressure relief', word: 'pressure' },
  { re: /\b(?:pressure|tekanan)\b/i, line: 'pressure', word: 'pressure' },
  { re: /\b(?:flow|debit|aliran)\b/i, line: 'flow rate|flow', word: 'flow' },
  { re: /\b(?:ampere|amper|amps?|ah|capacit(?:y|ies)|kapasitas)\b/i, line: 'capacity', word: 'capacit' },
  { re: /\b(?:torque|torsi)\b/i, line: 'torque|tightening', word: 'torque' },
  { re: /\b(?:speed|rpm|putaran|kecepatan)\b/i, line: 'speed|rpm', word: 'speed' },
  { re: /\b(?:voltage|tegangan)\b/i, line: 'voltage', word: 'voltage' },
  { re: /\b(?:resistance|resistansi|hambatan|tahanan)\b/i, line: 'resistance', word: 'resistance' },
  { re: /\b(?:current|arus)\b/i, line: 'current', word: 'current' },
  { re: /\b(?:temperature|suhu|temperatur)\b/i, line: 'temperature', word: 'temperature' },
  { re: /\b(?:clearance|celah)\b/i, line: 'clearance', word: 'clearance' },
  { re: /\bdisplacement\b/i, line: 'displacement', word: 'displacement' },
].map(a => ({ ...a, valueRe: new RegExp(`(?:${a.line})[^\\n]{0,80}?\\d[\\d.,±~\\-–]*\\s*${SPEC_UNIT}(?![a-z])`, 'gi') }));
const SPEC_ID_EN: Record<string, string> = { aki: 'battery', baterai: 'battery', accu: 'battery', pompa: 'pump', silinder: 'cylinder', tangki: 'tank', mesin: 'engine', klep: 'valve', katup: 'valve', selang: 'hose', oli: 'oil', solar: 'fuel' };
const SPEC_NOT_COMPONENT = new Set([
  'pressure', 'relief', 'charge', 'charging', 'flow', 'rate', 'capacity', 'torque', 'speed', 'rpm', 'voltage', 'resistance',
  'current', 'temperature', 'clearance', 'displacement', 'value', 'values', 'standard', 'specification', 'specifications', 'spec', 'set',
  'setting', 'check', 'measure', 'measurement', 'normal', 'maximum', 'minimum', 'max', 'min', 'nominal', 'rated', 'mpa',
  'kpa', 'bar', 'psi', 'what', 'how', 'much', 'the', 'and', 'for', 'of', 'unit', 'machine', 'test', 'delivery', 'valve',
  'ampere', 'amper', 'amp', 'amps', 'rating', 'berapa', 'brp', 'yang', 'cek', 'kalau', 'kalo', 'jika', 'ini', 'itu',
  'pakai', 'pake', 'memakai', 'gunakan', 'using', 'use', 'untuk', 'buat', 'tolong', 'please', 'saja', 'aja', 'jadi',
  'tekanan', 'debit', 'aliran', 'kapasitas', 'torsi', 'putaran', 'kecepatan', 'tegangan', 'resistansi', 'hambatan',
  'tahanan', 'arus', 'suhu', 'temperatur', 'celah', 'nilai', 'standar', 'standart', 'exact', 'berikan', 'satu', 'sumber',
  'manual', 'dari', 'dan', 'pada', 'beserta', 'sesuai', 'data', 'general', 'overall', 'basic', 'dimensions', 'dimension',
  'operating', 'umum', 'lengkap', 'detail', 'spesifikasi', 'spek',
]);

export async function findSpecLines(model: string, query: string, have: string): Promise<string | null> {
  const attr = SPEC_ATTRS.find(a => a.re.test(query));
  if (!attr || !sb() || !wantsNumeric(query)) return null;
  const comp = query.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/)
    .map(w => w.replace(/(?<=..)(?:nya|ny)$/, '')).map(w => SPEC_ID_EN[w] ?? w)
    .filter(w => w.length >= 3 && !/^\d/.test(w) && !/^(?:zx|zw|kcm)\d/.test(w) && !SPEC_NOT_COMPONENT.has(w)).slice(0, 3);
  if (!comp.length) return null;
  try {
    let q = sb().from('documents').select('id, content, metadata').contains('metadata', { Model: model });
    for (const w of comp) q = q.ilike('content', `%${escapeLike(w)}%`);
    const { data } = await q.filter('content', 'imatch', `(${attr.line})[^\\n]{0,80}?\\d[\\d.,±~–-]*\\s*${SPEC_UNIT}`).limit(40);
    const near = (c: string, span = 800) => [...c.matchAll(attr.valueRe)].some(m => {
      const before = c.slice(Math.max(0, (m.index ?? 0) - span), m.index).toLowerCase();
      return comp.some(w => before.includes(w) || m[0].toLowerCase().includes(w));
    });
    const title = (c: string) => c.split('\n')[0];
    const literalBatteryCapacity = (c: string) => {
      if (attr.word !== 'capacit' || !comp.includes('battery')) return false;
      const lines = c.split(/\r?\n/);
      return lines.some((line, i) => /\bbattery\b/i.test(line)
        && /\bcapacity\b[^\n]{0,80}\d[\d.,]*\s*Ah\b/i.test(lines.slice(i, i + 4).join(' ')));
    };
    registerEvidence(data ?? []);
    const cands = (data ?? []).map((d: { content?: string }) => d?.content)
      .filter((c: unknown): c is string => typeof c === 'string' && !have.includes(title(c)) && near(c));
    if (!cands.length) return null;
    const { docs, error, source } = await rerankDocs(query, capRerankPayload(cands), 2);
    const literal = cands.filter(literalBatteryCapacity);
    const ranked = error ? [] : docs.filter((d: { content: string; score: number }) => computeConfidence([d], source).confidence !== 'low');
    const seenKeep = new Set<string>();
    const keep: Array<{ content: string; score: number }> = [
      ...literal.map((content: string) => ({ content, score: docs.find(d => d.content === content)?.score ?? 0 })),
      ...ranked,
    ].filter(d => !seenKeep.has(d.content) && !!seenKeep.add(d.content)).slice(0, 2);
    if (!keep.length) return null;
    console.info('[spec] %d chunk nilai "%s" (%s) ditambahkan: %s', keep.length, comp.join(' '), attr.word,
      keep.map(d => `${d.score.toFixed(2)} ${title(d.content).slice(9, 60)}`).join(' | '));
    return keep.map(d => d.content).join('\n\n---\n\n');
  } catch {
    return null;
  }
}

export async function findComponentWeight(model: string, text: string, have: string): Promise<string | null> {
  const comp = weightComponent(manualTerms(text.replace(/\bpompa\s+utama\b/gi, 'main pump')));
  if (!comp || !sb()) return null;
  const words = comp.split(' ');
  const lineRe = new RegExp(`\\b${words.map(escapeRe).join('\\s+')}\\w*(?:\\s*\\([^)]{1,8}\\))?(?:\\s+assembly)?\\s+weight\\b`, 'i');
  try {
    const { data } = await sb().from('documents').select('id, content, metadata')
      .contains('metadata', { Model: model })
      .ilike('content', `%${words.map(escapeLike).join('%')}%weight%`)
      .limit(20);
    registerEvidence(data ?? []);
    const title = (c: string) => c.split('\n')[0].toLowerCase();
    const hits = (data ?? [])
      .filter((d: { content?: string }) => d?.content && lineRe.test(d.content.replace(/\s+/g, ' ')) && !have.includes(d.content.split('\n')[0]))
      .sort((a: { content: string }, b: { content: string }) => Number(title(b.content).includes(comp)) - Number(title(a.content).includes(comp)))
      .slice(0, 2);
    if (!hits.length) return null;
    console.info('[berat] %d chunk berat "%s" ditambahkan', hits.length, comp);
    return hits.map((d: { content: string }) => d.content).join('\n\n---\n\n');
  } catch {
    return null;
  }
}

const CA_MODELS: ReadonlySet<string> = new Set(['KCM 60ZV']);
const CA_TOPICS: Array<{ re: RegExp; prefix: string; requireSymOrNum?: boolean }> = [
  { re: /(?:maju|mundur|forward|reverse|does\s+not\s+move|tidak\s+(?:bisa|mau)\s+jalan|clutch|transmisi|transmission|t\/c|t\/m|selip|slip)/i, prefix: 'Section: T/C & T/M C&A - Clutch Oil Pressure%' },
  { re: /\bdrift\b|melorot|turun\s+sendiri/i, prefix: 'Section: HYDRAULIC C&A - Cylinder Drift%' },
  { re: /(?:relief|hidrolik|hydraulic|tekanan|pressure|boom|bucket|arm|lift|tilt)/i, prefix: 'Section: HYDRAULIC C&A - Relief Valve Setting Pressures%', requireSymOrNum: true },
  { re: /(?:controller|electrical|kelistrikan|wiring|solenoid|failure\s*code|tidak\s+(?:bisa|mau)\s+(?:maju|mundur|jalan))/i, prefix: 'Section: ELECTRICAL C&A - Flowchart for Troubleshooting%' },
];

export async function findCheckAdjustment(model: string, topicText: string, have: string): Promise<string | null> {
  if (!CA_MODELS.has(model) || !sb()) return null;
  const symOrNum = SYMPTOM_RE.test(topicText) || wantsNumeric(topicText);
  const prefixes = CA_TOPICS
    .filter(t => t.re.test(topicText) && (!t.requireSymOrNum || symOrNum))
    .map(t => t.prefix)
    .slice(0, 2);
  if (!prefixes.length) return null;
  try {
    const { data } = await sb().from('documents').select('id, content, metadata')
      .contains('metadata', { Model: model, Kategori: 'WORKSHOP MANUAL' })
      .or(prefixes.map(p => `content.ilike.${p}`).join(','))
      .limit(4);
    registerEvidence(data ?? []);
    const fresh = (data ?? [])
      .filter((d: { content?: string }) => d?.content && !have.includes(d.content.split('\n')[0]))
      .slice(0, 2);
    if (!fresh.length) return null;
    console.info('[ca] %d chunk C&A ditambahkan', fresh.length);
    return fresh.map((d: { content: string }) => d.content).join('\n\n---\n\n');
  } catch {
    return null;
  }
}
