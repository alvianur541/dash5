import type { HasilWeb } from './hexparts';
import type { Lang } from '../templates';
import type { Message, UnitModel } from '../types';
import { evidenceDocument, registerEvidence } from '../evidence';
import { PROMO_KATEGORI, promoAktif, tandaiPromo, tanpaHargaDb } from '../promo';
import { pnTanpaAkhiran } from './potonganPn';
import { sb } from './retrieve';
import { KATA_HARGA_RE } from './terms';

const mainPump: [RegExp, string] = [/^(?:pump device|main pump|pompa utama)$/, 'PUMP[- ;]DEVICE|MAIN[- ;]PUMP'];
const oilPattern = '(HTC |HAP |HITACHI )?(DIESEL )?(ENG|ENGINE)[- ;]OIL';
const oilName = new RegExp(`^${oilPattern}\\b`);
const items: [RegExp, string][] = [
  [/^bucket$/, 'BUCKET'],
  [/^(?:(?:swing|slew|slewing) (?:bearing|circle|ring)|(?:bearing|circle|ring) swing)$/, 'SWING[- ;]CIRCLE|SWING[- ;]BEARING|BEARING[- ;]SWING'],
  [/^travel device$/, 'TRAVEL[- ;]DEVICE'],
  [/^swing device$/, 'SWING[- ;]DEVICE'],
  [/^(?:center joint|joint center)$/, 'JOINT[- ;]CENTER|CENTER[- ;]JOINT'],
  mainPump,
  [/^(?:starter|starter motor|dinamo starter)$/, 'STARTER|STARTER[- ;]MOTOR|MOTOR[- ;]STARTER'],
  [/^(?:alternator|dinamo (?:cas|ampere))$/, 'ALTERNATOR'],
  [/^(?:turbo|turbocharger)$/, 'TURBOCHARGER'],
  [/^(?:front idler|idler)$/, 'IDLER|FRONT[- ;]IDLER'],
  [/^sprocket$/, 'SPROCKET'],
  [/^radiator$/, 'RADIATOR'],
  ...['BOOM', 'ARM', 'BUCKET'].map((part): [RegExp, string] => [
    new RegExp(`^(?:(?:cylinder|silinder) ${part}|${part} (?:cylinder|silinder))$`, 'i'),
    `CYL\\.?(?:INDER)?[- ;]${part}|${part}[- ;]CYL(?:INDER)?`,
  ]),
];

const price = (s: string) => KATA_HARGA_RE.test(s) || /\b(?:promo|reman\w*|berapa duit|how much|pricelist)\b/i.test(s);
const asksPn = (s: string) => /\b(?:pn|p\/n|part\s*number|nomor part)\b/i.test(s);
const capacity = /\b(\d+[.,]\d+)\s*(?:m[³3]|kubik)?/i;
const subject = (s: string, model: UnitModel) => s.toLowerCase().replace(model.toLowerCase(), '')
  .replace(/\b(?:pn|part\s*number|p\/n|harga\w*|price)\s*(?:dan|and|sama|beserta|&|\+)\s*(?=harga|price|pn|p\/n|part\s*number)/g, ' ')
  .replace(capacity, ' ').replace(/\bp\/n\b/g, ' ').replace(/[?!,;.-]/g, ' ')
  .replace(/(?<=[a-z]{3})nya?\b/g, '')
  .replace(/\b(?:list|daftarkan|brapa|kasi|munculkan|tunjukkan|pricelist|daftar|tabel|tampilkan|berikan|kasih|kirimkan|kirim|semua|varian|aja|saja|saya|mau|itu|nya|ini|data|info|please|show|me|send|all|tolong|coba|cek|cekkan|cari|carikan|minta|klo|kalo|kalau|untuk|buat|unit|model|yang|yg|jg|juga|utk|versi|how|much|is|for|a|kan|ada|kena|berapa|brp|brpa|harga|hrg|prices?|cost|biaya|of|the|promo|reman|sekarang|pn|part\s*number|nomor part|ass[ym]|assembly|lengkap|satu|set|dong|cuy|ya)\b/g, ' ')
  .replace(/\s+/g, ' ').trim();

