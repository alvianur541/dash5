import { deps, type RerankSource } from '../deps';
import { stage } from '../telemetry';
import { evidenceFor, registerEvidence, type EvidenceDocument } from '../evidence';
import { travelEvidence, crossTravel } from './travel';
import { motionConflict, sistemLain } from './motionFit';
import { getEmbedding } from './embed';
import { type BarisManual, type Petikan, intiBaris, susunPetikan, tambahanPetikan } from './petikan';
import { RERANK_RETURN_N, capRerankPayload, computeConfidence, mmrSelect, rerankDocs } from './rerank';
import { NUMERIC_INTENT_RE, SHARED_SUBCOMPONENT_RE, SPEC_TERMS, STOP_WORDS, SYMPTOM_RE, batangKata, escapeLike, manualAssemblies, manualTestPoints, singleManualAssembly, stripModelFromQuery } from './terms';

export const sb = () => deps().supabase as any;

export interface SearchResult {
  id?: number | string;
  content: string;
  metadata: any;
  similarity: number;
}

const VECTOR_SIMILARITY_THRESHOLD = 0.30;

const VECTOR_MATCH_COUNT = 20;

export interface RAGResult {
  content: string;
  hasResults: boolean;
  ragError?: string;
  confidence?: 'high' | 'medium' | 'low';
  topScore?: number;
  evidence?: EvidenceDocument[];
  rerankSource?: RerankSource;
}

interface Candidates {
  rankedDocs: string[];
  allDocs: string[];
  petikan: Petikan[];
  usedLooseFallback: boolean;
  embedFailed: boolean;
  embedError?: string;
  msCari: number;
}

export function wantsNumeric(primaryQuery: string): boolean {
  if (NUMERIC_INTENT_RE.test(primaryQuery)) return true;
  if (SYMPTOM_RE.test(primaryQuery)) return false;
  return primaryQuery.toLowerCase().split(/\s+/)
      .map(w => w.replace(/[^\w°·/-]/g, ''))
      .some(w => SPEC_TERMS.has(w));
}

