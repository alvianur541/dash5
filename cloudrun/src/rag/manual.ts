import type { ManualTopic } from '../question';
import { evidenceDocument, evidenceFor, registerEvidence } from '../evidence';
import { capRerankPayload, computeConfidence, rerankDocs } from './rerank';
import { RAGResult, type SearchResult, gatherCandidates, rankAndSelect, sb, wantsNumeric } from './retrieve';
import { sistemLain } from './motionFit';
import { SYMPTOM_RE, escapeLike, isFaultCode, isFrontAttachmentPinSpec, manualTerms, translateWorkshopQuery } from './terms';
import { aliasTargets, findGroupProcedures, mintaUnitUtuh, rapatkanSpasi, tanpaKomponenDalam, targetCadangan } from './prosedur';
import type { UnitModel } from '../types';
import { deps } from '../deps';


const TROUBLESHOOTING_KATEGORI_BY_MODEL: Record<string, string> = {
  'ZX200-5G': 'TROUBLESHOOTING',
  'KCM 60ZV': 'WORKSHOP MANUAL',
  'ZW140': 'TROUBLESHOOTING',
};

const DEFAULT_TROUBLESHOOTING_KATEGORI = 'TECHNICAL MANUAL';

export function getTroubleshootingKategori(model: string): string {
  return TROUBLESHOOTING_KATEGORI_BY_MODEL[model] ?? DEFAULT_TROUBLESHOOTING_KATEGORI;
}

