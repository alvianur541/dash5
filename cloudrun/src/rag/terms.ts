import { UNIT_MODELS } from '../types';

const FAULT_CODE_RE = /^(?:[A-Z]{1,3}\s*:?\s*(?:(?=[0-9A-F]*\d)[0-9A-F]{4,6}-[0-9A-F]{1,4}|\d{2,6}-[0-9A-F]{1,4}|\d{4,6})|\d{3,6}(?:-[0-9A-F]{1,4})?)$/i;
const NOT_CODE_PREFIX_RE = /^(?:rp|pm|pkt|jam|hm|hr|pn|no|kg|mm|cm|km|hp|kw|rpm)\s|^(?:ps|pms|zx|zw|kcm)\s*-?\s*\d/i;

const AWALAN_KODE_RE = /^(?:[A-Z]|MC|AC|ENG|SPN|FMI|DTC|EC[UMF]|ICF|CA|HST|TCU)$/i;

export function isFaultCode(query: string): boolean {
  const q = query.trim();
  const kata = /^([A-Z]{1,3})\s+\d+$/i.exec(q)?.[1];
  return FAULT_CODE_RE.test(q) && !NOT_CODE_PREFIX_RE.test(q) && (!kata || AWALAN_KODE_RE.test(kata));
}

export function isFrontAttachmentPinSpec(query: string): boolean {
  return /\b(?:diameter\w*|dimensi\w*|ukuran\w*|batas\s+(?:pakai|keausan)|allowable\s+limit)\b/i.test(query)
    && /\b(?:pins?|bushings?)\b/i.test(query)
    && /\b(?:front\s+attachment|bucket|arm|boom)\b/i.test(query);
}

const ASSEMBLY_TERMS = [
  ['swing', /\bswing\b/i],
  ['travel', /\b(?:travel|final drive)\b/i],
  ['steering', /\b(?:steering|kemudi)\b/i],
  ['control valve', /\b(?<!signal[\s-]+)control[\s-]+valve\b/i],
] as const;

export const SHARED_SUBCOMPONENT_RE = /\b(?:make[\s-]?up|(?:overload\s+)?relief|anti[\s-]?cavitation|counter\s*balance|parking\s+brake|brake\s+valve|check\s+valve|valve\s+unit)\b/i;

export type ManualAssembly = typeof ASSEMBLY_TERMS[number][0];

export function manualAssemblies(text: string): ManualAssembly[] {
  return ASSEMBLY_TERMS.filter(([, pattern]) => pattern.test(text)).map(([assembly]) => assembly);
}

export function singleManualAssembly(text: string): ManualAssembly | undefined {
  const assemblies = manualAssemblies(text);
  return assemblies.length === 1 ? assemblies[0] : undefined;
}

export function stripOtherManualAssemblies(text: string, assembly: ManualAssembly): string {
  return ASSEMBLY_TERMS.reduce((component, [name, pattern]) =>
    name === assembly ? component : component.replace(pattern, ' '), text).replace(/\s+/g, ' ').trim();
}

const PARTS_KEYWORDS_RE = /\b(part\s*number\w*|part\s*no\.?|p\/?n[\s:]+\w|spare\s*part|suku\s*cadang|nomor\s*part|kode\s*part|harga\s*part|katalog\s*part|parts?\s*catalog|cross[-\s]?ref(?:erence)?|kompatibel|compatibility|substitu(?:te|si)|pengganti\s*part|hexindo\s*parts?)\b/i;

const PART_NUMBER_RE = /\b([A-Z]{1,3}\d{5,8}-\d{4,6}|[A-Z]{1,3}\d{6,12}|\d{7,10}|\d{2,4}-\d{2,3}-\d{4,6}|\d[0-9A-Z]{4}-\d{5})\b/;

export const KATA_HARGA_RE = /\b(?:harg\w*|hrg\w*|hraga\w*|price\w*|prise|biaya|cost)\b/i;

export function isPartsQuery(query: string): boolean {
  return PARTS_KEYWORDS_RE.test(query)
    || KATA_HARGA_RE.test(query)
    || PART_NUMBER_RE.test(query.toUpperCase())
    || kodeKatalogSaja(query);
}

