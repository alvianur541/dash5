import { crossTravel, travelEvidence } from './travel';
import { motionConflict, symptomLabel, unevenMotion, unevenOnly } from './motionFit';
import { deps } from '../deps';
import { callProxy, getText, INTENT_MODEL } from '../vertex';
import { computeConfidence } from './rerank';
import { sb, type SearchResult } from './retrieve';
import { SYMPTOM_RE, isPartsQuery, translateWorkshopQuery } from './terms';
import { registerEvidence } from '../evidence';


const SYMPTOM_SECTION_RE = '^Section: (TROUBLESHOOT|ENGINE TROUBLESHOOT|TURBOCHARGER - TROUBLESHOOT|AIR CONDITIONER - (TROUBLESHOOT|OTHER SYMPTOM|FAULTY (COOLING|HEATING)|NOT OPERATED|COMPRESSOR CLUTCH NOT|BLOWER MOTOR (DOES )?NOT|AIR FLOW VOLUME NOT|AIR VENT (CANNOT|TEMPERATURE CONTROL IMPOSSIBLE))|SECTION 5 TROUBLESHOOT|MAINTENANCE - TROUBLESHOOT|FAILURE DIAGNOSIS › Quick Reference Table for Troubleshooting ›|HARD STARTING|UNSTABLE LOW IDLING|INSUFFICIENT POWER|EXCESSIVE (FUEL|OIL) CONSUMPTION|(WHITE|DARK) EXHAUST SMOKE|OIL PRESSURE DOES NOT RISE|ABNORMAL ENGINE NOISE)';
const SKIP_TITLE_RE = /CORRELATION TABLE|RELATIONSHIP TABLE|FAULT CODE|INTRODUCTION|CONTENTS|SYMPTOM INDEX|Daftar Gejala|PROCEDURE \(Yes/i;
const INDEX_TTL_MS = 2 * 60 * 60_000;
const MAX_RECORDS = 200;
const SNIPPET_CHARS = 1100;
const PER_QUERY = 8;
const MAX_PICK = 2;

interface Entry { content: string; snippet: string }

const indexCache = new Map<string, { at: number; rows: Promise<SearchResult[]>; segar?: boolean }>();
export const resetSymptomIndex = (): void => { indexCache.clear(); };

const titleOf = (c: string) => (c.match(/^Section:[^\n]*/)?.[0] ?? '').replace(/\r/g, '');

function bodyOf(c: string): string {
  return c.split('\n').slice(1).filter(l => !/^(?:Model|Kategori|Document):/.test(l)).join('\n')
    .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

async function loadIndex(model: string): Promise<SearchResult[]> {
  const { data, error } = await sb().from('documents').select('id, content, metadata')
    .contains('metadata', { Model: model })
    .filter('content', 'imatch', SYMPTOM_SECTION_RE)
    .limit(400);
  if (error) throw new Error(error.message);
  const rows = ((data ?? []) as SearchResult[]).filter(d => typeof d?.content === 'string' && !SKIP_TITLE_RE.test(titleOf(d.content)));
  console.info('[simtom] indeks %s: %d section', model, rows.length);
  return rows.slice(0, MAX_RECORDS);
}

function sharedRows(model: string): Promise<SearchResult[]> {
  const hit = indexCache.get(model);
  if (hit) {
    if (Date.now() - hit.at >= INDEX_TTL_MS && !hit.segar) {
      hit.segar = true;
      loadIndex(model).then(r => { if (r.length) indexCache.set(model, { at: Date.now(), rows: Promise.resolve(r) }); else hit.segar = false; },
        () => { hit.segar = false; });
    }
    return hit.rows;
  }
  const fresh = { at: Date.now(), rows: loadIndex(model) };
  const drop = () => { if (indexCache.get(model) === fresh) indexCache.delete(model); };
  fresh.rows.then(r => { if (!r.length) drop(); }, drop);
  indexCache.set(model, fresh);
  return fresh.rows;
}

export async function siapkanGejala(model: string): Promise<void> {
  await sharedRows(model).catch(() => []);
}

async function indexFor(model: string): Promise<string[]> {
  const rows = await (deps().audience === 'technician' ? sharedRows(model) : loadIndex(model));
  registerEvidence(rows);
  return rows.map(r => r.content);
}

export const isSymptomQuery = (text: string): boolean => SYMPTOM_RE.test(text) || unevenMotion.test(text) || crossTravel(text);

export function symptomSnippet(content: string, queries: string[]): string {
  const body = bodyOf(content);
  const words = [...new Set(queries.join(' ').toLowerCase().match(/[a-z]{4,}/g) ?? [])].filter(w => !/^(?:manual|technical|section|model|troubleshooting)$/.test(w));
  let best = 0, at = 0;
  for (let i = 0; i < body.length; i += 400) {
    const window = body.slice(i, i + SNIPPET_CHARS).toLowerCase();
    const score = words.filter(w => window.includes(w)).length;
    if (score > best) { best = score; at = i; }
  }
  return `${symptomLabel(content).slice(0, 420)}\n${body.slice(at, at + SNIPPET_CHARS)}`;
}

const VERIFY_SYS = `Match a technician's complaint to troubleshooting sections of one manual. Output ONLY a JSON array of candidate numbers, best first, max ${MAX_PICK} (or []). Pick only same symptom or broader symptom clearly covering it (e.g. "some cylinders are not operated or speeds are slow" covers one boom/arm/bucket not moving; "swing is slow or unmoving" covers swing not turning; "all actuator speeds are slow and power is weak" covers engine rpm dropping under hydraulic load, because its first check is engine speed); prefer a section about the same actuator not moving over sections about drift, combined-operation timing, or jack-up; an engine that runs but whose rpm drops is never a starting problem (starter does not rotate / engine does not start / hard to start); blue exhaust smoke means engine oil is burning, so an excessive oil consumption section covers it; jerky or intermittent motion alone is not slow or stopped; combined-operation charts require combined operation in the complaint; the kind of symptom must match too: noise, vibration, heat, leak, smell, smoke or drift is NOT slow, weak or not moving, even on the same component, so return [] when only another kind of symptom is listed; reject different systems, fault lists, layouts, or unrelated tests. Judge meaning across Indonesian/English.`;

const RPM_DROP_RE = /\b(?:rpm|putaran|engine|mesin|speed)\b[^.?!]{0,40}\b(?:n?gedrop|drop(?:s|ped|ping)?|anjlok|turun|ngempos|lugs?|lugging)\b|\b(?:n?gedrop|drop(?:s|ped)?|anjlok|turun)\b[^.?!]{0,20}\b(?:rpm|putaran)\b/i;
const START_COMPLAINT_RE = /\b(?:start\w*|stater|distarter|starter|hidup(?:in)?|nyala\w*|mogok|cranking|susah\s+hidup)\b/i;
const START_SECTION_RE = /starter does not rotate|engine does not start|difficult to start|hard to start|does not start/i;

export function isRpmDropComplaint(text: string): boolean {
  return RPM_DROP_RE.test(text) && !START_COMPLAINT_RE.test(text);
}

async function verify<T extends { snippet: string }>(complaint: string, cands: T[]): Promise<T[]> {
  const list = cands.map((c, i) => `[${i + 1}] ${c.snippet.replace(/^Section:\s*/, '')}`).join('\n');
  const res = await callProxy({
    contents: [{ role: 'user', parts: [{ text: `Complaint: "${complaint}"\n\nCandidates:\n${list}` }] }],
    systemInstruction: { parts: [{ text: VERIFY_SYS }] },
    generationConfig: {
      maxOutputTokens: 40, temperature: 0, responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: 'minimal' },
      responseSchema: { type: 'ARRAY', items: { type: 'INTEGER' }, maxItems: String(MAX_PICK) },
    },
  }, false, INTENT_MODEL);
  const raw = getText(res.candidates?.[0]?.content?.parts ?? []);
  const body = raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '');
  const picks: unknown = JSON.parse(body);
  if (!Array.isArray(picks)) throw new Error('jawaban verifikasi bukan daftar');
  const ids = picks.map(n => Array.isArray(n) && n.length === 1 ? n[0] : n);
  if (!ids.every(n => Number.isInteger(n))) throw new Error('indeks verifikasi tidak valid');
  return [...new Set(ids)].map(n => cands[n - 1]).filter(Boolean).slice(0, MAX_PICK);
}

