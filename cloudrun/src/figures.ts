import { deps } from './deps';
import type { ManualFigureRef } from './types';
import type { FigureIntent, FigurePurpose } from './intent';

export type { ManualFigureRef };

export interface FigureCandidate {
  id: string; kind: string; title: string; fig_code: string | null; doc_name: string; kategori: string;
  page_num: number; storage_path: string; part_numbers: string[]; keywords: string[]; caption: string;
  width: number; height: number; focus: number[][] | null; legend?: string | null;
  pn_hit: boolean; lex_rank: number; trgm_sim: number; cos_sim: number | null;
}

export interface FigureResult {
  intent: FigureIntent;
  figures: ManualFigureRef[];
  suggestions?: ManualFigureRef[];
  more: string[];
  items?: string[];
  reason?: 'no_match' | 'pn_ambiguous' | 'timeout' | 'error';
  sheetFallback?: boolean;
  pnAmbiguousCount?: number;
}

export const MAX_FIGURES = 2;
export const MAX_PHOTO_FIGURES = 30;
export const MAX_SUGGESTIONS = 3;
export const FIGURE_TIMEOUT_MS = Number(process.env.MANUAL_FIGURES_TIMEOUT_MS) || 1500;
export const FIGURE_GRACE_MS = Number(process.env.MANUAL_FIGURES_GRACE_MS) || 250;
const KOLOM = 'id, kind, title, fig_code, doc_name, kategori, page_num, storage_path, part_numbers, keywords, caption, width, height, focus, legend';

const VISUAL_RE = /\b(?:gambar\w*|g[a-z]{0,3}b[a-z]{0,2}[rt](?:ny|nya)?|gbr|foto\w*|photo\w*|skema\w*|diagram\w*|wiring\w*|circuit\w*|rangkaian\w*|pinout|letak\w*|posisi\w*|lokasi\w*|dimana|dmn|dmna|urai\w*|exploded)\b/i;
export const wantsFigure = (text: string): boolean => VISUAL_RE.test(text);

const KECIL = new Set(['the', 'of', 'and', 'a', 'an', 'for', 'to', 'in', 'on', 'with', 'unit', 'machine', 'zaxis', 'hitachi',
  'inner', 'internal', 'parts', 'part', 'cross', 'section', 'sectional', 'detail', 'details', 'diagram', 'drawing', 'picture', 'image',
  'view', 'exploded', 'data', 'function', 'working', 'principle', 'location', 'layout', 'structure', 'overview', 'potongan', 'gambar',
  'dalaman', 'penampang', 'cara', 'kerja', 'fungsi', 'letak', 'posisi', 'procedure', 'prosedur']);
const GENERIK = new Set(['valve', 'motor', 'sensor', 'switch', 'relay', 'pump', 'cylinder', 'solenoid', 'controller', 'filter', 'oil', 'pressure',
  'light', 'control', 'pilot', 'main', 'engine', 'circuit', 'system', 'device', 'unit', 'harness', 'connector', 'assembly', 'kit', 'seal']);
const SINONIM: Record<string, string[]> = {
  pump: ['pompa'], cylinder: ['silinder'], pressure: ['tekanan', 'press'], battery: ['aki', 'baterai'], light: ['lampu'],
  switch: ['saklar', 'sw'], ecf: ['ecu', 'ecm'], ecu: ['ecf', 'ecm'], ecm: ['ecf', 'ecu'], ground: ['gnd', 'earth'], hour: ['hm'],
};

