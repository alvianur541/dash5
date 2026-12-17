import type { Message, UnitModel } from '../types';
import { evidenceDocument, registerEvidence } from '../evidence';
import { PROMO_KATEGORI, promoAktif } from '../promo';
import { sb } from './retrieve';
import { KATA_HARGA_RE } from './terms';

const items: [RegExp, string][] = [
  [/^bucket$/, 'BUCKET'],
  [/^(?:(?:swing|slew|slewing) (?:bearing|circle|ring)|(?:bearing|circle|ring) swing)$/, 'SWING[- ;]CIRCLE|SWING[- ;]BEARING|BEARING[- ;]SWING'],
  [/^travel device$/, 'TRAVEL[- ;]DEVICE'],
  [/^swing device$/, 'SWING[- ;]DEVICE'],
  [/^(?:center joint|joint center)$/, 'JOINT[- ;]CENTER|CENTER[- ;]JOINT'],
  [/^pump device$/, 'PUMP[- ;]DEVICE'],
  [/^radiator$/, 'RADIATOR'],
  ...['BOOM', 'ARM', 'BUCKET'].map((part): [RegExp, string] => [
    new RegExp(`^(?:(?:cylinder|silinder) ${part}|${part} (?:cylinder|silinder))$`, 'i'),
    `CYL[.]?(?:INDER)?[- ;]${part}|${part}[- ;]CYL(?:INDER)?`,
  ]),
];

const price = (s: string) => KATA_HARGA_RE.test(s) || /\b(?:promo|reman|berapa duit)\b/i.test(s);
const asksPn = (s: string) => /\b(?:pn|p\/n|part\s*number|nomor part)\b/i.test(s);
const capacity = /\b(\d+[.,]\d+)\s*(?:m[³3]|kubik)?/i;
const subject = (s: string, model: UnitModel) => s.toLowerCase().replace(model.toLowerCase(), '')
  .replace(capacity, ' ').replace(/\bp\/n\b/g, ' ').replace(/[?!,;.-]/g, ' ')
  .replace(/(?<=[a-z]{3})nya?\b/g, '')
  .replace(/\b(?:tolong|coba|cek|cekkan|cari|carikan|minta|klo|kalo|kalau|untuk|buat|unit|model|yang|how|much|is|for|a|kan|ada|kena|berapa|brp|brpa|harga|hrg|price|cost|biaya|of|the|promo|reman|sekarang|pn|part\s*number|nomor part|ass[ym]|assembly|lengkap|satu|set|dong|cuy|ya)\b/g, ' ')
  .replace(/\s+/g, ' ').trim();

export function assemblyRequest(query: string, history: Message[], model: UnitModel) {
  if (!['ZX200-5G', 'ZX138MF-5G', 'ZX48U-5A'].includes(model)) return;
  const latest = query.split('\nLanjutan teknisi: ').at(-1)!.trim();
  const prior = history.filter(m => m.role === 'user').slice(-3).reverse();
  const explicit = asksPn(latest) || price(latest);
  if (!explicit && !price(prior[0]?.content ?? '')) return;
  let name = subject(latest, model);
  let size = latest.match(capacity)?.[1];
  if (!name) {
    if (!explicit && !size) return;
    for (const { content } of prior) {
      name = subject(content, model).replace(/^(?:berat|bobot) | piro$/g, '');
      size ??= content.match(capacity)?.[1];
      if (name || !price(content)) break;
    }
  }
  const pattern = items.find(([re]) => re.test(name))?.[1];
  if (!pattern || (size && pattern !== 'BUCKET')) return;
  return { pattern, size: size?.replace(',', '.'), reman: /\breman\b/i.test(latest), price: price(latest) || !asksPn(latest) };
}

type Row = { id: number; content: string; metadata: { Model: string; Kategori: string } };
type Request = NonNullable<ReturnType<typeof assemblyRequest>>;

export async function findAssembly(req: Request, model: UnitModel) {
  const categories = promoAktif() ? ['PARTS CATALOG', PROMO_KATEGORI] : ['PARTS CATALOG'];
  const { data, error } = await sb().from('documents').select('id, content, metadata')
    .contains('metadata', { Model: model }).in('metadata->>Kategori', categories)
    .filter('content', 'imatch', `[|][[:blank:]]*(${req.pattern})[[:blank:]|(]`).order('id').limit(50);
  if (error || !data) throw new Error('assembly lookup failed');
  const exact = new RegExp(`^(?:${req.pattern})(?:\\s+(?:ASSY|ASM|ASSEMBLY|LH|RH))?(?:\\s*\\(for assembly of machine\\))?$`, 'i');
  const docs: Row[] = [];
  const pns = new Set<string>();
  const sizes = new Set<string>();
  const promoPns = new Set<string>();
  const variants = new Set<string>();
  for (const row of data as Row[]) {
    if (row.metadata?.Model !== model || !categories.includes(row.metadata.Kategori)) continue;
    const promo = row.metadata.Kategori === PROMO_KATEGORI;
    const lines = row.content.split(/\r?\n/);
    const header = lines.filter(l => /^(?:Section:|Model:|Kategori:|Document:|Parts List:|Periode Promo\s*:)/.test(l));
    const kept: string[] = [];
    for (const line of lines) {
      const [pn, item] = line.split('|').slice(promo ? 0 : 1).map(c => c.trim());
      if (!item || !/^(?=.*\d)[A-Z0-9-]{4,}$/i.test(pn)) continue;
      if (promo && !line.match(/\[Unit:\s*([^\]]+)\]/i)?.[1].split(',').some(u => u.trim().toUpperCase() === model)) continue;
      const name = item.toUpperCase().replace(model, '').trim();
      if (!exact.test(name) && !(req.pattern === 'BUCKET' && /^BUCKET (?:HD )?\d+[.,]\d+(?:M3)?$/.test(name))) continue;
      if (req.reman && !/(?:PI|-R)$/i.test(pn) && !/\bREMAN\b/i.test(lines[0])) continue;
      const size = (promo ? name : lines[0]).match(capacity)?.[1].replace(',', '.');
      if (req.size && size !== req.size) continue;
      if (size) sizes.add(size);
      if (promo) promoPns.add(pn);
      else if (!kept.length) variants.add(pn);
      pns.add(pn);
      kept.push(line);
    }
    if (kept.length) docs.push({ ...row, content: [...header, ...kept].join('\n') });
  }
  registerEvidence(docs);
  return { evidence: docs.map(row => evidenceDocument(row)), pns: [...new Set([...promoPns, ...variants, ...pns])], sizes: [...sizes] };
}
