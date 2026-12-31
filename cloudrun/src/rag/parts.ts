import { getEmbedding } from './embed';
import { evidenceDocument, registerEvidence } from '../evidence';
import { capRerankPayload, computeConfidence, mmrSelect, rerankDocs } from './rerank';
import { HybridResult, RAGResult, SearchResult, hybrid, sb } from './retrieve';
import { escapeLike, expandQuery, extractPartNumber, isPartBulletin, stripModelFromQuery } from './terms';
import type { UnitModel } from '../types';
import { PROMO_KATEGORI } from '../promo';
import type { RerankSource } from '../deps';
import { stage } from '../telemetry';


const ENGINE_CATALOG_MODELS: ReadonlySet<string> = new Set<UnitModel>(['ZX200-5G', 'ZX48U-5A', 'ZX65USB-5A', 'ZX138MF-5G', 'KCM 60ZV']);

export const MODELS_WITHOUT_PARTS_CATALOG: ReadonlySet<string> = new Set<UnitModel>([]);

const LOOKUP_FAILED = 'parts lookup failed';
const lookupError = (results: PromiseSettledResult<unknown>[]): { ragError?: string } =>
  results.some(r => r.status === 'rejected' || !!(r.value as { error?: unknown } | null)?.error) ? { ragError: LOOKUP_FAILED } : {};

export async function searchServiceIntervalParts(
  query: string,
  model: string,
): Promise<RAGResult> {
  if (!sb()) return { content: '', hasResults: false };

  const stripped = stripModelFromQuery(query.trim());
  let embedding: number[];
  try {
    embedding = await getEmbedding(stripped);
  } catch (err) {
    console.warn('Embed failed for interval parts search:', err);
    return { content: '', hasResults: false, ragError: LOOKUP_FAILED };
  }

  const [cpmRes, promoRes] = await Promise.allSettled([
    hybrid(stripped, embedding, 1, { Model: model, Kategori: 'CPM' }, 0.20),
    hybrid(stripped, embedding, 12, { Model: model, Kategori: PROMO_KATEGORI }, 0),
  ]);
  const rows = (r: typeof cpmRes): HybridResult[] =>
    r.status === 'fulfilled' && Array.isArray(r.value.data) ? r.value.data : [];

  const all = [...rows(cpmRes), ...rows(promoRes)];
  if (all.length === 0) return { content: '', hasResults: false, ...lookupError([cpmRes, promoRes]) };
  return {
    content: all.map(d => d.content).join('\n\n---\n\n'),
    hasResults: true,
  };
}

const SUMBER_PN = ['PARTS CATALOG', PROMO_KATEGORI, 'OH PACKAGE', 'CPM', 'ENGINE PARTS CATALOG'];