export async function gatherCandidates(
  queries: string[],
  model: string,
  faultCode: boolean,
  strictFilter: Record<string, string>,
  allowLooseFault: boolean,
): Promise<Candidates> {
  const tMulai = Date.now();
  const primaryQuery = queries[0].trim();
  const looseFilter: Record<string, string> = { Model: model };

  const normalizedQueries = [...new Set(queries.map(q => q.trim()).filter(Boolean))];

  type KwRows = { data: Array<{ content?: string; metadata?: { Kategori?: string } }> | null; error?: { message?: string } | null };
  const ilikeOnce = (filter: Record<string, string>, limit: number): Promise<KwRows> =>
    Promise.resolve(sb().from('documents').select('id, content, metadata')
      .or(normalizedQueries.map(sq => `content.ilike.%${escapeLike(sq)}%`).join(','))
      .contains('metadata', filter)
      .limit(limit) as PromiseLike<KwRows>)
      .catch((err: unknown) => ({ data: null, error: { message: (err as Error)?.message ?? String(err) } }));
  let kwError: string | undefined;
  const ilikeAny = async (filter: Record<string, string>, limit: number): Promise<KwRows> => {
    let res = await ilikeOnce(filter, limit);
    if (res.error) {
      console.warn('[fault] pencarian kode gagal, ulang 1x:', res.error.message);
      res = await ilikeOnce(filter, limit);
    }
    if (res.error) kwError = res.error.message || 'fault code search error';
    return res;
  };

  const kwPromise = faultCode
    ? ilikeAny(strictFilter, 5 * normalizedQueries.length)
    : Promise.resolve({ data: [] as Array<{ content?: string }> });

  const wantsNumericAnswer = wantsNumeric(primaryQuery);

  const rankedPromise: Promise<string[]> = (async () => {
    if (faultCode) return [];
    const SHORT_TECH = new Set(['ac', 'ec', 'pq', 'oh', 'sn']);
    const words = primaryQuery.toLowerCase().split(/\s+/)
      .map(w => w.replace(/[^\w°·/-]/g, ''))
      .filter(w => (w.length >= 3 || SHORT_TECH.has(w)) && !STOP_WORDS.has(w));
    if (words.length === 0) return [];
    const stems = words.map(batangKata);
    const bigrams = stems.slice(0, -1).map((w, i) => `${w} ${stems[i + 1]}`);
    const frasaPenuh = primaryQuery.toLowerCase().trim().split(/\s+/).map(batangKata).join(' ');
    const phraseVariants = [...primaryQuery.toLowerCase().matchAll(/\b(make[- ]up|anti[- ]drift|shut[- ]off)(\s+valves?\b)?/g)]
      .flatMap(([, phrase, suffix = '']) => [phrase.replace('-', ' ') + suffix, phrase.replace(' ', '-') + suffix]);
    const terms = [...new Set([frasaPenuh, ...manualTestPoints(primaryQuery), ...phraseVariants, ...bigrams, ...stems])].slice(0, 7);

    const { data, error } = await stage('db_search', async () => sb().rpc('match_documents_keyword_ranked', {
      p_terms: terms, p_filter: strictFilter, p_numeric: wantsNumericAnswer, p_match_count: 10,
    }), { op: 'keyword' });
    if (error) throw new Error(error.message);
    return (Array.isArray(data) ? data : [])
      .map((d: { content?: string }) => { registerEvidence([d]); return d?.content; })
      .filter((c): c is string => typeof c === 'string');
  })().catch(async err => {
    console.warn('[rank] RPC gagal, fallback keyword lama:', (err as Error)?.message);
    const words = primaryQuery.toLowerCase().split(/\s+/).filter(w => w.length >= 3);
    const specWord = words.find(w => SPEC_TERMS.has(w));
    if (!specWord) return [];
    const comps = words.filter(w => w !== specWord && !STOP_WORDS.has(w)).slice(0, 3);
    const res = await Promise.allSettled(comps.map(comp =>
      sb().from('documents').select('id, content, metadata')
        .ilike('content', `%${escapeLike(comp)}%`)
        .ilike('content', `%${escapeLike(specWord)}%`)
        .contains('metadata', strictFilter)
        .limit(5)));
    return res.flatMap(r => r.status === 'fulfilled'
      ? (r.value.data ?? []).map((d: { content?: string }) => d?.content).filter((c: unknown): c is string => !!c)
      : []);
  });

  const stripped = stripModelFromQuery(primaryQuery);
  const embeddingQuery = stripped.split(/\s+/).filter(Boolean).length >= 2
    ? stripped
    : primaryQuery;

  const vectorPromise: Promise<SearchResult[]> = faultCode
    ? Promise.resolve([])
    : getEmbedding(embeddingQuery).then(async emb => {
    const { data: vecData, error: vecError } = await stage('db_search', async () => sb().rpc('match_documents', {
      query_embedding: emb, match_count: VECTOR_MATCH_COUNT, filter: strictFilter,
    }), { op: 'vector' });
    if (vecError) throw new Error(vecError.message);
    const hasil = (Array.isArray(vecData) ? (vecData as SearchResult[]) : [])
      .filter(d => typeof d?.similarity === 'number' && d.similarity >= VECTOR_SIMILARITY_THRESHOLD);
    console.info('[vektor] %d hasil, sim %s..%s | atas: %s',
      hasil.length,
      hasil[0]?.similarity?.toFixed(3) ?? '-',
      hasil[hasil.length - 1]?.similarity?.toFixed(3) ?? '-',
      hasil.slice(0, 3).map(d => d.content.split('\n').filter(Boolean)[0]?.slice(0, 42)).join(' | '));
    return hasil;
  });

  const [kwSettled, rankedSettled, vectorSettled] = await Promise.allSettled([
    kwPromise,
    rankedPromise,
    vectorPromise,
  ]);
  const msCari = Date.now() - tMulai;

  const kwDocs:  string[] = [];
  const vecDocs: string[] = [];
  const rankedDocs: string[] = rankedSettled.status === 'fulfilled' ? rankedSettled.value : [];

  if (rankedSettled.status === 'fulfilled') {
    for (const c of rankedSettled.value) if (c) kwDocs.push(c);
  }

  if (kwSettled.status === 'fulfilled') {
    for (const d of kwSettled.value.data ?? []) {
      if (!d?.content || (faultCode && !matchesFaultCode(d.content, primaryQuery))) continue;
      registerEvidence([d]);
      kwDocs.push(d.content);
    }
  }

  if (vectorSettled.status === 'fulfilled') {
    for (const d of vectorSettled.value) if (d.content) { registerEvidence([d]); vecDocs.push(d.content); }
  }

  const votes = new Map<string, number>();
  for (const channel of [kwDocs, vecDocs]) {
    let rank = 0;
    for (const doc of new Set(channel)) {
      if (doc) votes.set(doc, (votes.get(doc) ?? 0) + 1 / (60 + ++rank));
    }
  }
  const allDocs = [...votes.keys()].sort((a, b) => votes.get(b)! - votes.get(a)!);

  let usedLooseFallback = false;
  if (faultCode && allowLooseFault && strictFilter.Kategori && allDocs.length === 0 && !kwError) {
    const fb = await ilikeAny(looseFilter, 5 * normalizedQueries.length).then(r => r.data ?? []);
    for (const d of fb) {
      const source = d.metadata?.Kategori ?? '';
      if (DAFTAR_PART_RE.test(source) || DATA_JUAL_RE.test(source)) continue;
      if (!d?.content || !matchesFaultCode(d.content, primaryQuery)) continue;
      registerEvidence([d]);
      if (!allDocs.includes(d.content)) allDocs.push(d.content);
      usedLooseFallback = true;
    }
  }

  const searchFailed = faultCode && allDocs.length === 0 && !!kwError;
  const embedFailed = vectorSettled.status === 'rejected' || searchFailed;
  const embedError = vectorSettled.status === 'rejected'
    ? ((vectorSettled.reason as Error)?.message ?? 'Embedding service error')
    : searchFailed ? kwError : undefined;
  const baris = faultCode ? null : deps().manual?.(model);
  const petikan = baris ? tambahanPetikan(baris, primaryQuery, deps().resolvedQuestion?.text ?? '', vecDocs,
    b => Object.entries(strictFilter).every(([k, v]) => b.metadata?.[k] === v) && !(deps().niat && deps().niat?.need !== 'fact' && DATA_JUAL_RE.test(b.metadata?.Kategori ?? ''))) : [];
  return { rankedDocs, allDocs, petikan, usedLooseFallback, embedFailed, embedError, msCari };
}

