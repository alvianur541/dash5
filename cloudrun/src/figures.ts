import { deps, unitVariant } from './deps';
import type { ManualFigureRef } from './types';
import type { FigureIntent, FigurePurpose } from './intent';
import { extractCatalogCode, manualAssemblies, manualTestPoints, singleManualAssembly } from './rag/terms';

export type { ManualFigureRef };

export interface FigureCandidate {
  id: string; kind: string; title: string; fig_code: string | null; doc_name: string; kategori: string;
  page_num: number; storage_path: string; part_numbers: string[]; keywords: string[]; caption: string;
  width: number; height: number; focus: number[][] | null; legend?: string | null;
  exact_photo_pn?: boolean;
  pn_hit: boolean; lex_rank: number; trgm_sim: number; cos_sim: number | null;
}

export interface FigureResult {
  intent: FigureIntent;
  figures: ManualFigureRef[];
  suggestions?: ManualFigureRef[];
  more: string[];
  items?: string[];
  reason?: 'no_match' | 'pn_ambiguous' | 'timeout' | 'error';
  pnAmbiguousCount?: number;
  kandidat?: FigureCandidate[];
}

const MAX_FIGURES = 2;
export const MAX_PHOTO_FIGURES = 12;
const MAX_SUGGESTIONS = 3;
export const FIGURE_TIMEOUT_MS = Number(process.env.MANUAL_FIGURES_TIMEOUT_MS) || 3000;
const FIGURE_ANTRE_MAKS_MS = 20_000;

export const FIGURE_GRACE_MS = Number(process.env.MANUAL_FIGURES_GRACE_MS) || 250;
const KOLOM = 'id, kind, title, fig_code, doc_name, kategori, page_num, storage_path, part_numbers, keywords, caption, width, height, focus, legend';

const VISUAL_RE = /\b(?:gambar\w*|g[a-z]{0,3}b[a-z]{0,2}[rt](?:ny|nya)?|gbr|foto\w*|photo\w*|pictures?|images?|drawings?|schematics?|skema\w*|diagram\w*|wiring\w*|circuit\w*|rangkaian\w*|pinout|letak\w*|posisi\w*|lokasi\w*|dimana|dmn|dmna|urai\w*|exploded)\b/i;
export const wantsFigure = (text: string): boolean => VISUAL_RE.test(text.replace(/\b(?:monitor|layar|lcd|screen|display)\b[^.!?,\n]{0,50}?\b(?:(?:tidak|nggak|ngga|gak)\s+(?:ada|muncul)|no)\s+(?:gambar\w*|image|picture)\b/gi, ' '));
export const declinesFigures = (text: string): boolean =>
  /\b(?:(?:tanpa|tidak perlu|nggak perlu|ga usah|jangan(?:\s+(?:kirim\w*|tampil\w*|pakai))?|without|no)\s+(?:gambar\w*|foto\w*|diagram\w*|pictures?|images?|photos?)|(?:teks|text)\s+(?:saja|aja|only))\b/i.test(text);

const KECIL = new Set(['the', 'of', 'and', 'a', 'an', 'for', 'to', 'in', 'on', 'with', 'unit', 'machine', 'zaxis', 'hitachi',
  'inner', 'internal', 'parts', 'part', 'cross', 'section', 'sectional', 'detail', 'details', 'diagram', 'drawing', 'picture', 'image',
  'view', 'exploded', 'data', 'function', 'working', 'principle', 'location', 'layout', 'structure', 'overview', 'potongan', 'gambar',
  'dalaman', 'penampang', 'cara', 'kerja', 'fungsi', 'letak', 'posisi', 'procedure', 'prosedur']);
export const GENERIK = new Set(['valve', 'motor', 'sensor', 'switch', 'relay', 'pump', 'cylinder', 'solenoid', 'controller', 'filter', 'oil', 'pressure',
  'light', 'control', 'pilot', 'main', 'engine', 'circuit', 'system', 'device', 'unit', 'harness', 'connector', 'assembly', 'kit', 'seal']);
const SINONIM: Record<string, string[]> = {
  clearance: ['celah', 'kerenggangan'], fuse: ['sekring', 'sekering'], adjustment: ['setel', 'stel', 'penyetelan'],
  crankshaft: ['poros engkol'], glass: ['kaca'], depression: ['kedalaman klep', 'kedalaman katup', 'kedalaman valve'], seat: ['dudukan klep', 'dudukan katup'],
  pump: ['pompa'], cylinder: ['silinder'], pressure: ['tekanan', 'press'], battery: ['aki', 'baterai'], light: ['lampu'],
  switch: ['saklar', 'sw'], ecf: ['ecu', 'ecm'], ecu: ['ecf', 'ecm'], ecm: ['ecf', 'ecu'], ground: ['gnd', 'earth'], hour: ['hm'],
};

