import type { Message } from './types';
import { deps } from './deps';
import { STOP_WORDS, SYMPTOM_RE, isPartsQuery, manualAssemblies, type ManualAssembly } from './rag/terms';

const KATA_PENGISI = new Set(['berapa', 'brp', 'brapa', 'gimana', 'gmna', 'gmn', 'bgmn', 'kalau', 'kalo', 'klo', 'jam', 'sekali', 'kali', 'cek', 'check', 'coba', 'dong', 'sih', 'aja', 'saja', 'mana', 'kapan', 'harus', 'perlu', 'boleh', 'gitu', 'begitu', 'semua', 'cuma', 'hanya', 'mau', 'nggak', 'ngga', 'gak', 'kok', 'tau', 'tahu', 'jelaskan', 'jelasin', 'info', 'data', 'dong', 'tolong', 'bisa', 'kan', 'lah', 'deh']);
const kataIsi = (s: string): string[] => (s.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []).filter(w => !STOP_WORDS.has(w) && !KATA_PENGISI.has(w));

export interface ResolvedQuestion {
  readonly raw: string;
  readonly text: string;
  readonly model: string;
  readonly component: string | null;
  readonly functionComponent?: string;
  readonly assembly?: ManualAssembly;
  readonly attribute: string | null;
  readonly sourceHint: string | null;
  readonly userContext: readonly string[];
  readonly measurements: readonly string[];
  readonly conditions: readonly string[];
  readonly aspects: readonly string[];
  readonly acceptedOffer: string | null;
}
export function lengkapiRiwayatFoto(history: Message[]): Message[] {
  return history.map((m, i) => {
    if (m.role !== 'user' || m.content?.trim()) return m;
    const jawab = history[i + 1];
    if (jawab?.role !== 'assistant' || !jawab.content?.trim()) return m;
    const kode = [...new Set((jawab.content.match(/\b\d{5}-\d{1,2}\b|\b[EW]:\s?\d{3,4}\b/g) ?? []).map(k => k.replace(/-0(\d)$/, '-$1')))].slice(0, 6);
    const kalimat = jawab.content.replace(/[#*`|>_]+/g, ' ').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s/)[0].slice(0, 220);
    return { ...m, content: `[Foto dari teknisi]${kode.length ? ` kode ${kode.join(', ')}` : ''}: ${kalimat}` };
  });
}

const COMPONENT_RE = /make[- ]up\s*valve|travel device|swing device|swing motor|final drive|main pump|hst pump|pump device|regulator(?:\s*pump)?|control\s*valve|signal\s*control\s*valve|pilot\s*valve|relief\s*valve|center\s*joint|stepping\s*motor|ec\s*motor|arm(?:\s*cylinder)?|boom(?:\s*cylinder)?|bucket(?:\s*cylinder)?|seal\s*kit|kit\s*seal|engine|mesin|battery|baterai|accu|aki|flywheel|crankshaft|wiper|cylinder|silinder|solenoid|harness|compressor|kompresor|alternator|starter|radiator|turbocharger|injector|monitor|relay|fuse(?:\s*(?:no\.?|nomor)?\s*\d+)?|terminal\s*[ab]|transmisi|transmission|bucket|undercarriage/i;
function functionComponent(raw: string, component: string | null): string | undefined {
  if (!component) return;
  const subject = /^(?:apa\s+)?(?:fungsi|cara\s+kerja)\s+(.+?)(?:\s+(?:di|pada)\s+(?:swing|travel|steering|control valve))?[?!.]*$/i.exec(raw.trim())?.[1].toLowerCase();
  if (subject !== component.toLowerCase()) return;
  const english: Record<string, string> = { mesin: 'engine', baterai: 'battery', accu: 'battery', aki: 'battery', silinder: 'cylinder', transmisi: 'transmission', kompresor: 'compressor', 'kit seal': 'seal kit' };
  return english[subject] ?? subject;
}

const ATTRIBUTE_RE = /berat|weight|pressure|tekanan|resistance|resistansi|kapasitas|capacity|length|panjang|diameter|torque|torsi|harga|price|part number|\bpn\b/i;
const KATA_TINDAKAN = new Set(['kirim', 'kirimkan', 'cari', 'carikan', 'cariin', 'part', 'parts', 'number', 'nomor', 'gambar', 'gambarny', 'gambarnya', 'gbr', 'gbar', 'gmbr', 'skema', 'diagram', 'foto', 'fotonya', 'harga', 'minta', 'bantu', 'tunjuk', 'tampilkan', 'lihat', 'liat', 'posisi', 'posisinya', 'posisiny', 'letak', 'letaknya', 'dalaman', 'daleman', 'pengecekan', 'pngecekan', 'pengecekannya', 'pengecekanny', 'ngecek', 'periksa', 'pemeriksaan']);
export function resolveQuestion(raw: string, history: Message[], model: string, acceptedOffer: string | null = null): ResolvedQuestion {
  const explicit = COMPONENT_RE.exec(raw)?.[0] ?? null;
  const keluhanBaru = SYMPTOM_RE.test(raw) && !isPartsQuery(raw);
  const allPrior = history.filter(m => m.role === 'user' && m.content?.trim()).slice(-3).map(m => m.content);
  const picked: string[] = [];
  for (let i = allPrior.length - 1; i >= 0; i--) {
    const p = allPrior[i];
    if (keluhanBaru && isPartsQuery(p)) continue;
    picked.unshift(p);
    const pShortFollowup = p.trim().split(/\s+/).length <= 4 && !COMPONENT_RE.test(p) && !SYMPTOM_RE.test(p);
    if (!pShortFollowup && (COMPONENT_RE.test(p) || SYMPTOM_RE.test(p) || kataIsi(p).filter(w => !KATA_TINDAKAN.has(w)).length >= 2)) break;
  }
  const prior = picked;
  const refers = /\b(?:itu|ini|nya|tadi|tersebut|fokus|diputus|dilepas|masih|standarnya|yang|lanjut|jadi|berarti|brarti|terus|trus|nih|bukan|bkn|dll|dsb|list|daftar|lagi|lg|ulang)\b|\b\w+(?:nya|ny)\b/i.test(raw);
  const short = raw.trim().split(/\s+/).length <= 8 && !explicit && !ATTRIBUTE_RE.test(raw);
  const priorComponent = COMPONENT_RE.exec(prior.at(-1) ?? '')?.[0] ?? null;
  const sameCircuit = /^(?:fuse|terminal)/i.test(explicit ?? '') && /^(?:fuse|terminal)/i.test(priorComponent ?? '');
  const newComponent = !!explicit && (!priorComponent || (explicit.toLowerCase() !== priorComponent.toLowerCase() && !sameCircuit));
  const isi = kataIsi(raw).filter(w => !KATA_TINDAKAN.has(w));
  const teksLalu = prior.join(' ').toLowerCase();
  const terakhir = history.at(-1);
  const menjawabAi = terakhir?.role === 'assistant' && (terakhir.content ?? '').slice(-300).includes('?');
  const jawabSingkat = /^\s*(?:iya|ya|yes|betul|benar|bener|udah|sudah|sdh|belum|blm|tidak|tdk|nggak|ngga|gak|enggak|no)\b/i.test(raw);
  const topikBaru = !refers && !acceptedOffer && !menjawabAi && !jawabSingkat && !SYMPTOM_RE.test(raw) && isi.length > 0 && isi.every(w => !teksLalu.includes(w.slice(0, 5)));
  const currentAssemblies = manualAssemblies(raw);
  const priorAssemblies = manualAssemblies(prior.join(' '));
  const changedAssembly = currentAssemblies.length === 1 && priorAssemblies.length > 0 && !priorAssemblies.includes(currentAssemblies[0]);
  const userContext = !newComponent && !changedAssembly && !topikBaru && (refers || short || acceptedOffer) ? prior : [];
  const text = [...userContext, acceptedOffer ? `Permintaan diterima: ${acceptedOffer}` : '', raw].filter(Boolean).join('\nLanjutan teknisi: ');
  const assemblies = currentAssemblies.length ? currentAssemblies : manualAssemblies([acceptedOffer, ...userContext].join(' '));
  const measurements = [...text.matchAll(/\d+(?:[.,]\d+)?\s*(?:MPa|kPa|bar|psi|V|mA|A|Ω|ohm|mm|L|rpm|kg|°C)\b|\d+(?:[.,]\d+)?\s*Ω/g)].map(m => m[0]);
  return Object.freeze({ raw, text, model, component: explicit ?? COMPONENT_RE.exec(userContext.join(' '))?.[0] ?? null,
    functionComponent: text === raw ? functionComponent(raw, explicit) : undefined,
    ...(assemblies.length === 1 ? { assembly: assemblies[0] } : {}),
    attribute: ATTRIBUTE_RE.exec(raw)?.[0] ?? null, sourceHint: /(?:workshop|operator|engine|sales|technical)\s*(?:manual|news)|circuit diagram|brosur/i.exec(text)?.[0] ?? null,
    userContext: Object.freeze(userContext), measurements: Object.freeze(measurements), conditions: Object.freeze([raw]),
    aspects: Object.freeze(raw.split(/\s+(?:dan|sekalian|beserta)\s+|[;&]/i).filter(Boolean)), acceptedOffer });
}
export function questionFor(raw: string, history: Message[], model: string): ResolvedQuestion {
  try { const r = deps().resolvedQuestion; if (r) return r; } catch {}
  return resolveQuestion(raw, history, model);
}