function barisDari(content: string): BarisManual | undefined {
  const { model, document_id } = evidenceFor(content);
  return model && document_id !== null ? deps().manual?.(model)?.find((b: BarisManual) => String(b.id) === String(document_id) && b.content === content && !DAFTAR_PART_RE.test(b.metadata?.Kategori ?? '')) : undefined;
}

const INTI_CHUNK = 2700;
const DAFTAR_PART_RE = /PARTS CATALOG|OH PACKAGE|PROMO|CPM/i;
const DATA_JUAL_RE = /^(?:OH PACKAGE|PROMO|CPM|FUEL CONSUMPTION|SALES|BROSUR)/i;

function matchesFaultCode(text: string, query: string): boolean {
  const code = /^([A-Z]{1,3})?\s*:?\s*([0-9A-F]+)(?:-([0-9A-F]+))?$/i.exec(query);
  if (!code) return false;
  const [, prefix, number, suffix] = code;
  const explicitPrefix = prefix ? `${prefix}\\s*:?\\s*` : '';
  const prefixPattern = prefix && number.length + (suffix ? suffix.length + 1 : 0) >= 4 ? `(?:${explicitPrefix})?` : explicitPrefix;
  const suffixPattern = suffix ? `-0*${suffix.replace(/^0+(?=.)/, '')}` : '(?:-[0-9A-F]{1,4})?';
  return new RegExp(`(?:^|[^A-Z0-9_-])${prefixPattern}${number}${suffixPattern}(?![A-Z0-9_]|-[A-Z0-9])`, 'i').test(text);
}

function exactTestTitle(query: string, content: string): boolean {
  const title = /^Section:\s*(?:MACHINE|COMPONENT) TEST\s*-\s*([^\n\r]+)/i.exec(content)?.[1];
  if (!title) return false;
  const normalize = (s: string) => s.toLowerCase()
    .replace(/\bbearing clearance\b/g, 'bearing play')
    .replace(/\b(?:procedure|test|measurement|checking|check)\b/g, ' ')
    .replace(/\s+/g, ' ').trim();
  const name = normalize(query);
  return name.includes(' ') && name === normalize(title);
}