export async function findManualTopic(topic: ManualTopic, model: string): Promise<RAGResult | null> {
  if (!topic.heading || !sb()) return null;
  try {
    const headings = topic.relatedHeading ? [topic.heading, topic.relatedHeading] : [topic.heading];
    const groups = await Promise.all(headings.map(async (heading, index) => {
      const sub = index ? topic.relatedSubheading : topic.subheading;
      const prefix = `Section: ${heading}`;
      const { data, error } = await sb().from('documents').select('id, content, metadata')
        .contains('metadata', { Model: model, Kategori: topic.kategori })
        .ilike('content', sub ? `${prefix}%\n### ${sub}%` : `${prefix}%`).limit(4);
      if (error) return [];
      return (data ?? []).filter((d: SearchResult) => d.metadata?.Model === model && d.metadata?.Kategori === topic.kategori
        && d.content.toLowerCase().startsWith(prefix.toLowerCase())
        && (topic.component !== 'make-up valve' || /make[- ]up valve/i.test(d.content)))
        .flatMap((d: SearchResult) => {
          if (!sub) return [d];
          const start = d.content.toLowerCase().indexOf('\n### ' + sub.toLowerCase());
          if (start < 0) return [];
          const body = d.content.slice(start + 1).split(/\n#{1,3}\s/)[0].trim();
          if (!body.includes('\n') || (topic.component === 'make-up valve' && !/make[- ]up valve/i.test(body))) return [];
          const head = d.content.split('\n').filter(l => /^(Section|Model|Kategori|Document):/.test(l)).slice(0, 4);
          return [{ ...d, content: [...head, '', body].join('\n') }];
        });
    }));
    const rows: SearchResult[] = groups.flat();
    if (!rows.length) return null;
    registerEvidence(rows);
    return { hasResults: true, content: rows.map((d: SearchResult) => d.content).join('\n\n---\n\n'), confidence: groups.every(g => g.length) ? 'high' : 'medium',
      evidence: rows.map((d: SearchResult) => evidenceDocument(d)) };
  } catch {
    return null;
  }
}

export async function searchTechnicalManualMulti(
  queries: string[],
  model: string,
  topN = 4,
  forceKategori?: string,
): Promise<RAGResult> {
  if (!sb() || queries.length === 0) return { content: '', hasResults: false };
  queries = queries.map(manualTerms);

  const primaryQuery = queries[0].trim();
  const faultCode    = isFaultCode(primaryQuery);
  const strictFilter: Record<string, string> = forceKategori
    ? { Model: model, Kategori: forceKategori }
    : faultCode
      ? { Model: model, Kategori: getTroubleshootingKategori(model) }
      : { Model: model };

  let found = await gatherCandidates(queries, model, faultCode, strictFilter, !forceKategori);
  if (!found.allDocs.length && found.embedFailed && !deps().aborted?.()) {
    console.warn('[cari] gagal (%s), diulang sekali', found.embedError);
    await new Promise(r => setTimeout(r, 400));
    found = await gatherCandidates(queries, model, faultCode, strictFilter, !forceKategori);
  }
  const { rankedDocs, petikan, usedLooseFallback, embedFailed, embedError, msCari } = found;
  const dariMemori = found.allDocs.length ? [] : [...new Set(petikan.filter(p => !sistemLain(primaryQuery, `${p.judul} ${p.teks}`)).map(p => p.baris))].slice(0, 10);
  if (dariMemori.length) registerEvidence(dariMemori);
  const allDocs = dariMemori.length ? dariMemori.map(b => b.content) : found.allDocs;

  if (allDocs.length === 0) return { content: '', hasResults: false, ...(embedFailed ? { ragError: embedError } : {}) };

  return rankAndSelect(primaryQuery, allDocs, rankedDocs, wantsNumeric(primaryQuery), usedLooseFallback, topN, msCari, petikan);
}

const ENGINE_MANUAL_MODELS: ReadonlySet<string> = new Set<UnitModel>(['ZX48U-5A', 'ZX65USB-5A', 'ZX138MF-5G', 'ZX200-5G']);

export async function searchEngineManual(
  pCodes: string[],
  model: string,
  topN = 2,
): Promise<RAGResult> {
  if (!sb() || !ENGINE_MANUAL_MODELS.has(model) || pCodes.length === 0) {
    return { content: '', hasResults: false };
  }

  const filter = { Model: model, Kategori: 'ENGINE MANUAL' };
  const seen = new Set<string>();
  const allDocs: string[] = [];

  const kwSettled = await Promise.allSettled(
    pCodes.map(pCode =>
      sb().from('documents').select('id, content, metadata')
        .ilike('content', `%${escapeLike(pCode)}%`)
        .contains('metadata', filter)
        .limit(4),
    ),
  );

  for (const r of kwSettled) {
    if (r.status !== 'fulfilled') continue;
    for (const d of r.value.data ?? []) {
      if (!d?.content || seen.has(d.content)) continue;
      seen.add(d.content);
      registerEvidence([d]);
      allDocs.push(d.content);
    }
  }

  if (allDocs.length === 0) return { content: '', hasResults: false };

  const { docs: top, error: rerankErr, source } = await rerankDocs(pCodes[0], capRerankPayload(allDocs), topN);
  const { confidence, topScore } = computeConfidence(top, source);
  const effectiveConfidence = rerankErr && confidence === 'high' ? 'medium' : confidence;
  console.info('[confidence] em tier=%s%s topScore=%s pool=%d',
    effectiveConfidence, rerankErr ? ' (rerank GAGAL — skor semu)' : '', topScore.toFixed(2), top.length);
  return {
    content: top.map(t => t.content).join('\n\n---\n\n'),
    hasResults: top.length > 0,
    confidence: effectiveConfidence,
    topScore,
    evidence: top.map(t => ({ ...evidenceFor(t.content), score: t.score, score_source: source })),
    rerankSource: source,
    ...(rerankErr ? { ragError: rerankErr } : {}),
  };
}

const PERF_TOPICS: Array<{ re: RegExp; term: string }> = [
  { re: /cycle\s*time|waktu\s*siklus/i, term: 'Cycle Time' },
  { re: /\bdrift\b|turun\s+sendiri|melorot/i, term: 'Drift' },
  { re: /travel\s*speed|kecepatan\s*travel|track\s*revolution|putaran\s*track/i, term: 'Travel' },
  { re: /swing\s*speed|kecepatan\s*swing|swing\s*revolution|putaran\s*swing/i, term: 'Swing' },
];

const PERF_SECTION_RE = '^Section: (PERFORMANCE STANDARD|STANDARD - Operational Performance Standard)';
const PIN_SPEC_SECTION_RE = '^Section: MAINTENANCE STANDARD - FRONT ATTACHMENT PIN & BUSHING';

export async function findPerformanceStandard(model: string, topicText: string, have: string): Promise<string | null> {
  const pinSpec = model === 'ZX200-5G' && isFrontAttachmentPinSpec(topicText);
  const topic = pinSpec ? 'Pin and Bushing' : PERF_TOPICS.find(t => t.re.test(topicText))?.term;
  if (!topic || !sb()) return null;
  try {
    const { data } = await sb().from('documents').select('id, content, metadata')
      .contains('metadata', pinSpec ? { Model: model, Kategori: 'WORKSHOP MANUAL' } : { Model: model })
      .filter('content', 'imatch', pinSpec ? PIN_SPEC_SECTION_RE : PERF_SECTION_RE)
      .ilike('content', `%${escapeLike(topic)}%`)
      .limit(2);
    registerEvidence(data ?? []);
    const fresh = (data ?? []).filter((d: { content?: string }) => d?.content && !have.includes(d.content));
    if (!fresh.length) return null;
    console.info('[perf] %d tabel standar (%s) ditambahkan', fresh.length, topic);
    return fresh.map((d: { content: string }) => d.content).join('\n\n---\n\n');
  } catch {
    return null;
  }
}

const WEIGHT_Q_RE = /\b(?:berat\w*|weight|bobot|massa)\b/i;
const WEIGHT_STOP = new Set([
  'dan', 'dn', 'and', 'harga', 'harganya', 'hargany', 'price', 'berapa', 'brp', 'berat', 'beratnya', 'weight', 'bobot', 'massa', 'nya', 'kg', 'ton', 'unit', 'total', 'dari', 'untuk',
  'utk', 'yang', 'yg', 'itu', 'ini', 'ada', 'apa', 'the', 'of', 'saja', 'aja', 'kira', 'sekitar', 'cek', 'tolong', 'di',
  'pada', 'buat', 'assy', 'assembly', 'komponen', 'kah', 'sih', 'dong', 'ya', 'is', 'what', 'how', 'much', 'heavy',
]);
const WEIGHT_ID_EN: Record<string, string> = { pompa: 'pump', silinder: 'cylinder', kabin: 'cab', mesin: 'engine', rangka: 'frame', tangki: 'tank', transmisi: 'transmission' };

export function weightComponent(text: string): string | null {
  const m = WEIGHT_Q_RE.exec(text);
  if (!m) return null;
  const tokens = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(Boolean);
  const pick = (ws: string[]) => {
    const out: string[] = [];
    for (const w of ws) {
      if (WEIGHT_STOP.has(w) || /\d/.test(w)) { if (out.length) break; continue; }
      out.push(WEIGHT_ID_EN[w] ?? w);
      if (out.length === 3) break;
    }
    return out;
  };
  let words = pick(tokens(text.slice(m.index + m[0].length)));
  if (!words.length) words = pick(tokens(text.slice(0, m.index)).reverse()).reverse();
  return words.length ? words.join(' ') : null;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const SPEC_UNIT = '(?:MPa|kPa|bar|psi|kgf/cm|L/min|N·m|Nm|kgf·m|mm|cm3|cm³|mL|L|kg|rpm|min-1|min⁻¹|km/h|V|Ω|ohm|mA|Ah|A|°C|kW)';
const SPEC_ATTRS = [
  { re: /\brelief\b/i, line: 'relief[^\\n]{0,40}?pressure|relief valve set', word: 'relief' },
  { re: /\bcharg(?:e|ing)\b/i, line: 'charg(?:e|ing)[^\\n]{0,30}?pressure|low[- ]pressure relief', word: 'pressure' },
  { re: /\b(?:pressure|tekanan)\b/i, line: 'pressure', word: 'pressure' },
  { re: /\b(?:flow|debit|aliran)\b/i, line: 'flow rate|flow', word: 'flow' },
  { re: /\b(?:ampere|amper|amps?|ah|capacit(?:y|ies)|kapasitas)\b/i, line: 'capacity', word: 'capacit' },
  { re: /\b(?:torque|torsi)\b/i, line: 'torque|tightening', word: 'torque' },
  { re: /\b(?:speed|rpm|putaran|kecepatan)\b/i, line: 'speed|rpm', word: 'speed' },
  { re: /\b(?:voltage|tegangan)\b/i, line: 'voltage', word: 'voltage' },
  { re: /\b(?:resistance|resistansi|hambatan|tahanan)\b/i, line: 'resistance', word: 'resistance' },
  { re: /\b(?:current|arus)\b/i, line: 'current', word: 'current' },
  { re: /\b(?:temperature|suhu|temperatur)\b/i, line: 'temperature', word: 'temperature' },
  { re: /\b(?:clearance|celah)\b/i, line: 'clearance', word: 'clearance' },
  { re: /\bdisplacement\b/i, line: 'displacement', word: 'displacement' },
].map(a => ({ ...a, valueRe: new RegExp(`(?:${a.line})[^\\n]{0,80}?\\d[\\d.,±~\\-–]*\\s*${SPEC_UNIT}(?![a-z])`, 'gi') }));
const SPEC_ID_EN: Record<string, string> = { aki: 'battery', baterai: 'battery', accu: 'battery', pompa: 'pump', silinder: 'cylinder', tangki: 'tank', mesin: 'engine', klep: 'valve', katup: 'valve', selang: 'hose', oli: 'oil', solar: 'fuel' };
const SPEC_NOT_COMPONENT = new Set([
  'pressure', 'relief', 'charge', 'charging', 'flow', 'rate', 'capacity', 'torque', 'speed', 'rpm', 'voltage', 'resistance',
  'current', 'temperature', 'clearance', 'displacement', 'value', 'values', 'standard', 'specification', 'specifications', 'spec', 'set',
  'setting', 'check', 'measure', 'measurement', 'normal', 'maximum', 'minimum', 'max', 'min', 'nominal', 'rated', 'mpa',
  'kpa', 'bar', 'psi', 'what', 'how', 'much', 'the', 'and', 'for', 'of', 'unit', 'machine', 'test', 'delivery', 'valve',
  'ampere', 'amper', 'amp', 'amps', 'rating', 'berapa', 'brp', 'yang', 'cek', 'kalau', 'kalo', 'jika', 'ini', 'itu',
  'pakai', 'pake', 'memakai', 'gunakan', 'using', 'use', 'untuk', 'buat', 'tolong', 'please', 'saja', 'aja', 'jadi',
  'tekanan', 'debit', 'aliran', 'kapasitas', 'torsi', 'putaran', 'kecepatan', 'tegangan', 'resistansi', 'hambatan',
  'tahanan', 'arus', 'suhu', 'temperatur', 'celah', 'nilai', 'standar', 'standart', 'exact', 'berikan', 'satu', 'sumber',
  'manual', 'dari', 'dan', 'pada', 'beserta', 'sesuai', 'data', 'general', 'overall', 'basic', 'dimensions', 'dimension',
  'operating', 'umum', 'lengkap', 'detail', 'spesifikasi', 'spek',
]);

const UKURAN_POKOK = 'overall (?:length|width|height)|digging (?:reach|depth)|cutting height|dump(?:ing)? (?:height|clearance|reach)|ground (?:clearance|pressure)|(?:swing|turning) radius|wheel ?base|operating (?:weight|mass)|gradeability';
const UKURAN_UNIT = `${UKURAN_POKOK}|travel speed|undercarriage (?:length|width)|bucket capacity`;
const TANYA_UNIT_RE = new RegExp(`\\bmachine (?:specifications?|dimensions?|weight|size)\\b|\\bworking ranges?\\b|${UKURAN_POKOK}|\\b(?:dimensi|ukuran|berat|panjang|lebar|tinggi|spesifikasi|spek)(?:nya|ny)? (?:total )?(?:unit|alat)(?:nya|ny)?\\b`, 'i');
const JUDUL_UNIT_RE = /specification|working range|dimension/i;

function barisUkuran(isi: string): string[] {
  return isi.match(new RegExp(UKURAN_UNIT, 'gi'))?.map(w => w.toLowerCase()) ?? [];
}

function milikUnit(isi: string, model: string): boolean {
  const badan = isi.split('\n').filter(b => !/^\s*(?:\[Source|Model|Document|Berlaku|Kategori)\s*:/i.test(b)).join('\n');
  const disebut = badan.match(/\bZ[XW]\d{2,3}[A-Z]*/g);
  return !disebut || disebut.includes(model.split('-')[0]);
}

export async function findUnitSpecs(model: string, query: string): Promise<string | null> {
  if (!sb() || !TANYA_UNIT_RE.test(query)) return null;
  const { data } = await sb().from('documents').select('id, content, metadata').contains('metadata', { Model: model })
    .filter('content', 'imatch', UKURAN_UNIT).limit(80);
  const diminta = new Set(barisUkuran(query));
  const nilai = (isi: string) => {
    const ada = new Set(barisUkuran(isi));
    return ada.size + 10 * [...diminta].filter(w => ada.has(w)).length;
  };
  const cocok = (data ?? []).filter((d: { content?: string }) => {
    const judul = d.content?.split('\n').slice(0, 2).join(' ') ?? '';
    return JUDUL_UNIT_RE.test(judul) && !/optional|attachment/i.test(judul) && milikUnit(d.content ?? '', model) && nilai(d.content ?? '') >= 3;
  }).sort((a: { content: string }, b: { content: string }) => nilai(b.content) - nilai(a.content)).slice(0, 3);
  if (!cocok.length) return null;
  registerEvidence(cocok);
  console.info('[spec] %d tabel ukuran unit: %s', cocok.length, cocok.map((d: { id: number }) => d.id).join(','));
  return cocok.map((d: { content: string }) => d.content).join('\n\n---\n\n');
}

export async function findSpecLines(model: string, query: string, have: string): Promise<string | null> {
  const unit = await findUnitSpecs(model, query).catch(() => null);
  if (unit) return unit;
  const attr = SPEC_ATTRS.find(a => a.re.test(query));
  if (!attr || !sb() || !wantsNumeric(query)) return null;
  const comp = query.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/)
    .map(w => w.replace(/(?<=..)(?:nya|ny)$/, '')).map(w => SPEC_ID_EN[w] ?? w)
    .filter(w => w.length >= 3 && !/^\d/.test(w) && !/^(?:zx|zw|kcm)\d/.test(w) && !SPEC_NOT_COMPONENT.has(w)).slice(0, 3);
  if (!comp.length) return null;
  try {
    let q = sb().from('documents').select('id, content, metadata').contains('metadata', { Model: model });
    for (const w of comp) q = q.ilike('content', `%${escapeLike(w)}%`);
    const { data } = await q.filter('content', 'imatch', `(${attr.line})[^\\n]{0,80}?\\d[\\d.,±~–-]*\\s*${SPEC_UNIT}`).limit(40);
    const near = (c: string, span = 800) => [...c.matchAll(attr.valueRe)].some(m => {
      const before = c.slice(Math.max(0, (m.index ?? 0) - span), m.index).toLowerCase();
      return comp.some(w => before.includes(w) || m[0].toLowerCase().includes(w));
    });
    const title = (c: string) => c.split('\n')[0];
    const literalBatteryCapacity = (c: string) => {
      if (attr.word !== 'capacit' || !comp.includes('battery')) return false;
      const lines = c.split(/\r?\n/);
      return lines.some((line, i) => /\bbattery\b/i.test(line)
        && /\bcapacity\b[^\n]{0,80}\d[\d.,]*\s*Ah\b/i.test(lines.slice(i, i + 4).join(' ')));
    };
    registerEvidence(data ?? []);
    const cands = (data ?? []).map((d: { content?: string }) => d?.content)
      .filter((c: unknown): c is string => typeof c === 'string' && !have.includes(title(c)) && near(c));
    if (!cands.length) return null;
    const { docs, error, source } = await rerankDocs(query, capRerankPayload(cands), 2);
    const literal = cands.filter(literalBatteryCapacity);
    const ranked = error ? [] : docs.filter((d: { content: string; score: number }) => computeConfidence([d], source).confidence !== 'low');
    const seenKeep = new Set<string>();
    const keep: Array<{ content: string; score: number }> = [
      ...literal.map((content: string) => ({ content, score: docs.find(d => d.content === content)?.score ?? 0 })),
      ...ranked,
    ].filter(d => !seenKeep.has(d.content) && !!seenKeep.add(d.content)).slice(0, 2);
    if (!keep.length) return null;
    console.info('[spec] %d chunk nilai "%s" (%s) ditambahkan: %s', keep.length, comp.join(' '), attr.word,
      keep.map(d => `${d.score.toFixed(2)} ${title(d.content).slice(9, 60)}`).join(' | '));
    return keep.map(d => d.content).join('\n\n---\n\n');
  } catch {
    return null;
  }
}

export async function findComponentWeight(model: string, text: string, have: string): Promise<string | null> {
  const comp = weightComponent(manualTerms(text.replace(/\bpompa\s+utama\b/gi, 'main pump')));
  if (!comp || !sb()) return null;
  const words = comp.split(' ');
  const lineRe = new RegExp(`\\b${words.map(escapeRe).join('\\s+')}\\w*(?:\\s*\\([^)]{1,8}\\))?(?:\\s+assembly)?\\s+weight\\b`, 'i');
  try {
    const { data } = await sb().from('documents').select('id, content, metadata')
      .contains('metadata', { Model: model })
      .ilike('content', `%${words.map(escapeLike).join('%')}%weight%`)
      .limit(20);
    registerEvidence(data ?? []);
    const title = (c: string) => c.split('\n')[0].toLowerCase();
    const hits = (data ?? [])
      .filter((d: { content?: string }) => d?.content && lineRe.test(d.content.replace(/\s+/g, ' ')) && !have.includes(d.content.split('\n')[0]))
      .sort((a: { content: string }, b: { content: string }) => Number(title(b.content).includes(comp)) - Number(title(a.content).includes(comp)))
      .slice(0, 2);
    if (!hits.length) return null;
    console.info('[berat] %d chunk berat "%s" ditambahkan', hits.length, comp);
    return hits.map((d: { content: string }) => d.content).join('\n\n---\n\n');
  } catch {
    return null;
  }
}

const TORQUE_Q_RE = /\b(?:torsi\w*|torque|kencang\w*|tighten\w*|pengencangan)\b/i;
const TIGHTEN_STEP_RE = 'tighten[^\\n]{0,240}(sequence|steps?|order|stages?|angle)|(first|1st|second|2nd) step';

export function tighteningComponent(text: string): string | null {
  if (!TORQUE_Q_RE.test(text)) return null;
  const words = translateWorkshopQuery(text).query.toLowerCase()
    .replace(/\b(?:bolts?|nuts?|tightening|torque|engine|mesin|berapa|cek|nilai|spec\w*|standar\w*|baut|torsi|the|of|for|untuk|yang|yg)\b/g, ' ')
    .split(/[^a-z0-9-]+/).filter(w => w.length >= 3);
  return words.length ? words.slice(0, 3).join(' ') : null;
}

const NILAI_TORSI = '\\d[\\d.,±~ -]*\\s?N[^A-Za-z0-9]{0,3}m\\b';

export function pilihTorsiRakit(rows: SearchResult[], comp: string, model: string): SearchResult[] {
  const kata = comp.split(' ');
  const depan = kata.slice(0, -1);
  const pola = (nama: string) => new RegExp(`\\b(?:install|tighten|secure|mount)\\w*\\s+(?:the\\s+)?${nama}s?\\b(?:(?!\\s\\d{1,2}\\. ).){0,220}?${NILAI_TORSI}`, 'i');
  const utuh = kata.map(escapeRe).join('\\s+');
  const pasangUtuh = pola(utuh);
  const pasangPendek = pola(escapeRe(kata[kata.length - 1]));
  const sebut = new RegExp(`\\b${utuh}[^.]{0,120}?${NILAI_TORSI}`, 'i');
  const unit = model.split('-')[0].replace(/\s+/g, '').toLowerCase();
  return rows.map(d => {
    const judul = (/Section:[^\n]*/i.exec(d.content)?.[0] ?? d.content.split('\n')[0]).toLowerCase();
    const isi = d.content.replace(/\s+/g, ' ');
    if (/\(zx\d{2,3}/.test(judul) && !judul.includes(unit.replace(/^zx/, ''))) return { d, skor: 0 };
    const langsung = pasangUtuh.test(isi) || (depan.length > 0 && depan.every(k => judul.includes(k)) && pasangPendek.test(isi));
    return { d, skor: (langsung ? 4 : 0) + (sebut.test(isi) ? 3 : 0) + (judul.includes(comp) ? 2 : 0) + (/assembl|install|torque/.test(judul) ? 1 : 0) };
  }).filter(x => x.skor >= 4).sort((a, b) => b.skor - a.skor).slice(0, 2).map(x => x.d);
}

async function cariTorsiRakit(model: string, comp: string, have: string): Promise<string | null> {
  let kueri = sb().from('documents').select('id, content, metadata').contains('metadata', { Model: model });
  for (const kata of comp.split(' ')) kueri = kueri.ilike('content', `%${escapeLike(kata)}%`);
  const { data } = await kueri.filter('content', 'imatch', '[0-9] ?N[^A-Za-z0-9]{0,3}m').limit(60);
  const hits = pilihTorsiRakit(data ?? [], comp, model).filter(d => !have.includes(d.content.split('\n')[0]));
  if (!hits.length) return null;
  registerEvidence(hits);
  console.info('[pengencangan] %d chunk torsi pemasangan "%s" ditambahkan', hits.length, comp);
  return hits.map(d => d.content).join('\n\n---\n\n');
}

export async function findTighteningProcedure(model: string, text: string, have: string): Promise<string | null> {
  const comp = tighteningComponent(text);
  if (!comp || !sb()) return null;
  try {
    const { data } = await sb().from('documents').select('id, content, metadata')
      .contains('metadata', { Model: model })
      .ilike('content', `%${escapeLike(comp)} bolt%`)
      .filter('content', 'imatch', TIGHTEN_STEP_RE)
      .limit(8);
    const compRe = new RegExp(`${comp.split(' ').map(escapeRe).join('\\s+')}\\s+bolts?[^\\n]{0,300}tighten|tighten[^\\n]{0,300}${comp.split(' ').map(escapeRe).join('\\s+')}\\s+bolts?`, 'i');
    const semua = (data ?? []).filter((d: SearchResult) => compRe.test(d.content)).slice(0, 4);
    const hits = semua.filter((d: SearchResult) => !have.includes(d.content.split('\n')[0])).slice(0, 2);
    const teks = semua.filter((d: SearchResult) => hits.includes(d) || have.includes(d.content)).map((d: SearchResult) => d.content).join('\n');
    const gambar = [...new Set([...teks.matchAll(/sequence shown in \(?(Figure\s+[\w.-]+)\)?/gi)].map(m => m[1]))];
    const catatan = gambar.length && !/\b(?:cent(?:er|re)|outward|diagonal|criss|cross)\b/i.test(teks)
      ? `[CATATAN URUTAN: urutan pengencangan hanya ditunjukkan di ${gambar.join(', ')}; polanya TIDAK tertulis di teks. Tulis "ikuti urutan di ${gambar[0]}", JANGAN menulis tengah ke luar, menyilang, atau pola lain.]`
      : '';
    if (!hits.length && !catatan) return semua.length ? null : await cariTorsiRakit(model, comp, have);
    if (hits.length) {
      registerEvidence(hits);
      console.info('[pengencangan] %d chunk prosedur "%s" ditambahkan', hits.length, comp);
    }
    return [hits.map((d: SearchResult) => d.content).join('\n\n---\n\n'), catatan].filter(Boolean).join('\n\n');
  } catch {
    return null;
  }
}

const UKUR_RE = /\b(?:measure|check)\s+(?:the\s+)?((?:[a-z0-9-]+\s+){0,5}?(?:drainage|delivery pressure|set pressure|relief pressure|pilot pressure|flow rate))\b/gi;
const UKUR_ACAK_RE = /\b[Mm]easure (?:the )?((?:[a-z0-9-]+ ){1,3})(?:[^.]{0,120}?)\b(drainage|flow rate)\b/g;
const UKUR_UMUM = new Set(['relief pressure', 'delivery pressure', 'pilot pressure', 'set pressure', 'motor drainage']);
const UKUR_SAMPAH = new Set(['mentioned', 'faulty', 'at', 'port', 'valve', 'normal', 'value', 'values', 'not', 'are', 'is']);
const UKUR_BUANG = /^(?:if|whether|the|a|an|that|and|or|for|in|of|to|at|with|when|while|it|this)\s+/;

export function testNames(text: string): string[] {
  const out: string[] = [];
  for (const m of text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').matchAll(UKUR_RE)) {
    let name = m[1].toLowerCase().replace(/\s+/g, ' ').trim();
    while (UKUR_BUANG.test(name)) name = name.replace(UKUR_BUANG, '');
    if (name.split(' ').length >= 2 && !out.includes(name)) out.push(name);
  }
  for (const m of text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').matchAll(UKUR_ACAK_RE)) {
    const name = `${m[1].trim()} ${m[2]}`.toLowerCase();
    if (!out.some(n => n.endsWith(name) || name.endsWith(n))) out.push(name);
  }
  return out.filter(n => !UKUR_UMUM.has(n) && !n.split(' ').some(w => UKUR_SAMPAH.has(w))).slice(0, 3);
}

function potongTes(content: string, name: string): { head: string; body: string; complete: boolean } | null {
  const re = new RegExp(`\\n[#*\\s]*${name.split(' ').map(escapeRe).join('\\s+')}[\\s*]*\\r?\\n`, 'i');
  const m = re.exec(content);
  if (!m) return null;
  const head = content.split('\n').filter(l => /^(?:Section|Model|Kategori|Document):/i.test(l)).slice(0, 4).join('\n');
  const rest = content.slice(m.index + 1);
  const next = /\n#{1,3}\s+(?!.*\b(?:Group|SECTION)\b)(.+)\r?\n/g;
  let cut = -1;
  for (const n of rest.matchAll(next)) {
    if (n.index && n.index > 20 && !new RegExp(name.split(' ').map(escapeRe).join('\\s+'), 'i').test(n[1])) { cut = n.index; break; }
  }
  const body = (cut > 0 ? rest.slice(0, cut) : rest).trim();
  return { head, body, complete: cut > 0 || /\bEvaluation\b/i.test(body) };
}

export async function findTestProcedures(model: string, data: string, have: string, fokus = ''): Promise<{ content: string; titles: string[] } | null> {
  const kataFokus = new Set(fokus.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 4));
  const semua = testNames(data);
  const kena = semua.filter(n => n.split(' ').some(w => kataFokus.has(w)));
  const names = kena.length ? kena : semua.slice(0, 1);
  if (!names.length || !sb()) return null;
  try {
    const alternation = names.map(n => n.split(' ').map(escapeRe).join('\\s+')).join('|');
    const { data: rows } = await sb().from('documents').select('id, content, metadata')
      .contains('metadata', { Model: model })
      .filter('content', 'imatch', `\\n[#* \\t]*(${alternation})[ \\t*]*\\r?\\n[^\\n]*\\n?[^\\n]*(summary|preparation|measurement)`)
      .order('id').limit(12);
    const all: SearchResult[] = (rows ?? []).filter((d: SearchResult) => /^(?:TECHNICAL MANUAL|TROUBLESHOOTING|WORKSHOP MANUAL)$/i.test(d.metadata?.Kategori ?? ''));
    const parts: string[] = [];
    const titles: string[] = [];
    const sumber: Array<{ id?: number | string; content: string; metadata?: SearchResult["metadata"] }> = [];
    let size = 0;
    for (const name of names) {
      const row = all.find(d => potongTes(d.content, name));
      if (!row) continue;
      const cut = potongTes(row.content, name)!;
      let body = cut.body;
      if (!cut.complete) {
        const { data: lanjut } = await sb().from('documents').select('id, content, metadata').eq('id', Number(row.id) + 1).limit(1);
        const next = (lanjut ?? [])[0] as SearchResult | undefined;
        const sections = (text: string) => text.split('\n')[0].replace(/^Section:\s*/i, '').split(/\s*→\s*/).map(s => s.trim());
        if (next && next.metadata?.Model === model && next.metadata?.Kategori === row.metadata?.Kategori
          && sections(row.content).at(-1) === sections(next.content)[0]) {
          const isi = next.content.replace(/^(?:(?:Section|Model|Kategori|Document):[^\n]*\n)+/i, '');
          const stop = /\n#{1,3}\s+(?!.*\b(?:Group|SECTION)\b)(?!.*?(?:summary|preparation|measurement|evaluation))[^\n]+\r?\n/i.exec(isi);
          body += '\n' + (stop ? isi.slice(0, stop.index) : isi.slice(0, 3000)).trim();
        }
      }
      body = body.slice(0, 6000);
      if ((have.includes(body.slice(0, 200)) && have.includes(body.slice(-200))) || size + body.length > 12000) continue;
      parts.push(`${cut.head}\n\n${body}`);
      sumber.push({ id: row.id, content: parts.at(-1)!, metadata: row.metadata });
      titles.push(name.replace(/\b\w/g, c => c.toUpperCase()));
      size += body.length;
    }
    if (!parts.length) return null;
    registerEvidence(sumber);
    console.info('[prosedur-ukur] %s dipakai=%d', names.join('|'), parts.length);
    return { content: parts.join('\n\n---\n\n'), titles };
  } catch {
    return null;
  }
}

const REPAIR_RE = /\b(?:perbaik\w*|repair\w*|benerin|betulin|overhaul|rekondisi|reseal(?:ing)?|(?:cara|prosedur|langkah\w*|gimana|bagaimana)\s+(?:cara\s+)?(?:(?:meng|mem|me)?(?:ganti|bongkar|lepas|copot|pasang|rakit)|memasang|mencopot|memperbaiki)\w*|(?:kunci|special\s+tools?|alat\s+khusus)\s+(?:apa|berapa|ukuran|untuk|utk|buat|bongkar|lepas|buka)|fix\s+it)\b/i;
const REPAIR_TITLE_RE = /^D&R\b|\b(?:DISASSEMBLY|ASSEMBLY|REMOVAL|INSTALLATION|MAINTENANCE STANDARD|STRUCTURE|ADJUST\w*)\b/i;
const REPAIR_NOUN = /^(?:motor|valve|gear|gearbox|pump|cylinder|bearing|joint|device|regulator|controller)$/;
const REPAIR_SYSTEMS = ['swing', 'travel', 'boom', 'arm', 'bucket', 'engine', 'fan', 'steering'];
const MOTOR_VALVE_RE = /\b(?:parking brake|brake release|relief|make[- ]?up|counter[- ]?balance|anti[- ]?cavitation)\b/;
const CAUSE_RE = /\b(?:faulty|stuck|broken|worn|damaged|clogged|abnormal)\s+([a-z0-9][a-z0-9 -]{2,90}?)(?=\s*(?:[,.;:()\n/*`|]|$|\bor\b|\batau\b))/gi;

function repairPatterns(phrase: string): string[] {
  const clause = phrase.toLowerCase().split(/\s+(?:in|of|on|pada|di)\s+(?:the\s+)?/).pop() ?? '';
  const words = clause.replace(/reduction\s+gear/g, 'gearbox').split(/[^a-z0-9]+/).filter(Boolean);
  let noun = -1;
  words.forEach((w, i) => { if (REPAIR_NOUN.test(w)) noun = i; });
  if (noun < 0) return [];
  const system = REPAIR_SYSTEMS.find(s => words[0] === s);
  const out = new Set<string>();
  if (system && words[noun] === 'valve' && MOTOR_VALVE_RE.test(clause)) out.add(`${system} motor`);
  out.add(words.slice(Math.max(0, noun - 2), noun + 1).join(' '));
  if (system && noun > 0 && words[noun] !== 'valve') out.add(`${system} ${words[noun]}`);
  return [...out].filter(p => p.includes(' '));
}

export function repairTargets(question: string, previousAnswer: string): string[] {
  const own = question.toLowerCase().replace(new RegExp(REPAIR_RE.source, 'gi'), ' ').replace(/\b(?:streering|stering|steering|steer|steerring)\b/g, 'steering').replace(/\b(?:jelaskan|detail|detailnya|cara|nya|yang|yg|tolong|dong|unit|untuk|utk)\b/g, ' ');
  const named = [...new Set([...aliasTargets(own), ...repairPatterns(tanpaKomponenDalam(own).trim())])];
  if (named.length) return named;
  const causes = [...previousAnswer.replace(/\*\*/g, '').matchAll(CAUSE_RE)].map(m => m[1]);
  return [...new Set(causes.flatMap(repairPatterns))].slice(0, 12);
}

export async function findRepairSections(model: string, question: string, history: readonly { role: string; content: string }[], have: string): Promise<{ content: string; titles: string[]; grup?: boolean } | null> {
  if (!REPAIR_RE.test(question) || !sb()) return null;
  const previous = [...history].reverse().find(m => m.role === 'assistant')?.content ?? '';
  const named = repairTargets(question, previous);
  const targets = model === 'KCM 60ZV' && named.some(t => / cylinder$/.test(t)) ? ['hydraulic cylinder', ...named] : named;
  if (!targets.length) return null;
  const userText = [question, ...history.filter(m => m.role === 'user').slice(-3).map(m => m.content)].join(' ').toLowerCase();
  const asked = REPAIR_SYSTEMS.filter(s => new RegExp(`\\b${s}\\b`).test(userText) || targets.some(t => t.startsWith(s + ' ')));
  const unitUtuh = mintaUnitUtuh(question);
  try {
    const grup = await findGroupProcedures(model, targets, unitUtuh);
    if (grup.length) {
      registerEvidence(grup);
      console.info('[perbaikan] grup target=%s dipakai=%d', targets.join('|'), grup.length);
      return { content: grup.map(d => d.content).join('\n\n---\n\n'), titles: [...new Set(grup.map(d => d.content.split('\n')[0].replace(/^Section:\s*/i, '').trim()))], grup: true };
    }
  } catch {}
  const dicari = unitUtuh ? [...targets, ...targetCadangan(targets)] : targets;
  const alternation = dicari.map(t => t.split(' ').map(escapeRe).join('[^\\n]*')).join('|');
  try {
    const { data } = await sb().from('documents').select('id, content, metadata')
      .contains('metadata', { Model: model })
      .filter('content', 'imatch', `^Section:[^\\n]*(${alternation})`)
      .limit(40);
    const title = (c: string) => c.split('\n')[0].replace(/^Section:\s*/i, '').trim();
    const padat = (d: SearchResult): SearchResult => /^Section: D&R\b/.test(d.content)
      ? { ...d, content: rapatkanSpasi(d.content) } : d;
    const rows: SearchResult[] = (data ?? []).map(padat).filter((d: SearchResult) => {
      const t = title(d.content).toLowerCase();
      if (!REPAIR_TITLE_RE.test(t) || !/^(?:WORKSHOP|TECHNICAL) MANUAL$/i.test(d.metadata?.Kategori ?? '')) return false;
      const systems = REPAIR_SYSTEMS.filter(s => new RegExp(`\\b${s}\\b`).test(t.replace(/^travel system\s*-/, '')));
      return !systems.length || systems.some(s => asked.includes(s));
    });
    if (!rows.length) return null;
    const rank = (t: string) => unitUtuh && /\b(?:REMOVAL|INSTALLATION)\b/i.test(t) ? -1 : /MAINTENANCE STANDARD/i.test(t) ? 0 : /DISASSEMBLY|^D&R(?!.*SERVICE STANDARD)/i.test(t) ? 1 : /\bASSEMBLY/i.test(t) ? 2 : /ADJUST/i.test(t) ? 3 : 4;
    const order = (d: SearchResult) => targets.findIndex(t => new RegExp(t.split(' ').map(escapeRe).join('.*'), 'i').test(title(d.content)));
    const campuran = (d: SearchResult) => /^D&R\b/.test(title(d.content)) && /\/|SERVICE STANDARD/.test(title(d.content).replace(/T\/[CM]/g, '')) ? 1 : 0;
    rows.sort((a, b) => rank(title(a.content)) - rank(title(b.content)) || campuran(a) - campuran(b) || order(a) - order(b) || Number(a.id ?? 0) - Number(b.id ?? 0));
    const lepasPasang = rows.filter(r => /\b(?:REMOVAL|INSTALLATION)\b/i.test(title(r.content)));
    const picked: SearchResult[] = [];
    const seri = (t: string) => t.replace(/\s*\(Part \d.*$/i, '');
    const terpotong = new Set<string>();
    let size = 0;
    for (const row of unitUtuh && lepasPasang.length ? lepasPasang : rows) {
      if (have.includes(title(row.content))) continue;
      if (terpotong.has(seri(title(row.content))) || size + row.content.length > 18000) { terpotong.add(seri(title(row.content))); continue; }
      picked.push(row);
      size += row.content.length;
    }
    registerEvidence(picked);
    console.info('[perbaikan] target=%s ditemukan=%d dipakai=%d', targets.join('|'), rows.length, picked.length);
    return picked.length ? { content: picked.map(d => d.content).join('\n\n---\n\n'), titles: [...new Set(picked.map(d => title(d.content)))] } : null;
  } catch {
    return null;
  }
}

const CA_MODELS: ReadonlySet<string> = new Set(['KCM 60ZV']);
const KCM_STOP_MOTOR_RE = /shut[- ]?off\s+motor|motor\s+shut[- ]?off|(?:engine\s+)?stop(?:per)?\s+motor|motor\s+stop(?:per)?|engine\s+stopper|\b(?:engine|mesin|unit)\w*(?:\s+\S+){0,3}?\s+(?:e?ngga?k?|nggak|gak|ga|tidak|tdk|tak|susah|sulit)\s+(?:(?:bisa|mau)\s+)?(?:hidup|start|nyala|dimatikan|mati)\b|\bcrank\w*|engine\s+(?:does\s+not|won't|will\s+not)\s+(?:start|stop)/i;
const CA_TOPICS: Array<{ re: RegExp; prefix: string; requireSymOrNum?: boolean }> = [
  { re: KCM_STOP_MOTOR_RE, prefix: 'Section: ELECTRICAL F&S - Engine Stop Circuit%' },
  { re: KCM_STOP_MOTOR_RE, prefix: 'Section: ELECTRICAL F&S - Fuse%' },
  { re: /(?:maju|mundur|forward|reverse|does\s+not\s+move|tidak\s+(?:bisa|mau)\s+jalan|clutch|transmisi|transmission|t\/c|t\/m|selip|slip)/i, prefix: 'Section: T/C & T/M C&A - Clutch Oil Pressure%' },
  { re: /\bdrift\b|melorot|turun\s+sendiri/i, prefix: 'Section: HYDRAULIC C&A - Valve Control / Hydraulic Cylinder%' },
  { re: /(?:relief|hidrolik|hydraulic|tekanan|pressure|boom|bucket|arm|lift|tilt)/i, prefix: 'Section: HYDRAULIC C&A - Loading/Steering Circuit Relief Valve%', requireSymOrNum: true },
  { re: /(?:controller|electrical|kelistrikan|wiring|solenoid|failure\s*code|tidak\s+(?:bisa|mau)\s+(?:maju|mundur|jalan))/i, prefix: 'Section: ELECTRICAL C&A - Electrical Circuit Check%' },
];

export async function findCheckAdjustment(model: string, topicText: string, have: string): Promise<string | null> {
  if (!CA_MODELS.has(model) || !sb()) return null;
  const symOrNum = SYMPTOM_RE.test(topicText) || wantsNumeric(topicText);
  const prefixes = CA_TOPICS
    .filter(t => t.re.test(topicText) && (!t.requireSymOrNum || symOrNum))
    .map(t => t.prefix)
    .slice(0, 2);
  if (!prefixes.length) return null;
  try {
    const { data } = await sb().from('documents').select('id, content, metadata')
      .contains('metadata', { Model: model, Kategori: 'WORKSHOP MANUAL' })
      .or(prefixes.map(p => `content.ilike.${p}`).join(','))
      .limit(4);
    registerEvidence(data ?? []);
    const fresh = (data ?? [])
      .filter((d: { content?: string }) => d?.content && !have.includes(d.content.split('\n')[0]))
      .slice(0, 2);
    if (!fresh.length) return null;
    console.info('[ca] %d chunk C&A ditambahkan', fresh.length);
    return fresh.map((d: { content: string }) => d.content).join('\n\n---\n\n');
  } catch {
    return null;
  }
}
