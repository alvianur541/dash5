import { Message } from './types';
import { callProxy, getText, INTENT_MODEL } from './vertex';
import { stage } from './telemetry';
import { extractCatalogCode, type ManualAssembly } from './rag/terms';

interface IntentAnalysis {
  shouldSearch: boolean;
  searchType: 'technical' | 'parts' | 'general' | 'off_topic';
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

export async function analyzeIntent(
  userInput: string,
  history: Message[],
): Promise<IntentAnalysis> {
  const ctx = history.slice(-6)
    .filter(m => m.content?.trim())
    .map(m => `${m.role === 'user' ? 'User' : 'AI'}: ${ctxSnippet(m)}`)
    .join('\n');

  const systemPrompt = `You are the query classifier for Hitachi/KCM service documentation. Read the technician's latest request, including Indonesian abbreviations. Return only JSON: {"shouldSearch":true,"searchType":"technical","optimizedQuery":"..."}.

Choose one searchType:
- technical: diagnosis, fault, operation, installation/overhaul procedure, component dimensions/weight, torque, pressure, wiring, fluids/grades, technical concepts or calculations. A failure after service or at a stated hour reading is still technical.
- parts: literal PN, price/promo, compatibility, catalog, overhaul/reseal parts list or scheduled service parts. For a service interval use "500 hour service maintenance parts" with the requested hours. Distinguish the list of parts from the steps to install them.
- general: greetings, assistant/app/user questions, current time, translation or language switch. off_topic: unrelated topics including corporate management, news and rumors. For both use shouldSearch=false and optimizedQuery=""; otherwise shouldSearch=true.

Write the search in English manual terms: host assembly + component + requested attribute/action/symptom. Keep literal PN/codes, named document, port/pump number, side, mode, stated unit, trigger and sequence when relevant. Never add a model name, unstated unit or unsupported component. Prefer 2–4 words for simple needs; keep enough words for complex conditions. Use prior turns only to resolve references, an accepted offer or a short follow-up. An acceptance searches for the offered item. If the topic changes, follow the new request.
Never drop the measurement attribute: berat→weight, diameter, panjang→length, tekanan→pressure, torsi→torque, clearance, kapasitas→capacity, displacement ("diameter pin" → "pin" is wrong). Weight/dimension/clearance of a component is technical, not parts.
A short reply that answers the AI's last question ("iya di gigi 2", "listrik dulu", "yang kiri") restates the whole topic: component + symptom + new detail.
Symptoms use the manual's wording: ngedrop/anjlok → "speed drops"/"stalls", mati sendiri → "stops", lemah → "weak", lambat → "slow", tersendat → "hesitation", berisik → "abnormal noise", warning/lampu/buzzer nyala → "warning indicator lights" + "buzzer". Keep the operation that triggers it (travel, swing, boom raise).
Fuels and grades (solar, Dexlite, B50), basic electrical concepts (ampere, CAN bus, relay) and calculations from unit specs (travel time from travel speed) are technical, never off_topic. Questions about the assistant, the user, the time or language are general, never off_topic.
Examples:
"berapa berat main pump" → "pump device weight"; "diameter pin bucket" → "bucket pin diameter"; "make up valve di swing" → "swing make-up valve"; "spesifikasi umum unit" / "general specification" → "machine specifications operating weight dimensions engine power".
"handle travel digerakkan mesin ngedrop" → "engine speed drops when traveling"; "tidak bisa maju maupun mundur" → "machine does not move forward or reverse".
"iya di gigi 2" after an intermittent HST warning above 13 km/h → "HST warning indicator buzzer 2nd speed above 13 km/h". "berapa standarnya" after checking reverse solenoid resistance → "reverse solenoid resistance standard".
"harga seal kit swing" → "swing motor seal kit price"; a literal PN stays verbatim. Do not pad short queries or drop qualifiers to meet a word count.
"warning transmisi & buzzer nyala sesekali" → "HST warning indicator buzzer lights intermittently"; "steering berat sebelah" → "steering heavy one side"; "parts yang diganti 1000 jam" → parts, "1000 hour service maintenance parts"; "solar Dexlite B50 itu apa" → technical, "biodiesel B50 fuel"; "kamu siapa" → general; "siapa presiden direktur Hexindo" → off_topic.
Output exactly one line of JSON with these three fields only: {"shouldSearch":<bool>,"searchType":"technical"|"parts"|"general"|"off_topic","optimizedQuery":"<2-10 words>"}`;

  const prompt = `${ctx ? `Conversation context (AI turns describe conversation only, never evidence for numbers, wiring or applicability):\n${ctx}\n\n` : ''}Technician query: "${userInput}"`;

  try {
    const res = await stage('intent', () => callProxy({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      systemInstruction: { parts: [{ text: systemPrompt }] },
      generationConfig: { maxOutputTokens: 200, temperature: 0, responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: 'minimal' } },
    }, false, INTENT_MODEL));
    const raw = getText(res.candidates?.[0]?.content?.parts ?? []).trim();
    const jsonStart = raw.indexOf('{');
    const jsonEnd   = raw.lastIndexOf('}');
    const jsonStr   = jsonStart !== -1 && jsonEnd > jsonStart ? raw.slice(jsonStart, jsonEnd + 1) : '';
    if (!jsonStr) throw new Error('No JSON in INTENT_MODEL output');
    const parsed = JSON.parse(jsonStr) as IntentAnalysis;
    const validTypes = ['technical', 'parts', 'general', 'off_topic'] as const;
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

export const FIGURE_PURPOSES = ['letak', 'cara_kerja', 'wiring', 'konektor', 'bongkar', 'rakit', 'lepas_pasang', 'urai', 'tes',
  'troubleshooting', 'foto_unit', 'spesifikasi', 'perawatan', 'pengoperasian', 'umum'] as const;
export type FigurePurpose = typeof FIGURE_PURPOSES[number];

export interface FigureIntent {
  show: 'explicit' | 'helpful' | 'none';
  purpose: FigurePurpose;
  component: string;
  assembly?: ManualAssembly;
  source?: string;
  matchHeading?: boolean;
  detail?: RegExp;
  system: 'hidrolik' | 'listrik' | '';
  partNumbers: string[];
  optional: boolean;
  fullSheet: boolean;
}

const FIGURE_INTENT_PROMPT = `You decide whether a heavy-equipment technician's chat message needs an OFFICIAL MANUAL FIGURE, and which one.
Messages are Indonesian chat full of typos/abbreviations: gmbr/gbr/gmbat/gambat/gmbarny = gambar, kirimkn/kitimkn/krm = kirim, sy = saya,
mksd/mksudny = maksud, sklian = sekalian, dmn/dmna = dimana, pngecekan = pengecekan, ynit = unit. Read the INTENT, not the spelling.
Short follow-ups ("gambarnya kirim", "mana gambarnya", "cek lagi", "maksudnya plate valve", "pinnya di kabelnya") refer to the component
and purpose of the conversation — resolve them from the context.
A blank screen ("monitor on cuma tidak ada gambarnya", "display has no picture") describes a symptom. A diagram can be helpful for troubleshooting the display. Classify as explicit only if the technician also asks to see a figure.

show:
- "explicit": the technician asks to SEE something — gambar/foto/skema/diagram/wiring/circuit/pinout/kirim gambar/tampilkan/ngga ad gmbrnya/give me the detail picture/show me the diagram,
  where a component is (letak/posisi/lokasi/dimana), inner parts/gambar urai.
- "helpful": not asked, but one official figure clearly helps: how a specific component works, a procedure on a specific component
  (bongkar/pasang/rakit/setel/ukur), a wiring/connector/pin check, a symptom tied to one component or system.
  Bolt tightening torque / tightening order (torsi baut, urutan pengencangan) is "helpful" with purpose "spesifikasi" — the manual
  figure shows the bolt numbering.
- "none": price/stock/promo, part-number list only, a single value (berat, kapasitas, tekanan standar), service-interval
  part lists, greetings, chat about the assistant, off-topic.

purpose (what the figure must show):
letak = physical location/layout | cara_kerja = how it works, cross-section, function, oil flow | wiring = electrical circuit / wire path
konektor = connector, pin, housing | bongkar = disassembly/overhaul | rakit = assembly / installing inner parts (pemasangan)
lepas_pasang = removal & installation of a whole unit | urai = exploded view, inner parts, part-number positions
tes = test/measurement/adjustment procedure | troubleshooting = symptom diagnosis | foto_unit = photos/appearance/design of the machine
spesifikasi = dimensions, working range, spec sheet, bolt tightening torque/order | perawatan = maintenance, greasing, oil/filter service
pengoperasian = operating controls, switches, monitor screens | umum = anything else

component: ONLY the component's own name as used in Hitachi manuals, 1-4 words, no model names. NEVER add what kind of
picture is wanted ("inner parts", "cross section", "potongan", "detail", "diagram", "data", "function", "layout") — that goes in purpose.
Translate: pompa utama -> main pump,
motor swing -> swing motor, EC motor / motor gas -> stepping motor, lampu depan/kerja -> work light, aki -> battery,
kunci kontak -> key switch, sensor tekanan pompa -> pump delivery pressure sensor, N sensor -> engine speed sensor.
Engine valve train (klep / katup / valve engine — NOT hydraulic valves): seat klep / dudukan klep / valve insert -> valve seat insert,
kedalaman / ketinggian / tinggi klep terhadap cylinder head -> valve depression, lebar kontak klep -> valve contact width,
skir klep / lapping -> valve seat insert (purpose tes). Never answer with the bare word "valve" for an engine question.
Read a request for a component drawing in the context of the last technical question. "Kirim desain gambarnya" after a swing motor question asks for the motor cross-section. Reserve whole-machine photos for requests about the appearance of the unit.
Keep the assembly if it distinguishes the part. "make up valve di swing" -> "swing make-up valve".
Two components linked by a path ("dari X ke Y") -> "X + Y". Empty "" only for whole-machine photos or spec sheets.
system: "hidrolik" for hydraulic parts/circuits, "listrik" for electrical, otherwise "".
For cylinder identification by manufacturer, use foto_unit with the manufacturers named (e.g. "HENGLI + KYB"). For a serial-number changeover table, use spesifikasi with component "serial number break". Keep HPB bulletin references verbatim in partNumbers.
partNumbers: part numbers literally written in the message (e.g. "4179155", "YA00001400"), otherwise [].
optional: true only when attachment/breaker/optional is mentioned.
fullSheet: true ONLY when the technician explicitly asks for the WHOLE/complete diagram sheet ("diagram hidrolik lengkap",
"full circuit", "skema keseluruhan", "lembar penuh", "semua rangkaian listrik"). Otherwise false. Keep the full sheet variant in component, including numbered harnesses ("overload alarm harness 2") or electrical options ("air conditioner", "auto shut-down"). An unspecified full circuit has component "".

Examples (show / purpose / component):
- "gambat inner parts arm regenerative dan fungsiny" → explicit / cara_kerja / arm regenerative valve. "data inner parts main pump" → explicit / urai / main pump. "potongan main pump" → explicit / cara_kerja / main pump.
- "Gmbatny kirim" after correcting an installation question to plate valve → explicit / rakit / valve plate. For pins on the EC motor cable → helpful / konektor / stepping motor. For the path from EC motor to ECU → explicit / wiring / stepping motor + ECF.
- "berapa torsi baut cylinder head" → helpful / spesifikasi / cylinder head bolt. "mna gambarnya" after that → explicit, same purpose and component. Engine valve height for fitting an insert → helpful / spesifikasi / valve depression + valve seat insert.
- A relay location → explicit / letak / named relay. A swing failure → helpful / troubleshooting / swing. Asking for its inspection drawing → explicit / tes / swing.
- Symptoms and checks name the specific subject, never just "engine", "mesin", "engine valve" or "smoke": "unit ngasep putih" / "asap putih tebal" → helpful / troubleshooting / white exhaust smoke (black smoke → dark exhaust smoke); "cara pengecekan valve pada engine" / "setel klep" → helpful / tes / valve clearance; "spesifikasi swing motor" → helpful / spesifikasi / swing motor.
- Working range → spesifikasi / working range; side cab glass dimensions → spesifikasi / cab glass. A part photo by literal PN → explicit / urai, with the PN in partNumbers.
- "Foto unitny" → explicit / foto_unit / "". "kirim diagram hidrolik lengkap" → explicit / wiring / "" with system hidrolik and fullSheet true.
- No drawing helps → none / umum / "": "harga seal kit swing motor", "berapa berat travel device", "parts ps 2000 jam", "Hei gemini".

Output ONE line of JSON with exactly: show, purpose, component, system, partNumbers, optional, fullSheet.`;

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

export function extractLastOffer(history: Message[]): string | null {
  const last = [...history].reverse().find(m => m.role === 'assistant' && m.content?.trim());
  if (!last) return null;
  const tail = last.content.trim().split('\n').map(l => l.trim()).filter(Boolean).slice(-3).join(' ');
  const m = tail.match(/([^.!?]*\?)\s*$/);
  if (!m) return null;
  const VERB = '(?:tampilkan|tampilin|cek(?:kan)?|carikan|cari|lihat|tarik|siapkan|bantu|jelaskan|lanjut(?:kan)?|kasih|beri(?:kan)?|tunjukkan|bahas|ambil|kita\\s+cek|kita\\s+lihat)';
  let q = m[1].trim()
    .replace(/\?$/, '')
    .replace(new RegExp(`\\b(?:mau|perlu|ingin|butuh|apakah)\\s+(?:saya|aku|kita|kami)?\\s*(?:sekalian|juga)?\\s*${VERB}?\\s*(?:sekalian|juga)?`, 'gi'), ' ')
    .replace(new RegExp(`^\\s*${VERB}\\s+`, 'i'), ' ')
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
  /\b(?:dan|and|plus|sambil|bersamaan|juga|sekaligus|sekalian|lalu|kemudian|serta|beserta|trus|terus)\b|[+&]|(?<!\b(?:yang|yg)\s+)\b(?:sama|ama|sm)\b(?!\s+(?:dengan|dgn|persis|kaya|kyk|seperti))/i;
const MULTI_TECH_RE = /\b(?:berat|weight|diameter|panjang|length|lebar|width|tinggi|height|tebal|thickness|ukuran|size|tekanan|pressure|torque|torsi|clearance|displacement|capacity|kapasitas|rpm|spec|stroke|bore|pn|part\s*number|partnumber|harga|price|promo|motor|pump|valve|cylinder|silinder|filter|seal|gasket|bearing|rotor|stator|pin|bushing|shaft|swing|boom|arm|bucket|blade|track|engine|mesin|hydraulic|hidrolik|sensor|relay|solenoid|controller|alternator|starter|nozzle|injector|turbo|radiator|coupling|reduction|gear)\w*/i;
const MULTI_ATTR_RE = /\b(?:berat|weight|diameter|panjang|length|lebar|width|tinggi|height|tebal|thickness|tekanan|pressure|torque|torsi|clearance|displacement|kapasitas|capacity|rpm|harga|price|part\s*number|partnumber|pn|spec|ukuran|size)\w*/gi;

const VISUAL_ONLY_CLAUSE_RE = /(?:,|&|\b(?:dan|and|sama|ama|sm|plus|sekalian|beserta)\b)\s*(?:coba\s+|tolong\s+|minta\s+|please\s+)?(?:kirim\w*|tampil\w*|lihat\w*|kasih|show|send)?\s*(?:(?:a|the|its)\s+)?\b(?:gambar\w*|g[bm]r|gbar|gmbr|foto\w*|ilustrasi\w*|pictures?|photos?|images?)\b/gi;
const PN_AND_PRICE_RE = /\b(?:(?:part\s*(?:number|no\.?)|partnumber|pn|p\/n)\s*(?:dan|and|sama|ama|sm|plus|serta|beserta|&|\+)\s*(?:harga\w*|price\w*|promo)|(?:harga\w*|price\w*|promo)\s*(?:dan|and|sama|ama|sm|plus|serta|beserta|&|\+)\s*(?:part\s*(?:number|no\.?)|partnumber|pn|p\/n))\b/gi;

export function isMultiAspectQuery(q: string): boolean {
  const cleaned = q.replace(VISUAL_ONLY_CLAUSE_RE, ' ').replace(PN_AND_PRICE_RE, 'part number price').replace(/\s+/g, ' ').trim();
  if (!MULTI_CONNECTOR_RE.test(cleaned)) return false;
  if (!MULTI_TECH_RE.test(cleaned)) return false;
  const words = cleaned.split(/\s+/).filter(Boolean).length;
  const attrCount = (cleaned.match(MULTI_ATTR_RE) ?? []).length;
  return words >= 5 || attrCount >= 2;
}

const ASPECT_PARTS_RE = /\b(part\s*number|partnumber|part\s*no|pn|price|harga|promo|catalog|kit|reman)\b/i;
const ASPECT_SPEC_RE  = /\b(weight|berat|diameter|length|panjang|width|lebar|height|tinggi|thickness|tebal|pressure|tekanan|torque|torsi|clearance|displacement|capacity|kapasitas|rpm|stroke|bore|procedure|prosedur|removal|installation|disassembly|assembly|adjust\w*|interval|slow|leak|bocor|lambat|overheat|noise|vibrat\w*|not\s+working|troubleshoot\w*|symptom|spec\w*)\b/i;

type AspectKind = 'parts' | 'spec' | 'both';

export function classifyAspect(sub: string): AspectKind {
  const p = ASPECT_PARTS_RE.test(sub);
  const t = ASPECT_SPEC_RE.test(sub);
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

export async function decomposeAspects(query: string, history: Message[] = []): Promise<string[]> {
  const SYS = `Break a heavy-equipment query into independent English sub-queries — ONE information-need each. Translate Indonesian → English technical terms. NO model names. Output ONLY a JSON array of strings (max 4), no markdown, no preamble.

SPLIT whenever the technician asks for MORE THAN ONE KIND of information — even about the SAME component. Kinds: part number/price · procedure (removal, installation, disassembly, adjustment) · numeric spec (weight, pressure, torque, capacity, clearance) · symptom/diagnosis · maintenance interval.
A procedure request is ALWAYS its own sub-query — it lives in a different manual than part numbers.

Indonesian connectors include: dan, sama, ama, plus, trus, terus, sekalian, beserta, serta, juga, "+".

RESOLVE references (itu/ini/nya/tadi/tersebut) to the concrete component from the conversation context.
Preserve the requested document name, assembly, measurement point and operating condition on each sub-query they apply to. A source named for one clause applies to that clause.

Examples:
"carikan part number valve swing motor sama cara pasangnya" -> ["swing valve part number","swing device removal installation procedure"]
"PN seal kit swing trus langkah bongkarnya" -> ["swing motor seal kit part number","swing motor disassembly procedure"]
"berat swing motor dan partnumber rotor" -> ["swing motor weight","rotor part number"]
"part number travel device dan beratnya" -> ["travel device part number","travel device weight"]
"diameter pin bucket dan part numbernya" -> ["bucket pin diameter","bucket pin part number"]
"harga filter oli sekalian interval gantinya" -> ["engine oil filter price","engine oil filter replacement interval"]
"swing lambat dan pump bocor" -> ["swing motor slow response","hydraulic pump leak"]
[ctx: bahas swing motor] "berat dan diameternya" -> ["swing motor weight","swing motor diameter"]

Single information-need → return ONE item:
"kenapa swing lambat" -> ["swing motor slow response"]
"harga seal kit swing" -> ["swing motor seal kit price"]`;
  const ctx = history.slice(-4)
    .filter(m => m.content?.trim())
    .map(m => `${m.role === 'user' ? 'User' : 'AI'}: ${m.content.slice(0, 300)}`)
    .join('\n');
  const userMsg = ctx ? `Conversation so far:\n${ctx}\n\nDecompose this latest query: "${query}"` : `Decompose: "${query}"`;
  let subs: string[] = [];
  try {
    const res = await stage('intent', () => callProxy({
      contents: [{ role: 'user', parts: [{ text: userMsg }] }],
      systemInstruction: { parts: [{ text: SYS }] },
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
