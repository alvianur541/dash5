import type { Message } from './types';
import { deps } from './deps';
import { STOP_WORDS, SYMPTOM_RE, isPartsQuery, manualAssemblies, type ManualAssembly } from './rag/terms';

const KATA_PENGISI = new Set(['berapa', 'brp', 'brapa', 'gimana', 'gmna', 'gmn', 'bgmn', 'kalau', 'kalo', 'klo', 'jam', 'sekali', 'kali', 'cek', 'check', 'coba', 'dong', 'sih', 'aja', 'saja', 'mana', 'kapan', 'harus', 'perlu', 'boleh', 'gitu', 'begitu', 'semua', 'cuma', 'hanya', 'mau', 'nggak', 'ngga', 'gak', 'kok', 'tau', 'tahu', 'jelaskan', 'jelasin', 'info', 'data', 'dong', 'tolong', 'bisa', 'kan', 'lah', 'deh']);
const kataIsi = (s: string): string[] => (s.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []).filter(w => !STOP_WORDS.has(w) && !KATA_PENGISI.has(w));

export interface ManualTopic {
  component: string;
  query: string;
  purpose: 'cara_kerja' | 'tes' | 'foto_unit' | 'lepas_pasang' | 'urai';
  kategori: string;
  heading?: string;
  relatedHeading?: string;
}