export async function exactPartRows(pn: string, model: string): Promise<HybridResult[]> {
  if (!sb()) return [];
  const bulletin = isPartBulletin(pn);
  const suffix = bulletin ? '' : '(?:-?[A-Z]{1,4})?';
  const yanmar = /^(YNM\d{6})-?(\d{5})$/i.exec(pn);
  const fiveFive = !yanmar ? /^(\d[0-9A-Z]{4})-?(\d{5})$/i.exec(pn) : null;
  const kcmEngine = !yanmar ? /^(?:YZ)?(\d{10})$/i.exec(pn) : null;
  const literal = yanmar
    ? `${yanmar[1]}-?${yanmar[2]}`
    : fiveFive && kcmEngine
      ? `(?:YZ)?${fiveFive[1]}-?${fiveFive[2]}`
      : fiveFive
        ? `${fiveFive[1]}-?${fiveFive[2]}`
        : kcmEngine
          ? `(?:YZ)?${kcmEngine[1]}`
          : pn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const variants = yanmar
    ? [`${yanmar[1]}-${yanmar[2]}`, `${yanmar[1]}${yanmar[2]}`]
    : fiveFive && kcmEngine
      ? [`${fiveFive[1]}-${fiveFive[2]}`, `${fiveFive[1]}${fiveFive[2]}`, `YZ${kcmEngine[1]}`]
      : fiveFive
        ? [`${fiveFive[1]}-${fiveFive[2]}`, `${fiveFive[1]}${fiveFive[2]}`]
        : kcmEngine
          ? [`YZ${kcmEngine[1]}`, kcmEngine[1]]
          : [pn];
  const pas = new RegExp(`(?:^|[^0-9A-Z])#?${literal}${suffix}(?![0-9A-Z])`, 'i');
  const sumber = bulletin ? ['TECHNICAL NEWS'] : SUMBER_PN;
  const urutan = (d: { metadata?: any }) => sumber.indexOf(d.metadata?.Kategori);
  const query = sb().from('documents').select('id, content, metadata')
    .contains('metadata', bulletin ? { Model: model, Kategori: 'TECHNICAL NEWS' } : { Model: model });
  const { data, error } = await (variants.length > 1 && typeof query.or === 'function'
    ? query.or(variants.map(v => `content.ilike.%${escapeLike(v)}%`).join(','))
    : query.ilike('content', `%${escapeLike(pn)}%`)).limit(40);
  if (error) throw new Error(LOOKUP_FAILED);
  const cocok = ((data ?? []) as Array<{ content: string; metadata?: any }>)
    .filter(d => d?.content && d.metadata?.Model === model && urutan(d) >= 0 && pas.test(d.content))
    .sort((a, b) => urutan(a) - urutan(b));
  const perSumber = new Map<string, number>();
  const pilih = cocok.filter(d => {
    const k = d.metadata?.Kategori as string;
    const n = perSumber.get(k) ?? 0;
    perSumber.set(k, n + 1);
    return n < (bulletin ? 6 : 2);
  }).slice(0, 6);
  registerEvidence(pilih);
  if (pilih.length) console.info('[parts] PN %s ditemukan di: %s', pn, [...new Set(pilih.map(d => d.metadata?.Kategori))].join(', '));
  return pilih.map(d => ({ ...d, similarity: 1, match_type: 'exact_part_no' })) as HybridResult[];
}

const ENGINE_SECTION_TERMS: Array<[RegExp, string]> = [
  [/piston|con(?:necting)?[\s-]*rod|stang\s*seher|crank\s*shaft|kruk\s*as|metal\s*(?:jalan|duduk|bulan)|main\s*bearing|thrust\s*washer|flywheel|roda\s*gila|(?:crank(?:shaft)?|damper)\s*pulley/i, 'CRANKSHAFT'],
  [/inj(?:ection|ector)?\s*pump|pompa\s*injeksi|supply\s*pump/i, 'INJECTION PUMP'],
  [/nozzle|injector(?!\s*pump)/i, 'FUEL INJECTION'],
  [/governor/i, 'GOVERNOR'],
  [/cylinder\s*head|\bkop\b|\bklep\b|valve\s*(?:seat|guide|spring)/i, 'CYLINDER HEAD'],
  [/cylinder\s*block|blok\s*(?:mesin|silinder)|\bliner\b/i, 'CYLINDER BLOCK'],
  [/camshaft|noken\s*as|tappet|push\s*rod|rocker\s*arm/i, 'CAMSHAFT'],
  [/gasket\s*(?:kit|set)|overhaul\s*(?:kit|gasket)|paking\s*(?:set|lengkap)/i, 'GASKET'],
  [/turbo/i, 'TURBOCHARGER'],
  [/water\s*pump|pompa\s*air/i, 'WATER PUMP'],
  [/oil\s*pump|pompa\s*oli/i, 'OIL PUMP'],
  [/starter|starting\s*motor|dinamo\s*start/i, 'START'],
  [/alternator|generator|dinamo\s*(?:ampere|cas|charge)/i, 'GENERATOR'],
  [/thermostat/i, 'THERMOSTAT'],
  [/oil\s*cooler/i, 'OIL COOLER'],
];

