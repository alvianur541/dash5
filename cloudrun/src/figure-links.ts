import { deps } from './deps';
import type { FigurePurpose } from './intent';
import type { ManualFigureRef } from './types';
import { evidenceDocuments } from './evidence';
import {
  type FigureCandidate, GENERIK, SIFAT_SISTEM, ada, bobotSumber, chipKey, cocokUnit, kata, norm, subjekJudul, toRef,
} from './figures';
import { SYMPTOM_RE, manualAssemblies, singleManualAssembly, translateWorkshopQuery } from './rag/terms';

interface BarisKatalog extends Omit<FigureCandidate, 'caption' | 'pn_hit' | 'lex_rank' | 'trgm_sim' | 'cos_sim'> {
  label?: string | null;
  tautan?: Array<[number, number]> | null;
}
interface EntriGambar {
  c: FigureCandidate; pokok: string[]; inti: string[]; gerak: string[]; kodeSalah: string[]; frasa: string[]; kode: string; tautan: Map<number, number>;
  letak: boolean; assembly: ReturnType<typeof manualAssemblies>;
}

const KATALOG_TTL_MS = 2 * 60 * 60_000;
const LEPAS_RE = /\b(?:lepas\w*|bongkar\w*|copot\w*|turun(?:kan|in)\w*|ganti\w*|remov\w*|disassembl\w*|replac\w*)\b/i;
const PASANG_RE = /\b(?:pasang\w*|rakit\w*|install\w*|reassembl\w*|assembling)\b/i;
const CEK_RE = /\b(?:cara|prosedur|procedure|how)\b.*\b(?:cek|periksa|ukur|ngukur|mengukur|mengecek|test|tes|setel|setting|adjust\w*|kalibrasi|check|measure)\w*\b/i;
const KERJA_RE = /\b(?:cara\s+kerja|fungsi|kerjanya|prinsip|belajar|jelaskan|how\s+(?:does|do)|function|apa\s+itu|operation)\b/i;
const SPEK_RE = /\b(?:dimensi\w*|ukuran|berat|bobot|torsi|torque|spesifikasi|spek|kapasitas|panjang|lebar|tinggi|weight|dimension\w*)\b/i;
const JUDUL_LEPAS_RE = /\b(?:disassembly|removal|remove|loosen\w*)\b/i;
const KENCANG_RE = /\b(?:torsi|torque|kencang\w*|pengencangan|mengencangkan|tighten\w*)\b/i;
const JUDUL_KENCANG_RE = /\btighten\w*\b/i;
const JUDUL_PASANG_RE = /\b(?:assembly|installation|install|reassembly)\b/i;
const AMAN_RE = /\b(?:keselamatan|bahaya|safety)\b/i;
const AC_RE = /\b(?:air\s*con\w*|heater)\b/i;
const OPSI_RE = /\b(?:optional|opsional|only for|auxiliary)\b/i;
const TABEL_RE = /\btroubleshooting\b(?!.*—)|\bcontents\b|\bcorrelation\b|\bprecautions?\b|\bspecial tool\b/i;
const PEMBUKA_RE = /^(?:langkah|step)\s+\d+\s*[.:—-]?\s*|\b(?:cek|periksa|ukur|check|measure|kondisi|sinyal|tegangan|fungsi)\b/gi;

const memuat = (hay: string, frasa: string) => hay.includes(` ${frasa} `) || hay.includes(` ${frasa}s `);
const semua = (hay: string, w: string[]) => w.length > 0 && w.every(x => ada(x, hay));
const khas = (frasa: string) => frasa.split(' ').some(w => !GENERIK.has(w));
const BIASA = new Set(['monitor', 'monitor unit', 'measurement', 'preparation', 'summary', 'inspection', 'troubleshooting', 'test', 'evaluation', 'remedy', 'precautions', 'specifications', 'langkah', 'component', 'components', 'monitoring', 'operation', 'outline', 'electrical', 'ground', 'power', 'main', 'repair standards', 'general rules', 'parts name', 'engine assembly', 'engine assembly i', 'engine assembly ii', 'engine assembly iii']);

function frasaGambar(c: FigureCandidate, label: string): string[] {
  const potong = [...(c.legend ?? '').split(/;\s*/), ...label.split(/,\s*/)]
    .map(s => s.replace(/^\s*[\da-z]{1,3}\s*[.:-]\s*/i, '').replace(/\(([^)]*)\)/g, (_, isi: string) => isi.trim().split(/\s+/).length <= 2 ? ` ${isi} ` : ' '));
  return [...new Set(potong.map(s => kata(s).filter(w => !/^\d+$/.test(w)).join(' ')).filter(s => {
    const w = s.split(' ');
    return s.length >= 5 && w.length <= 5 && (w.length >= 2 || !GENERIK.has(w[0]));
  }))];
}

