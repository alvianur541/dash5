import { Message } from './types';
import { callProxy, getText, INTENT_MODEL } from './vertex';
import { stage } from './telemetry';
import { extractCatalogCode, manualTerms, manualTestPoints, stripModelFromQuery, translateWorkshopQuery, type ManualAssembly } from './rag/terms';
import { weightComponent } from './rag/manual';

interface IntentAnalysis {
  shouldSearch: boolean;
  searchType: 'technical' | 'parts' | 'general' | 'company' | 'off_topic';
  optimizedQuery: string;
}

function cleanOptimizedQuery(query: string): string {
  if (!query.trim()) return query;

  const SYNONYMS: Record<string, string> = {
    mass: 'weight', berat: 'weight',
    spec: 'specification', specs: 'specification',
    assy: 'assembly', asm: 'assembly',
    press: 'pressure', tekanan: 'pressure',
    vol: 'volume', cap: 'capacity', kapasitas: 'capacity',
  };
  const STOPWORDS = new Set(['the', 'and', 'for', 'of', 'in', 'on', 'at', 'with',
    'information', 'data', 'detail', 'value']);

  const words = query.trim().split(/\s+/);
  const seen = new Set<string>();
  const clean: string[] = [];

  for (const word of words) {
    const lower = word.toLowerCase();
    const canonical = SYNONYMS[lower] ?? lower;
    if ((lower.length < 2 && !/^[0-9ab]$/i.test(word)) || seen.has(canonical) || STOPWORDS.has(lower)) continue;
    seen.add(canonical);
    clean.push(word);
    if (clean.length >= 10) break;
  }

  const joined = clean.join(' ');
  if (/^(?:general|unit|machine|overall|basic)\s+specifications?$/i.test(joined)) {
    return 'machine specifications operating weight dimensions engine power';
  }
  return joined;
}

const GENERAL_SPEC_RE = /^(?:(?:tolong|coba|cek|info|minta|please|can\s+you|could\s+you|let\s+me\s+know|give\s+me|tell\s+me|show\s+me|what\s+(?:is|are))\s+)*(?:the\s+)?(?:(?:general|basic|overall|unit|machine)\s+specifications?|(?:spek|spec|spesifikasi|specifications?)(?:\s+(?:umum|general|lengkap|dasar|unit|alat|mesin))?)(?:\s+(?:of|for|dari|untuk))?(?:\s+(?:unit|excavator|wheel\s+loader|alat|mesin|zx[\w-]+|zw[\w-]+|kcm\s*[\w-]+))*[?!.]*$/i;
const FAST_DISQUALIFY_RE = /\b(?:bandingkan|compare|vs|beda|perbedaan|cara|how|kenapa|knp|why|bagaimana|gimana|gmna|gmn|jika|kalau|kalo|klo|saat|ketika|kondisi|muncul|setelah|sesudah|sebelum|dan|serta|sama|sekalian|atau|or|bukan|tapi|tetapi|namun|karena)\b/i;
const FAST_SPEC_ATTR_RE = /\b(?:berat\w*|weight|bobot|kapasitas|capacity|torsi|torque|tekanan|pressure|clearance|celah|diameter|dimensi|dimensions?|ukuran|panjang|length|lebar|width|tinggi|height|tebal|thickness|bore|stroke|displacement|ampere|amper|voltage|tegangan|resistance|resistansi|hambatan|tahanan|cycle\s*time|waktu\s+siklus|track\s+sag|working\s+ranges?|jangkauan|konsumsi\s+(?:solar|bbm|bahan\s+bakar)|fuel\s+consumption)\b/i;

const FAST_MEASURED_VALUE_RE = /\d+[.,]\d+|\b\d+\s*(?:mpa|kpa|bar|psi|kgf|volt|v|ohm|Ω|rpm|°c|amp|a)\b/i;
const FAST_BERAPA_TYPO_RE = /\b(?:brpa|berpa|brapa|brp|berapakah)\b/gi;