export const norm = (s: string) => ` ${s.toLowerCase().replace(/[^0-9a-z]+/g, ' ').trim()} `;
export const kata = (s: string) => norm(s).trim().split(' ').filter(w => w.length >= 2 && !KECIL.has(w));
export const ada = (w: string, hay: string) => hay.includes(` ${w} `) || (w.length >= 4 && hay.includes(` ${w}s `)) || (SINONIM[w] ?? []).some(s => hay.includes(` ${s} `));
const judulRingkas = (t: string) => t.replace(/\s+·\s+.*$/, '').replace(/\s+—\s+langkah\s+\d+:.*?(?=\s\([^()]*\)\s*$|$)/i, '').replace(/\s*\[\d+\/\d+\]/g, '');
export const chipKey = (t: string) => norm(judulRingkas(t).split(/\s+—\s+/)[0].replace(/\s*\(\+.*$/, ''));
const grupAssy = (c: FigureCandidate) => `${c.kategori}|${c.title.replace(/\s+—\s+gambar urai.*$/, '')}`;
const katalogParts = (kategori: string) => kategori === 'PARTS CATALOG' || kategori === 'ENGINE PARTS CATALOG';

export function cocokUnit(c: FigureCandidate, model?: string): boolean {
  if (!model) return true;
  const folder = c.storage_path?.split('/')[0] ?? '';
  const normalize = (s: string) => s.replace(/[^a-z0-9]/gi, '').toLowerCase();
  if (/^(?:zx|zw|kcm)[-_ ]?\d/i.test(folder) && c.storage_path.includes('/') && normalize(folder) !== normalize(model)) return false;
  return !!c.title && !unitLain(c.title, model);
}

function unitLain(title: string, model?: string): boolean {
  const families = (s: string) => [...s.matchAll(/\b(ZX|ZAXIS|ZW|KCM)[\s-]*(\d{2,3})[A-Z]*/gi)]
    .map(m => m[1].toUpperCase().replace('ZAXIS', 'ZX') + m[2]);
  const asal = families(model ?? '')[0];
  const disebut = families(title);
  const sekeluarga = unitVariant()?.targets.flatMap(families) ?? [];
  return !!asal && disebut.length > 0 && !disebut.some(u => u === asal || sekeluarga.includes(u));
}

const JUDUL_PROSEDUR: Partial<Record<FigurePurpose, string[]>> = {
  bongkar: ['disassembly'], rakit: ['assembly'], lepas_pasang: ['removal and installation'],
};

const PROSEDUR: Partial<Record<FigurePurpose, RegExp>> = {
  bongkar: /^Disassembly\b/, rakit: /^(?:Assembly|Installation)\b|— Installation\b/, lepas_pasang: /^(?:Removal|Installation)\b|— (?:Removal|Installation)\b/,
};

const TAG_SALAH_MESIN = new Set(['main pump', 'pompa utama', 'pompa hidrolik', 'pompa pilot', 'jok', 'kursi']);
const POMPA_LAIN_RE = /\b(?:fuel|feed|coolant|water|oil|priming|vacuum|refuell?ing|injection|lube|grease|fan|emergency steering|charging)[\s_-]+pump\b/i;
const PERFORMANCE_TEST_RE = /\((?:machine|operational) performance test\)/i;
const SPEC_FIGURE_RE = /\b(?:dimensions?|working ranges?|specifications?|maintenance standards?|pin and bushing|lifting capacit\w*|refill capacit\w*|component weights?|operating weight|tightening|torque|p-?q diagram)\b/i;

function bobotMesin(p: FigurePurpose, t: string): number {
  switch (p) {
    case 'bongkar': return /disassembl|remov/i.test(t) ? 6 : /reassembl|install/i.test(t) ? -2 : 3;
    case 'rakit': return /reassembl|install/i.test(t) ? 6 : /disassembl|remov/i.test(t) ? -2 : 3;
    case 'lepas_pasang': return /troubleshooting/i.test(t) ? -4 : /remov|install|disassembl|reassembl/i.test(t) ? 6 : 0;
    case 'tes': return /measur|adjust|inspect|timing|clearance|test|compression|depression|contact width|correction/i.test(t) ? 5 : 1;
    case 'troubleshooting': return /troubleshooting/i.test(t) ? 6 : 1;
    case 'spesifikasi': return /standard|specification|torque|tightening|fixing nuts and bolts|depression|contact width/i.test(t) ? 5 : /reassembl|install/i.test(t) ? 3 : /disassembl|remov/i.test(t) ? -1 : 0;
    case 'perawatan': return /clearance|timing|fuel system|strainer|filter/i.test(t) ? 3 : 0;
    case 'letak': return /external view|major components/i.test(t) ? 3 : -2;
    case 'cara_kerja': return /fuel system|lubricat|cooling/i.test(t) ? 2 : -1;
    case 'urai': return /major components|repair kit/i.test(t) ? 1 : -3;
    case 'wiring': case 'konektor': case 'foto_unit': return -6;
    default: return 1;
  }
}

const FS_RE = /\s·\s+Function & Structure\b/;
const CA_RE = /\s·\s+Check & Adjustment\b/;
const GRUP_SHOP_RE = /\s·\s+(?:Function & Structure|Check & Adjustment)\b.*$/;

function bobotShopManual(p: FigurePurpose, title: string): number | null {
  const fs = FS_RE.test(title), ca = CA_RE.test(title);
  if (!fs && !ca) return null;
  const listrik = /Electrical Group/.test(title);
  switch (p) {
    case 'cara_kerja': return fs ? 5 : -4;
    case 'troubleshooting': return ca ? 4 : 2;
    case 'tes': return ca ? 5 : 0;
    case 'wiring': return listrik && fs ? 2 : -4;
    default: return null;
  }
}

export function bobotSumber(p: FigurePurpose, c: FigureCandidate): number {
  const shop = c.kategori === 'WORKSHOP MANUAL' ? bobotShopManual(p, c.title) : null;
  if (shop !== null) return shop;
  const op = /operational principle/i.test(c.kategori), cd = /circuit/i.test(c.kategori);
  const ws = c.kategori === 'WORKSHOP MANUAL', ts = c.kategori === 'TROUBLESHOOTING', pc = katalogParts(c.kategori);
  const om = c.kategori === 'OPERATOR MANUAL';
  const layout = c.keywords.includes('letak komponen');
  if (c.kind === 'photo') return p === 'foto_unit' ? 6 : p === 'perawatan' || p === 'spesifikasi' ? 0 : -6;
  if (c.kategori === 'ENGINE MANUAL') return bobotMesin(p, c.title);
  if (layout && p !== 'letak') return p === 'spesifikasi' ? -4 : -3;
  switch (p) {
    case 'letak': return layout ? 5 : cd && c.kind === 'component' ? 1 : om ? 1 : ws || pc ? -2 : 0;
    case 'cara_kerja': return op && !layout ? 5 : cd ? 2 : ts ? 0 : layout ? -1 : -4;
    case 'wiring': return cd ? (c.kind === 'connector' ? 2 : 4) : op || ts ? 1 : -4;
    case 'konektor': return cd ? (c.kind === 'connector' ? 6 : 2) : ts ? (/connector|harness|wiring|check/i.test(c.title) ? 1 : -4) : op ? 0 : -4;
    case 'bongkar': case 'rakit': case 'lepas_pasang': return ws ? (PROSEDUR[p]!.test(c.title) ? 6 : 3) : pc ? 2 : ts ? -4 : -3;
    case 'urai': return (pc || c.kategori === 'TECHNICAL NEWS') && c.kind === 'exploded' ? 6 : -3;
    case 'tes': return ts ? (/\btroubleshooting\b/i.test(c.title) ? 3 : 5) : ws ? 0 : op ? 0 : -3;
    case 'troubleshooting': return ts ? (/\btroubleshooting\b/i.test(c.title) ? 5 : 3) : op && !layout ? 2 : cd ? 1 : -4;
    case 'foto_unit': return -6;
    case 'spesifikasi': return SPEC_FIGURE_RE.test(c.title) ? 6 : ws && c.keywords.includes('maintenance standard') ? 5
      : ts && PERFORMANCE_TEST_RE.test(c.title) ? 5 : ws && /^Removal and Installation\b/i.test(c.title) ? 1 : -4;
    case 'perawatan': case 'pengoperasian': return om ? 5 : -2;
    default: return op ? 2 : cd ? 1 : ws || pc ? -2 : 0;
  }
}

function figurePoints(it: FigureIntent): string[] {
  if (it.fullSheet || it.partNumbers.length || it.purpose === 'foto_unit') return [];
  return it.points?.length ? it.points : manualTestPoints(it.component);
}

function matchLabel(component: string, legend?: string | null): string | undefined {
  if (!legend || component.includes('+')) return;
  const subject = norm(component);
  if (kata(component).length < 2) return;
  return legend.split(/;\s+/).find(item => norm(item.replace(/^\s*[\da-z]+[.:-]\s*/i, '')) === subject);
}

function sensorLocation(words: string[], purpose: FigurePurpose): boolean {
  return purpose === 'letak' && words.includes('sensor') && words.some(w => !GENERIK.has(w));
}

function sameLabel(words: string[], label: string): boolean {
  const text = norm(label);
  return words.every(w => ada(w, text));
}

function sensorLabels(words: string[], legend?: string | null): string[] {
  return legend?.split(/;\s*|\n/).filter(label => sameLabel(words, label)) ?? [];
}

interface Nilai { c: FigureCandidate; skor: number }

function varianLain(it: FigureIntent, title: string): boolean {
  return it.purpose === 'cara_kerja' && /\bcombiner\b/i.test(it.component) && /\bauxiliary flow combiner\b/i.test(title)
    && !/\baux(?:iliary)?\b/i.test(it.component) && !it.optional;
}

function nilaiKandidat(it: FigureIntent, words: string[], c: FigureCandidate, model?: string): Nilai | null {
  if (!cocokUnit(c, model)) return null;
  if (it.source && c.kategori !== it.source && !(it.source === 'TECHNICAL MANUAL' && ['OPERATIONAL PRINCIPLE', 'TROUBLESHOOTING'].includes(c.kategori))) return null;
  if (it.detail && !it.detail.test(`${c.title} ${c.fig_code ?? ''} ${c.caption ?? ''}`)) return null;
  if (it.purpose === 'cara_kerja' && !c.pn_hit && /\b(?:adjustment|inspection|test) procedure\b/i.test(c.title)) return null;
  if (model === ZX138 && c.kategori === 'WORKSHOP MANUAL') {
    if (it.purpose === 'bongkar' && /^Assembly of\b/i.test(c.title)) return null;
    if (it.purpose === 'rakit' && /^Disassembly of\b/i.test(c.title)) return null;
  }
  if (varianLain(it, c.title)) return null;
  if (it.show === 'helpful' && it.purpose === 'cara_kerja' && /\b(?:component layout|layout of)\b/i.test(c.title) && !it.detail && !c.pn_hit) return null;
  if (it.partNumbers.length && (it.purpose === 'urai' || it.purpose === 'foto_unit') && !c.pn_hit) return null;
  if (it.purpose === 'urai' && (c.kind === 'connector' || /circuit/i.test(c.kategori) || c.kategori === 'TROUBLESHOOTING')) return null;
  if (c.kategori === FOTO_PART && !c.pn_hit && !words.length) return null;
  if (it.purpose === 'foto_unit' && words.some(w => w === 'kyb' || w === 'hengli')
      && !words.filter(w => w === 'kyb' || w === 'hengli').some(w => ada(w, norm(c.title)))) return null;
  if (it.purpose === 'tes' && /\bvalve clearance\b/i.test(it.component) && /adjust the belt tension/i.test(c.title)) return null;
  if (it.purpose === 'foto_unit' && !words.length && c.kategori === 'TECHNICAL NEWS') return null;
  const serialBreak = /\b(?:serial number|s\/n|sn)\s+break\b/i;
  const tabelSeri = it.purpose === 'spesifikasi' && serialBreak.test(it.component);
  if (tabelSeri && !serialBreak.test(c.title)) return null;
  if (c.kind === 'sheet' && /circuit/i.test(c.kategori) && !it.fullSheet) return null;
  if (c.kategori === 'ENGINE MANUAL' && it.system === 'hidrolik') return null;
  if (c.kategori === 'ENGINE PARTS CATALOG' && it.system === 'hidrolik' && !c.pn_hit) return null;
  if (c.kategori === 'ENGINE MANUAL' && !c.pn_hit && /\bspecial tool:/i.test(c.title)
    && !/\b(?:special tool|sst|tool number|installer|remover)\b/i.test(it.component)) return null;
  if (it.purpose === 'spesifikasi' && /\bworking range\b/i.test(it.component) && !/\bworking ranges?\b/i.test(c.title)) return null;
  if (it.purpose === 'spesifikasi' && it.show !== 'explicit' && !it.component.trim() && !c.pn_hit) return null;
  const w = tabelSeri ? 6 : bobotSumber(it.purpose, c);
  if (w <= -4 && !c.pn_hit) return null;
  const points = figurePoints(it);
  if (points.length) {
    const present = manualTestPoints(c.title + '\n' + (c.legend ?? ''));
    if (!points.every(p => present.includes(p))) return null;
  }
  const sensor = c.kind === 'component' && !c.pn_hit && !it.component.includes('+') && sensorLocation(words, it.purpose);
  const sensorLabel = sensor && sensorLabels(words, c.legend)[0];
  if (sensor && !sensorLabel && !sameLabel(words, judulRingkas(c.title)) && !c.keywords.some(k => sameLabel(words, k))) return null;
  const labelMatch = sensorLabel || c.kind === 'component' && (points.length || (it.matchHeading && it.detail) || it.purpose === 'letak')
    && matchLabel(it.component, c.legend);
  const legend = c.kind === 'exploded' && c.legend ? ` ${c.legend}` : labelMatch ? ` ${labelMatch}` : '';
  const kw = c.kategori === 'ENGINE MANUAL' || POMPA_LAIN_RE.test(c.title) ? c.keywords.filter(k => !TAG_SALAH_MESIN.has(k)) : c.keywords;
  const assembly = it.assembly ?? singleManualAssembly(it.component);
  if (assembly && !c.pn_hit) {
    const titleAssemblies = manualAssemblies(c.title);
    if (titleAssemblies.length && !titleAssemblies.includes(assembly)) return null;
    if (!titleAssemblies.length && it.purpose === 'cara_kerja' && !manualAssemblies(kw.join(' ')).includes(assembly)) return null;
  }
  if (!c.pn_hit && /\balarm\b/i.test(c.title) && !/\b(?:alarm|buzzer|warning)\b/i.test(it.component)) return null;
  const hay = norm(`${c.title.replace(GRUP_SHOP_RE, '')} ${kw.join(' ')} ${c.fig_code ?? ''}${legend}`);
  const judul = norm(judulRingkas(c.title));
  if (it.purpose === 'troubleshooting' && /\((?:component|machine performance|operational performance) test\)/i.test(c.title)) {
    const subject = kata(c.title.split(/\s+(?:—|\()/)[0]);
    if (!subject.length || !subject.every(word => ada(word, norm(it.component)))) return null;
  }
  if (it.matchHeading && !labelMatch && !it.component.split('+').some(subject => judul.includes(norm(subject)))) return null;
  if (!c.pn_hit && words.length >= 2 && /—\s*bagian\b/i.test(c.title)) {
    const potong = [...c.title.split(/[,:—]/), ...kw].map(x => norm(x));
    if (!potong.some(seg => words.every(x => ada(x, seg)))) return null;
  }
  const hit = words.filter(x => ada(x, hay));
  const inti = words.filter(x => !GENERIK.has(x));
  if (c.kategori === 'ENGINE MANUAL' && !c.pn_hit && inti.length) {
    const subjek = norm(`${judulRingkas(c.title)} ${kw.join(' ')}`);
    if (!inti.some(x => ada(x, subjek))) return null;
    if (it.purpose === 'tes' && /— langkah/i.test(c.title) && !inti.some(x => ada(x, judul))
      && inti.some(x => ada(x, norm(c.title.split(/— langkah/i)[1])))) return null;
  }
  const label = /—\s*Figure\s+[\w.-]+:\s*(.+)$/i.exec(c.title)?.[1];
  if (label && !c.pn_hit && words.length) {
    const labelWords = [...new Set(kata(label))].filter(x => x.length >= 3);
    const sama = labelWords.filter(x => words.some(w => ada(w, ` ${x} `) || ada(x, ` ${w} `)));
    const asing = labelWords.filter(x => !sama.includes(x) && !GENERIK.has(x));
    const pengikat = (x: string) => /^(?:bolts?|nuts?|screws?|washers?|gaskets?|o ?rings?|clamps?|pins?)$/.test(x);
    if (sama.length && sama.every(pengikat) && asing.filter(x => !pengikat(x)).length >= 2) return null;
  }
  const cov = words.length ? hit.length / words.length : 0;
  const semanticMatch = (c.cos_sim ?? 0) >= 0.72 && inti.length > 0 && inti.every(x => ada(x, hay));
  const cocok = c.pn_hit || (words.length > 0 && cov === 1) || (words.length >= 3 && cov >= 0.66 && inti.every(x => hit.includes(x)))
    || semanticMatch || (!words.length && w > 0 && (it.purpose === 'foto_unit' || it.purpose === 'spesifikasi'));
  if (!cocok) return null;
  const frasa = words.length >= 2 && judul.includes(` ${words.join(' ')} `) ? 3 : 0;
  const diJudul = words.filter(x => ada(x, judul)).length;
  let skor = w + cov * 4 + frasa + diJudul * 0.8 + Math.min(c.lex_rank, 1) + (c.cos_sim ?? 0) * 2 - c.title.length / 2000;
  if (it.purpose === 'foto_unit' && !words.length) {
    if (/\b(?:foto (?:sampul|pembuka)|tampak (?:depan|samping|belakang)|cover photo)\b/i.test(c.title)) skor += 3;
    if (/\b(?:pabrik|lini perakitan|assembly line|factory)\b/i.test(c.title)) skor -= 3;
  }
  if (labelMatch) skor += 2;
  if (c.pn_hit) skor += 10;
  const prosedur = JUDUL_PROSEDUR[it.purpose];
  if (prosedur) {
    if (!/—\s*langkah\s+\d/i.test(c.title)) skor += 0.6;
    if (it.component.trim() && prosedur.some(v => judul.trim().startsWith(norm(`${v} of ${it.component}`).trim()))) skor += 2;
  }
  if (/optional/i.test(c.title) && !it.optional) skor -= 2;
  if (/\b(?:auxiliary|only for)\b/i.test(c.title) && !/\b(?:aux\w*|only)\b/i.test(it.component)) skor -= 1.5;
  return { c, skor };
}

function bonusKonteks(c: FigureCandidate, words: string[], hay: string): number {
  const ekstra = [...new Set(kata(judulRingkas(c.title).replace(/^Mesin\s+[^:]{1,30}:\s*/i, '')))]
    .filter(w => w.length >= 3 && !/^\d+$/.test(w) && !words.some(x => x === w || (SINONIM[x] ?? []).includes(w)));
  return Math.min(ekstra.filter(w => ada(w, hay)).length * 1.2, 6);
}

export function selectFigures(it: FigureIntent, cands: FigureCandidate[], model?: string, konteks = ''): FigureResult {
  const base: FigureResult = { intent: it, figures: [], more: [] };
  const grupPn = new Set(cands.filter(c => c.pn_hit && cocokUnit(c, model)).map(grupAssy));
  const bagian = it.component.split('+').map(kata).filter(b => b.length);
  const words = [...new Set(bagian.flat())];
  if (it.partNumbers.length && !words.length && it.purpose !== 'foto_unit' && grupPn.size > MAX_FIGURES) return { ...base, reason: 'pn_ambiguous', pnAmbiguousCount: grupPn.size };
  if (it.show === 'helpful' && !it.partNumbers.length && words.length > 0 && words.every(w => GENERIK.has(w)) && !figurePoints(it).length) return { ...base, reason: 'no_match' };
  const hay = konteks.trim() ? norm(konteks) : '';
  const nilai = (ws: string[]) => cands.map(c => nilaiKandidat(it, ws, c, model)).filter((n): n is Nilai => !!n)
    .map(n => hay ? { ...n, skor: n.skor + bonusKonteks(n.c, ws, hay) } : n).sort((a, b) => b.skor - a.skor);
  let urut = nilai(words);
  if (it.matchHeading && bagian.length === 1) {
    const direct = urut.filter(n => norm(judulRingkas(n.c.title)).includes(norm(it.component)));
    if (direct.length) urut = direct;
  }
  if (bagian.length >= 2) {
    const subjects = it.component.split('+').map(norm);
    const perBagian = bagian.map((b, i) => nilai(b).find(n => !it.matchHeading || norm(judulRingkas(n.c.title)).includes(subjects[i]))).filter((n): n is Nilai => !!n);
    if (perBagian.length >= 2) {
      const seen = new Set<string>();
      urut = [...perBagian, ...urut].filter(n => !seen.has(n.c.storage_path) && !!seen.add(n.c.storage_path));
    }
  }
  if (!urut.length) return { ...base, reason: 'no_match' };

  if (it.purpose === 'foto_unit') {
    const semuaFoto = urut.filter(n => n.c.kind === 'photo');
    const part = semuaFoto[0]?.c.kategori === FOTO_PART;
    const foto = part
      ? semuaFoto.filter(n => n.c.kategori === FOTO_PART && n.skor >= semuaFoto[0].skor - 3).slice(0, MAX_FOTO_PART)
      : semuaFoto.slice(0, MAX_PHOTO_FIGURES);
    if (foto.length) return { ...base, figures: foto.map(n => toRef(n.c)) };
  }
  const top = urut[0].skor;
  const maks = it.show === 'explicit' || (it.matchHeading && bagian.length > 1) ? MAX_FIGURES : 1;
  const dipilih: Nilai[] = [];
  const usul: Nilai[] = [];
  for (const n of urut) {
    const kembar = [...dipilih, ...usul].some(x => chipKey(x.c.title) === chipKey(n.c.title) || x.c.storage_path === n.c.storage_path);
    if (kembar) continue;
    if (dipilih.length < maks && (bagian.length >= 2 || n.skor >= top - 3)) dipilih.push(n);
    else if (usul.length < MAX_SUGGESTIONS - 1 && n.skor >= top - 6) usul.push(n);
  }
  const pnKey = it.partNumbers.map(p => ` ${p.toLowerCase()} `);
  const inti = words.filter(x => !GENERIK.has(x));
  const items = dipilih.flatMap(({ c }) => c.kind === 'component' && !it.component.includes('+') && sensorLocation(words, it.purpose)
    ? sensorLabels(words, c.legend).slice(0, 4)
    : c.kind === 'exploded' && c.legend
    ? c.legend.split(/;\s+/).filter(e => pnKey.some(k => norm(e).includes(k)) || (inti.length > 0 && inti.every(x => ada(x, norm(e))))).slice(0, 4)
    : []);
  return {
    ...base,
    figures: dipilih.map(n => toRef(n.c)),
    more: usul.map(n => n.c.title),
    ...(usul.length && it.show !== 'helpful' ? { suggestions: usul.map(n => toRef(n.c)) } : {}),
    ...(items.length ? { items: items.map(e => e.slice(0, 160)) } : {}),
  };
}

export function toRef(c: FigureCandidate): ManualFigureRef {
  return {
    id: c.id, title: c.title, kind: c.kind as ManualFigureRef['kind'],
    ...(c.fig_code ? { figCode: c.fig_code } : {}),
    docName: c.doc_name, kategori: c.kategori, pageNum: c.page_num, storagePath: c.storage_path,
    ...(c.part_numbers?.length ? { partNumbers: c.part_numbers.slice(0, 12) } : {}),
    width: c.width, height: c.height,
    ...(Array.isArray(c.focus) && c.focus.length ? { focus: c.focus.slice(0, 8) } : {}),
    ...(c.legend ? { legend: c.legend.slice(0, 2000) } : {}),
  };
}

const SHOP_PURPOSES: ReadonlySet<FigurePurpose> = new Set<FigurePurpose>(['cara_kerja', 'troubleshooting', 'tes']);
const RPC_TAG: Partial<Record<FigurePurpose, string[]>> = {
  bongkar: ['#workshop'], rakit: ['#workshop'], lepas_pasang: ['#workshop'],
  tes: ['#troubleshooting'], troubleshooting: ['#troubleshooting'], urai: ['gambar urai'], foto_unit: ['#foto', 'brosur'],
  perawatan: ['#operator'], pengoperasian: ['#operator'], letak: ['letak komponen'], spesifikasi: ['spesifikasi', 'working range'],
};

export function rpcTerms(it: FigureIntent): string[] {
  if (it.purpose === 'spesifikasi' && it.component.toLowerCase() === 'pin and bushing') return ['pin and bushing'];
  const bagian = it.component.split('+').map(kata);
  const words = bagian.flatMap(b => b.some(w => !GENERIK.has(w)) ? b.filter(w => !GENERIK.has(w)) : b);
  const points = figurePoints(it);
  const frasa = it.component.split('+').map((s, i) => {
    const subject = norm(s).trim();
    const point = points.find(p => subject.includes(p));
    if (!point) return bagian[i].join(' ');
    if (subject.length <= 40) return subject;
    const tail = subject.slice(subject.indexOf(point));
    return tail.length <= 40 ? tail : tail.slice(0, 41).replace(/\s+\S*$/, '');
  }).filter(b => b.includes(' ') && b.length <= 40);
  if (/\bp\s*-?\s*q\b/i.test(it.component)) frasa.unshift('p-q diagram');
  return [...new Set([...points, ...words, ...frasa, ...(it.assembly ? [it.assembly] : []), ...words.flatMap(w => SINONIM[w] ?? []), ...(RPC_TAG[it.purpose] ?? [])])].slice(0, 20);
}

async function denganBatas<T>(p: PromiseLike<T>): Promise<T | 'timeout'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const { antreGambarMs } = deps();
  const awal = antreGambarMs?.() ?? 0;
  try {
    return await Promise.race([Promise.resolve(p), new Promise<'timeout'>(r => {
      let ditambah = 0;
      const habis = () => {
        const antre = Math.min((antreGambarMs?.() ?? 0) - awal, FIGURE_ANTRE_MAKS_MS);
        if (antre <= ditambah) return r('timeout');
        timer = setTimeout(habis, antre - ditambah);
        ditambah = antre;
      };
      timer = setTimeout(habis, FIGURE_TIMEOUT_MS);
    })]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function ambilLembar(model: string, it: FigureIntent): Promise<FigureCandidate | 'timeout' | 'error' | null> {
  const namedSheet = /\b(?:harness|connector chart)\b/i.test(it.component);
  if (!it.system && !namedSheet) return null;
  const title = namedSheet ? (/\bharness\b/i.test(it.component) ? 'Harness' : 'Connector Chart')
    : it.system === 'hidrolik' ? 'Hydraulic Circuit Diagram' : 'Electrical Circuit Diagram';
  const res = await denganBatas(deps().supabase.from('manual_figures').select(KOLOM).eq('model', model).eq('kategori', 'Circuit Diagram').eq('kind', 'sheet').eq('enabled', true)
    .ilike('title', `%${title}%`).limit(32)).catch(() => null);
  if (res === 'timeout') return res;
  if (!res || (res as { error: unknown }).error) return 'error';
  const rows = ((res as { data: FigureCandidate[] | null }).data ?? []).filter(c => cocokUnit(c, model));
  const label = (s: string) => norm(s).replace(/\b(?:ac|air conditioning)\b/g, 'air conditioner')
    .replace(/\bshutdown\b/g, 'shut down')
    .replace(/\b(?:diagram|skema|circuit|rangkaian|electrical|electricity|listrik|hydraulic|hidrolik|wiring|standard|standar|optional|opsional|lembar|penuh|full|complete|lengkap|keseluruhan|seluruh|semua)\b/g, '')
    .trim().replace(/\s+/g, ' ');
  const name = label(it.component);
  const terms = name.split(' ').filter(Boolean);
  const matches = rows.filter(r => {
    const optional = /\boptional\b/i.test(r.title);
    if (!terms.length) return optional === it.optional;
    const words = label(r.title).split(' ');
    return (!it.optional || optional) && terms.every(w => words.includes(w));
  });
  const exact = matches.filter(r => label(r.title) === name);
  const best = exact.length ? exact : matches;
  return best.length === 1 ? best[0] : null;
}

async function cariKandidat(model: string, it: FigureIntent, terms: string[], embedding: number[] | null): Promise<FigureCandidate[] | 'timeout' | 'error'> {
  const res = await denganBatas(deps().supabase.rpc('match_manual_figures', {
    p_model: model, p_terms: terms, p_part_numbers: [...new Set(it.partNumbers.flatMap(varianPn))],
    p_query_embedding: embedding ? `[${embedding.join(',')}]` : null, p_limit: 30,
  })).catch(() => 'error' as const);
  if (res === 'timeout' || res === 'error') return res;
  const { data, error } = res as { data: FigureCandidate[] | null; error: { message?: string } | null };
  if (error) {
    console.warn('[figures] rpc error: %s', error.message);
    return 'error';
  }
  return data ?? [];
}

export async function lookupFigures(model: string, it: FigureIntent, embedding?: number[] | null | (() => Promise<number[] | null>)): Promise<FigureResult> {
  const hasil = await cariGambar(model, it, embedding);
  if (hasil.figures.length || it.show !== 'explicit' || it.purpose !== 'wiring' || !it.system || it.partNumbers.length
    || /\b(?:harness|connector|konektor)\b/i.test(it.component) || (it.source && it.source !== 'Circuit Diagram')) return hasil;
  const lembar = await ambilLembar(model, { ...it, component: '' });
  return lembar && typeof lembar === 'object' ? { intent: { ...it, fullSheet: true }, figures: [toRef(lembar)], more: [] } : hasil;
}

async function cariGambar(model: string, it: FigureIntent, embedding?: number[] | null | (() => Promise<number[] | null>)): Promise<FigureResult> {
  const base: FigureResult = { intent: it, figures: [], more: [] };
  if (it.show === 'none' && !it.partNumbers.length) return base;
  if (it.fullSheet) {
    if (it.source && it.source !== 'Circuit Diagram') return { ...base, reason: 'no_match' };
    const lembar = await ambilLembar(model, it);
    if (lembar === 'timeout' || lembar === 'error') return { ...base, reason: lembar };
    return lembar ? { ...base, figures: [toRef(lembar)] } : { ...base, reason: 'no_match' };
  }
  if (model === ZX138 && it.show === 'explicit' && it.purpose === 'foto_unit' && !it.source && it.partNumbers.length) {
    const photos = await fotoPartUntuk(model, it.partNumbers);
    const figures = pilihFotoPart(photos, it.partNumbers.join(' '));
    return figures.length ? { ...base, figures } : { ...base, reason: 'no_match' };
  }
  const terms = rpcTerms(it);
  if (!terms.length && !it.partNumbers.length) return { ...base, reason: 'no_match' };
  const t0 = Date.now();
  const tag = new Set(RPC_TAG[it.purpose] ?? []);
  const tanpaTag = terms.filter(t => !tag.has(t));
  const frasa = tanpaTag.filter(t => t.includes(' '));
  const perSubject = it.matchHeading ? it.component.split('+').map(s => [s.trim()]) : [];
  const searches = perSubject.length ? perSubject : [
    ...(model === 'KCM 60ZV' && SHOP_PURPOSES.has(it.purpose) && tanpaTag.length ? [[...tanpaTag, '#workshop']] : []),
    terms,
    ...(it.purpose === 'spesifikasi' && tanpaTag.length ? [[...tanpaTag, 'maintenance standard', '#workshop']] : []),
    ...(JUDUL_PROSEDUR[it.purpose] && it.component.trim() && !it.component.includes('+')
      ? [[...JUDUL_PROSEDUR[it.purpose]!.map(v => `${v} of ${it.component.trim().toLowerCase()}`), '#workshop']] : []),
    tanpaTag,
    frasa,
  ];
  const kueri = searches.filter((t, i, all) => t.length && all.findIndex(x => x.join('|') === t.join('|')) === i).slice(0, perSubject.length || 3);
  if (!kueri.length) kueri.push([]);
  let data = await Promise.all(kueri.map(t => cariKandidat(model, it, t, null))).then(hasil => {
    const ok = hasil.filter((h): h is FigureCandidate[] => Array.isArray(h));
    if (!ok.length) return hasil[0];
    const gabung: FigureCandidate[] = [];
    for (const c of ok.flat()) if (!gabung.some(g => g.id === c.id)) gabung.push(c);
    return gabung;
  });
  let out = Array.isArray(data) ? selectFigures(it, data, model) : null;
  const emb = embedding && (!out || !out.figures.length) ? (typeof embedding === 'function' ? await embedding().catch(() => null) : embedding) : null;
  if (emb && emb.length === 3072) {
    const lagi = await cariKandidat(model, it, terms, emb);
    const out2 = Array.isArray(lagi) ? selectFigures(it, lagi, model) : null;
    if (out2 && (out2.figures.length || !out)) { data = lagi; out = out2; }
  }
  if (!out) {
    console.warn('[figures] %s %dms', data, Date.now() - t0);
    return { ...base, reason: data === 'timeout' ? 'timeout' : 'error' };
  }
  console.info('[figures] %s/%s komponen=%s pn=%s kandidat=%d tampil=%d usul=%d%s %dms', it.show, it.purpose, JSON.stringify(it.component),
    it.partNumbers.join(',') || '-', Array.isArray(data) ? data.length : 0, out.figures.length, out.suggestions?.length ?? 0, out.reason ? ` reason=${out.reason}` : '', Date.now() - t0);
  return Array.isArray(data) && data.length ? { ...out, kandidat: data } : out;
}

const SITASI_RE = /\(([^()\n]{0,80}\b(?:Manual|Catalog|Diagram|Principle|News)\b[^()\n]{0,120})\)/g;

export function konteksGambar(rag: string, history: Array<{ role: string; content: string }>): string {
  const section = [...rag.matchAll(/^Section:\s*([^\n]+)/gim)].map(m => m[1]).slice(0, 8);
  const lalu = [...history].reverse().find(m => m.role === 'assistant' && m.content?.trim())?.content ?? '';
  const sitasi = [...lalu.matchAll(SITASI_RE)].map(m => m[1]).slice(0, 6);
  return [...section, ...sitasi].join(' ; ');
}

export function sesuaikanKonteks(res: FigureResult, konteks: string, model?: string): FigureResult {
  if (!res.kandidat?.length || !konteks.trim() || res.intent.fullSheet || res.intent.purpose === 'foto_unit') return res;
  const baru = selectFigures(res.intent, res.kandidat, model, konteks);
  if (!baru.figures.length) return res;
  const lama = res.figures.map(f => f.storagePath).join('|'), kini = baru.figures.map(f => f.storagePath).join('|');
  if (lama !== kini) console.info('[figures] konteks: %s → %s', res.figures.map(f => f.title.slice(0, 50)).join(' + ') || '-', baru.figures.map(f => f.title.slice(0, 50)).join(' + '));
  return { ...baru, kandidat: res.kandidat };
}

const MAX_GAMBAR_KATALOG = 4;
const PN_BARIS_RE = /^[ \t]*[0-9A-Z]{1,5}[ \t]*\|[ \t]*([A-Z0-9][A-Z0-9-]{3,15})[ \t]*\|/gim;
const PN_JAWABAN_RE = /\b[A-Z0-9][A-Z0-9-]{4,15}\b/gi;
const PN_KCM_RE = /^[ \t]*\d{1,3}[A-Z][ \t]+(\d{5}-\d{5})(?:-\d+)?[ \t]{2,}/gm;
const PN_YZ_RE = /^[ \t]*(?:\d{1,3}[A-Z]?[ \t]+)?(YZ\d{9,10})[ \t]{2,}/gm;
const HALAMAN_KCM_RE = /^[ \t]*((?:NB6|VB4|OB1)-\d{3})[ \t]*\r?$/m;
const pnBersih = (p: string) => p.replace(/-/g, '').toUpperCase();
const FOTO_PART = 'FOTO PART';
const MAX_FOTO_PART = 3;
const ZX138 = 'ZX138MF-5G';
const TOKO_BLIBLI_HEXINDO = 'Foto part Blibli — PT Hexindo Adiperkasa Tbk Flagship Store';
function varianPn(p: string): string[] {
  const k = pnBersih(p);
  return [...new Set([p, k, k.replace(/(\d)[A-Z]{1,4}$/, '$1'), k.replace(/^Z(\d{6})$/, '$1')])];
}
export const kodePart = (teks: string) =>
  [...new Set([...teks.matchAll(PN_JAWABAN_RE)].map(m => pnBersih(m[0])).filter(k => /\d{4}/.test(k) && !/^(?:ZX|ZW)\d/.test(k)))].slice(0, 400);

export async function fotoPartUntuk(model: string, pns: string[]): Promise<FigureCandidate[]> {
  const daftar = [...new Set(pns.flatMap(varianPn))].slice(0, 400);
  if (!daftar.length) return [];
  const t0 = Date.now();
  const sb = deps().supabase;
  if (!sb) return [];
  const query = sb.from('manual_figures').select(KOLOM).eq('kategori', FOTO_PART)
    .eq('kind', 'photo').eq('enabled', true);
  const photos = query.eq('model', model).overlaps('part_numbers', daftar).limit(60);
  const literal = [...new Set(pns)].slice(0, 400);
  const shared = model === ZX138
    ? Promise.all([
        sb.from('manual_figures').select('part_numbers').eq('model', model).eq('enabled', true)
          .eq('kategori', 'PARTS CATALOG').overlaps('part_numbers', literal).limit(300),
        sb.from('manual_figures').select(KOLOM).eq('kategori', FOTO_PART).eq('kind', 'photo')
          .eq('doc_name', TOKO_BLIBLI_HEXINDO).eq('enabled', true).neq('model', model)
          .overlaps('part_numbers', literal).limit(300),
      ]).then(([catalog, blibli]) => {
        if (catalog.error || blibli.error) return [];
        const requested = new Set(literal.map(pnBersih));
        const catalogRows = (catalog.data ?? []) as Array<Pick<FigureCandidate, 'part_numbers'>>;
        const confirmed = new Set(catalogRows.flatMap(row => (row.part_numbers ?? []).map(pnBersih))
          .filter(pn => requested.has(pn)));
        return ((blibli.data ?? []) as FigureCandidate[]).flatMap(row => {
          const part_numbers = (row.part_numbers ?? []).filter(pn => confirmed.has(pnBersih(pn)));
          return part_numbers.length ? [{ ...row, part_numbers, exact_photo_pn: true }] : [];
        });
      })
    : null;
  const [res, tambahan] = await Promise.all([
    denganBatas<{ data: FigureCandidate[] | null; error: unknown }>(photos).catch(() => null),
    shared ? denganBatas(shared).catch(() => null) : null,
  ]);
  const native = res && res !== 'timeout' && !res.error ? res.data : null;
  const data = [...(native ?? []), ...(Array.isArray(tambahan) ? tambahan : [])];
  console.info('[figures] foto part pn=%d ada=%d %dms', daftar.length, data.length, Date.now() - t0);
  return data;
}

export function pilihFotoPart(cands: FigureCandidate[], jawaban: string, maks = MAX_FOTO_PART): ManualFigureRef[] {
  if (!cands.length || !jawaban) return [];
  const disebut: string[] = [];
  for (const m of jawaban.matchAll(PN_JAWABAN_RE)) {
    const k = pnBersih(m[0]);
    if (/\d{4}/.test(k) && !disebut.includes(k)) disebut.push(k);
  }
  const out: FigureCandidate[] = [];
  for (const pn of disebut) {
    if (out.length >= maks) break;
    const varian = new Set(varianPn(pn));
    const pnFoto = (c: FigureCandidate) => (c.part_numbers ?? []).map(pnBersih);
    const persis = cands.find(c => pnFoto(c).includes(pn));
    const dasar = persis ?? cands.find(c => !c.exact_photo_pn && pnFoto(c).some(x => varian.has(x)));
    if (dasar && !out.includes(dasar)) out.push(dasar);
  }
  return out.map(toRef);
}
const kunciJudul = (s: string) => s.toUpperCase().replace(/^MESIN [^:]+:\s*/, '').replace(/\s+—\s+GAMBAR URAI.*$/, '').replace(/<[^>]*>/g, '').replace(/[^0-9A-Z]+/g, '');
const dasarJudul = (s: string) => kunciJudul(s.toUpperCase().replace(/\s+—\s+GAMBAR URAI.*$/, '').replace(/<[^>]*>/g, '')
  .replace(/\s+-\s+.*$/, '').replace(/(\s*\((?:WITH|W\/|REINFORCEMENT|OPT|FOR|GRAMMER|WITHOUT)[^)]*\))+\s*$/, ''));

interface PetaKatalog { section: string; pns: string[]; figures: FigureCandidate[] }

interface PotonganKatalog { section: string; pns: string[]; kategori: string; kode?: string }

function potonganKcm(section: string, isi: string): PotonganKatalog[] {
  const judul = new Map([...section.replace(/\s*\(Part \d+\/\d+\)/gi, '').matchAll(/((?:NB6|VB4|OB1)-\d{3})\s+(.+?)(?=\s+\+\s+(?:NB6|VB4|OB1)-\d{3}|$)/g)].map(m => [m[1], m[2].trim()]));
  const perKode = new Map<string, Set<string>>();
  const potong = isi.split(new RegExp(HALAMAN_KCM_RE.source, 'm'));
  for (let i = 1; i < potong.length; i += 2) {
    const pns = perKode.get(potong[i]) ?? new Set<string>();
    for (const m of potong[i + 1].matchAll(PN_KCM_RE)) pns.add(pnBersih(m[1]));
    perKode.set(potong[i], pns);
  }
  return [...perKode].filter(([, pns]) => pns.size)
    .map(([kode, pns]) => ({ section: judul.get(kode) ?? section, pns: [...pns], kategori: 'PARTS CATALOG', kode }));
}

export function potonganKatalog(rag: string): PotonganKatalog[] {
  return rag.split(/\n(?=Section:)/).flatMap(c => {
    const sumber = [...c.matchAll(/^(?:Catalog|Kategori|Category):[ \t]*((?:ENGINE )?PARTS CATALOG)[ \t]*\r?$/gim)].map(m => m[1].toUpperCase());
    const section = /^Section:[ \t]*([^\n]+)/m.exec(c)?.[1]?.trim();
    if (!sumber.length || !section) return [];
    if (HALAMAN_KCM_RE.test(c)) return potonganKcm(section, c);
    const mesinKcm = /^ENGINE PARTS CATALOG - (\d{3}) - (.+)$/.exec(section);
    const pns = [...new Set([...c.matchAll(PN_BARIS_RE), ...(mesinKcm ? c.matchAll(PN_YZ_RE) : [])].map(m => pnBersih(m[1])))];
    const kategori = sumber.includes('ENGINE PARTS CATALOG') ? 'ENGINE PARTS CATALOG' : 'PARTS CATALOG';
    return pns.length ? [{ section: mesinKcm?.[2] ?? section, pns, kategori, ...(mesinKcm ? { kode: mesinKcm[1] } : {}) }] : [];
  });
}

export function cocokKatalog(section: string, pns: string[], f: Pick<FigureCandidate, 'title' | 'part_numbers'> & { fig_code?: string | null }, kode?: string): number {
  const set = new Set(pns);
  const fp = (f.part_numbers ?? []).map(pnBersih);
  const sama = fp.filter(p => set.has(p)).length;
  const rasio = pns.length ? sama / pns.length : 0;
  const k1 = kunciJudul(section), k2 = kunciJudul(f.title), d1 = dasarJudul(section), d2 = dasarJudul(f.title);
  const sekode = !!kode && !!f.fig_code && (f.fig_code === kode || f.fig_code.startsWith(`${kode}-`));
  if (kode && f.fig_code && !sekode && (kode.includes('-') || sama < 5)) return 0;
  const judul = k1 === k2 || (sekode && sama >= 1) ? 3 : d1 === d2 ? 2 : d1.length >= 6 && (k2.startsWith(d1) || k1.startsWith(d2)) ? 1 : 0;
  const ok = (judul >= 2 && (sama >= 1 || !fp.length)) || (judul === 1 && sama >= 2) || (sama >= 5 && rasio >= 0.6);
  return ok ? judul * 10 + rasio * 10 + sama / 100 : 0;
}

export function petakanKatalog(potongan: PotonganKatalog[], cands: FigureCandidate[]): PetaKatalog[] {
  return potongan.map(p => {
    const nilai = cands.filter(c => c.kind === 'exploded' && c.kategori === p.kategori).map(c => ({ c, s: cocokKatalog(p.section, p.pns, c, p.kode) })).filter(x => x.s > 0);
    const top = Math.max(0, ...nilai.map(x => x.s));
    const figures = nilai.filter(x => x.s >= top - 10).sort((a, b) => b.s - a.s || a.c.page_num - b.c.page_num).map(x => x.c);
    return { ...p, figures };
  }).filter(p => p.figures.length);
}

export async function petaGambarKatalog(model: string, potongan: PotonganKatalog[]): Promise<PetaKatalog[]> {
  if (!potongan.length) return [];
  const pns = [...new Set(potongan.flatMap(p => p.pns.slice(0, 60)))].slice(0, 400);
  const t0 = Date.now();
  const res = await denganBatas(deps().supabase.from('manual_figures').select(KOLOM).eq('model', model).in('kategori', [...new Set(potongan.map(p => p.kategori))])
    .eq('kind', 'exploded').eq('enabled', true).overlaps('part_numbers', pns).limit(1000)).catch(() => null);
  if (!res || res === 'timeout' || (res as { error: unknown }).error) {
    console.warn('[figures] katalog gagal (%s) %dms', res === 'timeout' ? 'timeout' : 'error', Date.now() - t0);
    return [];
  }
  const peta = petakanKatalog(potongan, ((res as { data: FigureCandidate[] | null }).data ?? []).filter(c => cocokUnit(c, model)));
  console.info('[figures] katalog section=%d bergambar=%d %dms', potongan.length, peta.length, Date.now() - t0);
  return peta;
}

export function pilihGambarKatalog(peta: PetaKatalog[], jawaban: string, maks = MAX_GAMBAR_KATALOG): ManualFigureRef[] {
  if (!peta.length || !jawaban) return [];
  const disebut = new Map<string, number>();
  const reman = new Set<string>();
  for (const m of jawaban.matchAll(PN_JAWABAN_RE)) {
    const k = pnBersih(m[0]);
    if (/\dPI$/.test(k)) reman.add(k.slice(0, -2));
    for (const v of [k, k.replace(/(\d)[A-Z]{1,4}$/, '$1')]) if (!disebut.has(v)) disebut.set(v, m.index ?? 0);
  }
  const dipakai = peta.map(p => {
    const kutip = p.pns.filter(x => disebut.has(x));
    return { p, kutip, pertama: Math.min(...kutip.map(x => disebut.get(x)!), Infinity) };
  }).filter(x => x.kutip.length)
    .sort((a, b) => b.kutip.length - a.kutip.length || a.pertama - b.pertama);
  const varian = (f: FigureCandidate) => `${kunciJudul(f.title)}|${/gambar urai\s+(\d+\/\d+)/i.exec(f.title)?.[1] ?? ''}`;
  const out: FigureCandidate[] = [];
  const tercakup = new Set<string>();
  for (const { p, kutip } of dipakai) {
    if (kutip.every(x => tercakup.has(x))) continue;
    const k = new Set(kutip);
    const kena = p.figures.filter(f => (f.part_numbers ?? []).some(x => k.has(pnBersih(x))));
    if (!kena.length && kutip.some(pn => reman.has(pn))) {
      const assembly = p.figures.find(f => kunciJudul(f.title) === kunciJudul(p.section));
      if (assembly) kena.push(assembly);
    }
    for (const f of kena.slice(0, 2)) {
      if (out.length >= maks || out.some(o => o.storage_path === f.storage_path || (o.doc_name !== f.doc_name && varian(o) === varian(f)))) continue;
      out.push(f);
      for (const pn of f.part_numbers ?? []) tercakup.add(pnBersih(pn));
    }
  }
  return out.map(toRef);
}

export function catatanKatalog(peta: PetaKatalog[]): string {
  if (!peta.length) return '';
  return '\n\n[GAMBAR URAI PARTS CATALOG: aplikasi menempelkan otomatis gambar urai resmi HANYA untuk section Parts Catalog yang part number-nya kamu kutip di jawaban. Untuk part yang PN-nya kamu kutip: sebut nama section dan nomor item agar teknisi bisa mencocokkan di gambar, dan JANGAN bilang gambarnya tidak tersedia. JANGAN menyebut gambar section/komponen lain sebagai pengganti, JANGAN menulis "terlampir" untuk komponen yang PN-nya tidak kamu kutip, JANGAN menulis link/URL atau sintaks gambar.]';
}

export const CATATAN_KATALOG_MENYUSUL = '\n\n[GAMBAR URAI PARTS CATALOG: aplikasi menempelkan otomatis gambar urai resmi bila tersedia, HANYA untuk section yang part number-nya kamu kutip. JANGAN menjanjikan atau menyangkal ketersediaan gambar, JANGAN menyebut gambar section/komponen lain sebagai pengganti, JANGAN menulis link/URL atau sintaks gambar.]';

export function gabungGambarKatalog(res: FigureResult | null, katalog: ManualFigureRef[], intent: FigureIntent): FigureResult | null {
  if (!katalog.length) return res;
  const lain = (res?.figures ?? []).filter(f => !(katalogParts(f.kategori) && f.kind === 'exploded') && !katalog.some(k => k.storagePath === f.storagePath));
  const usul = (res?.suggestions ?? []).filter(f => !(katalogParts(f.kategori) && f.kind === 'exploded') && ![...katalog, ...lain].some(k => k.storagePath === f.storagePath));
  return {
    ...(res ?? { intent, more: [] }),
    figures: [...katalog, ...lain.slice(0, MAX_FIGURES)],
    suggestions: usul.length ? usul : undefined,
    reason: undefined,
  };
}

const TUJUAN_RE: Array<[RegExp, FigurePurpose]> = [
  [/\b(?:konektor\w*|connector|pinout|pin)\b/i, 'konektor'], [/\b(?:wiring|kabel|circuit|rangkaian|jalur)\b/i, 'wiring'],
  [/\b(?:letak\w*|posisi\w*|lokasi\w*|dimana|dmn)\b/i, 'letak'], [/\b(?:bongkar\w*|overhaul)\b/i, 'bongkar'],
  [/\b(?:urai\w*|exploded|part\s*number|dalaman|inner)\b/i, 'urai'], [/\b(?:cara\s+kerja|fungsi\w*|prinsip)\b/i, 'cara_kerja'],
  [/\b(?:foto\w*|photo\w*)\b/i, 'foto_unit'],
];
const BUANG_RE = /\b(?:lanjutan\s+teknisi|gambar\w*|g[a-z]{0,3}b[a-z]{0,2}[rt](?:ny|nya)?|gbr|foto\w*|pictures?|images?|drawings?|schematics?|photos?|send|show|give|please|the|of|me|skema\w*|diagram\w*|wiring|circuit\w*|rangkaian|konektor\w*|pinout|letak\w*|posisi\w*|lokasi\w*|dimana|dmn|tolong|coba|kirim\w*|tampilkan|lihat|minta|cek|cara|kerja|fungsi\w*|detail(?:ed)?|dong|ya|nya|di|ke|dan|yang|yg|untuk|utk|ada?|ngga?k?|gak|ga|mana|mna|saya|sy|berat|weight|berapa|brp)\b/gi;

const KATA_PASANG_RE = /\b(?:pasang\w*|masang\w*|install\w*|reassembl\w*)\b/i;
const KATA_LEPAS_RE = /\b(?:lepas\w*|bongkar\w*|copot\w*|turun\w*|remov\w*|ganti\w*|replac\w*)\b/i;
const KATA_DALAM_RE = /\b(?:inner|innernya|isi\s+dalam\w*|komponen\s+dalam\w*|bagian\s+dalam\w*|dalaman\w*|internal\s+parts?)\b/i;

export function arahPemasangan(it: FigureIntent, text: string): FigureIntent {
  if (it.purpose === 'lepas_pasang' && KATA_PASANG_RE.test(text) && !KATA_LEPAS_RE.test(text)) return { ...it, purpose: 'rakit' };
  if ((it.purpose === 'bongkar' || it.purpose === 'umum') && KATA_DALAM_RE.test(text) && !KATA_LEPAS_RE.test(text)) return { ...it, purpose: 'urai' };
  return it;
}

export function intentCadangan(text: string): FigureIntent | null {
  if (!wantsFigure(text)) return null;
  const paket = /\bpart\s*number\b/i.test(text) && /\bpaket\s+overhaul\b/i.test(text);
  const request = paket ? text.replace(/\b(?:assy\s+)?(?:atau\s+)?paket\s+overhaul\b/gi, ' ') : text;
  const purpose = TUJUAN_RE.find(([re]) => re.test(request))?.[1] ?? 'umum';
  const subject = paket ? request.replace(/\b(?:part\s*number|muncul)\b/gi, ' ') : request;
  return {
    show: 'explicit', purpose,
    component: subject.replace(BUANG_RE, ' ').replace(/[:;,?!]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 5).join(' '),
    system: /\b(?:harness|air conditioner|ac)\b/i.test(text) ? 'listrik'
      : /\b(?:injection|injeksi|yanmar|4tnv88)\b/i.test(text) ? ''
      : /\b(?:hid?rolik\w*|hydrauli\w*|pompa|pump|valve|cylinder|silinder|swing|travel|boom|arm|bucket)\b/i.test(text) ? 'hidrolik'
      : /\b(?:(?:ke)?listrik\w*|electric\w*|relay|sensor|fuse|sekring|kabel|wiring|lampu|motor)\b/i.test(text) ? 'listrik' : '',
    partNumbers: (text.match(/\b[A-Z0-9-]+\b/gi) ?? []).map(t => extractCatalogCode(t)).filter((t): t is string => !!t).map(pnBersih).slice(0, 4),
    optional: /\b(?:optional|breaker|attachment)\b/i.test(text),
    fullSheet: /\b(?:diagram|skema|circuit|rangkaian)\b/i.test(text) && /\b(?:lengkap|keseluruhan|full|seluruh\w*|semua|lembar\s+penuh)\b/i.test(text),
  };
}

const JUDUL_KATEGORI_RE = /^(?:ENGINE (?:INSPECTION|ASSEMBLY|DISASSEMBLY|REASSEMBLY|REPAIR|TROUBLESHOOTING|MAINTENANCE)|GENERAL|TROUBLESHOOTING\w*|COMPONENT (?:SPECS|OPERATION)|SECTION|MAINTENANCE(?: STANDARD)?|PERFORMANCE STANDARD|(?:HYDRAULIC|ELECTRICAL) SYSTEM|OPERATION|OPERATOR|SYSTEM|SPECIFICATIONS?)\b/i;

export const komponenGenerik = (component: string): boolean => {
  const words = kata(component);
  return words.length === 1 && GENERIK.has(words[0]);
};

export function intentDariRag(rag: string, it: FigureIntent): FigureIntent | null {
  if (it.fullSheet || it.partNumbers.length || it.component.includes('+')) return null;
  const words = kata(it.component);
  const inti = words.filter(w => !GENERIK.has(w));
  const bebas = !words.length || komponenGenerik(it.component);
  const required = bebas ? [] : inti.length ? inti : words;
  for (const [, judul] of rag.matchAll(/^Section:\s*([^\n]+)/gim)) {
    if (varianLain(it, judul)) continue;
    const assemblies = manualAssemblies(judul);
    if (it.assembly && assemblies.length && !assemblies.includes(it.assembly)) continue;
    const segmen = judul.split(/\s*→/)[0].split(/\s+-\s+/).map(s => s.replace(/\(.*?\)/g, '').replace(/^Group\s+\d+\s+/i, '').trim()).filter(Boolean);
    const pokok = bebas && segmen.length > 1 && !JUDUL_KATEGORI_RE.test(segmen[0]) ? segmen[0] : segmen.at(-1) ?? '';
    const komponen = pokok.split(/\s*(?:,|&|\band\b)\s*/i)[0].split(/\s+/).slice(0, 5).join(' ');
    if (!komponen || komponen.toLowerCase() === it.component.toLowerCase()) continue;
    const hay = norm(komponen);
    if (!required.every(w => ada(w, hay))) continue;
    return { ...it, component: komponen };
  }
  return null;
}

const BUKAN_SUBJEK = new Set(['mesin', 'engine', 'troubleshooting', 'disassembly', 'assembly', 'removal', 'installation', 'outline',
  'operation', 'summary', 'measurement', 'preparation', 'inspection', 'test', 'component', 'components', 'machine', 'performance',
  'operational', 'standard', 'optional', 'hal', 'not', 'does', 'but', 'over', 'when', 'while', 'into', 'from', 'with', 'used', 'langkah',
  'halaman', 'brosur', 'specification', 'specifications', 'gambar', 'urai', 'konektor', 'iii', 'sequence']);

export const SIFAT_SISTEM = new Set(['hydraulic', 'electric', 'electrical', 'pilot']);

export function subjekJudul(title: string): string[] {
  let inti = judulRingkas(title).replace(/^(?:Mesin\s+[^:]{1,40}|Halaman brosur|Foto):\s*/i, '').replace(/\s+—\s+gambar urai.*$/i, '');
  for (let lama = ''; lama !== inti;) { lama = inti; inti = inti.replace(/\([^()]*\)/g, ' '); }
  const bagian = inti.split(/\s+—\s+/);
  const pilih = bagian.find(b => kata(b).some(w => w.length >= 3 && !GENERIK.has(w) && !BUKAN_SUBJEK.has(w))) ?? bagian[0];
  const subjek = [...new Set(kata(pilih).filter(w => w.length >= 3 && !/^\d+$/.test(w) && !GENERIK.has(w) && !BUKAN_SUBJEK.has(w)))];
  return subjek.every(w => SIFAT_SISTEM.has(w)) ? [] : subjek;
}

const adaDiJawaban = (w: string, teks: string) => ada(w, teks) || (w.length > 4 && w.endsWith('s') && ada(w.slice(0, -1), teks));

export function saringDenganJawaban(res: FigureResult, jawaban: string): FigureResult {
  if (res.intent.show !== 'helpful' || !res.figures.length) return res;
  const teks = norm(jawaban);
  const nyambung = (f: ManualFigureRef) => {
    const points = figurePoints(res.intent);
    if (points.length && !points.every(point => manualTestPoints(jawaban).includes(point))) return false;
    const words = kata(res.intent.component);
    if (f.kind === 'component' && !res.intent.component.includes('+') && sensorLocation(words, res.intent.purpose)
      && sensorLabels(words, f.legend).length) {
      return jawaban.split(/[.!?;\n]/).some(line => sameLabel(words, line))
        && (!res.intent.assembly || manualAssemblies(jawaban).includes(res.intent.assembly));
    }
    if (f.kind === 'component' && (points.length || res.intent.detail || res.intent.purpose === 'letak') && matchLabel(res.intent.component, f.legend) && teks.includes(norm(res.intent.component))) {
      return !res.intent.assembly || manualAssemblies(jawaban).includes(res.intent.assembly);
    }
    const subjek = subjekJudul(f.title);
    if (points.length && teks.includes(norm(res.intent.component))) return true;
    return subjek.length > 0 && subjek.filter(w => adaDiJawaban(w, teks)).length / subjek.length >= 0.75;
  };
  const figures = res.figures.filter(nyambung);
  const assembly = res.intent.assembly ?? singleManualAssembly(jawaban);
  const suggestions = (res.suggestions ?? []).filter(s => {
    const listed = manualAssemblies(s.title);
    return (!assembly || !listed.length || listed.includes(assembly)) && (s.kind === 'sheet' || nyambung(s));
  });
  return { ...res, figures, more: suggestions.map(s => s.title), suggestions: suggestions.length ? suggestions : undefined };
}

export function figurePromptNote(r: FigureResult | null): string {
  if (!r) return '';
  const asked = r.intent.show === 'explicit';
  const semua = r.figures;
  if (semua.length) {
    const lines = semua.map((f, i) => `${i + 1}. ${f.title} — ${f.kategori}, ${f.docName}${f.kategori === FOTO_PART || /\bhal\.\s*[0-9a-z]/i.test(f.title) ? '' : `, hal. ${f.pageNum}`}`);
    let sisa = 2400;
    const legends = semua.filter(f => f.legend?.trim()).map(f => {
      const potong = f.legend!.slice(0, Math.min(f.kind === 'exploded' ? 1400 : 750, sisa));
      sisa -= potong.length;
      return potong.trim() ? `\nLegenda resmi ${f.kind === 'exploded' ? f.kategori : 'gambar'} (${f.title}): ${potong}` : '';
    }).join('');
    const foto = semua.every(f => f.kind === 'photo' && (f.kategori === 'BROCHURE' || f.kategori === FOTO_PART));
    return `\n\n[GAMBAR MANUAL TERLAMPIR DI DALAM JAWABAN (ditampilkan aplikasi, bukan olehmu)]\n${lines.join('\n')}`
      + (r.items?.length ? `\nBaris legenda yang cocok (kutip apa adanya, sebut nomor item agar teknisi bisa mencarinya di gambar): ${r.items.join(' | ')}` : '')
      + legends
      + '\nAplikasi meletakkan tiap gambar tepat sesudah paragraf/langkah yang menyebut nama komponennya — jadi sebut nama komponen pada gambar (istilah Inggris manual) di kalimat yang membahasnya, dan pisahkan paragraf/langkah dengan baris kosong. Boleh merujuk "lihat gambar" satu kali. JANGAN menulis link, URL, atau sintaks gambar markdown.'
      + (semua.some(f => f.kind === 'exploded') ? ' Gambar urai hanya menunjukkan susunan dan identitas part. Ambil prosedur dan nilai teknis dari teks manual yang relevan.' : '')
      + (foto ? ' Semua foto sudah tampil dalam galeri — cukup 1–2 kalimat pengantar, tanpa mengulang keterangan tiap foto.' : '')
      + (semua.some(f => /circuit/i.test(f.kategori)) ? ' Gambar circuit diagram menunjukkan posisi di skema, BUKAN letak fisik di unit — katakan begitu kalau teknisi menanyakan letak.' : '');
  }
  if (!asked || r.reason === 'timeout' || r.reason === 'error') return '';
  if (r.reason === 'pn_ambiguous') return `\n\n[GAMBAR TIDAK DITAMPILKAN: part number ini muncul di ${r.pnAmbiguousCount} gambar berbeda. Minta teknisi menyebut nama komponen/assembly-nya supaya gambar yang tepat bisa ditampilkan.]`;
  return '\n\n[GAMBAR TIDAK TERSEDIA DI INDEKS GAMBAR untuk permintaan ini. Jawab dengan teks saja dan katakan singkat bahwa gambar yang cocok untuk bagian itu belum ada. JANGAN mendeskripsikan gambar seolah-olah terlampir.]';
}

export const CATATAN_GAMBAR_MENYUSUL = '\n\n[Gambar manual dicari terpisah oleh aplikasi dan, bila ada, tampil sendiri di dalam jawaban. JANGAN membahas status gambar sama sekali: jangan bilang gambar sedang diproses, menyusul, akan dilampirkan, terlampir, tidak tersedia, atau bahwa format chat ini berbasis teks / tidak bisa mengirim gambar, dan JANGAN menggambarkan isi gambar/bagan seolah kamu melihatnya ("bagan menunjukkan…", "perhatikan posisi … pada gambar"). Langsung jawab isi teknisnya dari data, dan JANGAN menulis link/URL.]';