const TOPIK: Array<[RegExp, string]> = [
  [/\b(?:(?:susah|sulit|bisa|mau|gagal|cannot|not)\s+(?:di)?(?:start\w*|hidup\w*|nyala\w*|stater)|starter\w*|stater\w*|dinamo\s+start\w*|mogok|starting)\b/i, 'starting starter hard starting'],
  [/\b(?:tidak|ngga?k?|gak|ga|tdk)\s+(?:bisa|mau)\s+(?:di)?mati\w*|\bshut\s*-?off\s+motor|\bstop\s+motor/i, 'engine stop'],
  [/\b(?:over\s*heat\w*|kepanasan|mesin\s+panas|panas\s+mesin|radiator\w*|suhu\s+(?:mesin|engine))\b/i, 'overheating overheat cooling radiator'],
  [/\b(?:charg\w*|pengisian|alternator\w*|ngecas|nge\s*cas|dinamo\s+(?:cas|charge|amper\w*))\b/i, 'charging alternator'],
  [/\b(?:ec\s+(?:motor|sensor)\w*|motor\s+gas|stepping|learning|dilearning|rpm\w*|putaran\s+(?:mesin|engine)|langkah\s+gas|dial\w*|gas\s+(?:rendah|tinggi))\b/i, 'ec motor engine control dial governor lever engine learning'],
  [/\bw+iper\w*/i, 'wiper'],
  [/\bwasher\w*/i, 'washer'],
  [/\b(?:ac|air\s*con\w*|freon|kompresor\s+ac|evaporator|blower)\b/i, 'air conditioner'],
  [/\b(?:lampu|work\s+light)\b/i, 'work light'],
  [/\b(?:dimensi\w*\s+(?:unit|excavator|alat)\w*|jangkauan|working\s+ranges?)\b/i, 'working ranges'],
  [/\b(?:dimensi\w*|ukuran|lebar|panjang)\b(?!.*\b(?:cyl\w*|silinder|kunci|baut|head)).*\b(?:bucket|arm|boom)\w*|\b(?:bucket|arm)\w*\b.*\bdimensi/i, 'standard dimensions arm bucket connection'],
  [/\b(?:torsi|torque|kencang\w*|pengencangan|tighten\w*)\b.*\b(?:baut|bolts?|mur|nuts?)\b|\b(?:baut|bolts?|mur|nuts?)\b.*\b(?:torsi|torque|kencang\w*|pengencangan)\b/i, 'bolt tightening sequence'],
  [/\bsproket\w*/i, 'sprocket'],
  [/\bidler\s+depan\b/i, 'front idler'],
];
const SETARA: Record<string, string[]> = {
  starting: ['starter', 'start', 'cranking'], hard: ['susah', 'sulit', 'starter', 'start'], stop: ['mati', 'shut', 'stopper'], charging: ['alternator', 'pengisian', 'charge'],
  overheating: ['overheat', 'panas', 'kepanasan'], cooling: ['radiator', 'coolant', 'pendingin'], ranges: ['jangkauan', 'digging', 'range'],
  dimensions: ['dimensi', 'ukuran', 'lebar', 'panjang'], connection: ['bucket', 'pin'], conditioner: ['ac'], air: ['ac', 'udara'], learning: ['dilearning'],
  upper: ['atas'], lower: ['bawah'], front: ['depan'], sprocket: ['sproket'], tightening: ['torsi', 'torque', 'pengencangan', 'kencangkan', 'dikencangkan', 'mengencangkan'], bolt: ['baut'],
};
const cocokKata = (w: string, hay: string) => ada(w, hay) || (SETARA[w] ?? []).some(x => hay.includes(` ${x} `));
const LEMAH = new Set(['power', 'mode', 'speed', 'standard', 'operation', 'working', 'low', 'high', 'check', 'flow', 'rate', 'port', 'set', 'air', 'hard', 'dial', 'lever', 'connection']);
const GERAK = ['swing', 'travel', 'boom', 'arm', 'bucket', 'blade', 'steering', 'brake', 'track'];
const UMUM_RE = /^(?:removal and installation|disassembly|assembly|installation|structure|operation|outline)\s+(?:of\s+)?/i;