export async function rankAndSelect(
  primaryQuery: string,
  filteredDocs: string[],
  rankedDocs: string[],
  wantsNumericAnswer: boolean,
  usedLooseFallback: boolean,
  topN: number,
  msCari: number,
  petikan: Petikan[] = [],
): Promise<RAGResult> {
  const complaint = deps().resolvedQuestion?.text ?? primaryQuery;
  if (crossTravel(complaint)) {
    const exact = filteredDocs.filter(c => travelEvidence(c) === 'match');
    filteredDocs = exact.length ? exact : filteredDocs.filter(c => travelEvidence(c) === 'context');
    rankedDocs = rankedDocs.filter(c => filteredDocs.includes(c));
    petikan = [];
  } else if (deps().niat?.need === 'complaint' || deps().niat?.need === 'result') {
    filteredDocs = filteredDocs.filter(c => !motionConflict(complaint, c));
    rankedDocs = rankedDocs.filter(c => !motionConflict(complaint, c));
    petikan = petikan.filter(p => !motionConflict(complaint, p.baris.content));
  }
  const rerankInput = capRerankPayload(filteredDocs);
  const rerankPool = Math.min(rerankInput.length, RERANK_RETURN_N);
  const tRerank = Date.now();
  const { docs: reranked, error: rerankErr, source: rerankSource } = await rerankDocs(primaryQuery, rerankInput, rerankPool);
  const msRerank = Date.now() - tRerank;
  const assembly = SHARED_SUBCOMPONENT_RE.test(primaryQuery) ? singleManualAssembly(primaryQuery) : undefined;
  const sectionAssemblies = (content: string) => manualAssemblies(evidenceFor(content).section ?? '');
  const scopeConfirmed = assembly && !rerankErr && reranked.some(r =>
    sectionAssemblies(r.content).includes(assembly) && r.score >= (reranked[0]?.score ?? 0) * 0.6
    && computeConfidence([r], rerankSource).confidence !== 'low');
  const inScope = (content: string) => {
    if (!scopeConfirmed) return true;
    const assemblies = sectionAssemblies(content);
    return !assemblies.length || assemblies.includes(assembly);
  };
  const pool = reranked.filter(r => inScope(r.content));
  const first = pool[0];
  const testRequest = /\b(?:test|procedure|check|checking|measurement)\b/i.test(primaryQuery);
  const preferred = first && (!wantsNumericAnswer || testRequest) && !usedLooseFallback
    && !['complaint', 'result'].includes(deps().niat?.need ?? '')
    ? pool.find(r => first.score - r.score <= 0.02 && exactTestTitle(primaryQuery, r.content)
      && (rerankErr || computeConfidence([r], rerankSource).confidence !== 'low'))
    : undefined;
  let top = await stage('selection', async () => mmrSelect(pool, topN, 0.7, preferred), { document_count: pool.length });

  const KW_DIJAMIN = 2;
  let hasUnscoredNumericPin = false;
  if (wantsNumericAnswer && top.length > 0) {
    const HAS_UNIT_RE = /\d+(?:\.\d+)?\s*(?:MPa|kPa|kgf|bar|psi|N·m|Nm|L\/min|min-1|rpm|mm|cm3|cm³|kg|°C|Ah|V|Ω|kW|m3|m³|km\/h|L\b)/i;
    const kandidat = rankedDocs
      .slice(0, KW_DIJAMIN)
      .filter(c => c && inScope(c) && HAS_UNIT_RE.test(c) && !top.some(t => t.content === c));
    if (kandidat.length > 0) {
      hasUnscoredNumericPin = kandidat.some(c => !reranked.some(r => r.content === c));
      top = [top[0], ...kandidat.map(c => ({ content: c, score: reranked.find(r => r.content === c)?.score ?? 0 })), ...top.slice(1)];
      console.info('[jaminan-keyword] %d chunk disisipkan', kandidat.length);
    }
  }

  const { confidence, topScore } = computeConfidence(top, rerankSource);

  const onlyOtherAssemblies = !!assembly && top.length > 0 && top.every(({ content }) => {
    const assemblies = sectionAssemblies(content);
    return assemblies.length > 0 && !assemblies.includes(assembly);
  });
  const effectiveConfidence = onlyOtherAssemblies ? 'low'
    : (usedLooseFallback || rerankErr || hasUnscoredNumericPin) && confidence === 'high'
    ? 'medium'
    : confidence;

  const alasanTurun = onlyOtherAssemblies ? ' (bagian manual berasal dari rakitan lain)'
    : rerankErr ? ' (rerank GAGAL — skor semu)'
    : usedLooseFallback ? ' (loose filter)'
      : hasUnscoredNumericPin ? ' (keyword pin tanpa skor)'
        : '';
  console.info('[confidence] tm tier=%s%s topScore=%s pool=%d→%d (MMR) | cari=%dms rerank=%dms (%s)',
    effectiveConfidence, alasanTurun, topScore.toFixed(2), reranked.length, top.length, msCari, msRerank, rerankSource ?? '-');
  try {
    const m = deps().meta;
    m.msRag = (m.msRag || 0) + msCari;
    m.msRerank = (m.msRerank || 0) + msRerank;
  } catch {}

  console.info('[chunks] %s', top.map((t, i) =>
    `#${i + 1}(${t.score.toFixed(2)}) ${t.content.split('\n').filter(Boolean).slice(0, 3).join(' / ').slice(0, 90)}`
  ).join('  ||  '));
  const missingIds = top.map(t => evidenceFor(t.content)).filter(d => d.document_id === null);
  if (missingIds.length && sb()) {
    try {
      const model = missingIds[0].model;
      let lookup = sb().from('documents').select('id, content, metadata').in('content', missingIds.map(d => d.content));
      if (model) lookup = lookup.contains('metadata', { Model: model });
      const { data } = await stage('db_search', () => lookup, { op: 'evidence' }) as { data: Array<{ id?: number; content?: string; metadata?: any }> | null };
      registerEvidence((data ?? []).filter(d => missingIds.some(m => m.content === d.content)));
    } catch {}
  }
  const dipakai = new Set(top.map(t => t.content));
  const kutipan = susunPetikan(petikan.filter(p => !dipakai.has(p.baris.content) && inScope(p.baris.content) && !sistemLain(primaryQuery, `${p.judul}\n${p.teks}`)).slice(0, topN >= 4 ? 4 : 3));
  registerEvidence(kutipan);
  if (kutipan.length) console.info('[petikan] %s', kutipan.map(k => k.id).join(','));
  const need = deps().niat?.need;
  const utuh = need === 'procedure' || need === 'damage' ? top.length : 1;
  const isi = top.map((t, i) => {
    const baris = i >= utuh && t.content.length > INTI_CHUNK + 700 ? barisDari(t.content) : undefined;
    if (!baris) return t.content;
    const inti = susunPetikan(intiBaris(deps().manual?.(baris.metadata?.Model) ?? [], baris, [primaryQuery, complaint], INTI_CHUNK));
    registerEvidence(inti);
    return inti[0].content;
  });
  const content = [...isi, ...kutipan.map(k => k.content)].join('\n\n---\n\n');
  return { content, hasResults: top.length > 0, evidence: [...top.map((t, i) => ({ ...evidenceFor(isi[i], wantsNumericAnswer && rankedDocs.slice(0, 2).includes(t.content) ? 'numeric' : 'retrieved'), score: t.score, score_source: reranked.some(r => r.content === t.content) ? rerankSource : undefined })), ...kutipan.map(k => evidenceFor(k.content))], rerankSource, confidence: effectiveConfidence, topScore, ...(rerankErr ? { ragError: rerankErr } : {}) };
}