export async function engineSectionRows(text: string, model: string): Promise<HybridResult[]> {
  if (!sb() || !ENGINE_CATALOG_MODELS.has(model)) return [];
  const keys = [...new Set(ENGINE_SECTION_TERMS.filter(([re]) => re.test(text)).map(([, k]) => k))].slice(0, 3);
  if (!keys.length) return [];
  const title = (d: { content: string }) => d.content.split('\n')[0].toUpperCase();
  const perKey = await Promise.all(keys.map(async key => {
    try {
      const { data } = await sb().from('documents').select('id, content, metadata')
        .contains('metadata', { Model: model, Kategori: 'ENGINE PARTS CATALOG' })
        .filter('content', 'imatch', `^Section:[^\\n]*${key}`)
        .limit(10);
      registerEvidence(data ?? []);
      const rows = ((data ?? []) as HybridResult[]).filter(d => d?.content && title(d).includes(key));
      const best = Math.min(...rows.map(d => title(d).indexOf(key)));
      return rows.filter(d => title(d).indexOf(key) === best)
        .sort((a, b) => title(a).localeCompare(title(b)))
        .slice(0, 3);
    } catch {
      return [];
    }
  }));
  const seen = new Set<string>();
  const out = perKey.flat()
    .filter(d => !seen.has(d.content) && !!seen.add(d.content))
    .slice(0, 5)
    .map(d => ({ ...d, similarity: 1, match_type: 'section_title' }));
  if (out.length) console.info('[parts] section engine %s: %d section dipasang', keys.join('+'), out.length);
  return out;
}

const OH_RE = /\b(?:overhaul\w*|over\s*haul|o\/h|oh|reseal\w*|re-?seal|turun\s*mesin|rekondisi|bom)\b|\bpaket\s+(?:oh|overhaul|reseal|perbaikan|repair)\b|\b(?:kit\s*seal|seal\s*kit)\b(?=.*\b(?:boom|arm|bucket|cyl\w*|pump|pompa|motor|swing|travel|control\s*valve|center\s*joint|adjuster)\b)|\b(?:boom|arm|bucket|cyl\w*|pump|pompa|motor|swing|travel|control\s*valve|center\s*joint|adjuster)\b(?=.*\b(?:kit\s*seal|seal\s*kit)\b)/i;

async function ohIndeks(model: string): Promise<HybridResult[]> {
  const { data } = await sb().from('documents').select('id, content, metadata')
    .contains('metadata', { Model: model, Kategori: 'OH PACKAGE' })
    .ilike('content', 'Section: OH PACKAGE - Indeks%').limit(1);
  registerEvidence(data ?? []);
  return (data ?? []).map((d: { content: string; metadata?: any }) => ({ ...d, similarity: 1, match_type: 'section_title' }));
}

export function motorAssembly(query: string): string | null {
  const match = /\b(swing|travel)\s+motor\b|\bmotor\s+(swing|travel)\b/i.exec(query);
  if (!match || (/\btravel\b/i.test(query) && /\bswing\b/i.test(query)) || /\b(?:kit|seal|piston|shaft|gear|rotor|bearing|valve|filter|gasket|internal|repair|overhaul|oh|hose|sensor|housing|casing|brake|plate|spring|block)\w*\b/i.test(query)) return null;
  return (match[1] || match[2]).toUpperCase() + ' DEVICE';
}

async function motorRows(query: string, model: string): Promise<HybridResult[]> {
  const title = motorAssembly(query);
  if (!title) return [];
  try {
    const { data } = await sb().from('documents').select('id, content, metadata')
      .contains('metadata', { Model: model, Kategori: 'PARTS CATALOG' })
      .ilike('content', 'Section: ' + title + '%MOTOR;OIL%').limit(5);
    const rows = ((data ?? []) as HybridResult[]).filter(r => r.content?.split('\n')[0].trim().toUpperCase() === 'SECTION: ' + title
      && /^\s*\w+\s*\|\s*[A-Z0-9-]+\s*\|\s*MOTOR;OIL\s*\|/im.test(r.content));
    registerEvidence(rows);
    return rows;
  } catch { return []; }
}