export function fastTechnicalQuery(raw: string): string | null {
  const cleaned = raw.trim();
  if (!cleaned || cleaned.length > 110 || cleaned.includes('\n') || manualTestPoints(cleaned).length) return null;
  if (GENERAL_SPEC_RE.test(cleaned)) return 'machine specifications operating weight dimensions engine power';
  if (FAST_MEASURED_VALUE_RE.test(stripModelFromQuery(cleaned))) return null;
  const stripped = stripModelFromQuery(cleaned).replace(FAST_BERAPA_TYPO_RE, ' ').replace(/\s+/g, ' ').trim();
  const words = stripped.split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.length > 9 || FAST_DISQUALIFY_RE.test(stripped)) return null;
  if (!FAST_SPEC_ATTR_RE.test(stripped)) return null;
  const wComp = weightComponent(manualTerms(stripped.replace(/\bpompa\s+utama\b/gi, 'main pump')));
  if (wComp && /\b(?:berat\w*|weight|bobot)\b/i.test(stripped) && !/\b(?:operating|operasi|kerja|unit|total)\b/i.test(stripped)) {
    return manualTerms(`${wComp} weight`);
  }
  if (/^(?:(?:berapa|brp|standar\w*|cek|nilai)\s+)*(?:track\s+sag|setelan\s+track\s+sag|standar\s+track\s+sag)[?!.]*$/i.test(stripped)) {
    return 'track sag adjustment specification';
  }
  if (/^(?:(?:berapa|brp|standar\w*|cek|nilai)\s+)*(?:cycle\s*time|waktu\s+siklus)(?:\s+(?:standar\w*|cylinder|silinder|boom|arm|bucket|swing|travel))?[?!.]*$/i.test(stripped)) {
    return 'cycle time operational performance standard';
  }
  if (/^(?:(?:berapa|brp|cek|info)\s+)*(?:konsumsi\s+(?:solar|bbm|bahan\s+bakar)|fuel\s+consumption)[?!.]*$/i.test(stripped)) {
    return 'fuel consumption liter per hour';
  }
  const { query, allKnown } = translateWorkshopQuery(stripped);
  if (!allKnown) return null;
  const toks = query.split(/\s+/).filter(Boolean);
  if (toks.length < 2 || toks.length > 8) return null;
  return cleanOptimizedQuery(manualTerms(query));
}

export function fastPartsQuery(raw: string): string | null {
  const cleaned = raw.trim();
  if (!cleaned || cleaned.length > 100 || cleaned.includes('\n')) return null;
  if (/\b(?:bandingkan|compare|vs|atau|kecuali|bukan|tapi|namun|karena|kalau|kalo|jika)\b/i.test(cleaned)) return null;
  const { query, allKnown } = translateWorkshopQuery(cleaned);
  if (!allKnown) return null;
  const toks = query.split(/\s+/).filter(Boolean);
  if (toks.length < 3 || toks.length > 8) return null;
  return cleanOptimizedQuery(query);
}