export type HybridResult = { content: string; similarity?: number; match_type?: string; metadata?: any };

const warmAfter = new Map<string, number>();
const WARM_INTERVAL_MS = 180_000;

export async function hangatkanIsi(model: string): Promise<void> {
  if (!sb()) return;
  const now = Date.now();
  if (now < (warmAfter.get(model) ?? 0)) return;
  warmAfter.set(model, now + WARM_INTERVAL_MS);
  await stage('db_search', async () => {
    await sb().from('documents').select('id').contains('metadata', { Model: model }).like('content', '%zzhangatzz%').limit(1);
  }, { op: 'warm' }).catch(() => {});
}

export function hangatkanDb(model: string): void {
  void hangatkanIsi(model);
}

export function hybrid(
  queryText: string, embedding: number[], matchCount: number,
  filter: Record<string, string>, threshold: number,
): Promise<{ data: HybridResult[] | null }> {
  return stage('db_search', () => sb().rpc('match_documents_hybrid', {
    query_text: queryText, query_embedding: embedding, match_count: matchCount,
    filter, similarity_threshold: threshold,
  }).then((r: { data: HybridResult[] | null }) => { registerEvidence(r.data ?? []); return r; }), { op: 'hybrid' }) as unknown as Promise<{ data: HybridResult[] | null }>;
}
