import type { EvidenceDocument } from './evidence';
import { tighteningTorqueRows } from './tightening';
import { manualTestPoints } from './rag/terms';
export function repairWeightRows(content: string): string {
  return content.replace(/(\d)[ \t]*\r?\n[ \t]*(MPa|kPa|bar|psi|mm|rpm|mV|V|mA|°C|N·m)(?=[ \t]*(?:[).,;]|$))/gim, '$1 $2')
    .replace(/\b(weight[ \t]*:[ \t]*)(\d+(?:\.\d+)?)[ \t]*\r?\n(?:[a-z][a-z ,'-]*(?:\(\d+\)[a-z ,'-]*)?\r?\n)?[ \t]*kg[ \t]*\((\d+(?:\.\d+)?)\s*lb\)/gi,
    (raw, prefix, kg, lb) => {
      const pounds = Number(kg) * 2.20462;
      if (!pounds || Math.abs(pounds - Number(lb)) > Math.max(0.55, pounds * 0.05)) return raw;
      const column = raw.split(/\r?\n/).slice(1, -1).join(' ');
      return prefix + kg + ' kg (' + lb + ' lb)' + (column ? '\n' + column : '');
    });
}

const COMPONENT = /\b(?:travel (?:device|motor)|swing (?:device|motor)|hst motor|main pump|pilot solenoid|solenoid valve|engine oil|boom cylinder|arm cylinder|bucket cylinder|undercarriage)\b/i;