const INTENT_SYS_PROMPT = `You are the query classifier for Hitachi/KCM service documentation. Read the technician's latest request (including Indonesian typos/slang) and return ONLY one line of JSON: {"shouldSearch":<bool>,"searchType":"technical"|"parts"|"general"|"company"|"off_topic","optimizedQuery":"<2-10 words>"}.

searchType:
- technical: diagnosis, fault, operation, repair/overhaul steps, weight/dimensions, torque, pressure, clearance, wiring, fluids/grades (solar/Dexlite/B50), electrical concepts, spec calculations. Failure after service/at stated hours = technical.
- parts: literal PN, price/promo, compatibility, catalog, overhaul/reseal parts list, or scheduled service parts ("<N> hour service maintenance parts"). Separate parts lists from install steps. A price list for one item means prices of that item across variants. Keep the exact noun: travel motor ≠ travel device, bucket ≠ bucket parts. Only request internals or kits if named.
- company: facts about Hexindo Adiperkasa (branches, addresses, contacts, opening hours, services, programs), Hitachi Construction Machinery company/products/news, LANDCROS, ConSite, Global e-Service, KCM/Kawasaki brand → shouldSearch=false, optimizedQuery = short web query (e.g. "Hexindo Adiperkasa cabang Sampit alamat").
- general: greetings, assistant/user/time questions, translation/language switch. off_topic: unrelated topics, rumors, stock price, politics. general/off_topic → shouldSearch=false, optimizedQuery="".

optimizedQuery (English manual terms, no model name): host assembly + component + attribute/action/symptom. Keep literal PN/codes, named doc, pump/port/pin number, side, mode, trigger. Never drop measurement attributes (berat→weight, diameter, panjang→length, tekanan→pressure, torsi→torque, clearance, kapasitas→capacity). Weight/dimension/clearance = technical.
Short answers to AI's last question ("iya di gigi 2", "yang kiri") must restate component + symptom + new detail. Use prior turns only for references/accepted offer/short follow-up; topic change follows new request.
Symptoms → manual wording: ngedrop/anjlok→"speed drops"/"stalls", mati→"stops", lemah/ngempos→"weak", lambat→"slow", tersendat/mbrebet→"hesitation"/"hunting", berisik→"abnormal noise", warning/buzzer→"warning indicator lights buzzer". Keep triggering operation.
Examples: "berat main pump"→"pump device weight"; "diameter pin bucket"→"bucket pin diameter"; "make up valve di swing"→"swing make-up valve"; "spesifikasi umum"/"general specification"→"machine specifications operating weight dimensions engine power"; "handle travel mesin ngedrop"→"engine speed drops when traveling"; "harga seal kit swing"→parts,"swing motor seal kit price"; "parts 1000 jam"→parts,"1000 hour service maintenance parts".`;

export async function analyzeIntent(
  userInput: string,
  history: Message[],
): Promise<IntentAnalysis> {
  const ctx = history.slice(-6)
    .filter(m => m.content?.trim())
    .map(m => `${m.role === 'user' ? 'User' : 'AI'}: ${ctxSnippet(m)}`)
    .join('\n');

  const prompt = `${ctx ? `Context (AI turns are conversation only, not evidence):\n${ctx}\n\n` : ''}Query: "${userInput}"`;

  try {
    const res = await stage('intent', () => callProxy({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      systemInstruction: { parts: [{ text: INTENT_SYS_PROMPT }] },
      generationConfig: { maxOutputTokens: 160, temperature: 0, responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: 'minimal' } },
    }, false, INTENT_MODEL));
    const raw = getText(res.candidates?.[0]?.content?.parts ?? []).trim();
    const jsonStart = raw.indexOf('{');
    const jsonEnd   = raw.lastIndexOf('}');
    const jsonStr   = jsonStart !== -1 && jsonEnd > jsonStart ? raw.slice(jsonStart, jsonEnd + 1) : '';
    if (!jsonStr) throw new Error('No JSON in INTENT_MODEL output');
    const parsed = JSON.parse(jsonStr) as IntentAnalysis;
    const validTypes = ['technical', 'parts', 'general', 'company', 'off_topic'] as const;
    const searchType = validTypes.includes(parsed.searchType) ? parsed.searchType : 'technical';
    const rawQuery = parsed.optimizedQuery?.trim() || userInput;
    return {
      shouldSearch: searchType === 'technical' || searchType === 'parts',
      searchType,
      optimizedQuery: cleanOptimizedQuery(rawQuery),
    };
  } catch (err) {
    console.warn('[analyzeIntent] failed, fallback to raw input:', (err as Error)?.message);
    return { shouldSearch: true, searchType: 'technical', optimizedQuery: userInput };
  }
}