export function assemblyRequest(query: string, history: Message[], model: UnitModel) {
  const latest = query.split('\nLanjutan teknisi: ').at(-1)!.trim();
  const prior = history.filter(m => m.role === 'user').slice(-3).reverse();
  const explicit = asksPn(latest) || price(latest);
  if (!explicit && !price(prior[0]?.content ?? '')) return;
  let name = subject(latest, model);
  let size = latest.match(capacity)?.[1];
  if (!name) {
    if (!explicit && !size && !/\b(?:list|daftar|semua|varian)\b/i.test(latest)) return;
    for (const { content } of prior) {
      name = subject(content, model).replace(/^(?:(?:berat|bobot|apa|cara (?:kerja|cek)|fungsi|letak|gambar|spesifikasi|spek|specs?|standard?|dimensi|ukuran) )+| piro$/g, '');
      size ??= content.match(capacity)?.[1];
      if (name || !price(content)) break;
    }
  }
  const pair = name.replace(/^oke? /, '').split(/\s+(?:sm|sama|dan|and|&|\+)\s+/);
  const oil = price(latest) && /^(?:oli (?:mesin|engine)|engine oil)$/.test(name);
  if (!oil && !['ZX200-5G', 'ZX138MF-5G', 'ZX48U-5A'].includes(model)) return;
  const [pumpName, pumpPattern] = mainPump;
  const combined = !size && price(latest) && pair.length === 2 && pair.some(part => pumpName.test(part));
  const motorName = combined ? pair.find(part => !pumpName.test(part)) ?? '' : name;
  const motor = /^(?:(travel|swing) motor|motor (travel|swing))$/.exec(motorName);
  const drive = (motor?.[1] ?? motor?.[2])?.toUpperCase();
  const pattern = oil ? oilPattern : drive ? `MOTOR[- ;,]OIL|MOTOR[- ;,]${drive}|${drive}[- ;,]MOTOR` : items.find(([re]) => re.test(name))?.[1];
  if (!pattern || (combined && !drive) || (size && pattern !== 'BUCKET')) return;
  return { oil, pattern: combined ? `${pattern}|${pumpPattern}` : pattern, combined, drive, showAll: asksPn(latest) || /\b(?:semua|all)\b/i.test(latest), size: size?.replace(',', '.'), reman: /\breman/i.test(latest), price: price(latest) || !asksPn(latest) };
}

type Row = { id: number; content: string; metadata: { Model: string; Kategori: string } };
type Request = NonNullable<ReturnType<typeof assemblyRequest>>;
type Item = { pairedMotor?: string; pn: string; label: string; catalog: boolean; promoCylinder?: boolean; listed?: boolean; normal?: string; family?: string; promo?: string; condition?: string };

function matchesMotor(drive: string, name: string, section: string): boolean {
  const normalized = name.replace(/\s*\((?:for assembly of machine|for transportation|\d+\/\d+)\)$/i, '')
    .replace(/[-;,()]/g, ' ').replace(/\s+/g, ' ').trim().replace(/ (?:ASSY|ASM|ASSEMBLY)$/, '');
  if (normalized === `${drive} MOTOR` || normalized === `MOTOR ${drive}` || normalized === `MOTOR OIL ${drive}`) return true;
  if (normalized !== 'MOTOR OIL') return false;
  const title = section.split(' + ')[0].replace(/\s*\(\d+\/\d+\)$/, '');
  return title === `${drive} DEVICE` || title === `MOTOR;OIL (${drive})` || title === `${drive} MOTOR`;
}

