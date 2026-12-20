import type { EvidenceDocument } from './evidence';
import { normalizeTighteningText, tighteningTorqueRows } from './tightening';
import { manualTestPoints } from './rag/terms';
interface GroundingClaim {
  component: string; attribute: string; value: string; unit: string; model: string;
  condition?: string; variant?: string; document_id?: string | number; section?: string;
}
const normalize = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/[`*]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function repairWeightRows(content: string): string {
  // PDF line wrapping may put a standalone unit on the following line.
  // Never join through blank lines, table separators or a new row of data.
  return content.replace(/(\d)[ \t]*\r?\n[ \t]*(MPa|kPa|bar|psi|mm|rpm|mV|V|mA|°C|N·m)(?=[ \t]*(?:[).,;]|$))/gim, '$1 $2')
    .replace(/\b(weight[ \t]*:[ \t]*)(\d+(?:\.\d+)?)[ \t]*\r?\n(?:[a-z][a-z ,'-]*(?:\(\d+\)[a-z ,'-]*)?\r?\n)?[ \t]*kg[ \t]*\((\d+(?:\.\d+)?)\s*lb\)/gi,
    (raw, prefix, kg, lb) => {
      const pounds = Number(kg) * 2.20462;
      if (!pounds || Math.abs(pounds - Number(lb)) > Math.max(0.55, pounds * 0.05)) return raw;
      const column = raw.split(/\r?\n/).slice(1, -1).join(' ');
      return prefix + kg + ' kg (' + lb + ' lb)' + (column ? '\n' + column : '');
    });
}

export function groundClaim(claim: GroundingClaim, docs: readonly EvidenceDocument[]): { status: 'supported' | 'missing' | 'unknown'; document_ids: Array<string | number | null> } {
  if (!claim.component || !claim.attribute || !claim.unit) return { status: 'unknown', document_ids: [] };
  const hits = docs.filter(d => (!d.model || d.model === claim.model)
    && (claim.document_id === undefined || d.document_id === claim.document_id)
    && (!claim.section || normalize(d.section ?? '') === normalize(claim.section)));
  const measurement = new RegExp(`(?:^|[^\\d.,])${escape(claim.value)}\\s*${escape(claim.unit)}(?![a-z/])`, 'i');
  const matched = hits.filter(d => {
    const heading = normalize(d.section ?? '');
    const content = repairWeightRows(d.content);
    const rows = content.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) ?? content.split('\n');
    const context = normalize(`${d.section ?? ''} ${rows.filter(row => !/\d+(?:[.,]\d+)?\s*(?:MPa|kPa|bar|psi|kg|mm|L|Ω|Nm|N·m|rpm)/i.test(row)).join(' ')}`);
    return rows.some(raw => {
      const row = normalize(raw);
      return measurement.test(row) && (row.includes(normalize(claim.component)) || heading.includes(normalize(claim.component)))
        && (row.includes(normalize(claim.attribute)) || heading.includes(normalize(claim.attribute)) || context.includes(normalize(claim.attribute)))
        && (!claim.condition || row.includes(normalize(claim.condition)))
        && (!claim.variant || row.includes(normalize(claim.variant)) || heading.includes(normalize(claim.variant)));
    });
  });
  return { status: matched.length ? 'supported' : hits.length ? 'unknown' : 'missing', document_ids: matched.map(d => d.document_id) };
}
const COMPONENT = /\b(?:travel (?:device|motor)|swing (?:device|motor)|hst motor|main pump|pilot solenoid|solenoid valve|engine oil|boom cylinder|arm cylinder|bucket cylinder|undercarriage)\b/i;

export function auditMeasurements(answer: string, docs: readonly EvidenceDocument[], model: string): { checked: number; supported: number; unknown: number } {
  let checked = 0, supported = 0;
  const attr = /weight|berat|bore|diameter|stroke|pressure|tekanan|resistance|resistansi|capacity|kapasitas|refill|change|length|panjang|torque|torsi|wrench|kunci/i;
  const canonicalAttribute = (value: string) => {
    const lower = value.toLowerCase();
    return ({ berat: 'weight', tekanan: 'pressure', resistansi: 'resistance', kapasitas: 'capacity',
      panjang: 'length', torsi: 'torque', kunci: 'wrench' }[lower] ?? lower);
  };
  const rows = docs.flatMap(doc => doc.model === model ? tighteningTorqueRows(doc.content) : []);
  let activeComponent = '';
  let activeAttribute = '';
  for (const row of answer.split('\n')) {
    const foundComponent = COMPONENT.exec(row)?.[0];
    if (foundComponent) activeComponent = foundComponent;
    const foundAttribute = attr.exec(row)?.[0];
    if (foundAttribute) activeAttribute = foundAttribute;
    for (const m of plainMeasurement(row).matchAll(MEASUREMENT)) {
      checked++;
      const claimComponent = foundComponent ?? activeComponent;
      const attribute = canonicalAttribute(foundAttribute ?? activeAttribute);
      const componentKey = normalizeTighteningText(claimComponent);
      const tableRow = componentKey ? rows.find(item => normalizeTighteningText(item.location).includes(componentKey)) : undefined;
      const unit = unitKey(m[4]);
      const tableSupported = !!tableRow && ((unit === 'nm' && attribute === 'torque' && m[1] === tableRow.torque)
        || (unit === 'kgfm' && attribute === 'torque' && m[1] === tableRow.kgfM)
        || (unit === 'lbfft' && attribute === 'torque' && m[1] === tableRow.lbfFt)
        || (unit === 'mm' && attribute === 'diameter' && m[1] === tableRow.boltDiameter)
        || (unit === 'mm' && attribute === 'wrench' && m[1] === tableRow.wrenchSize));
      if (tableSupported || groundClaim({ component: claimComponent, attribute,
        value: m[0].slice(0, -m[4].length).trim(), unit: m[4], model }, docs).status === 'supported') supported++;
    }
  }
  return { checked, supported, unknown: checked - supported };
}

const MEASUREMENT = /(?<![\w.,+±/−-])([+−-]?\d+(?:[.,]\d+)*)(?:\s*([–—~～±-]|to|sampai|hingga)\s*([+−-]?\d+(?:[.,]\d+)*))?\s*(MPa|kPa|bar|psi|kgf\s*[·⋅.-]\s*m|lbf\s*[·⋅.-]\s*ft|kg|mm|L\/min|L|Ω|ohms?|N\s*[·⋅.-]?\s*m|rpm|min[⁻−-][¹1]|volts?|V|mV|mA|Ah|A|°C)(?![\w/²³])/gi;
const html = (s: string) => s.replace(/<\/t[dh]>\s*<t[dh]\b[^>]*>/gi, ' ').replace(/<[^>]+>/g, ' ');
const plainMeasurement = (s: string) => s.replace(/[*`_]/g, ' ').replace(/\u00a0/g, ' ');
const numberKey = (s: string) => s.replace('−', '-').replace(/^\+/, '').replace(/,(?!\d{3}$)/, '.').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
const unitKey = (s: string) => s.toLowerCase().replace(/[\s·⋅.-]/g, '').replace(/^volts?$/, 'v').replace(/^ohms?$/, 'ω').replace(/^min[⁻−]?[¹1]$/, 'rpm');
const measurementKey = (m: RegExpMatchArray) => [numberKey(m[1]), m[3] ? (m[2] === '±' ? '±' : '') + numberKey(m[3]) : '', unitKey(m[4])].join('|');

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