const FIGURE_PURPOSES = ['letak', 'cara_kerja', 'wiring', 'konektor', 'bongkar', 'rakit', 'lepas_pasang', 'urai', 'tes',
  'troubleshooting', 'foto_unit', 'spesifikasi', 'perawatan', 'pengoperasian', 'umum'] as const;
export type FigurePurpose = typeof FIGURE_PURPOSES[number];

export interface FigureIntent {
  show: 'explicit' | 'helpful' | 'none';
  purpose: FigurePurpose;
  component: string;
  assembly?: ManualAssembly;
  source?: string;
  matchHeading?: boolean;
  points?: string[];
  detail?: RegExp;
  system: 'hidrolik' | 'listrik' | '';
  partNumbers: string[];
  optional: boolean;
  fullSheet: boolean;
}

const FIGURE_INTENT_PROMPT = `Decide if a heavy-equipment chat message needs an OFFICIAL MANUAL FIGURE, and which one. Ignore Indonesian chat typos (gmbr/gbr/gambat=gambar, kirimkn=kirim, dmn=dimana, ynit=unit). Resolve short follow-ups ("gambarnya kirim", "mana gambarnya", "cek lagi") from context.
Blank screen symptom ("monitor on tidak ada gambarnya") = troubleshooting (helpful), NOT explicit unless asking for a diagram.

show:
- "explicit": asks to SEE figure/foto/skema/diagram/wiring/pinout/inner parts/exploded view, or physical location (letak/posisi/dimana).
- "helpful": component operation, teardown/assembly/adjustment/measurement procedure, wiring/pin check, component/system symptom, or bolt tightening torque/order (purpose spesifikasi).
- "none": price/promo, PN list only, single value (berat/kapasitas/tekanan standar), service-interval parts, greetings, off-topic.

purpose: letak | cara_kerja (operation/cross-section/oil flow) | wiring (circuit/path) | konektor (pin/housing) | bongkar | rakit | lepas_pasang | urai (exploded/inner parts) | tes (measurement/adjustment) | troubleshooting | foto_unit (whole-machine/brand photos) | spesifikasi (dimensions/working range/spec/bolt torque) | perawatan | pengoperasian | umum.

component: Hitachi manual English name (1-4 words, no model names, never include "inner parts/cross section/diagram/layout/function").
Map: pompa utama→main pump, motor swing→swing motor, EC motor/motor gas→stepping motor, lampu kerja→work light, aki→battery, kunci kontak→key switch, N sensor→engine speed sensor.
Engine valve train: seat/dudukan klep→valve seat insert; tinggi/kedalaman klep→valve depression; lebar kontak→valve contact width; skir klep→valve seat insert (tes). Never bare "valve" for engine.
Keep distinguishing assembly ("make up valve di swing"→"swing make-up valve"). Path "dari X ke Y"→"X + Y". Empty "" only for whole-machine photos or full spec/circuit sheets.
Specific symptoms never bare "engine"/"smoke": asap putih→white exhaust smoke; asap hitam→dark exhaust smoke; setel klep→valve clearance (tes).
Machine performance standards (cycle time, drift, travel/swing speed, track deviation) → helpful/tes with that item ("cycle time standar"→helpful/tes/hydraulic cylinder cycle time). Never helpful/spesifikasi with empty component.
Cylinder brand ID→foto_unit + "HENGLI + KYB". S/N changeover table→spesifikasi + "serial number break".
system: "hidrolik" | "listrik" | "". partNumbers: literal PNs/HPB codes in message only, else []. optional: true only if attachment/breaker/optional mentioned.
fullSheet: true ONLY when asking for complete diagram sheet ("diagram hidrolik lengkap", "full circuit", "lembar penuh", named harness sheet like "overload alarm harness 2" or option "air conditioner"); else false.

Examples: "gambat inner parts arm regenerative & fungsinya"→explicit/cara_kerja/arm regenerative valve; "torsi baut cylinder head"→helpful/spesifikasi/cylinder head bolt; "jalur EC motor ke ECU"→explicit/wiring/stepping motor + ECF; "foto unitny"→explicit/foto_unit/""; "harga seal kit swing"→none/umum/"".
Output ONE JSON line with exact keys: show, purpose, component, system, partNumbers, optional, fullSheet.`;