function intiJudul(title: string): string[] {
  const bagian = title.replace(/^(?:Mesin\s+[^:]{1,40}|Halaman brosur):\s*/i, '').replace(/\s+·\s+.*$/, '').replace(/\s*\[\d+\/\d+\]/g, '')
    .replace(/\([^()]*\)/g, ' ').split(/\s+(?:—|›)\s+/).slice(0, 2)
    .map(t => kata(t.trim().replace(UMUM_RE, '')).filter(w => !/^\d+$/.test(w)))
    .filter((w, i) => w.length > 0 && (i === 0 || w.length <= 4));
  return [...new Set(bagian.map(w => w.join(' ')).flatMap(t => {
    const pendek = t.replace(/\s+circuit$/, '');
    return pendek !== t && !GERAK.includes(pendek) && !SIFAT_SISTEM.has(pendek) ? [t, pendek] : [t];
  }).filter(t => khas(t) && !BIASA.has(t)))];
}

export function entriGambar(b: BarisKatalog): EntriGambar {
  const { label, tautan, ...isi } = b;
  const c = { ...isi, keywords: b.keywords ?? [], part_numbers: b.part_numbers ?? [], caption: '', pn_hit: false, lex_rank: 0, trgm_sim: 0, cos_sim: null } as FigureCandidate;
  const judul = norm(c.title);
  return { c, pokok: subjekJudul(c.title), inti: intiJudul(c.title), gerak: GERAK.filter(g => judul.includes(` ${g} `)), kodeSalah: c.title.match(/\b\d{5}\b/g) ?? [], frasa: frasaGambar(c, label ?? ''), kode: chipKey(c.title),
    tautan: new Map((tautan ?? []).map(([d, s]) => [Number(d), Number(s)])), letak: c.keywords.includes('letak komponen'),
    assembly: manualAssemblies(c.title) };
}

interface Simpanan { at: number; isi: Promise<EntriGambar[]>; segar?: Promise<EntriGambar[]> }
const simpanan = new Map<string, Simpanan>();
export const kosongkanKatalogGambar = (): void => { simpanan.clear(); };

async function muat(model: string): Promise<EntriGambar[]> {
  const sb = deps().supabase;
  if (!sb) return [];
  const t0 = Date.now();
  const { data, error } = await sb.rpc('figure_catalog', { p_model: model });
  if (error) throw new Error(error.message);
  const entri = ((Array.isArray(data) ? data : []) as BarisKatalog[]).filter(b => b?.title && cocokUnit(b as unknown as FigureCandidate, model)).map(entriGambar);
  console.info('[figures] katalog %s: %d gambar %dms', model, entri.length, Date.now() - t0);
  return entri;
}

function ambilBersama(model: string): Promise<EntriGambar[]> {
  const hit = simpanan.get(model);
  if (hit) {
    if (Date.now() - hit.at >= KATALOG_TTL_MS && !hit.segar) {
      hit.segar = muat(model);
      hit.segar.then(r => { if (r.length) simpanan.set(model, { at: Date.now(), isi: Promise.resolve(r) }); else hit.segar = undefined; },
        () => { hit.segar = undefined; });
    }
    return hit.isi;
  }
  const baru: Simpanan = { at: Date.now(), isi: muat(model) };
  const buang = () => { if (simpanan.get(model) === baru) simpanan.delete(model); };
  baru.isi.then(r => { if (!r.length) buang(); }, buang);
  simpanan.set(model, baru);
  return baru.isi;
}

export async function katalogGambar(model: string): Promise<EntriGambar[]> {
  try {
    return await (deps().audience === 'technician' ? ambilBersama(model) : muat(model));
  } catch (err) {
    console.warn('[figures] katalog gagal: %s', (err as Error)?.message);
    return [];
  }
}

export function idBukti(content: string): number[] {
  return [...new Set(evidenceDocuments(content).map(d => Number(d.document_id)).filter(n => Number.isFinite(n) && n > 0))].slice(0, 24);
}

export function tujuanJawaban(tanya: string, jawaban: string): FigurePurpose {
  const prosedurJawab = /\b(?:removal|installation|disassembly|assembly|pelepasan|pemasangan|pembongkaran)\b/i.test(jawaban.slice(0, 1200));
  if (KERJA_RE.test(tanya) && !/kemungkinan penyebab/i.test(jawaban)) return 'cara_kerja';
  if (/kemungkinan penyebab|possible causes?/i.test(jawaban) || (jawaban.match(/kalau (?:di luar standar|normal)/gi) ?? []).length >= 3) return 'troubleshooting';
  if (LEPAS_RE.test(tanya) && !PASANG_RE.test(tanya)) return prosedurJawab ? 'lepas_pasang' : 'bongkar';
  if (PASANG_RE.test(tanya)) return LEPAS_RE.test(tanya) ? 'lepas_pasang' : 'rakit';
  if (CEK_RE.test(tanya)) return 'tes';
  if (SPEK_RE.test(tanya)) return 'spesifikasi';
  if (SYMPTOM_RE.test(tanya)) return 'troubleshooting';
  return 'cara_kerja';
}

