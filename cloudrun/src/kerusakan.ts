import { PENALARAN } from './analisa';
import type { Message, UnitModel } from './types';
import type { AgentEventEmit, RagRouteResult } from './routes';
import type { IntentAnalysis } from './intent';
import { isSymptomQuery, searchTechnicalManualMulti } from './rag';
import { sb, type RAGResult } from './rag/retrieve';
import { assembleEvidence, evidenceBlocks, evidenceFor, type EvidenceDocument } from './evidence';
import { modelHasSource } from './constants';
import { RAG_LABEL, ragErrorTemplate, type Lang } from './templates';

const JUDUL_ANALISA_RE = /^#{2,4}\s*(?:(?:Dugaan|Cause)\s+\d|Dugaan kerusakan\b|Possible failure of\b)/im;
export const adaAnalisaKerusakan = (history: readonly Message[]): boolean =>
  history.filter(m => m.role === 'assistant').slice(-2).some(m => JUDUL_ANALISA_RE.test(m.content ?? ''));

const SOAL_APLIKASI_RE = /\b(?:jawab\w*|web|aplikasi\w*|app|chat|hexindo\s*parts?|sinyal|jaringan|login|akun)\b/i;
export const tetapTeknis = (teks: string): boolean => isSymptomQuery(teks) && !SOAL_APLIKASI_RE.test(teks);

export type BagianRusak = Pick<IntentAnalysis, 'component' | 'assembly' | 'optimizedQuery'>;

const KOSONG: RAGResult = { content: '', hasResults: false };

