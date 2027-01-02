const names: Record<string, string> = {
  'spool pembebas rem parkir swing': 'swing parking brake release spool',
  'katup mekanis': 'mechanical valve', 'katup solenoid': 'solenoid valve', 'katup relief': 'relief valve',
  'kebocoran internal': 'internal leakage', 'kebocoran eksternal': 'external leakage',
  'pompa hidrolik': 'hydraulic pump', 'pompa bahan bakar': 'fuel pump', 'pompa oli': 'oil pump',
  'pompa injeksi': 'injection pump', 'pompa air': 'water pump', 'pompa kemudi': 'steering pump',
  'katup utama': 'main valve', 'katup buang': 'exhaust valve', 'katup masuk': 'intake valve', 'katup kemudi': 'steering valve',
  'katup regeneratif': 'regenerative valve', 'katup regenerasi': 'regenerative valve',
  'katup pengurang tekanan': 'pressure reducing valve', 'katup reduksi': 'reducing valve',
  'roda gigi reduksi': 'reduction gear', 'roda gigi swing': 'swing gear', 'rem parkir': 'parking brake',
  'sirkuit hidrolik': 'hydraulic circuit', 'sirkuit utama': 'main circuit', 'sirkuit pilot': 'pilot circuit',
  'sistem pilot': 'pilot system', 'sistem hidrolik': 'hydraulic system', 'selang hidrolik': 'hydraulic hose',
  'motor ayun': 'swing motor', 'motor swing': 'swing motor', 'roda gila': 'flywheel',
  'bantalan ayun': 'swing bearing', 'bantalan swing': 'swing bearing',
  'rem parkir swing': 'swing parking brake', 'rem parkir ayun': 'swing parking brake',
  'katup pelepas tekanan': 'pressure relief valve',
  'katup kontrol utama': 'main control valve', 'katup kontrol': 'control valve',
  'katup satu arah': 'check valve', 'pompa utama': 'main pump', 'pompa pilot': 'pilot pump',
  'tekanan pilot utama': 'primary pilot pressure', 'tekanan pilot': 'pilot pressure',
  'tekanan relief': 'relief pressure', 'tekanan balik': 'back pressure',
  'silinder boom': 'boom cylinder', 'silinder arm': 'arm cylinder', 'silinder bucket': 'bucket cylinder',
  'motor travel': 'travel motor', 'poros engkol': 'crankshaft', 'poros bubungan': 'camshaft',
  'bantalan utama': 'main bearing', 'batang piston': 'piston rod', 'roda ayun': 'swing component',
  'celah katup': 'valve clearance', 'celah klep': 'valve clearance', 'tekanan kompresi': 'compression pressure',
  'torsi pengencangan': 'tightening torque', 'momen pengencangan': 'tightening torque', 'waktu siklus': 'cycle time',
  'putaran mesin': 'engine speed', 'putaran engine': 'engine speed', 'kecepatan engine': 'engine speed',
  'saringan udara': 'air cleaner', 'sistem bahan bakar': 'fuel system',
};
const PARAMETERS: Record<string, string> = {
  tekanan: 'pressure', suhu: 'temperature', temperatur: 'temperature', level: 'level', ketinggian: 'level', viskositas: 'viscosity', kekentalan: 'viscosity',
  aliran: 'flow', kebocoran: 'leakage', kapasitas: 'capacity', filter: 'filter', saringan: 'filter', tangki: 'tank',
};
const FLUIDS: Record<string, string> = {
  'oli hidrolik': 'hydraulic oil', 'oli mesin': 'engine oil', 'oli engine': 'engine oil', 'oli transmisi': 'transmission oil', oli: 'oil', 'bahan bakar': 'fuel',
};
const FOLLOWED_BY = 'di|pada|dari|ke|yang|saat|sebelum|sesudah|setelah|dan|atau|untuk|tidak|belum|sudah|normal|rendah|tinggi|turun|naik|hilang|kurang|terlalu|sampai|dengan|harus|akan|bisa|dalam|masih|sesuai|antara|lalu|jika|kalau|bila|minimum|maksimum|tersumbat|kotor|bocor|ini|itu|tetap';
const FLUID_END = `(?=\\s*(?:$|[.,;:()|/&*\`]|(?:${FOLLOWED_BY})\\b))`;
const fluidParameters = new RegExp(`\\b(${Object.keys(PARAMETERS).join('|')}) (${Object.keys(FLUIDS).join('|')})\\b${FLUID_END}`, 'gi');
const HEADINGS: [RegExp, string][] = [
  [/^persiapan(?: awal)?$/i, 'Preparation'],
  [/^persiapan (?:dan|&) keselamatan$/i, 'Preparation & Safety'],
  [/^(?:kemungkinan )?penyebab(?: kerusakan| gangguan)?$/i, 'Possible Causes'],
  [/^(?:langkah|prosedur|cara) (?:pemeriksaan|pengecekan|cek)$/i, 'Inspection Procedure'],
  [/^(?:langkah|prosedur|cara) (?:pengukuran|mengukur)$/i, 'Measurement Procedure'],
  [/^(?:langkah|prosedur|cara) (?:penyetelan|menyetel)$/i, 'Adjustment Procedure'],
  [/^(?:langkah|prosedur|cara) (?:pelepasan|melepas)$/i, 'Removal Procedure'],
  [/^(?:langkah|prosedur|cara) (?:pemasangan|memasang)$/i, 'Installation Procedure'],
  [/^(?:langkah|prosedur|cara) (?:pembongkaran|membongkar)$/i, 'Disassembly Procedure'],
  [/^(?:langkah|prosedur|cara) (?:perakitan|merakit)$/i, 'Assembly Procedure'],
  [/^kalau semua (?:langkah|cek|pemeriksaan) normal$/i, 'If All Checks Are Normal'],
];
const OPTION_TERMS: Record<string, string> = { opsi: 'option', dari: 'from', saja: 'only', dan: 'and', atau: 'or', tanpa: 'without', dengan: 'with' };
const OPTION_WORDS = new RegExp(`\\b(?:${Object.keys(OPTION_TERMS).join('|')})\\b`, 'gi');
const heads: Record<string, string> = { 'pompa': 'pump', 'katup': 'valve', 'roda gigi': 'gear' };
const QUALIFIER = 'pe(?:ng|m|ny)\\w+|pelepas\\w*|pelimpah\\w*|penahan\\w*|penutup\\w*|buang|masuk|hisap|isap|bolak|rilis|reduksi|proporsional|kompensator|hidrolik|elektromagnetik|injeksi|transmisi|transfer|kemudi|air(?:nya)?|solar(?:nya)?|tangan|matahari|planet|cacing|miring|lurus';
const PUMPING = 'grease|gemuk|tuas|handle|pedal|priming|berulang|beberapa|terus|sampai|hingga|\\d+\\s*(?:x|kali)';
const phrases = new RegExp(`\\b(?:${Object.keys(names).sort((a, b) => b.length - a.length).join('|')})\\b`, 'gi');
const bareHeads = new RegExp(`(?<!\\b(?:jangan|sambil|tolong|silakan|coba)\\s+)\\b(?:${Object.keys(heads).join('|')})\\b(?!\\s+(?:${QUALIFIER}|${PUMPING})\\b)`, 'gi');
const sameCase = (from: string, to: string): string =>
  /^\p{Lu}\S*(?: \p{Lu}\S*)+$/u.test(from) ? to.replace(/\b[a-z]/g, c => c.toUpperCase())
    : /^\p{Lu}/u.test(from) ? to[0].toUpperCase() + to.slice(1) : to;