interface Bacaan { teks: string; soal: string; judul: string[]; tujuan: FigurePurpose; tanya: string; assembly?: string; gerak: string[]; ids: Set<number> }

function bacaJawaban(tanya: string, jawaban: string, ids: number[]): Bacaan {
  const judul = (jawaban.match(/^#{2,4}\s+.+$/gm) ?? []).map(s => s.replace(/^#+\s+/, '')).filter(s => !/^(?:kemungkinan|persiapan|possible|preparation)/i.test(s))
    .map(s => norm(s.replace(/\*\*/g, '').replace(PEMBUKA_RE, ' ')));
  const soal = norm(`${tanya} ; ${translateWorkshopQuery(tanya).query} ; ${TOPIK.filter(([re]) => re.test(tanya)).map(t => t[1]).join(' ; ')}`);
  return { teks: norm(jawaban), soal, gerak: GERAK.filter(g => soal.includes(` ${g} `)), judul, tujuan: tujuanJawaban(tanya, jawaban), tanya,
    assembly: singleManualAssembly(tanya) ?? singleManualAssembly(jawaban), ids: new Set(ids) };
}

function nilaiGambar(e: EntriGambar, b: Bacaan): { skor: number; judul: number; letak?: boolean } {
  const nol = { skor: 0, judul: -1 };
  const { c, pokok, inti } = e;
  if (c.kind === 'sheet' || c.kind === 'tile' || c.kind === 'photo') return nol;
  if (!e.letak && pokok.length && !pokok.some(w => cocokKata(w, b.teks))) return nol;
  if (b.tujuan === 'cara_kerja' && KERJA_RE.test(b.tanya) && /\b(?:component layout|layout of)\b/i.test(c.title)
      && !/\b(?:layout|letak|lokasi|posisi)\b/i.test(b.tanya)) return nol;
  if (OPSI_RE.test(c.title) && !OPSI_RE.test(b.tanya)) return nol;
  if (AC_RE.test(c.title) && !b.soal.includes(' air conditioner ') && !b.judul.some(j => AC_RE.test(j) || j.includes(' ac '))) return nol;
  if (AMAN_RE.test(c.keywords.join(' ')) && !AMAN_RE.test(b.tanya)) return nol;
  if (b.assembly && e.assembly.length && !(e.assembly as string[]).includes(b.assembly)) return nol;
  if (e.kodeSalah.length && !e.kodeSalah.some(k => b.teks.includes(` ${k} `) || b.soal.includes(` ${k} `))) return nol;
  if (c.kategori === 'OPERATOR MANUAL' && BUKAN_OPERATOR.has(b.tujuan)) return nol;
  if (KENCANG_RE.test(b.tanya) && !LEPAS_RE.test(b.tanya) && JUDUL_LEPAS_RE.test(c.title)) return nol;
  let taut = 0;
  for (const [d, s] of e.tautan) if (b.ids.has(d) && s > taut) taut = s;
  const jelas = inti.length > 0;
  const diJudul = jelas ? b.judul.findIndex(j => inti.some(t => memuat(j, t)) || (pokok.length >= 2 && semua(j, pokok))) : -1;
  if (e.gerak.length && b.gerak.length && !e.gerak.some(g => b.gerak.includes(g)) && !(diJudul >= 0 && e.gerak.some(g => b.judul[diJudul].includes(` ${g} `)))) return nol;
  const diSoal = (jelas && inti.some(t => memuat(b.soal, t))) || (pokok.length >= 3 && semua(b.soal, pokok));
  const diTeks = jelas && inti.some(t => memuat(b.teks, t));
  const legendaJudul = e.letak ? b.judul.findIndex(j => e.frasa.some(f => {
    const words = f.split(' ');
    return words.length >= 2 && semua(j, words) && words.some(w => !GENERIK.has(w) && !LEMAH.has(w) && ada(w, b.soal));
  })) : -1;
  const cakup = pokok.length ? pokok.filter(w => cocokKata(w, b.teks)).length / pokok.length : diTeks ? 1 : 0;
  const tanya = pokok.length ? pokok.filter(w => ada(w, b.soal)).length / pokok.length : diSoal ? 1 : 0;
  const frasa = e.frasa.filter(f => memuat(b.teks, f)).length;
  if (b.tujuan === 'spesifikasi' && !tanya && !diSoal) return nol;
  const sistem = (/operational principle|troubleshooting/i.test(c.kategori) || (c.kategori === 'ENGINE MANUAL' && /troubleshooting/i.test(c.title))) && (b.tujuan === 'troubleshooting' || b.tujuan === 'cara_kerja' || b.tujuan === 'tes');
  const lewatTautan = taut >= 0.5 && cakup >= 0.75 && (frasa >= 1 || tanya >= 0.5 || diTeks);
  const lewatJudul = (diJudul >= 0 || diSoal) && cakup >= 0.75;
  const lewatTopik = sistem && tanya >= 0.5 && cakup === 1 && (diTeks || pokok.length >= 2) && pokok.some(w => !LEMAH.has(w) && ada(w, b.soal));
  if (!lewatTautan && !lewatJudul && !lewatTopik && legendaJudul < 0) return nol;
  if (legendaJudul >= 0 && !lewatTautan && !lewatJudul) return { skor: 5.5 + Math.min(frasa, 6) * 0.2, judul: legendaJudul, letak: true };
  let skor = taut * 2.5 + (diJudul >= 0 || diSoal ? 2.5 : diTeks ? 1.2 : 0) + (lewatTopik ? 1 : 0) + cakup * 1.5 + tanya * 1.5
    + Math.min(frasa, 6) * 0.35 + bobotSumber(b.tujuan, c) * 0.35;
  if (e.kodeSalah.length) skor += 1.5;
  else if (tanya === 0 && diJudul < 0 && legendaJudul < 0) skor -= 0.8;
  if (TABEL_RE.test(c.title)) skor -= 1.5;
  if (KENCANG_RE.test(b.tanya) && JUDUL_KENCANG_RE.test(c.title) && tanya >= 0.75) skor += 2;
  if (LEPAS_RE.test(b.tanya) && !PASANG_RE.test(b.tanya) && JUDUL_PASANG_RE.test(c.title) && !JUDUL_LEPAS_RE.test(c.title)) skor -= 2;
  if (PASANG_RE.test(b.tanya) && !LEPAS_RE.test(b.tanya) && JUDUL_LEPAS_RE.test(c.title) && !JUDUL_PASANG_RE.test(c.title)) skor -= 2;
  return { skor, judul: diJudul >= 0 ? diJudul : legendaJudul };
}

export const batasGambar = (jawaban: string): number =>
  (jawaban.match(/^#{2,4}\s*(?:Langkah|Step)\s+\d+/gim) ?? []).length >= 3 || (jawaban.match(/^\s*\d+[.)]\s/gm) ?? []).length >= 6 ? 3 : 2;

const BUKAN_OPERATOR: ReadonlySet<FigurePurpose> = new Set<FigurePurpose>(['troubleshooting', 'bongkar', 'rakit', 'lepas_pasang']);
const PANJANG_MIN = 120;
const SKOR_MIN = 5;
const JARAK_MAKS = 3;

export function pilihOtomatis(katalog: EntriGambar[], ids: number[], jawaban: string, tanya: string, maks = batasGambar(jawaban), ada_: ManualFigureRef[] = []): ManualFigureRef[] {
  if (!katalog.length || jawaban.trim().length < PANJANG_MIN || maks < 1) return [];
  const b = bacaJawaban(tanya, jawaban, ids);
  const urut = katalog.map(e => ({ e, ...nilaiGambar(e, b) })).filter(n => n.skor >= SKOR_MIN)
    .sort((x, y) => y.skor - x.skor || x.e.c.page_num - y.e.c.page_num);
  const out: typeof urut = [];
  const kunci = new Set(ada_.map(f => chipKey(f.title)));
  const berkas = new Set(ada_.map(f => f.storagePath));
  const judul = new Set<number>();
  for (const n of urut) {
    if (out.length >= maks) break;
    if ((ada_.length || out.length || n.e.letak) && !n.letak && !n.e.pokok.some(w => !LEMAH.has(w) && cocokKata(w, b.soal))
        && !n.e.kodeSalah.some(k => b.soal.includes(` ${k} `)) && !n.e.inti.some(t => memuat(b.soal, t))) continue;
    if (n.skor < urut[0].skor - JARAK_MAKS && (!n.letak || out.some(x => x.letak))) continue;
    if (kunci.has(n.e.kode) || berkas.has(n.e.c.storage_path) || (n.judul >= 0 && judul.has(n.judul))) continue;
    kunci.add(n.e.kode); berkas.add(n.e.c.storage_path);
    if (n.judul >= 0) judul.add(n.judul);
    out.push(n);
  }
  return out.map(n => toRef(n.e.c));
}
