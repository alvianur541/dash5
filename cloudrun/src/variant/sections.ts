import { cariPetikan, kataIndeks, susunPetikan, type BarisManual } from '../rag/petikan';
import { ringkasTabel } from '../rag/prosedur';

const MODEL_NAME = /\b(?:ZX|ZW)?\s?\d{2,3}[A-Z]{0,4}-5[AG]\b/gi;
const HEADING = /^(#{1,6})\s+(.+?)\s*$/;
const PAGE_HEADER = /^(?:SECTION|Group)\s+\d/i;
const ONLY_MODELS = /^(?:(?:ZX|ZW)?\s?\d{2,3}[A-Z]{0,4}-5[AG][\s,/&]*)+$/i;
const MANUALS = new Set(['WORKSHOP MANUAL', 'TECHNICAL MANUAL', 'OPERATIONAL PRINCIPLE', 'OPERATOR MANUAL']);
const MIN_COVERAGE = 0.5;
const MAIN_PART = 0.7;
const MAX_EXCERPTS = 4;
const MAX_TWINS = 2;
const CANDIDATES = 40;

interface Scope { models: string[]; title: string; level: number }
interface Segment { models: string[] | null; title: string; text: string; words: Set<string> }
interface Scoped { own: BarisManual[]; segments: Map<number, Segment[]> }

const modelsIn = (text: string): string[] => [...new Set((text.match(MODEL_NAME) ?? [])
  .map(m => m.toUpperCase().replace(/\s/g, '').replace(/^(?=\d)/, 'ZX')))];

const saved = new WeakMap<object, Map<string, Scoped>>();

function readScopes(rows: readonly BarisManual[], folder: string, target: string): Scoped {
  const own: BarisManual[] = [];
  const segments = new Map<number, Segment[]>();
  let scope: Scope | null = null;
  let page = '';
  let heading = '';
  let last: BarisManual | null = null;
  let open: BarisManual | null = null;
  let parts: Segment[] = [];
  const enter = (next: Scope | null) => {
    scope = next;
    open = null;
    parts.push({ models: next?.models ?? null, title: next?.title ?? '', text: '', words: new Set() });
  };
  const sorted = rows.filter(r => MANUALS.has(r.metadata?.Kategori)).sort((a, b) => Number(a.id) - Number(b.id));
  for (const row of sorted) {
    if (!last || Number(row.id) !== Number(last.id) + 1 || row.metadata.Kategori !== last.metadata.Kategori) { enter(null); page = ''; }
    last = row;
    parts = [];
    const held = scope as Scope | null;
    parts.push({ models: held?.models ?? null, title: held?.title ?? '', text: '', words: new Set() });
    segments.set(Number(row.id), parts);
    for (const line of row.content.replace(/\r/g, '').split('\n')) {
      const head = HEADING.exec(line);
      const models = head || ONLY_MODELS.test(line.trim()) ? modelsIn(line) : [];
      const now = scope as Scope | null;
      if (head && !models.length && PAGE_HEADER.test(head[2])) {
        const key = head[2].toLowerCase();
        if (!page.includes(key)) { page = /^section/i.test(head[2]) ? key : `${page}|${key}`; enter(null); }
        continue;
      }
      if (head && !models.length) {
        heading = head[2];
        if (!now || head[1].length <= now.level) { enter(null); continue; }
      }
      if (models.length) enter({ models, level: head?.[1].length ?? 6, title: head && !ONLY_MODELS.test(head[2]) ? head[2] : `${heading} (${models.join(', ')})` });
      const current = scope as Scope | null;
      parts.at(-1)!.text += `${line}\n`;
      if (!current?.models.includes(target) || current.models.includes(folder)) continue;
      if (!open) {
        open = { id: row.id, metadata: row.metadata, content: `Section: ${current.title}\n` };
        own.push(open);
      }
      open.content += `${line}\n`;
    }
  }
  return { own: own.map(r => ({ ...r, content: ringkasTabel(r.content) })), segments };
}

function scopes(rows: readonly BarisManual[], folder: string, target: string): Scoped {
  const known = saved.get(rows) ?? new Map<string, Scoped>();
  saved.set(rows, known);
  const ready = known.get(target) ?? readScopes(rows, folder, target);
  known.set(target, ready);
  return ready;
}

const coverage = (asked: Set<string>, found: Set<string>): number => [...asked].filter(w => found.has(w)).length / (asked.size || 1);
const subject = (title: string): string => title.replace(/\s*\([^()]*\)\s*$/, '').toLowerCase();

export function variantSections(content: string, documents: readonly { document_id: number | string | null; content: string }[],
  rows: readonly BarisManual[], folder: string, target: string, question: string): { content: string; own: string } {
  const { own, segments } = scopes(rows, folder, target);
  const foreign = (s: Segment) => !!s.models && !s.models.includes(target);
  const replaced = new Set<string>();
  const marked = documents.reduce((text, d) => {
    const found = segments.get(Number(d.document_id))?.filter(s => s.text.trim()) ?? [];
    if (!found.some(foreign)) return text;
    const words = new Set(kataIndeks(ringkasTabel(d.content)));
    const used = found.filter(s => {
      if (!s.words.size) s.words = new Set(kataIndeks(ringkasTabel(s.text)));
      return coverage(s.words, words) >= MIN_COVERAGE || coverage(words, s.words) >= MAIN_PART;
    });
    const others = [...new Set(used.filter(foreign).flatMap(s => s.models ?? []))];
    if (!others.length) return text;
    for (const s of used.filter(foreign)) replaced.add(subject(s.title));
    const note = used.every(foreign) ? `[Potongan ini untuk ${others.join(', ')}, bukan ${target}]`
      : `[Sebagian potongan ini untuk ${others.join(', ')}, bukan ${target}; ikuti judul bagiannya]`;
    return text.replace(d.content, () => `${note}\n${d.content}`);
  }, content);
  const asked = new Set(kataIndeks(question));
  if (!own.length || !asked.size) return { content: marked, own: '' };
  const ranked = cariPetikan(own, question, CANDIDATES).map(p => ({ p, match: coverage(asked, new Set(kataIndeks(`${p.judul} ${p.teks}`))),
    twin: replaced.has(subject(p.baris.content.slice(0, p.baris.content.indexOf('\n')).replace('Section: ', ''))) }));
  const twins = ranked.filter(x => x.twin).slice(0, MAX_TWINS);
  const picked = [...twins, ...ranked.filter(x => !twins.includes(x) && x.match >= MIN_COVERAGE)].slice(0, MAX_EXCERPTS).map(x => x.p);
  return { content: marked, own: susunPetikan(picked).map(p => p.content).join('\n\n') };
}