const english = new Set([...Object.values(names), ...Object.values(heads)]);
const protectedText = /(`[^`]*`|\[[^\]]*\]\([^)]*\)|https?:\/\/\S+|\([^)]*(?:manual|section|operational principle|catalog)[^)]*\))/gi;
const headingTerms = (line: string): string => line.replace(/^(\s*#{1,6}\s+)(.+?)\s*$/, (whole, mark: string, title: string) => {
  const found = HEADINGS.find(([pattern]) => pattern.test(title.replace(/[*_:]/g, '').trim()));
  if (found) return mark + found[1];
  return /^[*_]*opsi\b/i.test(title) ? mark + title.replace(OPTION_WORDS, word => sameCase(word, OPTION_TERMS[word.toLowerCase()])) : whole;
});
export function technicalTerms(line: string): string {
  line = headingTerms(line);
  return line.split(protectedText).map((s, i) => i % 2 ? s : s
    .replace(/\b(?:roda ayun|bantalan ayun|motor ayun)\s*\([*_]*(swing (?:bearing|gear|motor|device|reduction gear|pinion))[*_]*\)/gi, sameCase)
    .replace(/\bbeban kejut puntir\s*\([*_]*(torsional shock load)[*_]*\)/gi, sameCase)
    .replace(/\bgaris pantai\s*\([*_]*(beach marks?)[*_]*\)/gi, sameCase)
    .replace(/\blapisan lumpur\s*\([*_]*(sludge)[*_]*\)/gi, sameCase)
    .replace(fluidParameters, (term, parameter: string, fluid: string) => sameCase(term, `${FLUIDS[fluid.toLowerCase()]} ${PARAMETERS[parameter.toLowerCase()]}`))
    .replace(phrases, term => sameCase(term, names[term.toLowerCase()]))
    .replace(bareHeads, term => sameCase(term, heads[term.toLowerCase()]))
    .replace(/\b([a-z]+(?: [a-z]+){0,3})\s*\([*_]*\1[*_]*\)/gi, (pair, name: string) => english.has(name.toLowerCase()) ? name : pair)
  ).join('');
}
