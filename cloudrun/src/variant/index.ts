export interface UnitVariant { folder: string; targets: string[]; compare: boolean; restate?: string; unsourced?: boolean }
type Variant = { target: string; context: string; serial?: string; clarify?: string };
const mini = ['ZX33U', 'ZX38U', 'ZX55U'];
const shared: Record<string, string[]> = {
  'ZX200-5G': ['ZX210F', 'ZX210MF', 'ZX210LC', 'ZX210H', 'ZX210LCH', 'ZX210K', 'ZX210LCK', 'ZX200LC'],
  'ZX138MF-5G': ['ZX110MF', 'ZX130'],
  'ZX48U-5A': mini, 'ZX65USB-5A': mini,
  ZW140: ['ZW140PL', 'ZW150', 'ZW150PL'],
};
const sameManual: Record<string, string[]> = {
  'ZX200-5G': ['ZX210', ...shared['ZX200-5G']],
  'ZX138MF-5G': ['ZX110MF', 'ZX130'],
  ZW140: ['ZW140PL'],
};
const SPEC_QUESTION = 'spesifikasi unit: operating weight, overall width, engine output';
const model = /(?<![\w-])(?:(ZAXIS|ZX|ZW|EX|PC|SK|CAT|WA|D|KCM)[\s-]*)?(\d{2,4})([A-Z]{1,4}|\s+(?:LCH|LCK|USB|MF|LC|PL|ZV|F|H|K|U)\b)?(?:\s*-\s*(\d{1,2}(?:\s?[A-Z])?)|\s*(\d\s?[A-Z]))?\b(?!-\w)/gi;
const serialNumber = /\b(?:s\s*\/?\s*n|serial(?:\s*(?:number|no))?|nomor seri)(?:\b|(?=\d))[\s.:#=-]*([a-z]*\d[\da-z-]*)\b/i;

function mentions(text: string, generation: string) {
  const found: { name: string; start: number; end: number }[] = [];
  for (const match of text.matchAll(model)) {
    const [prefix, number, suffix = '', dash, compact] = match.slice(1).map(part => part?.toUpperCase());
    const bareModel = !suffix && /^5\s?[AG]$/.test(dash ?? '');
    if (!prefix && ((!bareModel && !/^(?:210(?:F|MF|LC[HK]?|H|K)|200LC|110MF|(?:33|38|55|48)U|65USB|138MF|1[45]0PL)$/.test(number + suffix.trim())) ||
      /\b(?:P\/?N|PART\s*(?:NO|NUMBER)|S\/?N)[\s.:#=-]*$/i.test(text.slice(0, match.index)))) continue;
    const family = prefix?.replace('ZAXIS', 'ZX') ?? (suffix.trim() === 'PL' ? 'ZW' : 'ZX');
    const gen = (dash || compact)?.replace(/\s/g, '');
    found.push({ name: family + number + suffix.trim() + (gen ? '-' + gen : generation), start: match.index, end: match.index + match[0].length });
  }
  return found;
}

const units = (text: string, generation: string) => [...new Set(mentions(text, generation).map(m => m.name))];
const folderOf = (active: string) => active.toUpperCase().replace(/\s/g, '');
const generationOf = (folder: string) => folder.match(/-5[AG]$/)?.[0] ?? '';

const reset = /\b(?:reset|lupakan|abaikan|ganti (?:unit|model|topik)|(?:unit|topik|kasus|pertanyaan) (?:baru|lain|beda))\b/i;
const follow = /\b(?:harga(?:nya|ny)|(?:harga|price|biaya)(?=\s*(?:(?:berapa|nya|ya|dong|juga|saja|part|itu|tadi|sekalian)\s*)*[?.!]*$)|berapa ya|tadi|tersebut|itu|lanjut|yang lain|yg lain|pn(?:nya)?|part number|CPM|(?:non[ -]?)?MF)\b|^\s*(?:berapa|gimana|bagaimana|kenapa|di ?mana|nomornya|ada|mau|iya|ya|detailnya|caranya)[\s?.!]*$/i;
const serialOf = (q: string) => q.match(serialNumber)?.[1] ?? q.trim().match(/^\d{4,12}$/)?.[0];
const follows = (q: string) => !reset.test(q) && !/\b(?:p\/?n|part number)\s*[:#-]?\s*\w*\d{2}/i.test(q) && (serialOf(q) || follow.test(q) || /\b(?:travel|swing|boom|bucket|rpm|pompa|pump|cylinder|silinder|diagram|wiring|tekanan|pressure|arm|track|pilot)\b/i.test(q) || /^\s*(?:kalo|kalau|klo|terus|trus|lalu|bagaimana dengan)\b/i.test(q));

const COMPARE = /\b(?:beda|perbedaan|banding|dibanding|perbandingan|compar|differ)\w*(?:\s+(?!@)[^\s.?!]+){0,7}?\s+(?:(?:dengan|dgn|dg|dan|sama|antara|dari|between|from|with|and|than|to|kelas|unit|model|tipe|type|seri|yang|yg)\s+)*@|@\s*(?:vs|versus|dibanding\w*)\b|\b(?:vs|versus)\s*@/i;
const FILLER = /\b(?:apa|apakah|saja|aja|beda|perbedaan|banding|bandingkan|dibanding|dibandingkan|perbandingan|compare|comparison|difference|differences|vs|versus|antara|dengan|dgn|dg|dan|sama|dari|untuk|unit|model|kelas|tipe|type|seri|ini|itu|yang|yg|the|what|is|are|between|and|with|tolong|jelaskan|coba)(?:nya|ny)?\b|[^\w\s]/gi;

function readVariant(folder: string, text: string): Omit<UnitVariant, 'folder'> | null | undefined {
  const generation = generationOf(folder);
  const found = mentions(text, generation).map(m => ({ ...m,
    name: folder === 'ZX138MF-5G' && m.name === 'ZX110-5G' && !/\b(?:CPM|non[ -]?MF)\b/i.test(text) ? 'ZX110MF-5G' : m.name }));
  if (!found.length) return undefined;
  const own = (name: string) => name.endsWith(generation) && folder.startsWith(generation ? name.slice(0, -generation.length) : name);
  const targets = [...new Set(found.map(m => m.name).filter(name => !own(name)))];
  if (!targets.length || targets.some(name => !sameManual[folder].some(v => v + generation === name))) return null;
  const several = new Set(found.map(m => m.name)).size > 1;
  return { targets, compare: COMPARE.test(putUnit(folder, text, '@')) || (several && /\b(?:beda|perbedaan|banding|sama|samakah|differ|compar|same)\w*/i.test(text)) };
}

export function sharedManual(active: string, query: string, history: readonly { role: string; content: string }[]): UnitVariant | null {
  const folder = folderOf(active);
  if (!sameManual[folder]) return null;
  const now = readVariant(folder, query);
  if (now !== undefined) return now && { folder: active, ...now };
  if (reset.test(query)) return null;
  for (const { role, content } of [...history].reverse()) {
    if (role !== 'user') continue;
    const prior = readVariant(folder, content);
    if (prior === null || (!prior && reset.test(content))) return null;
    if (prior && !prior.compare) return { folder: active, ...prior };
    if (prior && !query.replace(/-?\s?5\s?[AG]\b/gi, ' ').replace(FILLER, ' ').trim()) return { folder: active, ...prior, restate: content };
  }
  return null;
}

const putUnit = (folder: string, text: string, name: string) =>
  mentions(text, generationOf(folder)).reduceRight((s, m) => s.slice(0, m.start) + name + s.slice(m.end), text);

export function withFolderName(active: string, text: string): string {
  const folder = folderOf(active);
  return sameManual[folder] && readVariant(folder, text) ? putUnit(folder, text, active) : text;
}

export function folderQuestion(active: string, text: string): string {
  const folder = folderOf(active);
  if (!sameManual[folder] || !readVariant(folder, text)?.compare) return withFolderName(active, text);
  const topic = putUnit(folder, text, ' ').replace(FILLER, ' ').replace(/\s+/g, ' ').trim();
  return topic.length > 3 ? topic : SPEC_QUESTION;
}

export function homeUnit(name: string): string | null {
  return Object.keys(sameManual).find(folder => readVariant(folder, name)) ?? null;
}

export function wrongGeneration(active: string, query: string) {
  const variants = shared[active];
  const gen = active.match(/-5[AG]$/)?.[0] ?? '';
  return variants && units(query, gen).some(unit => variants.some(v => unit.startsWith(v + '-') && unit !== v + gen));
}

export function resolveVariant(active: string, query: string, history: readonly { role: string; content: string }[]): Variant | null {
  const folder = folderOf(active);
  const variants = shared[folder];
  if (!variants) return null;
  const gen = generationOf(folder);
  const names = units(query, gen);
  if (names.some(n => variants.includes(n.replace(/-5[AG]$/, ''))) && (query.match(new RegExp(serialNumber, 'gi')) || []).length > 1)
    return { target: '', context: query, clarify: 'Sebutkan satu S/N unit yang ingin diperiksa.' };
  let target = names[0], context = query, serial = serialOf(query);
  if (names.length > 1 || (folder === 'ZX200-5G' && target === 'ZX210-5G'))
    return { target: '', context, clarify: 'Model unit mana yang dimaksud? Pilih satu model lengkap.' };

  const choosingMF = folder === 'ZX138MF-5G' && /^\s*(?:ZX\s*)?110\s*MF(?:-5G)?[.?! ]*$/i.test(query);
  if ((!target && follows(query)) || choosingMF) {
    for (let i = history.length - 1; i >= 0; i--) {
      const { role, content } = history[i];
      if (role !== 'user') continue;
      const prior = units(content, gen);
      if (prior.length > 1 || (choosingMF && (prior[0] !== 'ZX110-5G' || /\b(?:CPM|non[ -]?MF)\b/i.test(content)))) break;
      if (!prior.length && !follows(content)) break;
      serial ??= serialOf(content);
      if (!/\b(?:travel|swing|boom|bucket|rpm|pompa|pump|cylinder|silinder|diagram|wiring|tekanan|pressure|arm|track|pilot)\b/i.test(query)) context += '\n' + content;
      if (prior.length) {
        target ||= prior[0];
        break;
      }
    }
  }
  if (folder === 'ZX138MF-5G' && target === 'ZX110-5G') {
    if (/\bMF\b/i.test(context) && !/\bnon[ -]?MF\b/i.test(context)) target = 'ZX110MF-5G';
    else if (!/\b(?:CPM|non[ -]?MF)\b/i.test(context))
      return { target: '', context, clarify: 'Maksudnya ZX110MF-5G atau ZX110-5G (non-MF, hanya CPM)?' };
  } else if (!variants.some(v => v + gen === target)) return null;
  return { target, context, ...(serial && { serial }) };
}