const KATA_UMUM = new Set(['first', 'second', 'third', 'stage', 'reduction', 'gear', 'gearbox', 'assembly', 'device', 'system', 'unit', 'part', 'parts', 'main', 'and', 'the', 'left', 'right', 'inner', 'outer']);
const kataKunci = (s: string): string[] => [...new Set((s.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter(w => !KATA_UMUM.has(w)))];
const MESIN_RE = /\b(?:engine|turbo\w*|cylinder head|cylinder block|crank\w*|injection pump|valve train)\b/i;
const RAKIT_RE = /\b(?:install\w*|direction|reus\w*|align\w*|in line|press\w*|tighten\w*|damag\w*|seiz\w*|adjust\w*|clearance|replace\w*|match\w*|mark\w*|facing|apply)\b/i;
const BUKAN_RAKIT_RE = /\b(?:weight|hydraulic oil level|open ends|residual pressure|bleed\w*|receive oils?|identification tag)\b/i;

export function petikPetunjuk(isi: string): string[] {
  const rata = isi.replace(/```[\s\S]*?```/g, ' ').replace(/<[^>]+>/g, ' ').replace(/^#+ .*$/gm, ' ').replace(/[*>⚠]+/g, ' ').replace(/\s+/g, ' ');
  return rata.split(/(?=\bIMPORTANT\b)/).slice(1).map(p => {
    const potong = p.split(/\b(?:CAUTION|NOTE)\b|---/)[0].slice(0, 420);
    const akhir = potong.length < 420 ? potong.length : potong.lastIndexOf('. ') + 1;
    return potong.slice(0, akhir > 60 ? akhir : potong.length).trim();
  }).filter(p => p.length > 30 && RAKIT_RE.test(p) && !BUKAN_RAKIT_RE.test(p));
}

async function petunjukRakit(model: UnitModel, { component, assembly, optimizedQuery }: BagianRusak): Promise<EvidenceDocument | null> {
  const part = kataKunci(component);
  const rumah = kataKunci(assembly || component);
  if (!part.length || !rumah.length || !sb()) return null;
  try {
    const kategori = MESIN_RE.test(assembly) && modelHasSource(model, 'ENGINE MANUAL') ? 'ENGINE MANUAL' : 'WORKSHOP MANUAL';
    const cari = sb().from('documents').select('id, content, metadata').contains('metadata', { Model: model, Kategori: kategori });
    const { data } = await (kategori === 'ENGINE MANUAL' ? cari : cari.filter('content', 'imatch', `^Section:[^\\n]*(${rumah.join('|')})`))
      .ilike('content', `%${part.at(-1)}%`)
      .ilike('content', '%IMPORTANT%')
      .limit(30);
    const kunci = [...new Set([...part, ...kataKunci(optimizedQuery)])];
    const baris = ((data ?? []) as Array<{ id: number; content: string; metadata?: Record<string, string> }>).sort((a, b) => a.id - b.id);
    const terpakai = new Set<string>();
    const petik = baris.flatMap(b => petikPetunjuk(b.content).map(teks => ({ teks, judul: b.content.split('\n')[0] })))
      .filter(({ teks }) => !terpakai.has(teks) && !!terpakai.add(teks))
      .map(({ teks, judul }, i) => ({ teks, judul, i, nilai: kunci.filter(k => teks.toLowerCase().includes(k)).length + (/direction|reus|in line|align/i.test(teks) ? 1 : 0) }))
      .sort((a, b) => b.nilai - a.nilai || a.i - b.i).slice(0, 7).sort((a, b) => a.i - b.i);
    if (!petik.length) return null;
    const isi = petik.map((p, i) => `${p.judul !== petik[i - 1]?.judul && i ? `\n${p.judul}\n` : ''}- ${p.teks}`).join('\n');
    return evidenceFor(`${petik[0].judul}\nModel: ${model}\nKategori: ${kategori}\n\nPetunjuk IMPORTANT saat merakit:\n${isi}`, 'procedure');
  } catch {
    return null;
  }
}

export async function resolveKerusakan(
  bagian: BagianRusak, model: UnitModel, emit: AgentEventEmit, lang: Lang,
): Promise<RagRouteResult> {
  if (!bagian.component) {
    return { type: 'rag_canned', text: lang === 'en'
      ? 'Which part broke? Type the part name or send a photo of it, and I will work through why it failed.'
      : 'Bagian mana yang rusak? Ketik nama part-nya atau kirim fotonya, nanti saya urai kenapa bisa begitu.' };
  }
  const { component, assembly } = bagian;
  const query = bagian.optimizedQuery || `${assembly} ${component}`.trim();
  const rumah = assembly || component;
  emit({ type: 'tool_call', tool: 'search_technical_manual' });
  const cari = (q: string, topN: number, kategori?: string): Promise<RAGResult> =>
    kategori && !modelHasSource(model, kategori) ? Promise.resolve(KOSONG)
      : searchTechnicalManualMulti([q], model, topN, kategori).catch(() => KOSONG);
  const prinsip = modelHasSource(model, 'OPERATIONAL PRINCIPLE') ? 'OPERATIONAL PRINCIPLE' : 'TECHNICAL MANUAL';
  const [rakit, utama, ...tambahan] = await Promise.all([
    petunjukRakit(model, bagian),
    cari(query, 3),
    cari(`${rumah} operation outline`, 2, prinsip),
    cari(`${rumah} ${component} assembly installation`, 2, 'WORKSHOP MANUAL'),
    cari(`${rumah} oil level check change interval`, 1, 'OPERATOR MANUAL'),
    cari('avoid abusive operation avoid side load the bucket', 1, 'OPERATOR MANUAL'),
    cari(`${component} failure damage`, 1, 'TECHNICAL NEWS'),
  ]);
  const terpakai = [utama, ...tambahan.filter(r => r.hasResults && r.confidence !== 'low')];
  const bukti = new Map<string, EvidenceDocument>();
  for (const r of terpakai) for (const e of r.evidence ?? evidenceBlocks(r.content)) bukti.set(e.content, e);
  const evidence = [...bukti.values(), ...(rakit ? [rakit] : [])];
  emit({ type: 'tool_result', tool: 'search_technical_manual', found: evidence.length > 0 });
  console.info('[kerusakan] %s | %s | bukti=%d rakit=%s', component, assembly || '-', evidence.length, rakit ? 'ada' : 'tidak');
  if (!evidence.length) {
    const galat = utama.ragError ? ragErrorTemplate(utama.ragError, lang) : null;
    return galat ? { type: 'rag_canned', text: galat, gangguan: true } : { type: 'google_search', mode: 'technical' };
  }
  return {
    type: 'rag_found', dataLabel: RAG_LABEL.manual, evidence, confidence: utama.confidence,
    content: `[CATATAN KASUS: bagian yang rusak = ${component}${assembly ? `, di ${assembly}` : ''}.]\n\n${assembleEvidence(evidence)}`,
  };
}

export const catatanKerusakan = (foto: boolean): string => `
[ANALISA KERUSAKAN. ${PENALARAN} ${foto ? 'Foto part terlampir: bedakan bekas yang terlihat dari bagian tersembunyi. Jangan tebak kondisi dalam.' : 'Patahannya belum dilihat; jelaskan bekas apa yang membedakan dugaan.'}
Timbang cerita teknisi dan bukti fisik. Jelaskan jalur gaya sesuai susunan manual dengan rujukan. Jangan pastikan jenis patahan atau urutan kerusakan tanpa bukti. Bila perlu bagian tersendiri, gunakan judul sesuai part seperti "### Dugaan kerusakan carrier" (English: "### Possible failure of the carrier"), lalu bedakan tanda yang diharapkan dari temuan nyata. Jangan memaksakan alternatif.
Untuk pemasangan atau pencegahan, pakai hanya petunjuk yang jelas dan relevan dari manual, termasuk IMPORTANT/CAUTION, arah pasang dan larangan pakai ulang. Bila perlu minta bukti penentu yang belum dilaporkan.]`;

export const catatanLanjutanKerusakan = (foto: boolean): string => `
[LANJUTAN ANALISA KERUSAKAN. ${PENALARAN} ${foto ? 'Bedakan yang tampak di foto dari dugaan; pastikan part sama.' : ''} Jelaskan apa yang berubah karena temuan baru, dugaan yang menguat atau melemah dan alasannya. Part yang ikut rusak belum tentu rusak lebih dulu. Bekas yang tak disebut bukan berarti tidak ada; coret dugaan hanya bila tanda wajib sudah dicari dan terbukti tidak ada. Jangan ulang analisa atau prosedur lama. Bila masih perlu, minta pembeda yang belum terjawab atau beri cek berikutnya yang aman sesuai manual.]`;