const MEASUREMENT = /(?<![\w.,+±/−-])([+−-]?(?:\d{1,3}(?: \d{3})+|\d+)(?:[.,]\d+)*)(?:\s*([–—~～±-]|to|sampai|hingga)\s*([+−-]?(?:\d{1,3}(?: \d{3})+|\d+)(?:[.,]\d+)*))?\s*(MPa|kPa|bar|psi|kgf\s*[·⋅.-]\s*m|lbf\s*[·⋅.-]\s*ft|kg|mm|L\/min|L|Ω|ohms?|N\s*[·⋅.-]?\s*m|rpm|min[⁻−-][¹1]|volts?|V|mV|mA|Ah|A|°C)(?![\w/²³])/gi;
const html = (s: string) => s.replace(/<\/t[dh]>\s*<t[dh]\b[^>]*>/gi, '  ').replace(/<[^>]+>/g, ' ');
const NOMOR_ITEM_RE = /\bitems?\s+(?:no\.?\s*)?\d+[A-Z]?(?:\s*(?:,|&|\/|dan|and)\s*\d+[A-Z])*(?![\w.])/gi;
const plainMeasurement = (s: string) => s.replace(/[*`_]/g, ' ').replace(NOMOR_ITEM_RE, ' ').replace(/\.{3,}/g, ' ').replace(/[\u00a0\u202f]/g, ' ');
const numberKey = (s: string) => s.replace(/ /g, '').replace('−', '-').replace(/^\+/, '').replace(/,(?!\d{3}$)/, '.').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
const unitKey = (s: string) => s.toLowerCase().replace(/[\s·⋅.-]/g, '').replace(/^volts?$/, 'v').replace(/^ohms?$/, 'ω').replace(/^min[⁻−]?[¹1]$/, 'rpm').replace(/^[ºo]c$/, '°c');
const measurementKey = (m: RegExpMatchArray) => [numberKey(m[1]), m[3] ? (m[2] === '±' ? '±' : '') + numberKey(m[3]) : '', unitKey(m[4])].join('|');

export const measurementKeys = (text: string): string[] => [...plainMeasurement(text).matchAll(MEASUREMENT)].map(measurementKey);

const ATTRIBUTE_PATTERNS: Array<[string, RegExp]> = [
  ['torque', /\b(?:torque|torsi|tightening)\b/i],
  ['bore', /\b(?:bore|diameter silinder)\b/i],
  ['stroke', /\b(?:stroke|langkah piston)\b/i],
  ['wrench', /\b(?:wrench|ukuran kunci)\b/i],
  ['diameter', /\bdiameter\b/i],
  ['clearance', /\b(?:clearance|celah)\b/i],
  ['resistance', /\b(?:resistance|resistan\w*|hambatan)\b/i],
  ['voltage', /\b(?:voltage|tegangan)\b/i],
  ['pressure', /\b(?:pressure|tekanan)\b/i],
  ['weight', /\b(?:weight|berat)\b/i],
];
const controlPosition = (line: string) => {
  const neutral = /\bneutral\b/i.test(line);
  const full = /\b(?:full stroke|tuas penuh)\b/i.test(line);
  return neutral === full ? undefined : neutral ? 'neutral' : 'full stroke';
};
type MeasurementScope = { component: string | undefined; points: string[]; attribute?: string; position?: string };
const measurementScope = (line: string): MeasurementScope => ({
  component: COMPONENT.exec(line)?.[0].toLowerCase(),
  points: manualTestPoints(line),
  attribute: ATTRIBUTE_PATTERNS.find(([, pattern]) => pattern.test(line))?.[0],
  position: controlPosition(line),
});

function scopeAgrees(expected: MeasurementScope, source: MeasurementScope): boolean {
  return !(expected.component && source.component && expected.component !== source.component)
    && !(expected.attribute && source.attribute && expected.attribute !== source.attribute)
    && !(expected.position && source.position && expected.position !== source.position)
    && expected.points.every(point => {
      const type = point.split(' ')[0];
      return !source.points.some(p => p.startsWith(type + ' ')) || source.points.includes(point);
    });
}

const manualFor = (doc: EvidenceDocument, model: string) => (!doc.model || doc.model === model)
  && !/catalog|katalog|promo|oh package|hexindoparts|eksternal/i.test(doc.source ?? '');

const DIMENSIONS: Array<[string, RegExp]> = [
  ['length', /\b(?:undercarriage length|panjang undercarriage)\b/i],
  ['width', /\b(?:undercarriage width|lebar undercarriage)\b/i],
  ['centers', /\b(?:distance between tumblers|sprocket center to idler? center|jarak antar tumbler|track length on ground)\b/i],
  ['height', /\b(?:track height|tinggi track)\b/i],
  ['gauge', /\btrack gauge\b/i],
];
const dimension = (line: string) => DIMENSIONS.find(([, re]) => re.test(line))?.[0];
const VARIANT = /\bZX\d+[A-Z]*(?:-\d+[A-Z]*)?\b/gi;
const variants = (line: string) => line.toUpperCase().match(VARIANT) ?? [];

function dimensionCheck(docs: readonly EvidenceDocument[], model: string) {
  const rows: { label: string; models: string[]; values: string[] }[] = [];
  const labels = new Set<string>();
  for (const doc of docs) {
    if (!manualFor(doc, model)) continue;
    const lines = doc.content.split(/\r?\n/).map(s => s.trim());
    const add = (label: string | undefined, models: string[], values: string[]) => {
      if (!label) return;
      labels.add(label);
      if (models.length < 2 || new Set(models).size !== models.length || values.length !== models.length) return;
      rows.push({ label, models, values: values.map(numberKey) });
    };
    const table = lines.indexOf('Dimensions Table:');
    if (table >= 0) {
      const millimeters = lines.slice(0, table).some(s => /^All dimensions in mm\b/i.test(s));
      const models = millimeters ? variants(lines[table + 1] ?? '') : [];
      for (const line of lines.slice(0, table)) {
        const ref = /^([A-Z])\s*=/.exec(line);
        if (!ref) continue;
        const row = lines.slice(table + 2).find(s => s.startsWith(ref[1] + ' '));
        const values = row?.split(/\s{2,}/).slice(1) ?? [];
        add(dimension(line), models, values.every(v => /^(?:\d+|\d{1,3} \d{3}|—)$/.test(v)) ? values : []);
      }
    }
    const start = lines.indexOf('Model');
    if (start < 0) continue;
    const models: string[] = [];
    let i = start + 1;
    while (lines[i] && variants(lines[i])[0] === lines[i]) models.push(lines[i++]);
    for (; i < lines.length; i++) {
      if (lines[i] !== 'mm') continue;
      const label = dimension(lines[i - 1]);
      const values: string[] = [];
      while (/^\d+$/.test(lines[i + 1])) values.push(lines[++i]);
      add(label, models, values);
    }
  }

  let columns: string[][] = [];
  return (line: string) => {
    const cells = line.split('|');
    const names = variants(line);
    if (cells.length === 1) columns = [];
    else if (names.length && !measurementKeys(line).length) columns = cells.map(variants);
    const boundary = /\||[.!?;]\s+|(?<=mm)(?:,\s*|\s+(?:dan|and)\s+)/i;
    return (m: RegExpMatchArray, cell: number): boolean | undefined => {
      if (unitKey(m[4]) !== 'mm' || !labels.size) return undefined;
      const before = m.input!.slice(0, m.index).split(boundary).at(-1);
      const after = m.input!.slice(m.index!).split(boundary, 1)[0];
      const clause = before + ' ' + after;
      const context = cells.length > 1 && !/[a-z]/i.test(clause.replace(VARIANT, '').replace(/mm/gi, '')) ? line : clause;
      const local = DIMENSIONS.filter(([, re]) => re.test(context));
      if (local.length > 1) return false;
      const label = local[0]?.[0];
      const value = numberKey(m[1]);
      if (!(label && labels.has(label)) && !rows.some(row => row.values.includes(value))) return undefined;
      if (!label && /[a-z]/i.test(line.replace(VARIANT, '').replace(/mm/gi, ''))) return false;
      const column = columns.length ? columns[cell] : (names.length ? names : [model]);
      if (!column?.length || (!columns.length && column.length !== 1) || m[3] || (columns.length && cells.length !== columns.length)) return false;
      if (columns.length && variants(cells[cell]).some(name => name !== column[0])) return false;
      return rows.some(row => (!label || label === row.label) && column.every(name => row.values[row.models.indexOf(name)] === value));
    };
  };
}

function petaUkuran(docs: readonly EvidenceDocument[], model: string): Map<string, MeasurementScope[]> {
  const known = new Map<string, MeasurementScope[]>();
  const record = (key: string, scope: MeasurementScope) => {
    const list = known.get(key) ?? [];
    list.push(scope);
    known.set(key, list);
  };
  for (const doc of docs) {
    if (!manualFor(doc, model)) continue;
    const heading = measurementScope(doc.section ?? '');
    const rows = repairWeightRows(doc.content).replace(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi, row => `\n${row.replace(/\r?\n/g, ' ')}\n`).split('\n');
    for (const raw of rows) {
      const line = plainMeasurement(html(raw));
      const local = measurementScope(line);
      const scope = { ...local, component: local.component ?? heading.component, points: local.points.length ? local.points : heading.points };
      for (const match of line.matchAll(MEASUREMENT)) record(measurementKey(match), scope);
    }
    for (const row of tighteningTorqueRows(doc.content)) {
      const scope = measurementScope(row.location);
      for (const [value, unit, attribute] of [[row.torque, 'nm', 'torque'], [row.boltDiameter, 'mm', 'diameter'], [row.wrenchSize, 'mm', 'wrench'], [row.kgfM, 'kgfm', 'torque'], [row.lbfFt, 'lbfft', 'torque']]) {
        if (value) record(`${numberKey(value)}||${unit}`, { ...scope, attribute });
      }
    }
  }
  return known;
}

const reportedReading = (segment: string) => /\b(?:hasil\s+(?:ukur|pengukuran|cek)|terbaca|dilaporkan|you measured|your (?:reading|measurement)|reported reading)\b/i.test(segment)
  && !STANDAR_RE.test(segment);

export function guardMeasurements(docs: readonly EvidenceDocument[], model: string, userInput: string, lang: 'id' | 'en') {
  const known = petaUkuran(docs, model);
  const dimensions = dimensionCheck(docs, model);
  const observed = new Set([...plainMeasurement(userInput).matchAll(MEASUREMENT)].map(measurementKey));
  const query = measurementScope(userInput);
  const unverified = lang === 'en' ? 'value not verified against the manual' : 'nilai belum terverifikasi di manual';

  return (line: string): { text: string; withheld: number } => {
    const verify = dimensions(line);
    let cell = 0;
    const perLine = measurementScope(line);
    const scope = { component: perLine.component ?? query.component, points: perLine.points.length ? perLine.points : query.points, position: perLine.position ?? query.position };
    let withheld = 0;
    const segments = line.split(/(\||(?<=[.!?])(?=\s+[A-Z]))/);
    const text = segments.map(segment => {
      if (segment === '|') { cell++; return segment; }
      const local = measurementScope(segment);
      const expected = { component: local.component ?? scope.component, points: local.points.length ? local.points : scope.points,
        position: local.position ?? scope.position, attribute: local.attribute ?? perLine.attribute };
      const submitted = reportedReading(segment);
      const values = [...plainMeasurement(segment).matchAll(MEASUREMENT)];
      const unknown = values.filter(m => {
        const key = measurementKey(m);
        return !(submitted && observed.has(key)) && !(verify(m, cell) ?? known.get(key)?.some(source => scopeAgrees(expected, source)));
      });
      if (!unknown.length) return segment;
      withheld += unknown.length;
      const lead = /^\s*(?:(?:[-*+]\s+|\d+\.\s+))?/.exec(segment)?.[0] ?? '';
      const tail = /\s*$/.exec(segment)?.[0] ?? '';
      const warning = /⚠|\b(?:peringatan|bahaya|jangan|hati-hati|caution|warning|danger|never|do not)\b/i.test(segment);
      if (warning) return lang === 'en' ? ' ⚠ Stop. Verify this warning in the manual before proceeding. ' : ' ⚠ Hentikan dulu. Periksa peringatan di manual sebelum melanjutkan. ';
      return lead + unverified + tail;
    }).join('');
    return { text, withheld };
  };
}

const ANGKA_RE = /(?<![\w.,])[−-]?\d+(?:[.,]\d+)*(?: \d{3}(?![\d.,]))*/g;
const SATUAN_RE = /(?<![A-Za-z])(?:MPa|kPa|bar|psi|kgf\s*[·⋅.-]?\s*m|lbf?\s*[·⋅.-]?\s*ft|kg|mm|L\/min|L|Ω|ohms?|N\s*[·⋅.-]?\s*m|rpm|min\s*[⁻−-]\s*[¹1]|volts?|V|mV|mA|Ah|A|[°ºo]\s?C)(?![A-Za-z²³])/g;
const BARIS_PART_RE = /(?<![\w-])(?:\d{7}|[A-Z]{1,2}\d{6}|\d{5}-\d{5})(?![\w-])/;
const STANDAR_RE = /\b(?:standar\w*|normal|spesifikasi|specification|rated|target|setel\w*)\b/i;
const JARAK_SATUAN = 40;

function ejaanAngka(angka: string): string[] {
  const polos = angka.replace('−', '-');
  const ribuan = /^\d{1,3}(?:[., ]\d{3})+$/.test(polos) ? [String(Number(polos.replace(/[., ]/g, '')))] : [];
  const desimal = Number(polos.replace(/ /g, '').replace(/,/g, '.'));
  return Number.isFinite(desimal) ? [String(desimal), ...ribuan] : ribuan;
}

interface BarisBukti { angka: Set<string>; satuan: Set<string> }

function barisBukti(doc: EvidenceDocument): BarisBukti[] {
  return repairWeightRows(doc.content).replace(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi, row => `\n${row.replace(/\r?\n/g, ' ')}\n`).split('\n').map(html).map(plainMeasurement).map(teks => ({
    angka: new Set((teks.match(ANGKA_RE) ?? []).flatMap(ejaanAngka)),
    satuan: new Set((teks.match(SATUAN_RE) ?? []).map(unitKey)),
  }));
}

function adaDiManual(angka: string[], satuan: string, manual: BarisBukti[][]): boolean {
  const cari = angka.map(ejaanAngka);
  return manual.some(baris => baris.some((b, i) => cari.every(e => e.some(n => b.angka.has(n)))
    && (b.satuan.size ? b.satuan.has(satuan) : baris.slice(Math.max(0, i - JARAK_SATUAN), i + 3).some(x => x.satuan.has(satuan)))));
}

export function auditMeasurements(answer: string, docs: readonly EvidenceDocument[], model: string, userInput = ''): { checked: number; supported: number; unknown: number; asing: string[] } {
  const known = petaUkuran(docs, model);
  const dimensions = dimensionCheck(docs, model);
  const manual = docs.filter(d => manualFor(d, model)).map(barisBukti);
  const teknisi = new Set([...plainMeasurement(userInput).matchAll(MEASUREMENT)].map(measurementKey));
  const asing: string[] = [];
  let checked = 0;
  for (const raw of answer.split('\n')) {
    const line = plainMeasurement(BARIS_PART_RE.test(raw) ? raw.replace(/^\s*\|?\s*`?\d+A`?\s*\|/, '|') : raw);
    const verify = dimensions(line);
    const scope = measurementScope(line);
    for (const m of line.matchAll(MEASUREMENT)) {
      const angka = m[3] ? [m[1], m[3]] : [m[1]];
      if (reportedReading(line) && teknisi.has(measurementKey(m))) continue;
      checked++;
      const tertulis = known.get(measurementKey(m));
      const cell = line.slice(0, m.index).split('|').length - 1;
      if (!(verify(m, cell) ?? (tertulis ? tertulis.some(sumber => scopeAgrees(scope, sumber)) : adaDiManual(angka, unitKey(m[4]), manual)))) asing.push(m[0]);
    }
  }
  return { checked, supported: checked - asing.length, unknown: asing.length, asing };
}