function kodeKatalogSaja(query: string): boolean {
  const tok = query.trim().replace(/^(?:(?:cek|check|harga\w*|hrga\w*|hrg|brp|berapa)\s+)+/i, '').split(/\s+/);
  return tok.length === 1 && tok[0].length >= 6 && /\d/.test(tok[0]) && /[A-Z]/i.test(tok[0]) && !/^(?:ZX|ZW)\d/i.test(tok[0]) && !!extractCatalogCode(tok[0]);
}

export const isPartBulletin = (code: string): boolean => /^HPB\d{8}$/i.test(code);

export function extractPartNumber(query: string): string | null {
  const match = query.toUpperCase().match(PART_NUMBER_RE);
  return match ? match[1].trim() : null;
}

const CATALOG_CODE_RE = /^(?:(?:HTC|HAP|MOHD)[A-Z0-9]{2,12}(?:-[A-Z]{1,3})?|SOS-IR|4S\d{5}[A-Z]{0,4}|(?:[A-Z]{1,3}\d{6,12}|\d{6,10})(?:-?[A-Z]{1,6}){1,2})$/;

export function extractCatalogCode(token: string): string | null {
  const t = token.toUpperCase().replace(/\s+/g, '').replace(/^["'`*([]+|["'`*)\].,;:?!]+$/g, '');
  return CATALOG_CODE_RE.test(t) ? t : extractPartNumber(t);
}

export function extractSearchTerms(query: string): string[] {
  const trimmed = query.trim();
  if (isFaultCode(trimmed)) {
    const spaced   = trimmed.replace(/^([A-Z]{1,3})\s*:\s*([0-9A-Fa-f]+)/i, '$1: $2');
    const unspaced = trimmed.replace(/^([A-Z]{1,3})\s*:\s*([0-9A-Fa-f]+)/i, '$1:$2');
    const numOnly  = trimmed.replace(/^[A-Z]{1,3}\s*:?\s*/i, '');
    const stripped = numOnly.replace(/-0+([0-9A-Fa-f]+)$/, '-$1');
    const padded   = stripped.replace(/-([0-9A-Fa-f])$/, '-0$1');
    return [...new Set([trimmed, spaced, unspaced, numOnly, stripped, padded])].filter(Boolean);
  }

  const words = trimmed.toLowerCase().split(/\s+/).filter(w => w.length > 2 && !STOP_WORDS.has(w));
  if (words.length === 0) return [trimmed];

  const candidates: Array<{ text: string; score: number }> = [];
  for (let n = 3; n >= 2; n--) {
    for (let i = 0; i <= words.length - n; i++) {
      const gram = words.slice(i, i + n).join(' ');
      const score = words.slice(i, i + n).filter(w => TECH_TERMS.has(w)).length + (n === 3 ? 0.5 : 0);
      candidates.push({ text: gram, score });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const picked: string[] = [];
  for (const c of candidates) {
    if (picked.length >= 2) break;
    if (!picked.some(p => p.includes(c.text) || c.text.includes(p))) picked.push(c.text);
  }

  return [trimmed, ...picked].slice(0, 3);
}

export function batangKata(w: string): string {
  if (w.length < 6) return w;
  if (w.endsWith('ies')) return w.slice(0, -3) + 'i';
  if (w.endsWith('y'))   return w.slice(0, -1);
  if (w.endsWith('es'))  return w.slice(0, -2);
  if (w.endsWith('s'))   return w.slice(0, -1);
  return w;
}

const MODEL_NAMES_RE = new RegExp(
  '\\b(' + UNIT_MODELS
    .map(m => m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'))
    .join('|') + ')(?:-\\w+)?\\b\\s*',
  'gi',
);

export function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, m => `\\${m}`).replace(/[,()]/g, ' ');
}

const MEASURED_VALUE_RE = /\b\d+(?:[.,]\d+)?\s*(?:v|volt|voltage|a|amp|ampere|ma|ohm|Ω|mpa|kpa|bar|psi|kgf\/cm2|kgf\/cm²|rpm|°c|derajat|mm|cm|kg|liter|l|jam|hr|hours?|%)\b\.?/gi;

export function stripMeasuredValues(query: string): string {
  const out = query.replace(MEASURED_VALUE_RE, ' ').replace(/\s+/g, ' ').trim();
  return out.split(/\s+/).length >= 2 ? out : query;
}

export function stripModelFromQuery(query: string): string {
  return stripMeasuredValues(query.replace(MODEL_NAMES_RE, '')).replace(/\s+/g, ' ').trim();
}

const EXPAND: Record<string, string> = {
  hidrolik: 'hydraulic', hidraulik: 'hydraulic', pompa: 'pump',
  katup: 'valve', klep: 'valve', silinder: 'cylinder', tangki: 'tank', selang: 'hose',
  akumulator: 'accumulator', tekanan: 'pressure', aliran: 'flow', debit: 'flow',
  mesin: 'engine', turbo: 'turbocharger', injektor: 'injector',
  nosel: 'nozzle', kompresi: 'compression', kompresor: 'compressor',
  solar: 'diesel fuel', bahan: 'fuel', urea: 'DEF urea',
  aki: 'battery', baterai: 'battery', accu: 'battery',
  starter: 'starter motor', stater: 'starter motor', sekring: 'fuse', sekering: 'fuse',
  kabel: 'wiring harness', konektor: 'connector',
  bantalan: 'bearing', laher: 'bearing', bosh: 'bushing', bos: 'bushing',
  seher: 'piston', paking: 'gasket', sil: 'seal', baut: 'bolt', mur: 'nut',
  spul: 'spool', selenoid: 'solenoid', bospom: 'injection pump', fip: 'injection pump',
  sepatu: 'shoe track', final: 'final drive', travel: 'travel motor',
  bocor: 'leak', kebocoran: 'leak', rembes: 'leak', panas: 'overheat', macet: 'stuck',
  tersumbat: 'clogged', lemah: 'weak power', loyo: 'weak power', ngempos: 'weak power',
  lambat: 'slow response', lemot: 'slow response', mbrebet: 'hunting misfire', brebet: 'hunting misfire',
  getaran: 'vibration', aus: 'wear', rusak: 'failure', kerusakan: 'failure',
  kendur: 'slack', kendor: 'slack', mati: 'not working', ngasep: 'exhaust smoke',
  oli: 'oil', minyak: 'oil', pendingin: 'coolant', gemuk: 'grease',
  kapasitas: 'capacity', celah: 'clearance', toleransi: 'tolerance',
  spesifikasi: 'specification', spek: 'specification', kalibrasi: 'calibration',
  suhu: 'temperature', temperatur: 'temperature', putaran: 'rpm rotation',
  torsi: 'torque', kecepatan: 'speed', tegangan: 'voltage', resistansi: 'resistance',
  hambatan: 'resistance', tahanan: 'resistance', arus: 'current',
  perawatan: 'maintenance', servis: 'service',
  velg: 'wheel disc', velk: 'wheel disc', pelek: 'wheel disc', peleg: 'wheel disc', ban: 'tire',
  sistem: 'system', kopling: 'clutch', rem: 'brake', rantai: 'track link',
  maju: 'forward transmission', mundur: 'reverse transmission', transmisi: 'transmission clutch',
  cyl: 'cylinder', cyls: 'cylinders', cilinder: 'cylinder',
  kit: 'assembly o-ring', sealkit: 'seal kit', silkit: 'seal kit',
  seal: 'o-ring gasket',
  asm: 'assembly', assy: 'assembly',
  pn: 'part number', nomor: 'number part',
  isi: 'capacity refill',
  cek: 'check inspect',
  jadwal: 'schedule maintenance interval',
  relief: 'valve pressure MPa',
  displacement: 'cm3 rev motor',
};

const TECH_TERMS = new Set([
  ...Object.keys(EXPAND),
  ...Object.values(EXPAND).flatMap(v => v.split(' ')),
  'bucket', 'arm', 'boom', 'blade', 'dozer', 'pump', 'main', 'pilot',
  'control', 'spool', 'port', 'cylinder', 'valve', 'primary', 'piston',
  'swing', 'motor', 'device', 'filter', 'idler', 'roller', 'sprocket', 'tooth', 'teeth',
  'adapter', 'pin', 'bushing', 'shaft', 'crankshaft', 'camshaft', 'flywheel', 'radiator',
  'alternator', 'relay', 'sensor', 'controller', 'monitor', 'harness', 'regulator',
  'cooler', 'thermostat', 'governor', 'liner', 'rocker', 'tappet', 'ring', 'packing',
  'cushion', 'rubber', 'glass', 'cab', 'wiper', 'mirror', 'seat', 'switch', 'lamp', 'light',
  'counterweight', 'frame', 'center', 'joint', 'adjuster', 'recoil', 'spring', 'coupling',
  'reduction', 'gear', 'gearbox', 'planetary', 'axle', 'differential', 'brake', 'steering',
  'hst', 'transmission', 'torque', 'converter', 'bucket', 'breaker', 'hose', 'pipe', 'tube',
  'seal', 'o-ring', 'gasket', 'kit', 'overhaul', 'reseal', 'package', 'reman', 'lower',
  'upper', 'front', 'rear', 'left', 'right', 'inner', 'outer', 'air', 'cleaner', 'element',
  'suction', 'return', 'drain', 'breather', 'strainer', 'fuel', 'water', 'separator',
  'separator', 'engine', 'hydraulic', 'oil', 'coolant', 'grease', 'lubricant', 'cartridge',
  'head', 'block', 'rod', 'connecting', 'crank', 'cam', 'bearing', 'washer', 'shim',
  'bolt', 'nut', 'screw', 'stud', 'clamp', 'clip', 'bracket', 'cover', 'housing', 'case',
  'body', 'plate', 'disc', 'disk', 'shoe', 'link', 'track', 'pad', 'guard', 'cutter', 'side',
  'cutting', 'edge', 'blade', 'lip', 'shroud', 'lock', 'retainer', 'snap', 'circlip',
  'bearing', 'cone', 'cup', 'sleeve', 'collar', 'spacer', 'plug', 'cap', 'nipple', 'fitting',
  'flange', 'manifold', 'solenoid', 'proportional', 'unloading', 'unload', 'relief',
  'check', 'make-up', 'regenerative', 'anti-drift', 'combiner', 'shuttle', 'priority',
  'stepping', 'wiper', 'blower', 'compressor', 'condenser', 'evaporator', 'receiver', 'dryer',
  'fan', 'belt', 'pulley', 'tensioner', 'muffler', 'exhaust', 'intake', 'intercooler',
  'turbocharger', 'starter', 'glow', 'battery', 'fuse', 'diode', 'resistor', 'ignition',
  'key', 'horn', 'alarm', 'buzzer', 'gauge', 'meter', 'lever', 'pedal', 'joystick',
  'weight', 'pressure', 'clearance', 'capacity', 'dimension', 'dimensions', 'diameter',
  'length', 'width', 'height', 'thickness', 'bore', 'stroke', 'speed', 'rpm', 'voltage',
  'resistance', 'current', 'flow', 'rate', 'temperature', 'displacement', 'sag', 'drift',
  'cycle', 'time', 'working', 'range', 'ranges', 'standard', 'specification', 'specifications',
  'tightening', 'removal', 'installation', 'disassembly', 'reassembly', 'adjustment', 'inspection',
  'service', 'maintenance', 'interval', 'schedule', 'operational', 'performance', 'consumption',
  'price', 'promo', 'part', 'parts', 'number', 'assembly', 'tire', 'wheel',
]);

export const STOP_WORDS = new Set([
  'yang', 'dan', 'di', 'ke', 'dari', 'ini', 'itu', 'ada', 'apa', 'bagaimana',
  'kenapa', 'mengapa', 'cara', 'tolong', 'bantu', 'mohon', 'dengan', 'untuk',
  'pada', 'dalam', 'oleh', 'atau', 'juga', 'sudah', 'bisa', 'tidak', 'apakah',
  'akan', 'saya', 'unit', 'the', 'a', 'an', 'is', 'are', 'was', 'were',
  'how', 'what', 'why', 'when', 'where', 'please', 'help', 'tell', 'me', 'about',
]);

export const SYMPTOM_RE = new RegExp([
  '\\b(?:e?ngga?k?|nggak|gak|ga|tidak|tdk|tak|kurang|belum)\\s+(?:bisa|mau|(?:ber)?gerak|jalan|nyala|hidup|kuat|normal|berfungsi|fungsi|bekerja|kerja|keluar|naik|turun|stabil|respon\\w*)\\b',
  '\\b(?:mati\\w*|mogok|macet|lambat|lemot|lemah|loyo|bocor|rembes|overheat\\w*|panas|rusak|error|eror|trouble\\w*|alarm|warning|buzzer|indikator|bunyi|berisik|getar\\w*|goyang|tersendat|mbrebet|brebet|selip|slip|n?gedrop|drop(?:s|ped|ping)?|anjlok|ngempos|asap|berasap|ngasep|hunting|melorot|kedip\\w*|blank|restart|gangguan|keluhan)\\b',
  '\\b(?:susah|sulit)\\s+(?:start|hidup|nyala|distarter)\\b|\\bnaik\\s+turun\\b|\\bturun\\s+sendiri\\b|\\bberat\\s+sebelah\\b|\\b(?:stir|setir|steering)\\s+berat\\b',
  '\\bnot\\s+(?:work\\w*|operat\\w*|start\\w*|mov\\w*|rotat\\w*|function\\w*)\\b|\\b(?:slow|weak|low\\s+power|hard\\s+start\\w*|stall\\w*|leak\\w*|nois[ey]|abnormal|faulty|malfunction\\w*|fail\\w*|hunts?|hunting|drifts?|vibrat\\w*|intermittent\\w*|smoke|does\\s*n[o\']t|won\'t)\\b',
].join('|'), 'i');

export const NUMERIC_INTENT_RE = /\b(berapa|nilai|standar|standard|spesifikasi|spec|minimum|minimal|maksimum|maksimal|normal|batas|limit|toleransi|range)\b/i;

export const SPEC_TERMS = new Set([
  'weight', 'berat', 'torque', 'torsi', 'pressure', 'tekanan', 'clearance',
  'displacement', 'capacity', 'kapasitas', 'rpm', 'voltage', 'tegangan',
  'resistance', 'flow', 'dimension', 'dimensi', 'gap', 'speed',
  'diameter', 'dia', 'length', 'panjang', 'width', 'lebar', 'height', 'tinggi',
  'thickness', 'tebal', 'size', 'ukuran', 'stroke', 'depth', 'bore', 'ampere', 'amper', 'ah',
]);

const WORKSHOP_PHRASES: Array<[RegExp, string]> = [
  [/\bdinamo\s+start(?:er)?\b|\bmotor\s+stater\b|\bdinamo\s+stater\b/gi, 'starter motor'],
  [/\bdinamo\s+(?:cas|charge|ampere|amper)\b/gi, 'alternator'],
  [/\bpompa\s+utama\b/gi, 'main pump'],
  [/\bpompa\s+pilot\b/gi, 'pilot pump'],
  [/\bpompa\s+injeksi\b|\bbospom\b|\bfip\b/gi, 'fuel injection pump'],
  [/\bpompa\s+air\b/gi, 'water pump'],
  [/\bpompa\s+oli\b/gi, 'oil pump'],
  [/\bkepala\s+silinder\b|\bdeksel\b|\bkop\s+(?:silinder|mesin|engine)\b/gi, 'cylinder head'],
  [/\bstang\s+seher\b|\bconrod\b/gi, 'connecting rod'],
  [/\bkruk\s+as\b/gi, 'crankshaft'],
  [/\bnoken\s+as\b/gi, 'camshaft'],
  [/\broda\s+gila\b/gi, 'flywheel'],
  [/\bban\s+luar(?:nya|ny)?\b/gi, 'tire'],
  [/\b(?:velg|velk|pelek|peleg)\s+ban(?:nya|ny)?\b/gi, 'wheel disc'],
  [/\bmetal\s+jalan\b/gi, 'connecting rod bearing'],
  [/\bmetal\s+duduk\b/gi, 'main bearing'],
  [/\bkuku\s+bucket\b|\bgigi\s+bucket\b|\bbucket\s+teeth\b/gi, 'bucket tooth'],
  [/\b(?:saringan|filter)\s+oli\s+(?:mesin|engine)\b/gi, 'engine oil filter'],
  [/\b(?:saringan|filter)\s+oli\s+hidr[ao]lik\b/gi, 'hydraulic oil filter'],
  [/\b(?:saringan|filter)\s+oli\b/gi, 'oil filter'],
  [/\b(?:saringan|filter)\s+(?:solar|bahan\s+bakar)\b/gi, 'fuel filter'],
  [/\b(?:saringan|filter)\s+udara\s+luar\b/gi, 'outer air filter'],
  [/\b(?:saringan|filter)\s+udara\s+dalam\b/gi, 'inner air filter'],
  [/\b(?:saringan|filter)\s+udara\b/gi, 'air cleaner filter'],
  [/\b(?:saringan|filter)\s+hidr[ao]lik\b/gi, 'hydraulic filter'],
  [/\boli\s+(?:mesin|engine)\b/gi, 'engine oil'],
  [/\boli\s+hidr[ao]lik\b/gi, 'hydraulic oil'],
  [/\boli\s+(?:final\s+drive|travel|gardan)\b/gi, 'travel reduction gear oil'],
  [/\boli\s+swing\b/gi, 'swing reduction gear oil'],
  [/\btangki\s+(?:solar|bahan\s+bakar)\b/gi, 'fuel tank'],
  [/\btangki\s+hidr[ao]lik\b/gi, 'hydraulic oil tank'],
  [/\bair\s+(?:radiator|pendingin)\b/gi, 'coolant'],
  [/\bcelah\s+(?:klep|katup)\b/gi, 'valve clearance'],
  [/\b(?:torsi|torque)\s+baut\b/gi, 'bolt tightening torque'],
  [/\bkunci\s+kontak\b/gi, 'key switch'],
  [/\blampu\s+(?:kerja|depan)\b/gi, 'work light'],
  [/\bkaret\s+mounting\b/gi, 'cushion rubber'],
  [/\bmotor\s+gas\b|\bec\s+motor\b/gi, 'ec motor'],
  [/\bkaca\s+kabin\b/gi, 'cab glass'],
  [/\b(?:kit\s+seal|sealkit|silkit|sil\s+kit|seal\s*kid)\b/gi, 'seal kit'],
  [/\b(?:roller|roler)\s+bawah\b/gi, 'lower roller'],
  [/\b(?:roller|roler)\s+atas\b/gi, 'upper roller'],
  [/\bpaket\s+(?:oh|overhaul|o\/h)\b/gi, 'overhaul package'],
  [/\bpaket\s+reseal\b/gi, 'reseal package'],
  [/\bpart\s*number\w*\b|\bnomor\s+part\b|\bkode\s+part\b|\bp\/?n\b/gi, 'part number'],
  [/\bwaktu\s+siklus\b/gi, 'cycle time'],
  [/\bjangkauan\s+(?:kerja|arm|boom|gali)\b/gi, 'working range'],
];

const WORKSHOP_WORDS: Record<string, string> = {
  hidrolik: 'hydraulic', hidraulik: 'hydraulic', pompa: 'pump', katup: 'valve', klep: 'valve',
  silinder: 'cylinder', cilinder: 'cylinder', cyl: 'cylinder', tangki: 'tank', selang: 'hose',
  tekanan: 'pressure', aliran: 'flow', debit: 'flow', mesin: 'engine', turbo: 'turbocharger',
  injektor: 'injector', nosel: 'nozzle', kompresor: 'compressor', solar: 'fuel',
  aki: 'battery', baterai: 'battery', accu: 'battery', stater: 'starter', sekring: 'fuse',
  sekering: 'fuse', kabel: 'harness', konektor: 'connector', bantalan: 'bearing', laher: 'bearing',
  bosh: 'bushing', bos: 'bushing', seher: 'piston', paking: 'gasket', sil: 'seal', baut: 'bolt',
  mur: 'nut', spul: 'spool', selenoid: 'solenoid', oli: 'oil', minyak: 'oil', pendingin: 'coolant',
  gemuk: 'grease', kapasitas: 'capacity', celah: 'clearance', spesifikasi: 'specification',
  spek: 'specification', suhu: 'temperature', temperatur: 'temperature', putaran: 'rpm',
  torsi: 'torque', kecepatan: 'speed', tegangan: 'voltage', resistansi: 'resistance',
  hambatan: 'resistance', tahanan: 'resistance', arus: 'current', rantai: 'track',
  velg: 'wheel disc', velk: 'wheel disc', pelek: 'wheel disc', peleg: 'wheel disc', ban: 'tire', roda: 'wheel',
  berat: 'weight', bobot: 'weight', panjang: 'length', lebar: 'width', tinggi: 'height',
  tebal: 'thickness', dimensi: 'dimensions', ukuran: 'dimensions',
  depan: 'front', belakang: 'rear', atas: 'upper', bawah: 'lower', kiri: 'left', kanan: 'right',
  utama: 'main', dalam: 'inner', luar: 'outer', saringan: 'filter', kaca: 'glass', kabin: 'cab',
  harga: 'price', hargany: 'price', harganya: 'price', hrga: 'price', hrg: 'price', promo: 'promo',
  overhaul: 'overhaul', oh: 'overhaul', paket: 'package', reseal: 'reseal',
  asm: 'assembly', assy: 'assembly',
};

const QUERY_FILLER = new Set([
  'cek', 'check', 'tolong', 'coba', 'cari', 'carikan', 'cariin', 'minta', 'mohon', 'bantu',
  'berapa', 'brp', 'brapa', 'berpa', 'apa', 'apakah', 'dong', 'donk', 'ya', 'sih', 'aja', 'saja',
  'nya', 'ny', 'untuk', 'utk', 'buat', 'dari', 'pada', 'di', 'ke', 'yg', 'yang', 'unit', 'model',
  'info', 'data', 'nilai', 'standar', 'standard', 'please', 'pls', 'what', 'is', 'are', 'the',
  'of', 'for', 'give', 'me', 'tell', 'show', 'much', 'how', 'klo', 'kalau', 'kalo', 'ini', 'itu',
]);

export function translateWorkshopQuery(raw: string): { query: string; allKnown: boolean } {
  let s = stripModelFromQuery(raw)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s/-]/gu, ' ');
  for (const [re, repl] of WORKSHOP_PHRASES) s = s.replace(re, ` ${repl} `);
  const tokens = s.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const out: string[] = [];
  const seen = new Set<string>();
  let allKnown = true;
  for (const tok of tokens) {
    const base = WORKSHOP_WORDS[tok] ? tok : tok.replace(/(?<=...)(?:nya|ny)$/, '');
    if (QUERY_FILLER.has(tok) || QUERY_FILLER.has(base)) continue;
    const mapped = WORKSHOP_WORDS[base];
    if (mapped) {
      for (const w of mapped.split(' ')) {
        if (!seen.has(w)) { seen.add(w); out.push(w); }
      }
      continue;
    }
    if (TECH_TERMS.has(base) || TECH_TERMS.has(base.replace(/s$/, '')) || /^(?:ac|ec|pq|oh|sn|[a-z]?\d{1,3})$/.test(base)) {
      if (!seen.has(base)) { seen.add(base); out.push(base); }
    } else {
      allKnown = false;
      if (!seen.has(base)) { seen.add(base); out.push(base); }
    }
  }
  return { query: out.slice(0, 10).join(' '), allKnown };
}

export function expandQuery(query: string): string {
  const seen = new Set<string>();
  const extras: string[] = [];
  for (const raw of query.toLowerCase().split(/\s+/)) {
    const w = EXPAND[raw] ? raw : raw.replace(/(?<=...)(?:nya|ny)$/, '');
    const exp = EXPAND[w];
    if (!exp) continue;
    for (const tok of exp.split(/\s+/)) {
      if (!tok || seen.has(tok)) continue;
      seen.add(tok);
      extras.push(tok);
      if (extras.length >= 3) break;
    }
    if (extras.length >= 3) break;
  }
  return extras.length ? `${query} ${extras.join(' ')}` : query;
}

const EXCAVATOR = /^ZX/;
const EXCAVATOR_BESAR = /^ZX(?:200|138)/;
const PENGENDALI_MESIN = String.raw`\b(?:%|engine\s+(?:controller|control\s+(?:unit|module)))\b`;
const pengendaliMesin = (lain: string): RegExp => new RegExp(PENGENDALI_MESIN.replace('%', lain), 'gi');
const LOADER_ZW = /^ZW/;
const LOADER_KCM = /^KCM/;
const NAMA_MANUAL: ReadonlyArray<[pola: RegExp, nama: string, unit: RegExp]> = [
  [/\b(?:motor\s+gas|(?:throttle|governor|accelerator|engine\s+(?:speed\s+)?control)\s+(?:motor|actuator))\b/gi, 'EC motor', EXCAVATOR_BESAR],
  [/\b(?:(?:throttle|accelerator|engine\s+speed)\s+(?:dial|potentiometer)|potensio(?:meter)?\s+gas)\b/gi, 'engine control dial', EXCAVATOR],
  [pengendaliMesin('ECU|ECM'), 'ECF', EXCAVATOR_BESAR],
  [pengendaliMesin('ECU|ECF'), 'ECM', LOADER_ZW],
  [pengendaliMesin('ECF|ECM'), 'ECU', /^ZX(?:48|65)/],
  [/\b(?:safety|hydraulic)\s+lock\s+lever\b/gi, 'pilot shut-off lever', EXCAVATOR],
  [/\b(?:carrier|top)\s+roller/gi, 'upper roller', EXCAVATOR],
  [/\b(?:track|bottom)\s+roller/gi, 'lower roller', EXCAVATOR],
  [/\b(?:track|chain)\s+(?:tensioner|tension\s+cylinder)\b/gi, 'track adjuster', EXCAVATOR],
  [/\b(?:slew(?:ing)?\s+(?:ring|bearing)|(?:turntable|swing\s+circle)(?:\s+bearing)?)\b/gi, 'swing bearing', EXCAVATOR],
  [/\b(?:rotary|swivel)\s+(?:joint|manifold)\b/gi, 'center joint', EXCAVATOR],
  [/\bslew(?:ing)?\s+(?=motor|device|gear)/gi, 'swing ', EXCAVATOR],
  [/\b(?:ignition|starter|starting)\s+(?:switch|key)\b/gi, 'key switch', /^Z/],
  [/\b(?:ignition|key)\s+switch\b/gi, 'starter switch', LOADER_KCM],
  [/\b(?:starting|cranking)\s+motor\b/gi, 'starter motor', /./],
  [/\b(?:after\s?cooler|charge\s+air\s+cooler)\b/gi, 'intercooler', /^Z/],
  [/\bwater\s+pump\b/gi, 'coolant pump', /^ZX48U/],
  [/\bmain\s+pump\b/gi, 'hydraulic pump', LOADER_KCM],
  [/\bsteering\s+(?:control\s+)?unit\b/gi, 'orbitrol', LOADER_KCM],
  [/\bsteering\s+(?:control\s+)?unit\b/gi, 'steering valve', LOADER_ZW],
  [/\bboom\b(?!\s+kick)/gi, 'lift arm', LOADER_ZW],
  [/\blift(?:ing)?\s+(?:arm\b(?:\s+(?=cylinder))?|(?=cylinder))/gi, 'boom ', LOADER_KCM],
];

export const namaManual = (teks: string, model: string): string =>
  NAMA_MANUAL.reduce((t, [pola, nama, unit]) => unit.test(model) ? t.replace(pola, nama) : t, teks).replace(/ {2,}/g, ' ').trim();

export function manualTerms(q: string): string {
  return /\bmain\s+pump\b/i.test(q) && /\b(?:weight|berat|removal|installation|install|disassembl\w*|assembl\w*|lifting)\b/i.test(q)
    ? q.replace(/\bmain\s+pump\b/gi, 'pump device')
    : q;
}

export function manualTestPoints(text: string): string[] {
  const names: Record<string, string> = { pompa: 'pump', sekring: 'fuse', sekering: 'fuse', konektor: 'connector' };
  const points = [...text.toLowerCase().matchAll(/\b(pompa|pump|pin|port|terminal|sekring|sekering|fuse|connector|konektor)\s+(?:(?:no\.?|nomor|number)\s*)?#?([a-z]\d{0,2}|\d{1,3})\b(?![.,]\d|\s*(?:mm|cm|mpa|kpa|bar|volts?|v|amps?|liters?|kg)\b)/g)];
  return [...new Set(points.map(([, name, id]) => `${names[name] ?? name} ${id}`))];
}
