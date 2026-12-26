import type { HasilWeb } from './hexparts';
import type { Lang } from '../templates';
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
  [/^(?:pump device|main pump|pompa utama)$/, 'PUMP[- ;]DEVICE|MAIN[- ;]PUMP'],
  [/^(?:starter|starter motor|dinamo starter)$/, 'STARTER|STARTER[- ;]MOTOR|MOTOR[- ;]STARTER'],
  [/^(?:alternator|dinamo (?:cas|ampere))$/, 'ALTERNATOR'],
  [/^(?:turbo|turbocharger)$/, 'TURBOCHARGER'],
  [/^(?:front idler|idler)$/, 'IDLER|FRONT[- ;]IDLER'],
  [/^sprocket$/, 'SPROCKET'],
  [/^radiator$/, 'RADIATOR'],
  ...['BOOM', 'ARM', 'BUCKET'].map((part): [RegExp, string] => [
    new RegExp(`^(?:(?:cylinder|silinder) ${part}|${part} (?:cylinder|silinder))$`, 'i'),
    `CYL[.]?(?:INDER)?[- ;]${part}|${part}[- ;]CYL(?:INDER)?`,
  ]),
];

const price = (s: string) => KATA_HARGA_RE.test(s) || /\b(?:promo|reman|berapa duit|how much|pricelist)\b/i.test(s);
const asksPn = (s: string) => /\b(?:pn|p\/n|part\s*number|nomor part)\b/i.test(s);
const capacity = /\b(\d+[.,]\d+)\s*(?:m[³3]|kubik)?/i;
const subject = (s: string, model: UnitModel) => s.toLowerCase().replace(model.toLowerCase(), '')
  .replace(/\b(?:pn|part\s*number|p\/n|harga\w*|price)\s*(?:dan|and|sama|beserta|&|\+)\s*(?=harga|price|pn|p\/n|part\s*number)/g, ' ')
  .replace(capacity, ' ').replace(/\bp\/n\b/g, ' ').replace(/[?!,;.-]/g, ' ')
  .replace(/(?<=[a-z]{3})nya?\b/g, '')
  .replace(/\b(?:list|daftarkan|brapa|kasi|munculkan|tunjukkan|pricelist|daftar|tabel|tampilkan|berikan|kasih|kirimkan|kirim|semua|varian|aja|saja|saya|mau|itu|nya|ini|data|info|please|show|me|send|all|tolong|coba|cek|cekkan|cari|carikan|minta|klo|kalo|kalau|untuk|buat|unit|model|yang|how|much|is|for|a|kan|ada|kena|berapa|brp|brpa|harga|hrg|prices?|cost|biaya|of|the|promo|reman|sekarang|pn|part\s*number|nomor part|ass[ym]|assembly|lengkap|satu|set|dong|cuy|ya)\b/g, ' ')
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
    if (!explicit && !size && !/\b(?:list|daftar|semua|varian)\b/i.test(latest)) return;
    for (const { content } of prior) {
      name = subject(content, model).replace(/^(?:berat|bobot|apa|cara kerja|fungsi|letak|gambar) | piro$/g, '');
      size ??= content.match(capacity)?.[1];
      if (name || !price(content)) break;
    }
  }
  const motor = /^(?:(travel|swing) motor|motor (travel|swing))$/.exec(name);
  const drive = (motor?.[1] ?? motor?.[2])?.toUpperCase();
  const pattern = drive ? `MOTOR[- ;,]OIL|MOTOR[- ;,]${drive}|${drive}[- ;,]MOTOR` : items.find(([re]) => re.test(name))?.[1];
  if (!pattern || (size && pattern !== 'BUCKET')) return;
  return { pattern, drive, showAll: asksPn(latest) || /\b(?:semua|all)\b/i.test(latest), size: size?.replace(',', '.'), reman: /\breman\b/i.test(latest), price: price(latest) || !asksPn(latest) };
}

type Row = { id: number; content: string; metadata: { Model: string; Kategori: string } };
type Request = NonNullable<ReturnType<typeof assemblyRequest>>;
type Item = { pn: string; label: string; catalog: boolean; promoCylinder?: boolean; normal?: string; family?: string; promo?: string; condition?: string };

