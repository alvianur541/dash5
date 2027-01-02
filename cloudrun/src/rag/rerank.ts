import { deps, RerankSource } from '../deps';


const RERANK_INPUT_CAP = 30;

export const RERANK_RETURN_N = 10;

const RERANK_PAYLOAD_BUDGET_CHARS = 500_000;

export function capRerankPayload(docs: string[]): string[] {
  const out: string[] = [];
  let total = 0;
  for (const d of docs) {
    if (out.length >= RERANK_INPUT_CAP) break;
    if (out.length > 0 && total + d.length > RERANK_PAYLOAD_BUDGET_CHARS) continue;
    out.push(d);
    total += d.length;
  }
  if (out.length < docs.length) {
    console.info('[rerank] payload dipangkas: %d→%d dokumen (%d KB)',
      docs.length, out.length, Math.round(total / 1024));
  }
  return out;
}

interface RerankedDoc { content: string; score: number }

interface RerankResult { docs: RerankedDoc[]; error?: string; source?: RerankSource }

const RERANK_DOC_CAP = 8000;
const TERM_RE = /[a-z0-9]+(?:[.-][a-z0-9]+)*/g;
const GAP = '\n…\n';
const WINDOW = 1800;
const TAIL = 1000;

function scoringText(doc: string, terms: Set<string>): string {
  if (doc.length <= RERANK_DOC_CAP) return doc;
  const tail = doc.length - TAIL;
  const hits = (text: string) => new Set((text.toLowerCase().match(TERM_RE) ?? []).filter(w => terms.has(w)));
  const windows = [];
  const frequency = new Map<string, number>();
  for (let start = 1200; start < tail; start += WINDOW - 300) {
    const words = hits(doc.slice(start, start + WINDOW));
    if (!words.size) continue;
    windows.push({ start, words });
    for (const w of words) frequency.set(w, (frequency.get(w) ?? 0) + 1);
  }
  const seen = new Set<string>();
  const selected: number[] = [];
  while (selected.length < 3) {
    let best, score = 0;
    for (const win of windows) {
      let value = 0;
      for (const w of win.words) if (!seen.has(w)) value += 1 / frequency.get(w)!;
      if (value > 0 && value >= score) { best = win; score = value; }
    }
    if (!best) break;
    selected.push(best.start);
    for (const w of best.words) seen.add(w);
  }
  let head = RERANK_DOC_CAP - TAIL - GAP.length;
  const pieces = [doc.slice(tail)];
  let next = tail;
  for (const start of selected.sort((a, b) => b - a)) {
    if (start + WINDOW <= head) continue;
    if (start + WINDOW + GAP.length >= next) {
      pieces[0] = doc.slice(start, next) + pieces[0];
      head -= next - start;
    } else {
      pieces.unshift(doc.slice(start, start + WINDOW));
      head -= WINDOW + GAP.length;
    }
    next = start;
  }
  return [doc.slice(0, head), ...pieces].join(GAP);
}

export async function rerankDocs(query: string, docs: string[], topN: number): Promise<RerankResult> {
  if (docs.length === 0) return { docs: [] };
  const input = docs.slice(0, RERANK_INPUT_CAP);

  try {
    const request = deps().resolvedQuestion;
    const scoringQuery = request ? `${query}\n\nKonteks teknisi: ${request.text}` : query;
    const terms = new Set(scoringQuery.toLowerCase().match(TERM_RE) ?? []);
    const scoringDocs = input.map(d => scoringText(d, terms));
    const out = await deps().rerank(scoringQuery, scoringDocs, topN);
    if (out.error) throw new Error(out.error);
    const ranked = out.results
      .map(r => ({ content: input[r.index], score: r.score }))
      .filter((d): d is RerankedDoc => typeof d.content === 'string');
    if (!ranked.length && topN > 0) throw new Error('Empty ranking');
    return { docs: ranked, source: out.source ?? 'google' };
  } catch (err) {
    const msg = (err as Error)?.message ?? 'Unknown error';
    const errMsg = msg.includes('abort') ? 'Rerank timeout (8s)' : `Rerank error: ${msg}`;
    console.warn('Rerank failed:', errMsg);
    return { docs: input.slice(0, topN).map(content => ({ content, score: 0.5 })), error: errMsg };
  }
}

const THRESHOLDS: Record<RerankSource, { high: number; medium: number }> = {
  google: { high: Number(process.env.GOOGLE_RANK_HIGH) || 0.30, medium: Number(process.env.GOOGLE_RANK_MEDIUM) || 0.10 },
};

export function computeConfidence(scored: RerankedDoc[], source: RerankSource = 'google'): { confidence: 'high' | 'medium' | 'low'; topScore: number } {
  const topScore = scored[0]?.score ?? 0;
  const t = THRESHOLDS[source];
  if (topScore >= t.high) return { confidence: 'high', topScore };
  if (topScore >= t.medium) return { confidence: 'medium', topScore };
  return { confidence: 'low', topScore };
}

function mmrTokens(s: string): Set<string> {
  return new Set(s.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);
}

function mmrJaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

export function mmrSelect(docs: RerankedDoc[], finalN: number, lambda = 0.7, preferred?: RerankedDoc): RerankedDoc[] {
  if (docs.length <= finalN) return preferred ? [preferred, ...docs.filter(d => d !== preferred)] : docs;
  const positive = docs.filter(d => d.score > 0);
  const candidates = positive.length >= finalN ? positive : docs;
  const pool = candidates.map(d => ({ d, tok: mmrTokens(d.content) }));
  pool.sort((a, b) => b.d.score - a.d.score);
  const puncak = pool[0].d.score > 0 ? pool[0].d.score : 1;
  const seed = preferred ? pool.findIndex(p => p.d === preferred) : 0;
  const selected = [pool.splice(Math.max(0, seed), 1)[0]];
  while (selected.length < finalN && pool.length > 0) {
    let bestIdx = 0, best = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      let maxSim = 0;
      for (const s of selected) maxSim = Math.max(maxSim, mmrJaccard(pool[i].tok, s.tok));
      const mmr = lambda * (pool[i].d.score / puncak) - (1 - lambda) * maxSim;
      if (mmr > best) { best = mmr; bestIdx = i; }
    }
    selected.push(pool.splice(bestIdx, 1)[0]);
  }
  return selected.map(s => s.d);
}
