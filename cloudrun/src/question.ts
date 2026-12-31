import type { Message } from './types';
import { deps } from './deps';
import { STOP_WORDS, SYMPTOM_RE, isPartsQuery, manualAssemblies, type ManualAssembly } from './rag/terms';

const KATA_PENGISI = new Set(['berapa', 'brp', 'brapa', 'gimana', 'gmna', 'gmn', 'bgmn', 'kalau', 'kalo', 'klo', 'jam', 'sekali', 'kali', 'cek', 'check', 'coba', 'dong', 'sih', 'aja', 'saja', 'mana', 'kapan', 'harus', 'perlu', 'boleh', 'gitu', 'begitu', 'semua', 'cuma', 'hanya', 'mau', 'nggak', 'ngga', 'gak', 'kok', 'tau', 'tahu', 'jelaskan', 'jelasin', 'info', 'data', 'tolong', 'bisa', 'kan', 'lah', 'deh']);
const kataIsi = (s: string): string[] => (s.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []).filter(w => !STOP_WORDS.has(w) && !KATA_PENGISI.has(w));

export interface ManualTopic {
  component: string;
  query: string;
  purpose: 'cara_kerja' | 'tes' | 'foto_unit' | 'lepas_pasang' | 'urai' | 'rakit' | 'spesifikasi';
  kategori: string;
  heading?: string;
  relatedHeading?: string;
  subheading?: string;
  relatedSubheading?: string;
  matchFigureHeading?: boolean;
  bucketReseal?: boolean;
  figureDetail?: RegExp;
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
  readonly userContext: readonly string[];
  readonly measurements: readonly string[];
  readonly conditions: readonly string[];
  readonly aspects: readonly string[];
  readonly acceptedOffer: string | null;
}
const EJAAN: ReadonlyArray<[RegExp, string]> = [
  [/\b(?:wil+er|wilper|wipper|wip+ar|waiper|weiper|weper|wifer|wiver|viper|whiper)(?=n?ya?\b|\b)/gi, 'wiper'],
  [/\b(?:hrg|hrga|harg|hsrga|hrgaa|hargaa|hagra|harag)(?=n?ya?\b|\b)/gi, 'harga'],
];
export const rapikanEjaan = (teks: string): string => EJAAN.reduce((t, [pola, benar]) => t.replace(pola, benar), teks);

export const FOTO_TEKNISI = '[Foto dari teknisi]';
export const DIBACA_AI = '. Dibaca AI: ';
export const technicianTurns = (history: readonly Message[]): string[] => history
  .filter(m => m.role === 'user' && m.content && !m.content.startsWith(FOTO_TEKNISI)).map(m => m.content);
const SALAM_RE = /^(?:selamat\s+)?(?:pagi|siang|sore|malam|halo|hai|hi|hello|good\s+\w+)\b[^.!?]{0,40}[.!?]$/i;