export async function analyzeFigureIntent(userInput: string, history: Message[]): Promise<FigureIntent | null> {
  const ctx = history.slice(-4).filter(m => m.content?.trim())
    .map(m => `${m.role === 'user' ? 'Technician' : 'AI'}: ${m.content.trim().slice(0, m.role === 'user' ? 200 : 300)}`).join('\n');
  try {
    const res = await stage('figure_intent', () => callProxy({
      contents: [{ role: 'user', parts: [{ text: `${ctx ? `Conversation so far:\n${ctx}\n\n` : ''}Technician message: "${userInput}"` }] }],
      systemInstruction: { parts: [{ text: FIGURE_INTENT_PROMPT }] },
      generationConfig: { maxOutputTokens: 160, temperature: 0, responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: 'minimal' } },
    }, false, INTENT_MODEL));
    const raw = getText(res.candidates?.[0]?.content?.parts ?? []);
    const json = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1);
    if (!json) return null;
    const p = JSON.parse(json) as Partial<FigureIntent>;
    const turns = userInput.toUpperCase().split('\nLANJUTAN TEKNISI: ');
    const codes = (s: string) => (s.match(/[A-Z0-9]+(?:-[A-Z0-9]+)*/g) ?? [])
      .map(t => extractCatalogCode(t)).filter((t): t is string => !!t).map(t => t.replace(/-/g, ''));
    const latest = codes(turns.at(-1) ?? '');
    const allowed = new Set(latest.length ? latest : codes(userInput.toUpperCase()));
    const claimed = Array.isArray(p.partNumbers) ? p.partNumbers.map(x => String(x).replace(/[^0-9A-Za-z]/g, '').toUpperCase()) : [];
    const explicitParts = /\b(?:part\s*(?:number|no)|pn|p\/n|gambar\s+part)\b/i.test(turns.at(-1) ?? '');
    const partNumbers = [...new Set([...(explicitParts ? latest : []), ...claimed.filter(n => allowed.has(n))])].slice(0, 4);
    return {
      show: p.show === 'explicit' || p.show === 'helpful' ? p.show : 'none',
      purpose: FIGURE_PURPOSES.includes(p.purpose as FigurePurpose) ? p.purpose as FigurePurpose : 'umum',
      component: String(p.component ?? '').replace(/\b(?:zx|zw)\d+\S*/gi, '').trim().slice(0, 80),
      system: p.system === 'hidrolik' || p.system === 'listrik' ? p.system : '',
      partNumbers,
      optional: p.optional === true,
      fullSheet: p.fullSheet === true,
    };
  } catch (err) {
    console.warn('[figure-intent] gagal: %s', (err as Error)?.message);
    return null;
  }
}

function ctxSnippet(m: Message): string {
  const c = m.content.trim();
  if (m.role === 'user' || c.length <= 420) return c.slice(0, 420);
  return `${c.slice(0, 200)} … ${c.slice(-220)}`;
}

const AFFIRM_RE = /^(?:(?:ya|iya|oke?|okay|okey|sip|siap|boleh|mau|yoi|yup|yes|yep|lanjut|lanjutkan|sekalian|tampilkan|coba|silakan|silahkan|gas|yuk|ayo|tolong|please|sure|dong|deh|aja|saja)[\s.!,]*){1,4}$/i;
const OFFER_VERB = '(?:tampilkan|tampilin|cek(?:kan)?|carikan|cari|lihat|tarik|siapkan|bantu|jelaskan|lanjut(?:kan)?|kasih|beri(?:kan)?|tunjukkan|bahas|ambil|kita\\s+cek|kita\\s+lihat)';
const OFFER_PREFIX_RE = new RegExp(`\\b(?:mau|perlu|ingin|butuh|apakah)\\s+(?:saya|aku|kita|kami)?\\s*(?:sekalian|juga)?\\s*${OFFER_VERB}?\\s*(?:sekalian|juga)?`, 'gi');
const OFFER_LEAD_RE = new RegExp(`^\\s*${OFFER_VERB}\\s+`, 'i');