const norm = (s: string) => ` ${s.toLowerCase().replace(/[^0-9a-z]+/g, ' ').trim()} `;
const kata = (s: string) => norm(s).trim().split(' ').filter(w => w.length >= 2 && !KECIL.has(w));
const ada = (w: string, hay: string) => hay.includes(` ${w} `) || (w.length >= 4 && hay.includes(` ${w}s `)) || (SINONIM[w] ?? []).some(s => hay.includes(` ${s} `));
const judulRingkas = (t: string) => t.replace(/\s+·\s+.*$/, '').replace(/\s+—\s+langkah\s+\d+:.*?(?=\s\([^()]*\)\s*$|$)/i, '').replace(/\s*\[\d+\/\d+\]/g, '');
const chipKey = (t: string) => norm(judulRingkas(t).split(/\s+—\s+/)[0].replace(/\s*\(\+.*$/, ''));
const grupAssy = (c: FigureCandidate) => `${c.kategori}|${c.title.replace(/\s+—\s+gambar urai.*$/, '')}`;

function unitLain(title: string, model?: string): boolean {
  const asal = /^ZX(\d{2,3})/i.exec(model ?? '')?.[1];
  const disebut = [...title.matchAll(/\bZX\s?(\d{2,3})[A-Z]*/gi)].map(m => m[1]);
  return !!asal && disebut.length > 0 && !disebut.includes(asal);
}

const PROSEDUR: Partial<Record<FigurePurpose, RegExp>> = {
  bongkar: /^Disassembly\b/, rakit: /^(?:Assembly|Installation)\b|— Installation\b/, lepas_pasang: /^(?:Removal|Installation)\b|— (?:Removal|Installation)\b/,
};

function bobotSumber(p: FigurePurpose, c: FigureCandidate): number {
  const op = /operational principle/i.test(c.kategori), cd = /circuit/i.test(c.kategori);
  const ws = c.kategori === 'WORKSHOP MANUAL', ts = c.kategori === 'TROUBLESHOOTING', pc = c.kategori === 'PARTS CATALOG';
  const om = c.kategori === 'OPERATOR MANUAL', br = c.kategori === 'BROCHURE';
  const layout = c.keywords.includes('letak komponen');
  if (c.kind === 'photo') return p === 'foto_unit' ? 6 : p === 'perawatan' || p === 'spesifikasi' ? 0 : -6;
  if (layout && p !== 'letak') return -3;
  switch (p) {
    case 'letak': return layout ? 5 : cd && c.kind === 'component' ? 1 : om ? 1 : ws || pc ? -2 : 0;
    case 'cara_kerja': return op && !layout ? 5 : cd ? 2 : ts ? 0 : layout ? -1 : -4;
    case 'wiring': return cd ? (c.kind === 'connector' ? 2 : 4) : op || ts ? 1 : -4;
    case 'konektor': return cd ? (c.kind === 'connector' ? 6 : 2) : ts ? 1 : op ? 0 : -4;
    case 'bongkar': case 'rakit': case 'lepas_pasang': return ws ? (PROSEDUR[p]!.test(c.title) ? 6 : 3) : pc ? 0 : -3;
    case 'urai': return pc && c.kind === 'exploded' ? 6 : -3;
    case 'tes': return ts ? (/\btroubleshooting\b/i.test(c.title) ? 3 : 5) : ws ? 0 : op ? 0 : -3;
    case 'troubleshooting': return ts ? (/\btroubleshooting\b/i.test(c.title) ? 5 : 3) : op && !layout ? 2 : cd ? 1 : -4;
    case 'foto_unit': return -6;
    case 'spesifikasi': return br && c.kind === 'sheet' ? 6 : om ? 3 : op && /specification/i.test(c.title) ? 2 : -3;
    case 'perawatan': case 'pengoperasian': return om ? 5 : -2;
    default: return op ? 2 : cd ? 1 : ws || pc ? -2 : 0;
  }
}

interface Nilai { c: FigureCandidate; skor: number }

function nilaiKandidat(it: FigureIntent, words: string[], c: FigureCandidate, model?: string): Nilai | null {
  if (unitLain(c.title, model)) return null;
  const w = bobotSumber(it.purpose, c);
  if (w <= -4 && !c.pn_hit) return null;
  const legend = c.kind === 'exploded' && c.legend ? ` ${c.legend}` : '';
  const hay = norm(`${c.title} ${c.keywords.join(' ')} ${c.fig_code ?? ''}${legend}`);
  const judul = norm(judulRingkas(c.title));
  const hit = words.filter(x => ada(x, hay));
  const inti = words.filter(x => !GENERIK.has(x));
  const cov = words.length ? hit.length / words.length : 0;
  const cocok = c.pn_hit || (words.length > 0 && cov === 1) || (words.length >= 3 && cov >= 0.66 && inti.every(x => hit.includes(x)))
    || (c.cos_sim ?? 0) >= 0.72 || (!words.length && w > 0);
  if (!cocok) return null;
  const frasa = words.length >= 2 && judul.includes(` ${words.join(' ')} `) ? 2 : 0;
  const diJudul = words.filter(x => ada(x, judul)).length;
  let skor = w + cov * 4 + frasa + diJudul * 0.8 + Math.min(c.lex_rank, 1) + (c.cos_sim ?? 0) * 2 - c.title.length / 2000;
  if (c.pn_hit) skor += 10;
  if (/optional/i.test(c.title) && !it.optional) skor -= 2;
  return { c, skor };
}

export function selectFigures(it: FigureIntent, cands: FigureCandidate[], model?: string): FigureResult {
  const base: FigureResult = { intent: it, figures: [], more: [] };
  const grupPn = new Set(cands.filter(c => c.pn_hit).map(grupAssy));
  const bagian = it.component.split('+').map(kata).filter(b => b.length);
  const words = [...new Set(bagian.flat())];
  if (it.partNumbers.length && !words.length && grupPn.size > MAX_FIGURES) return { ...base, reason: 'pn_ambiguous', pnAmbiguousCount: grupPn.size };
  const nilai = (ws: string[]) => cands.map(c => nilaiKandidat(it, ws, c, model)).filter((n): n is Nilai => !!n).sort((a, b) => b.skor - a.skor);
  let urut = nilai(words);
  if (bagian.length >= 2) {
    const perBagian = bagian.map(b => nilai(b)[0]).filter((n): n is Nilai => !!n);
    if (perBagian.length >= 2) urut = [...perBagian, ...urut.filter(n => !perBagian.includes(n))];
  }
  if (!urut.length) return { ...base, reason: 'no_match' };

  if (it.purpose === 'foto_unit') {
    const foto = urut.filter(n => n.c.kind === 'photo').slice(0, MAX_PHOTO_FIGURES);
    if (foto.length) return { ...base, figures: foto.map(n => toRef(n.c)) };
  }
  const top = urut[0].skor;
  const maks = it.show === 'explicit' ? MAX_FIGURES : 1;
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
  const items = dipilih.flatMap(({ c }) => c.kind === 'exploded' && c.legend
    ? c.legend.split(/;\s+/).filter(e => pnKey.some(k => norm(e).includes(k)) || (inti.length > 0 && inti.every(x => ada(x, norm(e))))).slice(0, 4)
    : []);
  return {
    ...base,
    figures: dipilih.map(n => toRef(n.c)),
    more: usul.map(n => n.c.title),
    ...(usul.length ? { suggestions: usul.map(n => toRef(n.c)) } : {}),
    ...(items.length ? { items: items.map(e => e.slice(0, 160)) } : {}),
  };
}

function toRef(c: FigureCandidate): ManualFigureRef {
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

const RPC_TAG: Partial<Record<FigurePurpose, string[]>> = {
  bongkar: ['#workshop'], rakit: ['#workshop'], lepas_pasang: ['#workshop'],
  tes: ['#troubleshooting'], troubleshooting: ['#troubleshooting'], urai: ['gambar urai'], foto_unit: ['#foto', 'brosur'],
  perawatan: ['#operator'], pengoperasian: ['#operator'], letak: ['letak komponen'], spesifikasi: ['spesifikasi', 'working range'],
};

export function rpcTerms(it: FigureIntent): string[] {
  const bagian = it.component.split('+').map(kata);
  const words = bagian.flatMap(b => b.some(w => !GENERIK.has(w)) ? b.filter(w => !GENERIK.has(w)) : b);
  const frasa = bagian.map(b => b.join(' ')).filter(b => b.includes(' '));
  return [...new Set([...words, ...frasa, ...words.flatMap(w => SINONIM[w] ?? []), ...(RPC_TAG[it.purpose] ?? [])])].slice(0, 20);
}

async function denganBatas<T>(p: PromiseLike<T>): Promise<T | 'timeout'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([Promise.resolve(p), new Promise<'timeout'>(r => { timer = setTimeout(() => r('timeout'), FIGURE_TIMEOUT_MS); })]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function ambilLembar(model: string, it: FigureIntent): Promise<FigureCandidate | null> {
  if (!it.system) return null;
  const res = await denganBatas(deps().supabase.from('manual_figures').select(KOLOM).eq('model', model).eq('kind', 'sheet').eq('enabled', true)
    .ilike('title', it.system === 'hidrolik' ? '%Hydraulic Circuit Diagram%' : '%Electrical Circuit Diagram%').limit(4)).catch(() => null);
  if (!res || res === 'timeout' || (res as { error: unknown }).error) return null;
  const rows = ((res as { data: FigureCandidate[] | null }).data ?? []);
  return rows.find(r => /optional/i.test(r.title) === it.optional) ?? rows[0] ?? null;
}

export async function lookupFigures(model: string, it: FigureIntent, embedding?: number[] | null): Promise<FigureResult> {
  const base: FigureResult = { intent: it, figures: [], more: [] };
  if (it.show === 'none' && !it.partNumbers.length) return base;
  const terms = rpcTerms(it);
  if (!terms.length && !it.partNumbers.length) return { ...base, reason: 'no_match' };
  const t0 = Date.now();
  const lembarPromise = ['wiring', 'cara_kerja', 'konektor', 'troubleshooting'].includes(it.purpose) ? ambilLembar(model, it) : Promise.resolve(null);
  try {
    const res = await denganBatas(deps().supabase.rpc('match_manual_figures', {
      p_model: model, p_terms: terms, p_part_numbers: it.partNumbers,
      p_query_embedding: embedding && embedding.length === 3072 ? `[${embedding.join(',')}]` : null, p_limit: 30,
    }));
    if (res === 'timeout') {
      console.warn('[figures] timeout %dms', FIGURE_TIMEOUT_MS);
      return { ...base, reason: 'timeout' };
    }
    const { data, error } = res as { data: FigureCandidate[] | null; error: { message?: string } | null };
    if (error) {
      console.warn('[figures] rpc error: %s', error.message);
      return { ...base, reason: 'error' };
    }
    let out = selectFigures(it, data ?? [], model);
    const lembar = await lembarPromise;
    if (lembar && !out.figures.length && it.show === 'explicit' && out.reason === 'no_match') {
      out = { ...out, figures: [toRef(lembar)], sheetFallback: true, reason: undefined };
    } else if (lembar && out.figures.length && !out.figures.some(f => f.storagePath === lembar.storage_path)) {
      out = { ...out, suggestions: [...(out.suggestions ?? []).slice(0, MAX_SUGGESTIONS - 1), toRef(lembar)] };
    }
    console.info('[figures] %s/%s komponen=%s pn=%s kandidat=%d tampil=%d usul=%d%s %dms', it.show, it.purpose, JSON.stringify(it.component),
      it.partNumbers.join(',') || '-', data?.length ?? 0, out.figures.length, out.suggestions?.length ?? 0, out.reason ? ` reason=${out.reason}` : '', Date.now() - t0);
    return out;
  } catch (err) {
    console.warn('[figures] gagal: %s', (err as Error)?.message);
    return { ...base, reason: 'error' };
  }
}

const TUJUAN_RE: Array<[RegExp, FigurePurpose]> = [
  [/\b(?:konektor\w*|connector|pinout|pin)\b/i, 'konektor'], [/\b(?:wiring|kabel|circuit|rangkaian|jalur)\b/i, 'wiring'],
  [/\b(?:letak\w*|posisi\w*|lokasi\w*|dimana|dmn)\b/i, 'letak'], [/\b(?:bongkar\w*|overhaul)\b/i, 'bongkar'],
  [/\b(?:urai\w*|exploded|part\s*number|dalaman|inner)\b/i, 'urai'], [/\b(?:cara\s+kerja|fungsi\w*|prinsip)\b/i, 'cara_kerja'],
  [/\b(?:foto\w*|photo\w*)\b/i, 'foto_unit'],
];
const BUANG_RE = /\b(?:gambar\w*|g[a-z]{0,3}b[a-z]{0,2}[rt](?:ny|nya)?|gbr|foto\w*|skema\w*|diagram\w*|wiring|circuit\w*|rangkaian|konektor\w*|pinout|letak\w*|posisi\w*|lokasi\w*|dimana|dmn|tolong|coba|kirim\w*|tampilkan|lihat|minta|cek|cara|kerja|fungsi\w*|detail|dong|ya|nya|di|ke|dan|yang|yg|untuk|utk|ada|mana|mna|saya|sy)\b/gi;

export function intentCadangan(text: string): FigureIntent | null {
  if (!wantsFigure(text)) return null;
  const purpose = TUJUAN_RE.find(([re]) => re.test(text))?.[1] ?? 'umum';
  return {
    show: 'explicit', purpose,
    component: text.replace(BUANG_RE, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 5).join(' '),
    system: /\b(?:hidrolik|hydraulic|pompa|pump|valve|cylinder|silinder|swing|travel)\b/i.test(text) ? 'hidrolik'
      : /\b(?:listrik|electrical|relay|sensor|fuse|sekring|kabel|wiring|lampu|motor)\b/i.test(text) ? 'listrik' : '',
    partNumbers: [...text.toUpperCase().matchAll(/\b([A-Z]{1,3}\d{5,12}|\d{7,10})\b/g)].map(m => m[1]).slice(0, 4),
    optional: /\b(?:optional|breaker|attachment)\b/i.test(text),
  };
}

export function intentDariRag(rag: string, it: FigureIntent): FigureIntent | null {
  const judul = /^Section:\s*([^\n]+)/im.exec(rag)?.[1];
  if (!judul) return null;
  const komponen = judul.split(/\s+-\s+/).pop()!.replace(/\(.*?\)/g, '').trim().split(/\s+/).slice(0, 5).join(' ');
  return komponen && komponen.toLowerCase() !== it.component.toLowerCase() ? { ...it, component: komponen } : null;
}

export function saringDenganJawaban(res: FigureResult, jawaban: string): FigureResult {
  if (res.intent.show !== 'helpful' || !res.figures.length) return res;
  const teks = norm(jawaban);
  const nyambung = (f: ManualFigureRef) => kata(judulRingkas(f.title)).some(w => !GENERIK.has(w) && w.length >= 3 && ada(w, teks));
  const figures = res.figures.filter(nyambung);
  const suggestions = (res.suggestions ?? []).filter(s => s.kind === 'sheet' || nyambung(s));
  return { ...res, figures, ...(suggestions.length ? { suggestions } : { suggestions: undefined }) };
}

export function figurePromptNote(r: FigureResult | null): string {
  if (!r) return '';
  const asked = r.intent.show === 'explicit';
  const semua = [...r.figures, ...(r.suggestions ?? []).filter(s => !r.figures.some(f => f.storagePath === s.storagePath))];
  if (semua.length) {
    const lines = semua.map((f, i) => `${i + 1}. ${f.title} — ${f.kategori}, ${f.docName}, hal. ${f.pageNum}`);
    let sisa = 2400;
    const legends = semua.filter(f => f.legend?.trim()).map(f => {
      const potong = f.legend!.slice(0, Math.min(f.kind === 'exploded' ? 1400 : 750, sisa));
      sisa -= potong.length;
      return potong.length > 100 ? `\nLegenda resmi ${f.kind === 'exploded' ? 'Parts Catalog' : 'gambar'} (${f.title}): ${potong}` : '';
    }).join('');
    const foto = semua.every(f => f.kind === 'photo');
    return `\n\n[GAMBAR MANUAL TERLAMPIR DI DALAM JAWABAN (ditampilkan aplikasi, bukan olehmu)]\n${lines.join('\n')}`
      + (r.items?.length ? `\nBaris Parts Catalog yang cocok (kutip apa adanya, sebut nomor item agar teknisi bisa mencarinya di gambar): ${r.items.join(' | ')}` : '')
      + legends
      + (r.sheetFallback ? '\nKomponen yang ditanya TIDAK punya potongan gambar sendiri — yang terlampir LEMBAR PENUH diagramnya. Katakan itu terus terang dan sebutkan nama/label yang perlu dicari teknisi di lembar itu (dari data manual), tanpa mengarang letak atau label.' : '')
      + '\nAplikasi meletakkan tiap gambar tepat sesudah paragraf/langkah yang menyebut nama komponennya — jadi sebut nama komponen pada gambar (istilah Inggris manual) di kalimat yang membahasnya, dan pisahkan paragraf/langkah dengan baris kosong. Boleh merujuk "lihat gambar" satu kali. JANGAN menulis link, URL, atau sintaks gambar markdown.'
      + (foto ? ' Semua foto sudah tampil dalam galeri — cukup 1–2 kalimat pengantar, tanpa mengulang keterangan tiap foto.' : '')
      + (semua.some(f => /circuit/i.test(f.kategori)) ? ' Gambar circuit diagram menunjukkan posisi di skema, BUKAN letak fisik di unit — katakan begitu kalau teknisi menanyakan letak.' : '');
  }
  if (!asked || r.reason === 'timeout' || r.reason === 'error') return '';
  if (r.reason === 'pn_ambiguous') return `\n\n[GAMBAR TIDAK DITAMPILKAN: part number ini muncul di ${r.pnAmbiguousCount} gambar berbeda. Minta teknisi menyebut nama komponen/assembly-nya supaya gambar yang tepat bisa ditampilkan.]`;
  return '\n\n[GAMBAR TIDAK TERSEDIA DI INDEKS GAMBAR untuk permintaan ini. Jawab dengan teks saja dan katakan terus terang gambarnya belum tersedia di arsip gambar unit ini. JANGAN mendeskripsikan gambar seolah-olah terlampir.]';
}

export const CATATAN_GAMBAR_MENYUSUL = '\n\n[Gambar manual sedang dicari dan akan ditempel otomatis di bawah jawaban bila ketemu. JANGAN bilang gambar tidak tersedia dan JANGAN menulis link/URL.]';