export function guardMeasurements(docs: readonly EvidenceDocument[], model: string, userInput: string, lang: 'id' | 'en') {
  const known = new Map<string, MeasurementScope[]>();
  const record = (key: string, scope: MeasurementScope) => {
    const list = known.get(key) ?? [];
    list.push(scope);
    known.set(key, list);
  };
  for (const doc of docs) {
    if ((doc.model && doc.model !== model) || /catalog|katalog|promo|oh package|hexindoparts|eksternal/i.test(doc.source ?? '')) continue;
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
  const observed = new Set([...plainMeasurement(userInput).matchAll(MEASUREMENT)].map(measurementKey));
  const query = measurementScope(userInput);
  const unverified = lang === 'en' ? 'value not verified against the manual' : 'nilai belum terverifikasi di manual';

  return (line: string): { text: string; withheld: number } => {
    const perLine = measurementScope(line);
    const scope = { component: perLine.component ?? query.component, points: perLine.points.length ? perLine.points : query.points, position: perLine.position ?? query.position };
    let withheld = 0;
    const segments = line.split(/(\||(?<=[.!?])(?=\s+[A-Z]))/);
    const text = segments.map(segment => {
      const local = measurementScope(segment);
      const expected = { component: local.component ?? scope.component, points: local.points.length ? local.points : scope.points,
        position: local.position ?? scope.position, attribute: local.attribute ?? perLine.attribute };
      const submitted = /\b(?:hasil\s+(?:ukur|pengukuran|cek)|terbaca|dilaporkan|you measured|your (?:reading|measurement)|reported reading)\b/i.test(segment)
        && !/\b(?:standar\w*|normal|spesifikasi|specification|rated|target|setel\w*)\b/i.test(segment);
      const values = [...plainMeasurement(segment).matchAll(MEASUREMENT)];
      const unknown = values.filter(m => {
        const key = measurementKey(m);
        return !(submitted && observed.has(key)) && !known.get(key)?.some(source => scopeAgrees(expected, source));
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