export function extractLastOffer(history: Message[]): string | null {
  const last = [...history].reverse().find(m => m.role === 'assistant' && m.content?.trim());
  if (!last) return null;
  const tail = last.content.trim().split('\n').map(l => l.trim()).filter(Boolean).slice(-3).join(' ');
  const m = tail.match(/([^.!?]*\?)\s*$/);
  if (!m) return null;
  let q = m[1].trim()
    .replace(/\?$/, '')
    .replace(OFFER_PREFIX_RE, ' ')
    .replace(OFFER_LEAD_RE, ' ')
    .replace(/[-‐]?\bnya\b/gi, '')
    .replace(/\b(?:sekalian|juga|dong|ya|deh|saja|aja|kalau|kalo|perlu)\b/gi, ' ')
    .replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g, '')
    .replace(/\s+/g, ' ').trim();
  if (q.split(/\s+/).length < 2) return null;
  if (/\satau\s/i.test(q)) q = q.split(/\s+atau\s+/i).join(' dan ');
  return q;
}

export function resolveAffirmative(trimmed: string, history: Message[]): string | null {
  if (!AFFIRM_RE.test(trimmed)) return null;
  return extractLastOffer(history);
}

const MULTI_CONNECTOR_RE =
  /\b(?:dan|dn|and|plus|sambil|bersamaan|juga|sekaligus|sekalian|lalu|kemudian|serta|beserta|trus|terus)\b|[+&]|(?<!\b(?:yang|yg)\s+)\b(?:sama|ama|sm)\b(?!\s+(?:dengan|dgn|persis|kaya|kyk|seperti))/i;
const MULTI_TECH_RE = /\b(?:berat|weight|diameter|panjang|length|lebar|width|tinggi|height|tebal|thickness|ukuran|size|tekanan|pressure|torque|torsi|clearance|displacement|capacity|kapasitas|rpm|spec|stroke|bore|pn|part\s*number|partnumber|harga|price|promo|motor|pump|valve|cylinder|silinder|filter|seal|gasket|bearing|rotor|stator|pin|bushing|shaft|swing|boom|arm|bucket|blade|track|engine|mesin|hydraulic|hidrolik|sensor|relay|solenoid|controller|alternator|starter|nozzle|injector|turbo|radiator|coupling|reduction|gear)\w*/i;
const MULTI_ATTR_RE = /\b(?:berat|weight|diameter|panjang|length|lebar|width|tinggi|height|tebal|thickness|tekanan|pressure|torque|torsi|clearance|displacement|kapasitas|capacity|rpm|harga|price|part\s*number|partnumber|pn|spec|ukuran|size)\w*/gi;

const VISUAL_ONLY_CLAUSE_RE = /(?:,|&|\b(?:dan|and|sama|ama|sm|plus|sekalian|beserta)\b)\s*(?:coba\s+|tolong\s+|minta\s+|please\s+)?(?:kirim\w*|tampil\w*|lihat\w*|kasih|show|send)?\s*(?:(?:a|the|its)\s+)?\b(?:gambar\w*|g[bm]r|gbar|gmbr|foto\w*|ilustrasi\w*|pictures?|photos?|images?)\b/gi;
const PN_AND_PRICE_RE = /\b(?:(?:part\s*(?:number|no\.?)|partnumber|pn|p\/n)\s*(?:dan|dn|and|sama|ama|sm|plus|serta|beserta|&|\+)\s*(?:harga\w*|price\w*|promo)|(?:harga\w*|price\w*|promo)\s*(?:dan|dn|and|sama|ama|sm|plus|serta|beserta|&|\+)\s*(?:part\s*(?:number|no\.?)|partnumber|pn|p\/n))\b/gi;