const KATA_GEJALA: Readonly<Record<string, string>> = {
  handle: 'lever', tuas: 'lever', stik: 'lever', ngedrop: 'speed drops', drop: 'speed drops', anjlok: 'speed drops', lambat: 'slow', lemot: 'slow', pelan: 'slow',
  lemah: 'weak', loyo: 'weak', ngempos: 'weak', bunyi: 'abnormal noise', suara: 'noise', berisik: 'noise', panas: 'overheat hot', bocor: 'leak', rembes: 'leak',
  mati: 'not operated', macet: 'not operated', tidak: 'not', tdk: 'not', ga: 'not', gak: 'not', ngga: 'not', nggak: 'not', gerak: 'move', bergerak: 'move', digerakkan: 'operating',
  mutar: 'rotate', putar: 'rotate', berputar: 'rotate', maju: 'forward', mundur: 'reverse', naik: 'raise', ngangkat: 'raise', turun: 'lower', hidup: 'start', nyala: 'start',
  dingin: 'cooling', ac: 'air conditioner', getar: 'vibration', bergetar: 'vibration', asap: 'smoke', biru: 'blue oil consumption', putih: 'white', hitam: 'dark black', berat: 'heavy', semua: 'all', gerakan: 'actuators', tenaga: 'power',
  berfungsi: 'operated', fungsi: 'operated', menggeloyor: 'drift', melorot: 'drift', kombinasi: 'combined operation',
};