function matchesMotor(drive: string, name: string, section: string): boolean {
  const normalized = name.replace(/\s*\((?:for assembly of machine|for transportation|\d+\/\d+)\)$/i, '')
    .replace(/[-;,()]/g, ' ').replace(/\s+/g, ' ').trim().replace(/ (?:ASSY|ASM|ASSEMBLY)$/, '');
  if (normalized === `${drive} MOTOR` || normalized === `MOTOR ${drive}` || normalized === `MOTOR OIL ${drive}`) return true;
  if (normalized !== 'MOTOR OIL') return false;
  const title = section.split(' + ')[0].replace(/\s*\(\d+\/\d+\)$/, '');
  return title === `${drive} DEVICE` || title === `MOTOR;OIL (${drive})` || title === `${drive} MOTOR`;
}

function labelFor(req: Request, name: string, section: string) {
  if (req.drive) return `${req.drive} MOTOR`;
  if (req.pattern === 'BUCKET' && /^(?:ROCK |K )?BUCKET\b/.test(section)) {
    return section.replace(/\s+\([A-Z]{1,3}\d{5,}.*$/, '').replace(/\)\(/g, ') (').replace(/(\d)\s*M3\b/g, '$1 m³');
  }
  if (/^CYL/.test(name) && /CYLINDER/.test(section)) return section;
  return name;
}

export async function findAssembly(req: Request, model: UnitModel) {
  const categories = ['PARTS CATALOG', 'ENGINE PARTS CATALOG'];
  if (promoAktif()) categories.push(PROMO_KATEGORI);
  const { data, error } = await sb().from('documents').select('id, content, metadata')
    .contains('metadata', { Model: model }).in('metadata->>Kategori', categories)
    .filter('content', 'imatch', `[|][[:blank:]]*(${req.pattern})[[:blank:]|(]`).order('id').limit(50);
  if (error || !data) throw new Error('assembly lookup failed');
  const exact = new RegExp(`^(?:${req.pattern})(?:\\s+(?:ASSY|ASM|ASSEMBLY|LH|RH))?(?:\\s*\\(for assembly of machine\\))?$`, 'i');
  const docs: Row[] = [];
  const matches = new Map<string, Item>();
  const rows = (data as Row[]).filter(row => row.metadata?.Model === model && categories.includes(row.metadata.Kategori));
  rows.sort((a, b) => Number(a.metadata.Kategori === PROMO_KATEGORI) - Number(b.metadata.Kategori === PROMO_KATEGORI));
  for (const row of rows) {
    const promo = row.metadata.Kategori === PROMO_KATEGORI;
    const lines = row.content.split(/\r?\n/);
    const section = lines[0].replace(/^Section:\s*/i, '').trim().toUpperCase();
    const header = lines.filter(l => /^(?:Section:|Model:|Kategori:|Document:|Parts List:|Periode Promo\s*:)/.test(l));
    const kept: string[] = [];
    for (const line of lines) {
      const [pn, item] = line.split('|').slice(promo ? 0 : 1).map(c => c.trim());
      if (!item || !/^(?=.*\d)[A-Z0-9-]{4,}$/i.test(pn)) continue;
      const units = promo ? line.match(/\[Unit:\s*([^\]]+)\]/i)?.[1].toUpperCase().split(/\s*,\s*/) : undefined;
      const family = model.split('-')[0];
      const familyOnly = promo && !units?.includes(model);
      if (familyOnly && !(req.price && req.pattern === 'BUCKET' && units?.includes(family))) continue;
      const name = item.toUpperCase().replace(model, '').trim();
      const known = matches.get(pn);
      const cylinder = promo && req.pattern.startsWith('CYL');
      const offer = cylinder && line.match(/\|\s*(Rp\s?[\d.]+)\s*\|\s*\d{1,2}\s*%\s*\|\s*(Rp\s?[\d.]+)/i);
      if (cylinder && !known?.catalog && !(req.price && offer && /\bREMAN\b/.test(section))) continue;
      if (req.drive) {
        if (!matchesMotor(req.drive, name, promo ? '' : section) && !(promo && known?.catalog && name === 'MOTOR;OIL')) continue;
      } else if (!exact.test(name) && !(req.pattern === 'BUCKET' && /^BUCKET (?:HD )?\d+[.,]\d+(?:M3)?$/.test(name))) continue;
      const reman = /(?:PI|-R)$/i.test(pn) || /\bREMAN\b/i.test(section);
      if (req.reman && !reman) continue;
      const size = (promo ? name : section).match(capacity)?.[1].replace(',', '.');
      if (req.size && size !== req.size && !(promo && known?.catalog)) continue;
      const hit: Item = known ?? { pn, label: labelFor(req, name, section), catalog: !promo };
      if (offer) {
        hit.normal = offer[1];
        if (!hit.catalog) { hit.label = name; hit.promoCylinder = true; }
      }
      if (familyOnly && !hit.catalog) hit.family = family;
      if (reman) hit.condition = 'Reman';
      else if (/svc:D\b/.test(line)) hit.condition = /Dealer-only/i.test(line) ? 'Dealer-only' : 'svc:D';
      if (promo) hit.promo = line.match(/\|\s*\d{1,2}\s*%\s*\|\s*(Rp\s?[\d.]+)/i)?.[1];
      matches.set(pn, hit);
      kept.push(line);
    }
    if (kept.length) docs.push({ ...row, content: [...header, ...kept].join('\n') });
  }
  registerEvidence(docs);
  return { evidence: docs.map(row => evidenceDocument(row)), pns: [...matches.keys()], items: [...matches.values()] };
}