const NEXT_STEP_RE = /(?:^|[\s,.;])(?:terus|trus|lalu|kemudian|jadi|then|selanjutnya|next)\s+(?:(?:harus|perlu|mesti)\s+)?(?:(?:cek|periksa|check)\s+)?(?:apa|mana|ngapain|gimana|gmna|bagaimana|what)(?:\s+(?:lagi|lg|ya|dong|selanjutnya|next|now|yang|yg|harus|perlu|mesti|di\s?(?:cek|periksa)))*\s*[?.!]*\s*$/i;

export function isMultiAspectQuery(q: string): boolean {
  if (NEXT_STEP_RE.test(q)) return false;
  const cleaned = q.replace(VISUAL_ONLY_CLAUSE_RE, ' ').replace(PN_AND_PRICE_RE, 'part number price').replace(/\s+/g, ' ').trim();
  if (!MULTI_CONNECTOR_RE.test(cleaned)) return false;
  if (!MULTI_TECH_RE.test(cleaned)) return false;
  const words = cleaned.split(/\s+/).filter(Boolean).length;
  const attrCount = (cleaned.match(MULTI_ATTR_RE) ?? []).length;
  return words >= 5 || attrCount >= 2;
}

const ASPECT_PARTS_RE = /\b(part\s*number|partnumber|part\s*no|pn|prices?|pricelist|hrg\w*|harga(?:nya|ny)?|promo|catalog|kit|reman)\b/i;
const ASPECT_SPEC_RE  = /\b(weight|berat|diameter|length|panjang|width|lebar|height|tinggi|thickness|tebal|pressure|tekanan|torque|torsi|clearance|displacement|capacity|kapasitas|rpm|stroke|bore|procedure|prosedur|removal|installation|disassembly|assembly|adjust\w*|interval|slow|leak|bocor|lambat|overheat|noise|vibrat\w*|not\s+working|troubleshoot\w*|symptom|spec\w*)\b/i;

type AspectKind = 'parts' | 'spec' | 'both';

export function classifyAspect(sub: string): AspectKind {
  const p = ASPECT_PARTS_RE.test(sub);
  const t = ASPECT_SPEC_RE.test(p ? sub.replace(/\bassembly\b(?!\s+(?:procedure|steps|instructions))/gi, '') : sub);
  if (p && !t) return 'parts';
  if (t && !p) return 'spec';
  return 'both';
}

const ATTR_EN: Record<string, string> = {
  berat: 'weight', weight: 'weight', diameter: 'diameter', panjang: 'length', length: 'length',
  lebar: 'width', width: 'width', tinggi: 'height', height: 'height', tebal: 'thickness', thickness: 'thickness',
  tekanan: 'pressure', pressure: 'pressure', torque: 'torque', torsi: 'torque', clearance: 'clearance',
  displacement: 'displacement', kapasitas: 'capacity', capacity: 'capacity', rpm: 'rpm', spec: 'specification',
  ukuran: 'size', size: 'size', harga: 'price', price: 'price', promo: 'promo price',
  pn: 'part number', partnumber: 'part number', 'part number': 'part number',
};

export function fallbackDecompose(query: string): string[] {
  const clauses = query.split(MULTI_CONNECTOR_RE).map(s => s.trim()).filter(Boolean);
  if (clauses.length > 1 && clauses.every(s => (s.match(MULTI_ATTR_RE) ?? []).length
    && /[a-z]{2}/i.test(s.replace(MULTI_ATTR_RE, '').replace(/\b(?:berapa|what|is|the|its|and|dan|sama|nya)\b/gi, '')))) {
    return clauses.slice(0, 4);
  }
  const attrs = [...new Set((query.match(MULTI_ATTR_RE) ?? []).map(a => {
    const k = a.toLowerCase().replace(/\s+/g, ' ').replace(/(nya|ny|s)$/, '');
    return ATTR_EN[k] ?? ATTR_EN[a.toLowerCase()] ?? k;
  }))];
  if (attrs.length < 2) return [];
  const subject = query
    .replace(MULTI_ATTR_RE, ' ')
    .replace(MULTI_CONNECTOR_RE, ' ')
    .replace(/\b(nya|itu|ini|berapa|apa|tolong|cari\w*|carikan|minta|mau|dong|sih|ya)\b/gi, ' ')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ').trim();
  if (!subject) return [];
  return attrs.slice(0, 4).map(a => `${subject} ${a}`);
}