const BAN_RE = /\b(?:velg|velk|peleg|pelek|pelk|pelg|ban|tires?|tyres?|disc[ ,]wheel|wheel[ ,](?:disc|rim)|rim)(?:nya|ny)?\b/i;
const BAN_MODELS: ReadonlySet<string> = new Set<UnitModel>(['KCM 60ZV', 'ZW140']);
const INDEKS_RE = /^Section: (?:INDEX|PARTS INDEX) - /;

async function banRows(query: string, model: string): Promise<HybridResult[]> {
  if (!BAN_MODELS.has(model) || !BAN_RE.test(query)) return [];
  try {
    const { data } = await sb().from('documents').select('id, content, metadata')
      .contains('metadata', { Model: model, Kategori: 'PARTS CATALOG' })
      .filter('content', 'imatch', '^Section:[^\\n]*TIRE').limit(6);
    const rows = ((data ?? []) as HybridResult[]).filter(d => d?.content && /\bTIRE\b/i.test(d.content.split('\n')[0]) && !INDEKS_RE.test(d.content))
      .slice(0, 3).map(d => ({ ...d, similarity: 1, match_type: 'section_title' }));
    registerEvidence(rows);
    return rows;
  } catch { return []; }
}

const valvePlate = /\b(?:valve[ ;.-]+plate|plate[ ;.-]+valve)(?:nya?)?\b/i;
const mainPump = /\b(?:main pump|pompa utama|pump unit)\b/i;

export function mainPumpPlate(query: string, previous = ''): boolean {
  return valvePlate.test(query) && (mainPump.test(query) ||
    (!/\b(?:swing|travel|motor|pilot)\b/i.test(query) && valvePlate.test(previous) && mainPump.test(previous)));
}

async function pumpPlateRows(model: string): Promise<RAGResult> {
  const { data, error } = await sb().from('documents').select('id, content, metadata')
    .contains('metadata', { Model: model, Kategori: 'PARTS CATALOG' })
    .filter('content', 'imatch', '^Section: (PUMP;UNIT|MAIN PUMP|PUMP DEVICE)').limit(30);
  if (error) return { content: '', hasResults: false, ragError: 'pump plate lookup' };
  const docs = ((data ?? []) as HybridResult[]).flatMap(doc => {
    const lines = doc.content.split(/\r?\n/);
    if (!/^Section: (?:PUMP;UNIT|MAIN PUMP|PUMP DEVICE)(?: - MAIN HYDRAULIC PUMP ASSEMBLY.*|\s*\((?:REINFORCEMENT TYPE|\d+\/\d+)\))?$/i.test(lines[0])) return [];
    const rows = lines.filter(line => /^\s*\w+\s*\|\s*[A-Z0-9-]+\s*\|\s*(?:PLATE[ ;.-]+VALVE|VALVE[ ;.-]+PLATE)\s*\|/i.test(line));
    return rows.length ? [{ ...doc, content: [...lines.filter(l => /^(Section|Model|Kategori|Document):/.test(l)), ...rows].join('\n') }] : [];
  });
  registerEvidence(docs);
  return { hasResults: !!docs.length, content: docs.map(d => d.content).join('\n\n---\n\n'),
    evidence: docs.map(d => evidenceDocument(d)), confidence: 'high' };
}