export function lengkapiRiwayatFoto(history: Message[]): Message[] {
  return history.map((m, i) => {
    if (m.role !== 'user' || m.content?.trim()) return m;
    const jawab = history[i + 1];
    if (jawab?.role !== 'assistant' || !jawab.content?.trim()) return m;
    const kode = new Map<string, string>();
    for (const k of jawab.content.match(/\b\d{5}-\d{1,2}\b|\b[EW]:\s?\d{3,4}\b/g) ?? []) {
      const tanda = k.replace(/-0(\d)$/, '-$1').replace(/\s/g, '');
      if (!kode.has(tanda)) kode.set(tanda, k);
    }
    const kalimat = jawab.content.replace(/[#*`|>_]+/g, ' ').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s/);
    const isi = (kalimat.find(k => !SALAM_RE.test(k)) ?? kalimat[0]).slice(0, 220);
    return { ...m, content: `${FOTO_TEKNISI}${kode.size ? ` kode ${[...kode.values()].slice(0, 6).join(', ')}` : ''}${DIBACA_AI}${isi}` };
  });
}

const COMPONENT_RE = /make[- ]up\s*valve|travel motor|motor travel|travel device|unload(?:ing)? valve|swing device|swing motor|swing bearing|final drive|main pump|hst pump|pump device|regulator(?:\s*pump)?|control\s*valve|signal\s*control\s*valve|pilot\s*valve|relief\s*valve|center\s*joint|stepping\s*motor|ec\s*motor|arm(?:\s*cylinder)?|boom(?:\s*cylinder)?|bucket(?:\s*cylinder)?|seal\s*kit|kit\s*seal|cylinder\s*head|water\s*pump|oil\s*pump|oil\s*cooler|fuel\s*injection\s*pump|bospom|\bfip\b|dinamo\s*(?:starter|stater|cas|ampere)|track\s*adjuster|engine|mesin|battery|baterai|accu|aki|flywheel|crankshaft|kruk\s*as|camshaft|noken\s*as|wiper|cylinder|silinder|solenoid|harness|compressor|kompresor|alternator|starter|radiator|thermostat|turbocharger|injector|monitor|relay|fuse(?:\s*(?:no\.?|nomor)?\s*\d+)?|terminal\s*[ab]|transmisi|transmission|bucket|undercarriage/i;
function functionComponent(raw: string, component: string | null): string | undefined {
  if (!component) return;
  const subject = /^(?:(?:tolong|coba|jelask[a-z]*|jelasin)\s+)*(?:apa\s+)?(?:fungsi(?:nya)?|(?:cara|cr|prinsip)\s+(?:kerja|krja))\s+(.+?)(?:\s+(?:di|pada)\s+(?:swing|travel|steering|control valve))?(?:\s+(?:jelask[a-z]*\s+)?(?:dengan\s+)?(?:detail|rinci))?[?!.]*$/i.exec(raw.trim())?.[1].toLowerCase();
  if (subject !== component.toLowerCase()) return;
  const english: Record<string, string> = { mesin: 'engine', baterai: 'battery', accu: 'battery', aki: 'battery', silinder: 'cylinder', transmisi: 'transmission', kompresor: 'compressor', 'kit seal': 'seal kit' };
  if (subject === 'motor travel') return 'travel motor';
  if (subject === 'unloading valve') return 'unload valve';
  return english[subject] ?? subject;
}

function zx138ManualTopic(raw: string, context: readonly string[]): ManualTopic | undefined {
  const follow = (s: string) => drawingOnlyRequest(s) || repeatingDrawing(s, context);
  const subject = follow(raw) ? [...context].reverse().find(s => !follow(s)) ?? '' : raw;
  const name = subject.toLowerCase().replace(/\bzx138mf[- ]?5g\b|[?!.,]/g, ' ').replace(/-/g, ' ')
    .replace(/\b(?:tolong|coba|apa|bagaimana|jelaskan|jelasin|fungsi(?:nya)?|(?:cara|prinsip) (?:kerja|krja)|kirim(?:kan)?|tampilkan|gambar(?:nya|ny)?|diagram|skema|di|pada)\b/g, ' ')
    .replace(/\s+/g, ' ').trim();
  const op = { purpose: 'cara_kerja', kategori: 'OPERATIONAL PRINCIPLE', matchFigureHeading: true } as const;
  if (/^(?:(?:swing(?: motor| device)?|motor swing) make ?up valve|make ?up valve (?:swing(?: motor| device)?|motor swing))$/.test(name)) {
    return { ...op, component: 'make-up valve', query: 'swing device valve unit make-up valve operation',
      heading: 'SECTION 3 COMPONENT OPERATION - Group 2 Swing Device', subheading: 'Valve Unit', figureDetail: /\bswing device\b/i };
  }
  const flow = name.replace(/\bpompa\b/g, 'pump').replace(/\b(?:pengontrolan|kontrol)\b/g, 'control');
  const valve = 'SECTION 3 COMPONENT OPERATION - Group 6 Signal Control Valve';
  const valveTitle = 'Pump 1 Flow Rate Control Valve, Pump 2 Flow Rate Control Valve';
  const limit = 'SECTION 2 SYSTEM - Group 2 Control System';
  const limitTitle = 'Pump 2 Flow Rate Limit Control';
  if (/^(?:pump 2 flow rate limit control|(?:limit control|pembatasan) flow rate pump 2)$/.test(flow)) {
    return { ...op, component: 'maximum pump 2 flow rate limit control solenoid valve', query: limitTitle,
      heading: limit, subheading: limitTitle, figureDetail: /pump control system layout|\bTDCR-02-02-012\b/i };
  }
  const pump = /^(?:pump ([12]) flow rate control(?: valve)?|control flow rate pump ([12])|flow rate control valve pump ([12]))$/.exec(flow);
  if (!pump) return;
  const component = 'pump ' + (pump[1] ?? pump[2] ?? pump[3]) + ' flow rate control valve';
  return { ...op, component, query: 'signal control valve ' + component, heading: valve, subheading: valveTitle,
    ...(!flow.includes('valve') && flow.includes('pump 2') ? { relatedHeading: limit, relatedSubheading: limitTitle } : {}) };
}

function zx200ManualTopic(raw: string, context: readonly string[]): ResolvedQuestion['manualTopic'] {
  const normalize = (s: string) => s.toLowerCase().replace(/[?!.,]+/g, ' ').replace(/\s+/g, ' ').trim();
  const visualOnly = (s: string) => /\b(?:gamb[ar]+\w*|gmbr\w*|gbr\w*|foto\w*)\b/.test(s)
    && !s.replace(/\b(?:gamb[ar]+\w*|gmbr\w*|gbr\w*|foto\w*|nga?k?|nggak|belum|blm|ada?|mana|mna|kirim\w*|tolong|dong|kok|yg|yang|tadi|nya|nih)\b/g, '').trim();
  const current = normalize(raw);
  const previous = [...context].reverse().map(normalize);
  const asksSteps = /^(?:(?:klo|kalau|kalo|gimana|bagaimana|terus|lalu|apa|saja|tolong|jelaskan|urutan) )*(?:[pl]angkah(?:[- ]langkah)?|prosedur|tahapan)(?: ?nya?)?(?: (?:pekerjaan|kerja|pengerjaan|reseal)(?: ?nya?)?)?$/.test(current);
  const priorJob = /^(?:kyb|hengli)(?: standar)?$/.test(previous[0] ?? '') ? previous[1] : previous[0];
  const job = asksSteps ? priorJob ?? '' : current;
  if (/\b(?:reseal(?:ing)?|ganti seal|penggantian seal)\b/.test(job)
      && /\b(?:(?:cyl|silinder|cylinder) bucket|bucket (?:cyl|silinder|cylinder))\b/.test(job)
      && !/\b(?:arm|boom|swing|travel|harga|kit|pn|biaya|berapa|gambar|jadwal|lama|waktu)\b/.test(job)
      && (asksSteps || /\b(?:langkah|prosedur|cara|tahapan)\b/.test(current))) {
    return { component: 'bucket cylinder', query: 'bucket cylinder disassembly and assembly seal replacement',
      purpose: 'urai', kategori: 'WORKSHOP MANUAL', bucketReseal: true,
      heading: 'ARM CYLINDER - DISASSEMBLY', relatedHeading: 'ARM & BUCKET CYLINDER - ASSEMBLY' };
  }
  const visualFollowup = (s: string) => drawingOnlyRequest(s) || visualOnly(s);
  const retry = repeatingDrawing(current, context);
  const topic = visualFollowup(current) || retry ? previous.find(t => !visualFollowup(t) && !RETRY_REQUEST.test(t)) ?? '' : current;
  if (/^(?:(?:cek|berapa|brapa|brpa|standar[d/t]?|gambar|diagram)\s+)*(?:(?:hydraulic )?cylinder )?(?:cycle time|waktu siklus)(?:\s+(?:silinder(?: hidrolik)?|hydraulic cylinder|standar[dt]?(?:nya|ny)?|berapa|brapa|brpa))*$/.test(topic)) {
    return { component: 'hydraulic cylinder cycle time', query: 'hydraulic cylinder cycle time operational performance test', purpose: 'tes',
      kategori: 'TROUBLESHOOTING', heading: 'PERFORMANCE STANDARD - MAIN TABLE', relatedHeading: 'MACHINE TEST - HYDRAULIC CYLINDER CYCLE TIME', matchFigureHeading: true };
  }
  if (/^(?:(?:tolong|coba|kirim\w*|carikan|tampilkan|lihat)\s+)*(?:gambar\w*|diagram|skema)\s+(?:swing\s+make[- ]?up valve|make[- ]?up valve\s+(?:(?:di|pada)\s+)?swing(?: motor| device)?)(?:\s+masa\b.*)?$/.test(topic)) {
    return { component: 'make-up valve', query: 'swing device valve unit make-up valve operation', purpose: 'cara_kerja',
      kategori: 'OPERATIONAL PRINCIPLE', heading: 'SWING DEVICE - VALVE UNIT', matchFigureHeading: true, figureDetail: /\bswing device\b/i };
  }
  if (!isPartsQuery(topic) && !/\b(?:harga|stok|pn|part number|bandingkan|dan|sekalian|serta|vs)\b/.test(topic)) {
    const seat = /\b(?:valve seat|seat (?:klep|katup)|dudukan (?:klep|katup)|valve insert|(?:valve|klep|katup)\b.*\bseat(?:nya|ny)?)\b/.test(topic);
    const height = /\b(?:ketinggian|keyinggian|tinggi|kedalaman|depression)\b/.test(topic);
    const install = /(?:pasang|masang|mangsang|install)/.test(topic);
    const engineValve = /\b(?:engine|mesin|6bg1t?|cylinder head|kepala silinder|klep)\b/.test(topic);
    if (seat && engineValve && (height || install || /\b(?:gambar\w*|diagram)\b/.test(topic))
      && !/\b(?:bongkar|lepas|remov\w*|skir|lapping|guide|hidrolik|relief)\b/.test(topic)) {
      const showBoth = (height && install) || (!height && !install);
      const component = showBoth ? 'valve depression + valve seat insert installation' : height ? 'valve depression' : 'valve seat insert installation';
      return { component, query: 'cylinder head valve depression and valve seat insert installation', purpose: height ? 'spesifikasi' : 'rakit',
        kategori: 'ENGINE MANUAL', heading: 'ENGINE INSPECTION - CYLINDER HEAD (Valve Guide, Valve Seat, Depression)', matchFigureHeading: true };
    }
    if (/\b(?:kaca\b.*\b(?:kabin|cab)|cab glass)\b/.test(topic) && /\b(?:dimensi|ukuran|dimensions?|panjang|lebar|tebal)\b/.test(topic)) {
      const panel = /\b(?:depan|front)\b/.test(topic) ? /\bfront\b/i : /\b(?:belakang|rear)\b/.test(topic) ? /\brear\b/i
        : /\b(?:pintu|door)\b/.test(topic) ? /\bdoor\b/i : /\b(?:kiri|left)\b/.test(topic) ? /\bleft\b/i : /\b(?:kanan|right)\b/.test(topic) ? /\bright\b/i : undefined;
      return { component: 'dimensions of cab glass', query: 'cab glass dimensions', purpose: 'spesifikasi',
        kategori: 'WORKSHOP MANUAL', heading: 'CAB GLASS - DIMENSIONS', matchFigureHeading: true, figureDetail: panel };
    }
    if (/\b(?:crankshaft|poros engkol)\b/.test(topic) && /\b(?:pene?ge?cekan|pengecekan|cek|periksa\w*|pemeriksaan|ukur\w*|inspection|run.?out)\b/.test(topic)
        && !/\b(?:sensor|pulley|seal|timing|position)\b/.test(topic)) {
      const detail = /\b(?:run.?out|kelurusan|kebengkokan)\b/.test(topic) ? /v.blocks|dial indicator|run.out/i
        : /\b(?:diameter|keovalan)\b/.test(topic) ? /micrometer|outside diameter/i : /\bplastigage\b/.test(topic) ? /plastigage/i : undefined;
      return { component: 'crankshaft', query: 'crankshaft inspection journal measurement run-out', purpose: 'tes', kategori: 'ENGINE MANUAL',
        heading: 'ENGINE INSPECTION - CRANKSHAFT (Journal', relatedHeading: 'ENGINE INSPECTION - CRANKSHAFT BEARING CLEARANCE', matchFigureHeading: true, figureDetail: detail };
    }
  }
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
  const operation = /^(?:(?:cek|tolong|coba)\s+)*(?:apa\s+)?(?:fungsi(?:nya)?|cara\s+(?:kerja|krja)|prinsip\s+kerja)\s+(.+)$/.exec(topic);
  if (!operation) return;
  const name = operation[1].replace(/-/g, ' ').replace(/\bmake valve(?=\s+(?:(?:di|pada)\s+)?swing\b)/, 'make up valve')
    .replace(/\bmake up valve\s+(?:(?:di|pada)\s+)?swing(?: motor)?$/, 'make up valve di swing');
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
  const words = text.toLowerCase()
    .replace(/\b(?:beri(?:kan)?|liatin|perlihatkan|lihatkan|tunjuk(?:kan|in)?|bagi(?:kan)?|minta|carikan)\b/g, 'kirim')
    .replace(/\b(?:sensor|komponen|part|benda|alat)(?:nya|ny)\b/g, 'itu')
    .replace(/\b(?:d?workshop|shop|engine|operator|technical)\s+(?:manual|kanual)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/);
  const picture = /^(?:g+amb?a?[rt](?:nya|ny)?|g[bm]r(?:nya|ny)?|gmbr(?:nya|ny)?|diagram(?:nya|ny)?|foto(?:nya|ny)?|pictures?|images?|photos?|drawings?|schematics?)$/;
  return words.some(w => picture.test(w)) && words.every(w => picture.test(w)
    || /^(?:tolong|coba|cari|kirim(?:kan|in)?|tampilkan|tampilin|kasih|lihat|mana|mna|detail(?:ed|nya|ny)?|desain|dong|donk|ya|itu|ini|yang|yg|tadi|ko[kq]|kenapa|knp|muncul|tampil|keluar|kelihatan|keliatan|terkirim|lagi|ngga?k?|nggak|ga|gak|enggak|tidak|tdk|belum|blm|ada?|nya?|di|please|pls|give|me|show|send|the|a|an|its|this|that|where|is|any|no|not|showing|shown|missing|can|could|you|of)$/.test(w));
}

const RETRY_REQUEST = /^(?:coba )?(?:cek|cari|periksa) (?:lagi|ulang)[.!?]*$/i;

export function repeatingDrawing(raw: string, context: readonly string[]): boolean {
  if (!RETRY_REQUEST.test(raw)) return false;
  const last = [...context].reverse().find(s => !RETRY_REQUEST.test(s)) ?? '';
  return drawingOnlyRequest(last) || /\b(?:g+ambar\w*|gbr|gmbr|foto\w*|diagram)\b/i.test(last);
}

function zx48ManualTopic(operation: string | undefined, raw: string, context: readonly string[]): ManualTopic | undefined {
  const request = drawingOnlyRequest(raw) ? context.at(-1) ?? raw : raw;
  if (/\b(?:fuel\s+injection\s+pump|injection\s+pump|pompa\s+injeksi|fip)\b/i.test(request)
      && /\b(?:pasang|memasang|pemasangan|masang|install|installation|reinstall|reinstallation)(?:nya|ny)?\b/i.test(request)
      && !/\b(?:bongkar\w*|lepas\w*|remov\w*|ganti\w*|penggantian|replac\w*|tes|cek|ukur\w*|adjust\w*|setel\w*|torsi|torque|harga|pn|part\s*(?:no|number))\b/i.test(request)) {
    return { component: 'injection pump', query: 'installation of fuel injection pump', purpose: 'rakit', kategori: 'ENGINE MANUAL',
      heading: 'FUEL SYSTEM › Fuel Injection Pump › Installation of Fuel Injection Pump', matchFigureHeading: true,
      figureDetail: /Installation of Fuel Injection Pump[^\n]*?— Figure 7-(?:23|25)\b/i };
  }
  if (operation === 'travel motor' || operation === 'unload valve') {
    return { component: operation, query: operation + ' operation', purpose: 'cara_kerja', kategori: 'TECHNICAL MANUAL',
      heading: operation === 'travel motor' ? 'TRAVEL DEVICE - Travel Motor' : 'CONTROL VALVE - Unload Valve' };
  }
  if (drawingOnlyRequest(raw) && /^(?:cara\s+)?(?:pembongkaran|bongkar)\s+(?:swing|swing device)[?.!]*$/i.test(context.at(-1)?.trim() ?? '')) {
    return { component: 'swing device', query: 'swing device disassembly', purpose: 'urai', kategori: 'WORKSHOP MANUAL' };
  }
}

const ATTRIBUTE_RE = /berat|weight|pressure|tekanan|resistance|resistansi|kapasitas|capacity|length|panjang|diameter|torque|torsi|harga|price|part number|\bpn\b/i;
const PERTANYAAN_RE = /\?|^\s*(?:please|pls|can|could|what|how|give|tell|berapa|brp|brapa|apa|apakah|bagaimana|gimana|cara|cek|tolong|minta|mohon|carikan|cari|kirim|harga|hrg)\b/i;
const KATA_TINDAKAN = new Set(['kirim', 'kirimkan', 'cari', 'carikan', 'cariin', 'part', 'parts', 'number', 'nomor', 'gambar', 'gambarny', 'gambarnya', 'gbr', 'gbar', 'gmbr', 'skema', 'diagram', 'foto', 'fotonya', 'harga', 'minta', 'bantu', 'tunjuk', 'tampilkan', 'lihat', 'liat', 'posisi', 'posisinya', 'posisiny', 'letak', 'letaknya', 'dalaman', 'daleman', 'pengecekan', 'pngecekan', 'pengecekannya', 'pengecekanny', 'ngecek', 'periksa', 'pemeriksaan']);
export function resolveQuestion(raw: string, history: Message[], model: string, acceptedOffer: string | null = null): ResolvedQuestion {
  const explicit = COMPONENT_RE.exec(raw)?.[0] ?? null;
  const operation = functionComponent(raw, explicit);
  const keluhanBaru = SYMPTOM_RE.test(raw) && !isPartsQuery(raw);
  const lookingBack = drawingOnlyRequest(raw) || RETRY_REQUEST.test(raw);
  const allPrior = history.filter(m => m.role === 'user' && m.content?.trim()).slice(lookingBack ? -12 : -3).map(m => m.content);
  const picked: string[] = [];
  for (let i = allPrior.length - 1; i >= 0; i--) {
    const p = allPrior[i];
    if (keluhanBaru && isPartsQuery(p)) continue;
    picked.unshift(p);
    const pShortFollowup = p.trim().split(/\s+/).length <= 4 && !COMPONENT_RE.test(p) && !SYMPTOM_RE.test(p);
    if (!drawingOnlyRequest(p) && !pShortFollowup && (COMPONENT_RE.test(p) || SYMPTOM_RE.test(p) || kataIsi(p).filter(w => !KATA_TINDAKAN.has(w)).length >= 2)) break;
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
  const tanpaIrisan = isi.length > 0 && isi.every(w => !teksLalu.includes(w.slice(0, 5)));
  const topikBaru = !refers && !acceptedOffer && !menjawabAi && !jawabSingkat && !SYMPTOM_RE.test(raw) && tanpaIrisan;
  const keluhanLepas = keluhanBaru && !refers && !acceptedOffer && !menjawabAi && tanpaIrisan && prior.length > 0
    && prior.every(p => !SYMPTOM_RE.test(p) && PERTANYAAN_RE.test(p));
  const currentAssemblies = manualAssemblies(raw);
  const priorAssemblies = manualAssemblies(prior.join(' '));
  const changedAssembly = currentAssemblies.length === 1 && priorAssemblies.length > 0 && !priorAssemblies.includes(currentAssemblies[0]);
  const userContext = drawingOnlyRequest(raw) || (!operation && !newComponent && !changedAssembly && !topikBaru && !keluhanLepas && (refers || short || acceptedOffer)) ? prior : [];
  const text = [...userContext, acceptedOffer ? `Permintaan diterima: ${acceptedOffer}` : '', raw].filter(Boolean).join('\nLanjutan teknisi: ');
  const assemblies = currentAssemblies.length ? currentAssemblies : manualAssemblies([acceptedOffer, ...userContext].join(' '));
  const measurements = [...text.matchAll(/\d+(?:[.,]\d+)?\s*(?:MPa|kPa|bar|psi|V|mA|A|Ω|ohm|mm|L|rpm|kg|°C)\b|\d+(?:[.,]\d+)?\s*Ω/g)].map(m => m[0]);
  return Object.freeze<ResolvedQuestion>({ raw, text, model, component: explicit ?? COMPONENT_RE.exec(userContext.join(' '))?.[0] ?? null,
    manualTopic: model === 'ZX48U-5A' && !acceptedOffer ? zx48ManualTopic(operation, raw, userContext)
      : model === 'ZX200-5G' && !acceptedOffer ? zx200ManualTopic(raw, userContext)
      : model === 'ZX138MF-5G' && !acceptedOffer ? zx138ManualTopic(raw, userContext) : undefined,
    functionComponent: text === raw ? operation : undefined,
    changedOperation: !!operation && newComponent && !!priorComponent && !acceptedOffer && !allPrior.some(p => SYMPTOM_RE.test(p)),
    ...(assemblies.length === 1 ? { assembly: assemblies[0] } : {}),
    attribute: ATTRIBUTE_RE.exec(raw)?.[0] ?? null,
    userContext: Object.freeze(userContext), measurements: Object.freeze(measurements), conditions: Object.freeze([raw]),
    aspects: Object.freeze(raw.split(/\s+(?:dan|sekalian|beserta)\s+|[;&]/i).filter(Boolean)), acceptedOffer });
}
export function questionFor(raw: string, history: Message[], model: string): ResolvedQuestion {
  try { const r = deps().resolvedQuestion; if (r) return r; } catch {}
  return resolveQuestion(raw, history, model);
}