export interface ResolvedQuestion {
  readonly raw: string;
  readonly text: string;
  readonly model: string;
  readonly component: string | null;
  readonly functionComponent?: string;
  readonly changedOperation: boolean;
  readonly manualTopic?: ManualTopic;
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

const COMPONENT_RE = /make[- ]up\s*valve|travel motor|motor travel|travel device|unload(?:ing)? valve|swing device|swing motor|final drive|main pump|hst pump|pump device|regulator(?:\s*pump)?|control\s*valve|signal\s*control\s*valve|pilot\s*valve|relief\s*valve|center\s*joint|stepping\s*motor|ec\s*motor|arm(?:\s*cylinder)?|boom(?:\s*cylinder)?|bucket(?:\s*cylinder)?|seal\s*kit|kit\s*seal|engine|mesin|battery|baterai|accu|aki|flywheel|crankshaft|wiper|cylinder|silinder|solenoid|harness|compressor|kompresor|alternator|starter|radiator|turbocharger|injector|monitor|relay|fuse(?:\s*(?:no\.?|nomor)?\s*\d+)?|terminal\s*[ab]|transmisi|transmission|bucket|undercarriage/i;
function functionComponent(raw: string, component: string | null): string | undefined {
  if (!component) return;
  const subject = /^(?:(?:tolong|coba|jelask[a-z]*|jelasin)\s+)*(?:apa\s+)?(?:fungsi(?:nya)?|(?:cara|cr|prinsip)\s+(?:kerja|krja))\s+(.+?)(?:\s+(?:di|pada)\s+(?:swing|travel|steering|control valve))?(?:\s+(?:jelask[a-z]*\s+)?(?:dengan\s+)?(?:detail|rinci))?[?!.]*$/i.exec(raw.trim())?.[1].toLowerCase();
  if (subject !== component.toLowerCase()) return;
  const english: Record<string, string> = { mesin: 'engine', baterai: 'battery', accu: 'battery', aki: 'battery', silinder: 'cylinder', transmisi: 'transmission', kompresor: 'compressor', 'kit seal': 'seal kit' };
  if (subject === 'motor travel') return 'travel motor';
  if (subject === 'unloading valve') return 'unload valve';
  return english[subject] ?? subject;
}

function zx200ManualTopic(raw: string, context: readonly string[]): ResolvedQuestion['manualTopic'] {
  const normalize = (s: string) => s.toLowerCase().replace(/[?!.,]+/g, ' ').replace(/\s+/g, ' ').trim();
  const visualOnly = (s: string) => /\b(?:gamb[ar]+\w*|gmbr\w*|gbr\w*|foto\w*)\b/.test(s)
    && !s.replace(/\b(?:gamb[ar]+\w*|gmbr\w*|gbr\w*|foto\w*|nga?k?|nggak|belum|blm|ada?|mana|mna|kirim\w*|tolong|dong|kok|yg|yang|tadi|nya|nih)\b/g, '').trim();
  const current = normalize(raw);
  const topic = visualOnly(current) ? [...context].reverse().map(normalize).find(t => !visualOnly(t)) ?? '' : current;
  if (/^(?:cara\s+)?(?:mengganti|ganti|penggantian|lepas pasang)\s+(?:fip|fuel injection pump|pompa injeksi)(?:\s+(?:mesin|engine|6bg1t?))*$/.test(topic)) {
    return { component: 'injection pump', query: 'fuel injection pump removal installation', purpose: 'lepas_pasang', kategori: 'ENGINE MANUAL',
      heading: 'ENGINE DISASSEMBLY - EXTERNAL PARTS DISASSEMBLY STEPS', relatedHeading: 'ENGINE REASSEMBLY - FLYWHEEL HOUSING, FLYWHEEL & CRANKSHAFT PULLEY' };
  }
  if (/^(?:cara\s+)?(?:setel|stel|seting|setting|adjust)\s+(?:celah\s+)?(?:klep|katup)(?:\s+(?:mesin|engine|6bg1))?$/.test(topic)) {
    return { component: 'valve clearance', query: 'valve clearance adjustment', purpose: 'tes', kategori: 'ENGINE MANUAL', heading: 'ENGINE REASSEMBLY - CYLINDER HEAD, ROCKER ARM & VALVE CLEARANCE' };
  }
  const brands = [...new Set(topic.match(/\b(?:kyb|hengli)\b/g) ?? [])];
  const identification = /\b(?:foto\w*|gambar\w*|gbr|gmbr|ciri\w*|beda\w*|perbedaan|identifikasi|membedakan)\b/.test(topic);
  if (brands.length && identification && /\b(?:cylinder|silinder)\b/.test(topic)
      && !topic.replace(/\b(?:foto\w*|gambar\w*|gbr|gmbr|ciri\w*|beda\w*|perbedaan|identifikasi|membedakan|kyb|hengli|dan|dengan|vs|silinder|cylinder|cara|apa|yang|yg|tolong|kirim\w*|tampil\w*|lihat|tipe|merk|merek)\b|[&/\s]/g, '')) {
    return { component: brands.join(' + '), query: `identifikasi hydraulic cylinder ${brands.join(' ')} stamping`, purpose: 'foto_unit', kategori: 'TECHNICAL NEWS', heading: 'Identifikasi Hydraulic Cylinder HENGLI vs KYB' };
  }
  const operation = /^(?:apa\s+)?(?:fungsi(?:nya)?|cara\s+(?:kerja|krja)|prinsip\s+kerja)\s+(.+)$/.exec(topic);
  if (!operation) return;
  const name = operation[1].replace(/-/g, ' ');
  if (manualAssemblies(name).length > 1) return;
  const valve = /^(?:(?:swing|travel|control valve)\s+)?make\s?up valve(?:\s+(?:di|pada)\s+(?:swing|travel|control valve))?$/.test(name)
    ? 'make-up valve' : /^(?:arm regenerative|digging regenerative|flow combiner|anti drift)(?: valve)?$/.test(name)
      ? name.replace(/(?: valve)?$/, ' valve') : '';
  if (!valve) return;
  const assembly = manualAssemblies(name)[0];
  const heading = valve === 'make-up valve'
    ? assembly === 'swing' ? 'SWING DEVICE - VALVE UNIT' : assembly === 'control valve' ? 'CONTROL VALVE - OVERLOAD RELIEF VALVE & MAKE-UP VALVE' : undefined
    : `CONTROL VALVE - ${valve.replace('anti drift', 'anti-drift')}`;
  return { component: valve, query: `${valve} operation`, purpose: 'cara_kerja', kategori: 'OPERATIONAL PRINCIPLE', heading };
}

export function drawingOnlyRequest(text: string): boolean {
  const words = text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/);
  const picture = /^(?:g+ambar(?:nya|ny)?|gbr|gmbr|diagram)$/;
  return words.some(w => picture.test(w)) && words.every(w => picture.test(w)
    || /^(?:tolong|coba|kirim(?:kan)?|tampilkan|mana|mna|detail(?:nya|ny)?|desain|dong|donk|ya|itu|yang|tadi)$/.test(w));
}