export async function searchPartsCatalog(
  query: string,
  model: string,
  skipExpand = false,
  maxTop = 12,
  sectionHint = '',
): Promise<RAGResult> {
  if (!sb()) return { content: '', hasResults: false };

  const partNum = extractPartNumber(query);
  if (partNum) {
    const exact = await exactPartRows(partNum.toUpperCase(), model).catch(err => {
      console.warn('[parts] PN %s gagal dicari: %s', partNum, (err as Error)?.message);
      return null;
    });
    if (!exact) return { content: '', hasResults: false, ragError: LOOKUP_FAILED };
    if (!exact.length) {
      console.warn('[parts] PN %s tidak ada di katalog/promo/OH/CPM — menolak menyodorkan part mirip', partNum);
      return { content: '', hasResults: false };
    }
    console.info('[parts] PN %s literal: %d chunk — tanpa pencarian semantik', partNum, exact.length);
    return {
      content: exact.map(d => d.content).join('\n\n---\n\n'),
      hasResults: true,
      confidence: 'high',
      evidence: exact.map(d => evidenceDocument(d, isPartBulletin(partNum) ? 'serial_bulletin' : d.metadata?.Kategori === 'OH PACKAGE' ? 'oh_package' : 'literal_pn')),
    };
  }

  if (mainPumpPlate(query)) return pumpPlateRows(model);

  const stripped = stripModelFromQuery(query.trim());
  const embedQuery = skipExpand ? stripped : expandQuery(stripped);
  let embedding: number[];
  try {
    embedding = await getEmbedding(embedQuery);
  } catch (err) {
    console.warn('Embed failed for parts search:', err);
    return { content: '', hasResults: false, ragError: LOOKUP_FAILED };
  }

  const hasEngineCatalog = ENGINE_CATALOG_MODELS.has(model);

  const bodyCount = 7;
  const cadanganIndeks = model === 'KCM 60ZV' ? 5 : 0;
  const engineCount = 3;
  const promoCount = 5;
  const cpmCount = 1;

  const queryText = stripped;
  const mintaOh = OH_RE.test(`${query}\n${sectionHint.split('\n')[0]}`);

  const PARTS_IDX = 0;
  const CPM_IDX   = 1;
  const PROMO_IDX = 2;
  const OH_IDX    = 3;
  const NEWS_IDX  = 4;
  const ENGINE_IDX = hasEngineCatalog ? 5 : -1;

  const queries = [
    hybrid(queryText, embedding, bodyCount + cadanganIndeks, { Model: model, Kategori: 'PARTS CATALOG' }, 0.28),
    hybrid(queryText, embedding, cpmCount, { Model: model, Kategori: 'CPM' }, 0.30),
    hybrid(queryText, embedding, promoCount, { Model: model, Kategori: PROMO_KATEGORI }, 0.25),
    hybrid(queryText, embedding, mintaOh ? 2 : 1, { Model: model, Kategori: 'OH PACKAGE' }, mintaOh ? 0.2 : 0.4),
    hybrid(queryText, embedding, 2, { Model: model, Kategori: 'TECHNICAL NEWS' }, 0.35),
    ...(hasEngineCatalog ? [hybrid(queryText, embedding, engineCount, { Model: model, Kategori: 'ENGINE PARTS CATALOG' }, 0.28)] : []),
  ];

  const sectionPromise = Promise.all([motorRows(query, model), banRows(`${query}\n${sectionHint.split('\n')[0]}`, model), engineSectionRows(`${query}\n${sectionHint}`, model)]);
  const settled = await Promise.allSettled(queries);
  const sectionRows = (await sectionPromise).flat();
  const getData = (idx: number): HybridResult[] =>
    idx >= 0 && settled[idx]?.status === 'fulfilled' && Array.isArray(settled[idx].value.data)
      ? settled[idx].value.data
      : [];

  const bodyData: HybridResult[]   = getData(PARTS_IDX).filter(d => !INDEKS_RE.test(d.content)).slice(0, bodyCount);
  const cpmData: HybridResult[]    = getData(CPM_IDX);
  const promoData: HybridResult[]  = getData(PROMO_IDX);
  const engineData: HybridResult[] = ENGINE_IDX >= 0 ? getData(ENGINE_IDX).filter(d => !INDEKS_RE.test(d.content)) : [];
  const newsData: HybridResult[]   = getData(NEWS_IDX);
  const isOh = (d: HybridResult) => /^Section: OH PACKAGE/m.test(d.content);
  let ohData: HybridResult[] = getData(OH_IDX).filter(isOh);
  if (mintaOh && !ohData.length) ohData = (await ohIndeks(model).catch(() => [])).filter(isOh);
  if (ohData.length) console.info('[parts] OH package: %d chunk ikut', ohData.length);

  if (bodyData.length === 0 && engineData.length === 0 && promoData.length === 0 && cpmData.length === 0 && newsData.length === 0 && ohData.length === 0
      && sectionRows.length === 0) {
    const fallbackQueries = [
      sb().rpc('match_documents', {
        query_embedding: embedding, match_count: 5,
        filter: { Model: model, Kategori: 'PARTS CATALOG' },
      }),
    ];
    if (hasEngineCatalog) {
      fallbackQueries.push(
        sb().rpc('match_documents', {
          query_embedding: embedding, match_count: 3,
          filter: { Model: model, Kategori: 'ENGINE PARTS CATALOG' },
        }),
      );
    }
    const fallbackResults = await Promise.allSettled(fallbackQueries);
    const allFallback = fallbackResults
      .flatMap(r => r.status === 'fulfilled' && Array.isArray(r.value.data) ? r.value.data as SearchResult[] : [])
      .filter(d => d.similarity >= 0.30)
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, 5);
    if (allFallback.length === 0) return { content: '', hasResults: false, ...lookupError([...settled, ...fallbackResults]) };
    registerEvidence(allFallback);
    return {
      content: allFallback.map(d => d.content).join('\n\n---\n\n'),
      hasResults: true,
      confidence: 'medium',
      evidence: allFallback.map(d => evidenceDocument(d)),
    };
  }

  const nonCpm = [...bodyData, ...engineData, ...promoData];
  nonCpm.sort((a, b) => (b.similarity ?? 0) - (a.similarity ?? 0));

  let orderedNonCpm = nonCpm;
  let rerankTopScore = 0;
  let rerankSource: RerankSource | undefined;
  let rerankDipakai  = false;
  let rerankError: string | undefined;
  if (nonCpm.length > 3) {
    const rerankInput = capRerankPayload(nonCpm.map(d => d.content));
    const { docs: reranked, error, source } = await rerankDocs(
      queryText,
      rerankInput,
      Math.min(rerankInput.length, 12),
    );
    rerankError = error;
    if (!error && reranked.length > 0) {
      rerankTopScore = reranked[0].score;
      rerankSource = source;
      rerankDipakai  = true;
      const minKeep = rerankTopScore >= 0.30 ? Math.min(0.05, rerankTopScore * 0.12) : 0;
      const kept = minKeep > 0 ? reranked.filter((r, i) => i < 4 || r.score >= minKeep) : reranked;
      const diverse = await stage('selection', async () => mmrSelect(kept, Math.min(kept.length, Math.min(maxTop, 8)), 0.7), { document_count: kept.length });
      const byContent = new Map(nonCpm.map(d => [d.content, d]));
      orderedNonCpm = diverse
        .map(r => byContent.get(r.content))
        .filter((d): d is HybridResult => !!d);
      console.info('[parts] rerank+MMR aktif: %d kandidat → %d', nonCpm.length, diverse.length);
    }
  }

  const pinned = mintaOh ? [...ohData, ...newsData, ...sectionRows] : [...newsData, ...sectionRows, ...ohData];
  const merged = [
    ...pinned,
    ...cpmData,
    ...orderedNonCpm.filter(d => !pinned.some(p => p.content === d.content)),
  ];
  const top = merged.slice(0, maxTop);
  if (top.length === 0) return { content: '', hasResults: false };

  const partsConfidence: 'high' | 'medium' | 'low' = rerankDipakai
      ? computeConfidence([{ content: '', score: rerankTopScore }], rerankSource).confidence
      : 'medium';

  console.info('[parts] cpm=%d body=%d engine=%d promo=%d → top=%d | tier=%s%s',
    cpmData.length, bodyData.length, engineData.length, promoData.length, top.length,
    partsConfidence, rerankDipakai ? '' : ' (tanpa rerank)');

  return {
    content: top.map(d => d.content).join('\n\n---\n\n'),
    hasResults: true,
    confidence: partsConfidence, rerankSource,
    evidence: top.map(d => evidenceDocument(d, ohData.some(e => e.content === d.content) ? 'oh_package' : newsData.some(e => e.content === d.content) ? 'serial_bulletin' : 'retrieved')),
    ...(rerankError ? { ragError: rerankError } : {}),
    ...(rerankDipakai ? { topScore: rerankTopScore } : {}),
  };
}