const DECOMPOSE_SYS = `Split a heavy-equipment query into independent English sub-queries (ONE info-need each, no model names). Output ONLY a JSON array of strings (max 4).
Split across kinds even on the same component: PN/price · procedure (removal/installation/disassembly/adjustment) · numeric spec (weight/pressure/torque/capacity/clearance) · symptom · interval. Connectors: dan, sama, ama, sm, plus, trus, sekalian, beserta, serta, juga, "+".
Resolve references (itu/ini/nya/tadi) from context. Keep named doc, assembly, test point, and condition on each applicable sub-query. Price of X and Y → X price, Y price. Do not expand the named item into related parts.
Examples: "PN valve swing motor sama cara pasangnya"→["swing valve part number","swing device removal installation procedure"]; "berat swing motor dan PN rotor"→["swing motor weight","rotor part number"]; "harga filter oli sekalian interval gantinya"→["engine oil filter price","engine oil filter replacement interval"]; single need ("kenapa swing lambat")→["swing motor slow response"].`;

export async function decomposeAspects(query: string, history: Message[] = []): Promise<string[]> {
  const pair = /^(?:berapa\s+)?(?:berat|bobot|weight)\s+(?:of\s+)?([a-z][a-z -]{1,48}?)\s+(?:dan|dn|and|&|\+)\s+(?:berapa\s+)?(?:harga(?:nya|ny)?|price)[?.!\s]*$/i.exec(query);
  if (pair && !MULTI_CONNECTOR_RE.test(pair[1]) && !pair[1].match(MULTI_ATTR_RE)) return [pair[1] + ' weight', pair[1] + ' price'];
  const ctx = history.slice(-4)
    .filter(m => m.content?.trim())
    .map(m => `${m.role === 'user' ? 'User' : 'AI'}: ${m.content.slice(0, 300)}`)
    .join('\n');
  const userMsg = ctx ? `Conversation so far:\n${ctx}\n\nDecompose this latest query: "${query}"` : `Decompose: "${query}"`;
  let subs: string[] = [];
  try {
    const res = await stage('intent', () => callProxy({
      contents: [{ role: 'user', parts: [{ text: userMsg }] }],
      systemInstruction: { parts: [{ text: DECOMPOSE_SYS }] },
      generationConfig: { maxOutputTokens: 150, temperature: 0, responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: 'minimal' } },
    }, false, INTENT_MODEL));
    const raw = getText(res.candidates?.[0]?.content?.parts ?? []).trim();
    const start = raw.indexOf('['), end = raw.lastIndexOf(']');
    const arr = start >= 0 && end > start ? JSON.parse(raw.slice(start, end + 1)) : [];
    if (Array.isArray(arr)) {
      const seen = new Set<string>();
      for (const item of arr) {
        if (typeof item !== 'string') continue;
        const sub = item.trim().replace(/\s+/g, ' ');
        const key = sub.toLowerCase();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        subs.push(sub);
        if (subs.length === 4) break;
      }
    }
  } catch (err) {
    console.warn('[decomposeAspects] failed:', (err as Error)?.message);
  }
  if (subs.length < 2) {
    const fb = fallbackDecompose(query);
    if (fb.length >= 2) {
      console.info('[decomposeAspects] model → %d, fallback regex → %d: %s', subs.length, fb.length, fb.join(' | '));
      subs = fb;
    }
  }
  return subs;
}