function zx48ManualTopic(operation: string | undefined, raw: string, context: readonly string[]): ManualTopic | undefined {
  if (operation === 'travel motor' || operation === 'unload valve') {
    return { component: operation, query: operation + ' operation', purpose: 'cara_kerja', kategori: 'TECHNICAL MANUAL',
      heading: operation === 'travel motor' ? 'TRAVEL DEVICE - Travel Motor' : 'CONTROL VALVE - Unload Valve' };
  }
  if (drawingOnlyRequest(raw) && /^(?:cara\s+)?(?:pembongkaran|bongkar)\s+(?:swing|swing device)[?.!]*$/i.test(context.at(-1)?.trim() ?? '')) {
    return { component: 'swing device', query: 'swing device disassembly', purpose: 'urai', kategori: 'WORKSHOP MANUAL' };
  }
}

const ATTRIBUTE_RE = /berat|weight|pressure|tekanan|resistance|resistansi|kapasitas|capacity|length|panjang|diameter|torque|torsi|harga|price|part number|\bpn\b/i;
const KATA_TINDAKAN = new Set(['kirim', 'kirimkan', 'cari', 'carikan', 'cariin', 'part', 'parts', 'number', 'nomor', 'gambar', 'gambarny', 'gambarnya', 'gbr', 'gbar', 'gmbr', 'skema', 'diagram', 'foto', 'fotonya', 'harga', 'minta', 'bantu', 'tunjuk', 'tampilkan', 'lihat', 'liat', 'posisi', 'posisinya', 'posisiny', 'letak', 'letaknya', 'dalaman', 'daleman', 'pengecekan', 'pngecekan', 'pengecekannya', 'pengecekanny', 'ngecek', 'periksa', 'pemeriksaan']);
export function resolveQuestion(raw: string, history: Message[], model: string, acceptedOffer: string | null = null): ResolvedQuestion {
  const explicit = COMPONENT_RE.exec(raw)?.[0] ?? null;
  const operation = functionComponent(raw, explicit);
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
  const userContext = !operation && !newComponent && !changedAssembly && !topikBaru && (refers || short || acceptedOffer) ? prior : [];
  const text = [...userContext, acceptedOffer ? `Permintaan diterima: ${acceptedOffer}` : '', raw].filter(Boolean).join('\nLanjutan teknisi: ');
  const assemblies = currentAssemblies.length ? currentAssemblies : manualAssemblies([acceptedOffer, ...userContext].join(' '));
  const measurements = [...text.matchAll(/\d+(?:[.,]\d+)?\s*(?:MPa|kPa|bar|psi|V|mA|A|Ω|ohm|mm|L|rpm|kg|°C)\b|\d+(?:[.,]\d+)?\s*Ω/g)].map(m => m[0]);
  return Object.freeze<ResolvedQuestion>({ raw, text, model, component: explicit ?? COMPONENT_RE.exec(userContext.join(' '))?.[0] ?? null,
    manualTopic: model === 'ZX48U-5A' && !acceptedOffer ? zx48ManualTopic(operation, raw, userContext)
      : model === 'ZX200-5G' && !acceptedOffer ? zx200ManualTopic(raw, userContext) : undefined,
    functionComponent: text === raw ? operation : undefined,
    changedOperation: !!operation && newComponent && !!priorComponent && !acceptedOffer && !allPrior.some(p => SYMPTOM_RE.test(p)),
    ...(assemblies.length === 1 ? { assembly: assemblies[0] } : {}),
    attribute: ATTRIBUTE_RE.exec(raw)?.[0] ?? null, sourceHint: /(?:workshop|operator|engine|sales|technical)\s*(?:manual|news)|circuit diagram|brosur/i.exec(text)?.[0] ?? null,
    userContext: Object.freeze(userContext), measurements: Object.freeze(measurements), conditions: Object.freeze([raw]),
    aspects: Object.freeze(raw.split(/\s+(?:dan|sekalian|beserta)\s+|[;&]/i).filter(Boolean)), acceptedOffer });
}
export function questionFor(raw: string, history: Message[], model: string): ResolvedQuestion {
  try { const r = deps().resolvedQuestion; if (r) return r; } catch {}
  return resolveQuestion(raw, history, model);
}