const catalogName = (item: string) => item.toUpperCase().replace(/\s*\[[^\]]*\]\s*$/, '').replace(/\*+/g, ' ')
  .replace(/\bASS'Y\b/g, 'ASSY').replace(/\s*\([^)]*\bSEE FIG\b[^)]*\)/, '').replace(/\s+/g, ' ').trim();

const rapi = (label: string) => label.replace(/(\d)M3\b/g, '$1 m³').replace(/[|\x60*<>[\]\\]/g, '').replace(/\s+/g, ' ').trim();

function labelFor(req: Request, name: string, section: string) {
  if (req.drive) return `${req.drive} MOTOR`;
  if (req.pattern === 'BUCKET' && /^(?:ROCK |K )?BUCKET\b/.test(section)) {
    return section.replace(/\s+\([A-Z]{1,3}\d{5,}.*$/, '').replace(/\)\(/g, ') (').replace(/(\d)\s*M3\b/g, '$1 m³');
  }
  if (/^CYL/.test(name) && /CYLINDER/.test(section)) return section;
  return name;
}

export async function findAssembly(req: Request, model: UnitModel) {
  const active = promoAktif();
  const categories = ['PARTS CATALOG', 'ENGINE PARTS CATALOG', ...(active || req.oil ? [PROMO_KATEGORI] : [])];
  const found = await assemblyRows(req, model, categories, active);
  return found.pns.length || active || req.oil ? found : assemblyRows(req, model, [PROMO_KATEGORI], active);
}

async function assemblyRows(req: Request, model: UnitModel, categories: string[], active: boolean) {
  const listOnly = categories.length === 1;
  const { data, error } = await sb().from('documents').select('id, content, metadata')
    .contains('metadata', { Model: model }).in('metadata->>Kategori', categories)
    .filter('content', 'imatch', `[|][[:blank:]*]*(${req.pattern})[[:blank:]|(]`).order('id').limit(50);
  if (error || !data) throw new Error('assembly lookup failed');
  const exact = new RegExp(`^(?:${req.pattern})(?:\\s+(?:ASSY|ASM|ASSEMBLY|LH|RH))?(?:\\s*\\(for (?:assembly of machine|transportation)\\))?$`, 'i');
  const pump = req.combined && new RegExp(`^(?:${mainPump[1]})(?: (?:ASSY|ASM|ASSEMBLY))?$`);
  const docs: Row[] = [];
  const nestedDocs: Row[] = [];
  const matches = new Map<string, Item>();
  const nested = new Map<string, Item>();
  const rows = (data as Row[]).filter(row => row.metadata?.Model === model && categories.includes(row.metadata.Kategori));
  rows.sort((a, b) => Number(a.metadata.Kategori === PROMO_KATEGORI) - Number(b.metadata.Kategori === PROMO_KATEGORI));
  for (const row of rows) {
    const promo = row.metadata.Kategori === PROMO_KATEGORI;
    const lines = (promo && !active ? tanpaHargaDb(row.content) : row.content).split(/\r?\n/);
    const section = lines[0].replace(/^Section:\s*/i, '').trim().toUpperCase();
    const header = lines.filter(l => /^(?:Section:|Model:|Kategori:|Document:|Parts List:|Periode Promo\s*:)/.test(l));
    const kept: string[] = [];
    const children: string[] = [];
    for (const line of lines) {
      const [pn, item] = line.split('|').slice(promo ? 0 : 1).map(c => c.trim());
      if (!item || !/^(?=.*\d)[A-Z0-9-]{4,}$/i.test(pn)) continue;
      const units = promo ? line.match(/\[Unit:\s*([^\]]+)\]/i)?.[1].toUpperCase().split(/\s*,\s*/) : undefined;
      const family = model.split('-')[0];
      const universalOil = req.oil && !units && /\b(?:SEMUA MODEL|ALL MODELS?|LUBRICANT & OIL ANALYSIS)\b/.test(section);
      const familyOnly = promo && !universalOil && !units?.includes(model);
      if (familyOnly && !(req.price && req.pattern === 'BUCKET' && units?.includes(family))) continue;
      const child = /^\*/.test(item);
      const name = catalogName(item).replace(model, '').trim();
      const known = matches.get(pn);
      const cylinder = promo && req.pattern.startsWith('CYL');
      const offer = promo ? line.match(/\|\s*(Rp\s?[\d.]+)\s*\|\s*\d{1,2}\s*%\s*\|\s*(Rp\s?[\d.]+)/i) : null;
      if (cylinder && !known?.catalog && !(req.price && offer && /\bREMAN\b/.test(section))) continue;
      const isPump = pump && pump.test(name);
      if (req.oil) {
        if (!oilName.test(name) || /\b(?:FILTER|ELEMENT|SENSOR|PUMP|KIT|COOLER)\b/.test(name)
          || !/\b(?:PAIL|DRUM|CAN|BOTTLE)\b|\b\d+(?:[.,]\d+)?\s*(?:L|LTR|LITERS?)\b/.test(name)) continue;
      } else if (req.drive && !isPump) {
        if (!matchesMotor(req.drive, name, promo ? '' : section) && !(promo && known?.catalog && name === 'MOTOR;OIL')) continue;
      } else if (!exact.test(name) && !(req.pattern === 'BUCKET' && /^BUCKET (?:HD )?\d+[.,]\d+(?:M3)?$/.test(name))) continue;
      const reman = /(?:PI|-R)$/i.test(pn) || /\bREMAN\b/i.test(section);
      const size = (promo ? name : section).match(capacity)?.[1].replace(',', '.');
      if (req.size && size !== req.size && !(promo && known?.catalog)) continue;
      if (child && !promo) {
        if (!nested.has(pn)) nested.set(pn, { pn, label: labelFor(req, name, section), catalog: true });
        children.push(line);
        continue;
      }
      const hit: Item = known ?? { pn, label: isPump ? name : labelFor(req, name, section), catalog: !promo,
        pairedMotor: req.combined ? `${req.drive} MOTOR` : undefined };
      if (promo && !req.oil) hit.normal = offer?.[1] ?? line.match(/\|\s*(Rp\s?[\d.]+)\s*\|/i)?.[1];
      if (cylinder && offer) {
        if (!hit.catalog) { hit.label = name; hit.promoCylinder = true; }
      }
      if (familyOnly && !hit.catalog) hit.family = family;
      if (listOnly && units?.includes(model)) hit.listed = true;
      if (reman) hit.condition = 'Reman';
      else if (/svc:D\b/.test(line)) hit.condition = /Dealer-only/i.test(line) ? 'Dealer-only' : 'svc:D';
      if (promo) hit.promo = line.match(/\|\s*\d{1,2}\s*%\s*\|\s*(Rp\s?[\d.]+)/i)?.[1];
      matches.set(pn, hit);
      kept.push(line);
    }
    if (kept.length) docs.push({ ...row, content: [...header, ...kept].join('\n') });
    else if (children.length) nestedDocs.push({ ...row, content: [...header, ...children].join('\n') });
  }
  if (!matches.size && nested.size) {
    nested.forEach((item, pn) => matches.set(pn, item));
    docs.push(...nestedDocs);
  }
  registerEvidence(docs);
  return { evidence: docs.map(row => evidenceDocument(row)), pns: [...matches.keys()], items: [...matches.values()] };
}

export const pnDicek = (items: Item[]): string[] =>
  [...new Set(items.flatMap(item => [item.pn.toUpperCase(), pnTanpaAkhiran(item.pn) ?? []].flat()))];

const kataNama = (nama: string): string[] => nama.toUpperCase().match(/[A-Z]{4,}/g) ?? [];
const barangSama = (toko: string, label: string): boolean => kataNama(label).some(w => kataNama(toko).includes(w));

export function tambahVarian(items: Item[], web: HasilWeb): Item[] {
  const out: Item[] = [];
  const tercatat = new Set(items.map(item => item.pn.toUpperCase()));
  for (const item of items) {
    out.push(item);
    const asal = item.pn.toUpperCase();
    for (const found of [...web.get(asal) ?? [], ...web.get(pnTanpaAkhiran(asal) ?? '') ?? []]) {
      const pn = found.pn.toUpperCase();
      if (tercatat.has(pn) || pn.replace(/-/g, '') === asal.replace(/-/g, '') || !(pnTanpaAkhiran(pn) || barangSama(found.nama, item.label))) continue;
      tercatat.add(pn);
      out.push({ pn, pairedMotor: item.pairedMotor, label: item.label, catalog: item.catalog, listed: item.listed, family: item.family,
        condition: /\d-?(?:PI|RMI)$/.test(pn) ? 'Reman' : undefined });
      web.set(pn, [found]);
    }
  }
  return out;
}

export function assemblyPriceTable(items: Item[], web: HasilWeb, lang: Lang, showAll: boolean) {
  const en = lang === 'en';
  const priced = items.filter(item => item.promo || item.normal || web.get(item.pn.toUpperCase())?.length);
  const motor = items[0]?.pairedMotor;
  const status: string[] = [];
  if (motor) {
    for (const name of ['MAIN PUMP', motor]) {
      if (!priced.some(item => (item.label === motor ? motor : 'MAIN PUMP') === name)) {
        status.push(`${name}: ${en ? 'price unverified' : 'harga belum terverifikasi'}.`);
      }
    }
    status.push(en ? 'Confirm the variant by unit S/N.' : 'Pastikan varian sesuai S/N unit.');
  }
  const tanpaHarga = priced.length ? items.filter(item => !priced.includes(item) && web.get(item.pn.toUpperCase()) !== null) : [];
  const display = !priced.length && (!motor || showAll) ? items : showAll ? items.filter(item => !tanpaHarga.includes(item)) : priced;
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
    const label = rapi(item.label);
    const note = [item.condition, item.family, item.promoCylinder || item.listed ? (en ? 'Confirm serial number' : 'Cek S/N unit') : !item.catalog && (en ? 'Fit unverified' : 'Kecocokan belum terverifikasi')].filter(Boolean).join(', ');
    const cells = ['`' + item.pn + '`', label + (note ? ' · ' + note : ''), price];
    if (hasPromo) cells.push(item.promo ?? '—');
    lines.push(row(cells));
  }
  const source = en ? 'Price source: Hexindoparts.com' : 'Sumber harga: Hexindoparts.com';
  const failed = items.filter(item => web.get(item.pn.toUpperCase()) === null && !display.includes(item)).length;
  const pending = !failed ? '' : en ? `\n\nPrice lookup failed for ${failed} other variants.` : `\n\nHarga ${failed} varian lain gagal dicek.`;
  const perLabel = new Map<string, string[]>();
  if (showAll) for (const item of tanpaHarga) {
    const nama = rapi(item.label) + (item.condition ? ' · ' + item.condition : '');
    perLabel.set(nama, [...(perLabel.get(nama) ?? []), '`' + item.pn + '`']);
  }
  const lain = !perLabel.size ? '' : (en ? '\n\nOther catalog PNs, online price not available:\n' : '\n\nPN lain di katalog, harga online Belum tersedia:\n')
    + [...perLabel].map(([nama, pns]) => `- ${pns.join(', ')} ${nama}`).join('\n');
  return [display.length ? tandaiPromo(lines.join('\n')) : '', source + pending + lain, ...status].filter(Boolean).join('\n\n');
}