export function kueriGejala(teks: string): string {
  const kata = teks.toLowerCase().replace(/[^\p{L}\p{N}\s/-]/gu, ' ').split(/\s+/).filter(Boolean).map(w => w.replace(/(?<=...)nya$|(?<=..)ny$/, ''));
  return [...new Set(kata.flatMap(w => (KATA_GEJALA[w] ?? translateWorkshopQuery(w).query).split(' ')).filter(Boolean))].join(' ');
}

const JENIS_GEJALA = [
  /\b(?:bunyi\w*|suara\w*|berisik|bising|ngorok|mendengung|dengung|berdecit|noises?|noisy|sounds?|squeal\w*|knocking)\b/i,
  /\b(?:getar\w*|bergetar|vibrat\w*|judder\w*)\b/i,
  /\b(?:panas|kepanasan|overheat\w*|hot|temperature|temperatur|suhu)\b/i,
  /\b(?:bocor\w*|rembes\w*|merembes|leak\w*)\b/i,
  /\b(?:asap|berasap|ngebul|smok\w*|exhaust|bau|smell\w*|odou?r|oil\s+consumption|boros\s+oli|blow-?\s?by)\b/i,
  /\b(?:turun\s+sendiri|melorot|amblas|drift\w*)\b/i,
];
const GEJALA_GERAK_RE = /\b(?:lambat|lemot|lelet|pelan|lemah|loyo|ngempos|slow\w*|weak\w*|macet|mati|(?:tidak|tdk|ga|gak|nggak|ngga|tak)\s+(?:bisa|mau|kuat|jalan|gerak|berputar|hidup|nyala)|(?:not|won'?t|can'?t|cannot|doesn'?t)\s+\w+)\b/i;

const ASAP_BIRU_RE = /\b(?:asap\w*|n?gebul|berasap|smok\w*)\b[^.?!]{0,30}\b(?:biru|kebiruan|blue|bluish)\b|\b(?:biru|kebiruan|blue|bluish)\b[^.?!]{0,20}\b(?:asap\w*|smok\w*)\b/i;
const OLI_TERBAKAR = 'excessive engine oil consumption, oil burning in combustion chamber';
const OLI_RE = /oil\s+consumption|boros\s+oli/i;
const ASAP_WARNA_RE = /\b(?:white|dark|black|hitam|putih)\b/i;

const warnaAsapBeda = (keluhan: string, judul: string): boolean =>
  ASAP_BIRU_RE.test(keluhan) && ASAP_WARNA_RE.test(judul) && !OLI_RE.test(judul);

export function sejenisGejala(keluhan: string, judul: string): boolean {
  if (crossTravel(keluhan)) return travelEvidence(judul) === 'match';
  if (motionConflict(keluhan, judul) || warnaAsapBeda(keluhan, judul)) return false;
  if (GEJALA_GERAK_RE.test(keluhan)) return true;
  const jenis = JENIS_GEJALA.filter(re => re.test(keluhan));
  return !jenis.length || jenis.some(re => re.test(judul));
}

function directSymptom(index: string[], complaint: string): string | undefined {
  const text = complaint.toLowerCase().replace(/^(?:unit|mesin)\s+/, '').replace(/[?.!]+$/, '').trim();
  if (unevenOnly(text) && /^(?:gerakan )?(?:swing|travel|boom|arm|bucket)(?:nya|ny)? (?:sering |kadang )?(?:(?:ter)?sendat2?|(?:ter)?sentak2?|nyentak2?|jerky)(?:[- ](?:sendat|sentak|nyentak))?$/.test(text)) {
    const matches = index.filter(c => unevenMotion.test(symptomLabel(c)) && !motionConflict(text, c));
    if (matches.length === 1 && /^Section: TROUBLESHOOTING(?: HIDROLIK)? - Gerakan (?:kasar|tersendat|berisik|[ ,/])+\.?$/i.test(titleOf(matches[0]))) return matches[0];
  }
  const simple = /^(swing|boom)(?:nya|ny)? (?:lambat|lemot|slow|mati|(?:tidak|tdk|ga|gak|nggak|ngga) (?:bisa|mau)(?: (?:gerak|bergerak|berputar|putar))?)$/.exec(text)
    ?? /^(?:tidak|tdk|ga|gak|nggak|ngga) (?:bisa|mau) (swing|boom)$/.exec(text);
  if (!simple) return;
  const heading = simple[1] === 'swing' ? /^Section: TROUBLESHOOTING [\w-]+ - Swing is slow or unmoving\.?$/i
    : /^Section: TROUBLESHOOTING [\w-]+ - Some cylinders are not operated or speeds(?: are slow\.?)?$/i;
  const matches = index.filter(c => heading.test(titleOf(c)) && /Procedure\s+Inspection/i.test(c));
  return matches.length === 1 ? matches[0] : undefined;
}


const kcmVariantConflict = (text: string) => /\b(?:mekani[sk]\w*|mechanical|non[- ]?ele[ck]tri\w*|(?:tanpa|bukan|(?:ngga?k?|gak?|gk|tidak|tdk)\s+(?:ada|pakai|pake|menggunakan))\s+(?:controller|solenoi[dg]|ele[ck]tri\w*|modul|ecu|tcu))\b/i.test(text);

export function kcmDriveComplaint(model: string, text: string): boolean {
  if (model !== 'KCM 60ZV') return false;
  const turn = text.split('\nLanjutan teknisi: ').at(-1) ?? '';
  if (/\b(?:kursi|jok|seat|(?:lampu|alarm|buzzer|kamera|sensor)\s+mundur)\b/i.test(turn)) return false;
  if (/\b(?:harga|part number|pn|gambar|diagram|kode error|fault code|tekanan|pressure|spesifikasi|wiring|pinout|hasil ukur)\b|\d\s*(?:mpa|kpa|bar|psi|kgf|volt|ohm|rpm|Ω)/i.test(turn)) return false;
  if (/\b(?:maju|mundur)\s*(?:(?:maupun|dan|dn|sama|atau|dan juga)\s+|[/&-]\s*)(?:maju|mundur)\b(?!\s+(?:bisa|normal|lancar))|\b(?:dua|kedua) arah\b/i.test(turn)) return false;
  if (kcmVariantConflict(turn) && /\b(?:maju|mundur|transmisi|transmission)\b/i.test(text)) return true;
  return /\b(?:(?:ngga?k?|gak?|gk|tidak|tdk|tak)\s+(?:mau|bisa)\s+(?:maju|mundur)|(?:maju|mundur)\s+(?:ngga?k?|gak?|tidak|tdk|tak)\s+(?:mau|bisa))\b/i.test(turn);
}

async function driveSections(model: string): Promise<string[]> {
  const titles = [
    'Section: TROUBLESHOOTING - TROUBLESHOOTING - TROUBLESHOOTING (bagian 1/2)',
    'Section: PERFORMANCE CHECK - Cautions on Safety',
    'Section: OPERATION - Check after Starting the Engine - Check after Starting the Engine / Check Warning Lamps',
    'Section: T/C & T/M F&S - Oil Flow / Shift Lever / Control Valve',
    'Section: T/C & T/M C&A - Clutch Oil Pressure',
  ];
  const { data, error } = await sb().from('documents').select('id, content, metadata')
    .contains('metadata', { Model: model })
    .or(titles.map(t => `content.ilike."${t}%"`).join(','))
    .limit(titles.length);
  if (error) throw new Error(error.message);
  registerEvidence(data ?? []);
  return titles.flatMap(title => {
    const row = data?.find((r: { content: string }) => titleOf(r.content).startsWith(title));
    return row ? [row.content] : [];
  });
}

export async function findSymptomSections(model: string, rankQueries: string[], complaint: string, triggerText: string): Promise<string[]> {
  if (!sb() || (!isSymptomQuery(triggerText) && !kcmDriveComplaint(model, complaint))) return [];
  try {
    if (kcmDriveComplaint(model, complaint)) return await driveSections(model);
    const rpmDrop = isRpmDropComplaint(`${complaint} ${triggerText}`);
    const indexed = (await indexFor(model)).filter(c => !rpmDrop || !START_SECTION_RE.test(titleOf(c)));
    if (!indexed.length) return [];
    if (crossTravel(complaint)) return indexed.filter(c => travelEvidence(c) === 'match').slice(0, MAX_PICK);
    const direct = directSymptom(indexed, complaint);
    if (direct) return [direct];
    const seenQ = new Set<string>();
    const queries = [...rankQueries, ...(ASAP_BIRU_RE.test(complaint) ? [OLI_TERBAKAR] : [])].map(q => q.trim()).filter(q => {
      if (!q) return false;
      const k = q.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      return !!k && !seenQ.has(k) && !!seenQ.add(k);
    });
    const entries = indexed.filter(c => !motionConflict(complaint, c) && !warnaAsapBeda(complaint, symptomLabel(c))).map(content => ({ content, snippet: symptomSnippet(content, queries) }));
    if (!entries.length) return [];
    const snippets = entries.map(e => e.snippet);
    const settled = await Promise.allSettled(queries.map(q => deps().rerank(q, snippets, PER_QUERY)));
    const runs = settled.flatMap(r => r.status === 'fulfilled' && !r.value.error ? [r.value] : []);
    if (runs.length < queries.length) console.warn('[simtom] rerank berhasil %d/%d', runs.length, queries.length);
    if (!runs.length) return [];
    const best = new Map<number, { rank: number; high: boolean; score: number }>();
    for (const r of runs) r.results.forEach(({ index, score }, rank) => {
      if (!Number.isInteger(index) || !entries[index] || !Number.isFinite(score)) return;
      const high = !!r.source && computeConfidence([{ content: '', score }], r.source).confidence === 'high';
      const old = best.get(index);
      best.set(index, { rank: (old?.rank ?? 0) + 1 / (60 + rank + 1), high: high || old?.high === true,
        score: old?.score ?? score });
    });
    const ranked = [...best].sort((a, b) => b[1].rank - a[1].rank).map(([i, score]) => ({ entry: entries[i], ...score }));
    if (!ranked.length) return [];
    const label = (e: Entry) => titleOf(e.content).slice(9, 70);

    let picked: Entry[];
    try {
      picked = await verify(complaint, ranked.map(r => r.entry));
    } catch (err) {
      console.warn('[simtom] verifikasi gagal (%s) — pakai ambang skor', (err as Error)?.message);
      picked = ranked.filter(r => r.high).slice(0, MAX_PICK).map(r => r.entry);
    }
    console.info('[simtom] kandidat: %s || dipilih: %s',
      ranked.map(r => `${r.score.toFixed(2)} ${label(r.entry)}`).join(' | '),
      picked.map(label).join(' | ') || '(tidak ada)');
    return picked.map(e => e.content).filter(c => sejenisGejala(complaint, symptomLabel(c)));
  } catch (err) {
    console.warn('[simtom] dilewati:', (err as Error)?.message);
    return [];
  }
}

const adaGejala = (model: string, keluhan: string, pemicu: string): boolean => !!sb() && (isSymptomQuery(pemicu) || kcmDriveComplaint(model, keluhan));

export function mulaiGejala(model: string, asli: string): void {
  if (!adaGejala(model, asli, asli) || isPartsQuery(asli)) return;
  deps().gejalaAwal = findSymptomSections(model, [kueriGejala(asli), asli], asli, asli);
}

const TABEL_SEDIKIT = 16;

async function pilihDariJudul(model: string, keluhan: string, kueri: string): Promise<string[]> {
  try {
    const tabel = (await indexFor(model)).filter(c => !motionConflict(keluhan, c) && !warnaAsapBeda(keluhan, symptomLabel(c)));
    const kandidat = tabel.map(content => ({ content, snippet: tabel.length <= TABEL_SEDIKIT ? symptomSnippet(content, [kueri]) : symptomLabel(content).slice(0, 240) }));
    return kandidat.length ? (await verify(`${keluhan} (${kueri})`, kandidat)).map(k => k.content).filter(c => sejenisGejala(keluhan, symptomLabel(c))) : [];
  } catch (err) {
    console.warn('[simtom] pilihan judul dilewati:', (err as Error)?.message);
    return [];
  }
}

export async function gejalaUntuk(model: string, kueri: string[], keluhan: string, pemicu: string): Promise<string[]> {
  const awal = deps().gejalaAwal;
  if (!awal || !adaGejala(model, keluhan, pemicu)) return findSymptomSections(model, kueri, keluhan, pemicu);
  const hasil = await awal;
  if (hasil.length) return hasil;
  const biasa = findSymptomSections(model, kueri, keluhan, pemicu);
  const judul = await pilihDariJudul(model, keluhan, kueri[0]);
  return judul.length ? judul : biasa;
}
