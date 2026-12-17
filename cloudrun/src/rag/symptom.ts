import { deps } from '../deps';
import { callProxy, getText, INTENT_MODEL } from '../vertex';
import { computeConfidence } from './rerank';
import { sb } from './retrieve';
import { SYMPTOM_RE } from './terms';
import { registerEvidence } from '../evidence';

const SYMPTOM_SECTION_RE = '^Section: (TROUBLESHOOT|ENGINE TROUBLESHOOT|TURBOCHARGER - TROUBLESHOOT|AIR CONDITIONER - (TROUBLESHOOT|OTHER SYMPTOM|FAULTY (COOLING|HEATING)|NOT OPERATED|COMPRESSOR CLUTCH NOT|BLOWER MOTOR (DOES )?NOT|AIR FLOW VOLUME NOT|AIR VENT (CANNOT|TEMPERATURE CONTROL IMPOSSIBLE))|SECTION 5 TROUBLESHOOT|MAINTENANCE - TROUBLESHOOT)';
const SKIP_TITLE_RE = /CORRELATION TABLE|RELATIONSHIP TABLE|FAULT CODE|INTRODUCTION|CONTENTS|SYMPTOM INDEX|Daftar Gejala|PROCEDURE \(Yes/i;
const INDEX_TTL_MS = 30 * 60_000;
const MAX_RECORDS = 200;
const SNIPPET_CHARS = 1100;
const PER_QUERY = 8;
const MAX_PICK = 2;

interface Entry { content: string; snippet: string }

let caches = new WeakMap<object, Map<string, { at: number; entries: Promise<string[]> }>>();
export const resetSymptomIndex = (): void => { caches = new WeakMap(); };

const titleOf = (c: string) => (c.match(/^Section:[^\n]*/)?.[0] ?? '').replace(/\r/g, '');

function bodyOf(c: string): string {
  return c.split('\n').slice(1).filter(l => !/^(?:Model|Kategori|Document):/.test(l)).join('\n')
    .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

async function loadIndex(model: string): Promise<string[]> {
  const { data, error } = await sb().from('documents').select('id, content, metadata')
    .contains('metadata', { Model: model })
    .filter('content', 'imatch', SYMPTOM_SECTION_RE)
    .limit(400);
  if (error) throw new Error(error.message);
  registerEvidence(data ?? []);
  const entries = (data ?? [])
    .map((d: { content?: string }) => d?.content)
    .filter((c: unknown): c is string => typeof c === 'string' && !SKIP_TITLE_RE.test(titleOf(c)));
  console.info('[simtom] indeks %s: %d section', model, entries.length);
  return entries.slice(0, MAX_RECORDS);
}

function indexFor(model: string): Promise<string[]> {
  const client = sb();
  let cache = caches.get(client);
  if (!cache) { cache = new Map(); caches.set(client, cache); }
  const hit = cache.get(model);
  if (hit && Date.now() - hit.at < INDEX_TTL_MS) return hit.entries;
  const entries = loadIndex(model);
  cache.set(model, { at: Date.now(), entries });
  entries.then(e => { if (!e.length) cache.delete(model); }, () => cache.delete(model));
  return entries;
}

export const isSymptomQuery = (text: string): boolean => SYMPTOM_RE.test(text);

export function symptomSnippet(content: string, queries: string[]): string {
  const body = bodyOf(content);
  const words = [...new Set(queries.join(' ').toLowerCase().match(/[a-z]{4,}/g) ?? [])].filter(w => !/^(?:manual|technical|section|model|troubleshooting)$/.test(w));
  let best = 0, at = 0;
  for (let i = 0; i < body.length; i += 400) {
    const window = body.slice(i, i + SNIPPET_CHARS).toLowerCase();
    const score = words.filter(w => window.includes(w)).length;
    if (score > best) { best = score; at = i; }
  }
  return `${titleOf(content).slice(0, 200)}\n${body.slice(at, at + SNIPPET_CHARS)}`;
}

const VERIFY_SYS = `Match a technician's complaint to troubleshooting sections of one manual. Output ONLY a JSON array of candidate numbers, best first, max ${MAX_PICK} (or []). Pick only same symptom or broader symptom clearly covering it (e.g. "some cylinders are not operated or speeds are slow" covers one boom/arm/bucket not moving; "swing is slow or unmoving" covers swing not turning; "all actuator speeds are slow and power is weak" covers engine rpm dropping under hydraulic load, because its first check is engine speed); prefer a section about the same actuator not moving over sections about drift, combined-operation timing, or jack-up; an engine that runs but whose rpm drops is never a starting problem (starter does not rotate / engine does not start / hard to start); reject different systems, fault lists, layouts, or unrelated tests. Judge meaning across Indonesian/English.`;

const RPM_DROP_RE = /\b(?:rpm|putaran|engine|mesin|speed)\b[^.?!]{0,40}\b(?:n?gedrop|drop(?:s|ped|ping)?|anjlok|turun|ngempos|lugs?|lugging)\b|\b(?:n?gedrop|drop(?:s|ped)?|anjlok|turun)\b[^.?!]{0,20}\b(?:rpm|putaran)\b/i;
const START_COMPLAINT_RE = /\b(?:start\w*|stater|distarter|starter|hidup(?:in)?|nyala\w*|mogok|cranking|susah\s+hidup)\b/i;
const START_SECTION_RE = /starter does not rotate|engine does not start|difficult to start|hard to start|does not start/i;

export function isRpmDropComplaint(text: string): boolean {
  return RPM_DROP_RE.test(text) && !START_COMPLAINT_RE.test(text);
}

async function verify(complaint: string, cands: Entry[]): Promise<Entry[]> {
  const list = cands.map((c, i) => `[${i + 1}] ${c.snippet.replace(/^Section:\s*/, '')}`).join('\n');
  const res = await callProxy({
    contents: [{ role: 'user', parts: [{ text: `Complaint: "${complaint}"\n\nCandidates:\n${list}` }] }],
    systemInstruction: { parts: [{ text: VERIFY_SYS }] },
    generationConfig: { maxOutputTokens: 40, temperature: 0, responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: 'minimal' } },
  }, false, INTENT_MODEL);
  const raw = getText(res.candidates?.[0]?.content?.parts ?? []);
  const arr = raw.match(/\[[\d,\s]*\]/)?.[0];
  if (!arr) throw new Error(`jawaban verifikasi bukan daftar angka: ${raw.slice(0, 60)}`);
  return [...new Set(JSON.parse(arr) as number[])].map(n => cands[n - 1]).filter(Boolean).slice(0, MAX_PICK);
}

function directSymptom(index: string[], complaint: string): string | undefined {
  const text = complaint.toLowerCase().replace(/^(?:unit|mesin)\s+/, '').replace(/[?.!]+$/, '').trim();
  const simple = /^(swing|boom)(?:nya|ny)? (?:lambat|lemot|slow|mati|(?:tidak|tdk|ga|gak|nggak|ngga) (?:bisa|mau)(?: (?:gerak|bergerak|berputar|putar))?)$/.exec(text)
    ?? /^(?:tidak|tdk|ga|gak|nggak|ngga) (?:bisa|mau) (swing|boom)$/.exec(text);
  if (!simple) return;
  const heading = simple[1] === 'swing' ? /^Section: TROUBLESHOOTING [\w-]+ - Swing is slow or unmoving\.?$/i
    : /^Section: TROUBLESHOOTING [\w-]+ - Some cylinders are not operated or speeds(?: are slow\.?)?$/i;
  const matches = index.filter(c => heading.test(titleOf(c)) && /Procedure\s+Inspection/i.test(c));
  return matches.length === 1 ? matches[0] : undefined;
}

export async function findSymptomSections(model: string, rankQueries: string[], complaint: string, triggerText: string): Promise<string[]> {
  if (!sb() || !isSymptomQuery(triggerText)) return [];
  try {
    const rpmDrop = isRpmDropComplaint(`${complaint} ${triggerText}`);
    const indexed = (await indexFor(model)).filter(c => !rpmDrop || !START_SECTION_RE.test(titleOf(c)));
    if (!indexed.length) return [];
    const direct = directSymptom(indexed, complaint);
    if (direct) return [direct];
    const seenQ = new Set<string>();
    const queries = rankQueries.map(q => q.trim()).filter(q => {
      if (!q) return false;
      const k = q.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      return !!k && !seenQ.has(k) && !!seenQ.add(k);
    });
    const entries = indexed.map(content => ({ content, snippet: symptomSnippet(content, queries) }));
    const snippets = entries.map(e => e.snippet);
    const settled = await Promise.allSettled(queries.map(q => deps().rerank(q, snippets, PER_QUERY)));
    const runs = settled.flatMap(r => r.status === 'fulfilled' && !r.value.error ? [r.value] : []);
    if (runs.length < queries.length) console.warn('[simtom] rerank berhasil %d/%d', runs.length, queries.length);
    if (!runs.length) return [];
    const best = new Map<number, { rank: number; high: boolean; score: number }>();
    for (const r of runs) r.results.forEach(({ index, score }, rank) => {
      if (!Number.isInteger(index) || !entries[index] || !Number.isFinite(score)) return;
      const high = !!r.source && computeConfidence([{ content: '', score }], r.source).confidence === 'high';
      const old = best.get(index);
      best.set(index, { rank: (old?.rank ?? 0) + 1 / (60 + rank + 1), high: high || old?.high === true,
        score: old?.score ?? score });
    });
    const ranked = [...best].sort((a, b) => b[1].rank - a[1].rank).map(([i, score]) => ({ entry: entries[i], ...score }));
    if (!ranked.length) return [];
    const label = (e: Entry) => titleOf(e.content).slice(9, 70);

    let picked: Entry[];
    try {
      picked = await verify(complaint, ranked.map(r => r.entry));
    } catch (err) {
      console.warn('[simtom] verifikasi gagal (%s) — pakai ambang skor', (err as Error)?.message);
      picked = ranked.filter(r => r.high).slice(0, MAX_PICK).map(r => r.entry);
    }
    console.info('[simtom] kandidat: %s || dipilih: %s',
      ranked.map(r => `${r.score.toFixed(2)} ${label(r.entry)}`).join(' | '),
      picked.map(label).join(' | ') || '(tidak ada)');
    return picked.map(e => e.content);
  } catch (err) {
    console.warn('[simtom] dilewati:', (err as Error)?.message);
    return [];
  }
}
