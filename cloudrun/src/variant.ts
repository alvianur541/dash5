type Variant = { target: string; context: string; serial?: string; clarify?: string };
const mini = ['ZX33U', 'ZX38U', 'ZX55U'];
const shared: Record<string, string[]> = {
  'ZX200-5G': ['ZX210F', 'ZX210MF', 'ZX210LC', 'ZX210H', 'ZX210LCH', 'ZX210K', 'ZX210LCK', 'ZX200LC'],
  'ZX138MF-5G': ['ZX110MF', 'ZX130'],
  'ZX48U-5A': mini, 'ZX65USB-5A': mini,
  ZW140: ['ZW140PL', 'ZW150', 'ZW150PL'],
};
const model = /(?<![\w-])(?:(ZAXIS|ZX|ZW|EX|PC|SK|CAT|WA|D|KCM)[\s-]*)?(\d{2,4})([A-Z]{1,4}|\s+(?:LCH|LCK|USB|MF|LC|PL|ZV|F|H|K|U)\b)?(?:\s*-\s*(\d{1,2}(?:\s?[A-Z])?)|\s*(\d\s?[A-Z]))?\b(?!-\w)/gi;
const serialNumber = /\b(?:s\s*\/?\s*n|serial(?:\s*(?:number|no))?|nomor seri)(?:\b|(?=\d))[\s.:#=-]*([a-z]*\d[\da-z-]*)\b/i;

function units(text: string, generation: string) {
  const names = new Set<string>();
  for (const match of text.toUpperCase().matchAll(model)) {
    const [, prefix, number, suffix = '', dash, compact] = match;
    const bareModel = !suffix && /^5\s?[AG]$/.test(dash ?? '');
    if (!prefix && ((!bareModel && !/^(?:210(?:F|MF|LC[HK]?|H|K)|200LC|110MF|(?:33|38|55|48)U|65USB|138MF|1[45]0PL)$/.test(number + suffix.trim())) ||
      /\b(?:P\/?N|PART\s*(?:NO|NUMBER)|S\/?N)[\s.:#=-]*$/i.test(text.slice(0, match.index)))) continue;
    const family = prefix?.replace('ZAXIS', 'ZX') ?? (suffix.trim() === 'PL' ? 'ZW' : 'ZX');
    const gen = (dash || compact)?.replace(/\s/g, '');
    names.add(family + number + suffix.trim() + (gen ? '-' + gen : generation));
  }
  return [...names];
}

const reset = /\b(?:reset|lupakan|abaikan|ganti (?:unit|model|topik)|(?:unit|topik|kasus|pertanyaan) (?:baru|lain|beda))\b/i;
const follow = /\b(?:harga(?:nya|ny)|(?:harga|price|biaya)(?=\s*(?:(?:berapa|nya|ya|dong|juga|saja|part|itu|tadi|sekalian)\s*)*[?.!]*$)|berapa ya|tadi|tersebut|itu|lanjut|yang lain|yg lain|pn(?:nya)?|part number|CPM|(?:non[ -]?)?MF)\b|^\s*(?:berapa|gimana|bagaimana|kenapa|di ?mana|nomornya|ada|mau|iya|ya|detailnya|caranya)[\s?.!]*$/i;
const serialOf = (q: string) => q.match(serialNumber)?.[1] ?? q.trim().match(/^\d{4,12}$/)?.[0];
const follows = (q: string) => !reset.test(q) && !/\b(?:p\/?n|part number)\s*[:#-]?\s*\w*\d{2}/i.test(q) && (serialOf(q) || follow.test(q) || /\b(?:travel|swing|boom|bucket|rpm|pompa|pump|cylinder|silinder|diagram|wiring|tekanan|pressure|arm|track|pilot)\b/i.test(q) || /^\s*(?:kalo|kalau|klo|terus|trus|lalu|bagaimana dengan)\b/i.test(q));

export function wrongGeneration(active: string, query: string) {
  const variants = shared[active];
  const gen = active.match(/-5[AG]$/)?.[0] ?? '';
  return variants && units(query, gen).some(unit => variants.some(v => unit.startsWith(v + '-') && unit !== v + gen));
}

export function resolveVariant(active: string, query: string, history: readonly { role: string; content: string }[]): Variant | null {
  const folder = active.toUpperCase().replace(/\s/g, '');
  const variants = shared[folder];
  if (!variants) return null;
  const gen = folder.match(/-5[AG]$/)?.[0] ?? '';
  const names = units(query, gen);
  if (names.some(n => variants.includes(n.replace(/-5[AG]$/, ''))) && (query.match(new RegExp(serialNumber, 'gi')) || []).length > 1)
    return { target: '', context: query, clarify: 'Sebutkan satu S/N unit yang ingin diperiksa.' };
  let target = names[0], context = query, serial = serialOf(query);
  if (names.length > 1 || (folder === 'ZX200-5G' && target === 'ZX210-5G'))
    return { target: '', context, clarify: 'Model unit mana yang dimaksud? Pilih satu model lengkap.' };

  // Only follow user continuations back to the nearest explicit unit.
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