export function assemblyPriceTable(items: Item[], web: HasilWeb, lang: Lang, showAll: boolean) {
  const en = lang === 'en';
  const priced = items.filter(item => item.promo || web.get(item.pn.toUpperCase())?.length);
  const display = showAll || !priced.length ? items : priced;
  if (display.some(item => item.promoCylinder)) display.sort((a, b) => Number(priced.includes(b)) - Number(priced.includes(a)));
  const hasPromo = display.some(item => item.promo);
  const normal = hasPromo ? (en ? 'Normal Price' : 'Harga Normal') : (en ? 'Price' : 'Harga');
  const columns = ['Part Number', en ? 'Part Name' : 'Nama Part', normal];
  if (hasPromo) columns.push(en ? 'Promo Price' : 'Harga Promo');
  const row = (values: string[]) => '| ' + values.join(' | ') + ' |';
  const lines = [row(columns), row(columns.map(() => '---'))];
  for (const item of display) {
    const found = web.get(item.pn.toUpperCase());
    const price = found?.[0]?.harga ?? item.normal ?? (found === null ? (en ? 'Check failed' : 'Gagal dicek')
      : found === undefined ? (en ? 'Not checked' : 'Belum dicek')
      : (en ? 'Not available' : 'Belum tersedia'));
    const label = item.label.replace(/(\d)M3\b/g, '$1 m³').replace(/[|\x60*<>[\]\\]/g, '').replace(/\s+/g, ' ').trim();
    const note = [item.condition, item.family, item.promoCylinder ? (en ? 'Confirm serial number' : 'Cek S/N unit') : !item.catalog && (en ? 'Fit unverified' : 'Kecocokan belum terverifikasi')].filter(Boolean).join(', ');
    const cells = ['`' + item.pn + '`', label + (note ? ' · ' + note : ''), price];
    if (hasPromo) cells.push(item.promo ?? '—');
    lines.push(row(cells));
  }
  const source = display.some(item => item.promoCylinder)
    ? (en ? 'Reman: promotional price list. Online check: Hexindoparts.com' : 'Reman: daftar harga promo. Cek harga online: Hexindoparts.com')
    : en ? 'Price source: Hexindoparts.com' : 'Sumber harga: Hexindoparts.com';
  const promo = hasPromo ? ' · ' + PROMO_KATEGORI + (en ? ' · Prices exclude VAT.' : ' · Harga belum termasuk PPN.') : '';
  const failed = items.filter(item => web.get(item.pn.toUpperCase()) === null && !display.includes(item)).length;
  const pending = !failed ? '' : en ? `\n\nPrice lookup failed for ${failed} other variants.` : `\n\nHarga ${failed} varian lain gagal dicek.`;
  return lines.join('\n') + '\n\n' + source + promo + pending;
}
