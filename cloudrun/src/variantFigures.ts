import { modelHasSource } from './constants';
import { deps } from './deps';
import { ada, declinesFigures, FIGURE_TIMEOUT_MS, kata, norm, toRef, wantsFigure, type FigureCandidate } from './figures';
import { docKategoriFor } from './routes';
import type { ManualFigureRef, UnitModel } from './types';
import { resolveVariant } from './variant';

const MODEL = /\b(?:(?:zx|zaxis|zw)[ -]*|(?=\d{2,3}(?:[a-z]+\b|[a-z]*-5[ag])))\d{2,3}(?:[a-z]+|\s+(?:mf|lc[hk]?|usb|pl|[fhku])\b)?(?:\s*-?\s*\d\s?[a-z]?)?\b/gi;
const key = (s: string) => norm(s).replace(/ /g, '').replace(/^zaxis/, 'zx');

function applies(c: FigureCandidate, folder: UnitModel, target: string) {
  if (!c.title || !c.storage_path || key(c.storage_path.split('/')[0]) !== key(folder)) return false;
  // Sheet titles narrow the scope of a shared manual.
  const models = c.title.match(MODEL) ?? c.doc_name?.match(MODEL) ?? [];
  return models.some(m => key(m).replace(/^(?=\d)/, target.slice(0, 2).toLowerCase()) === key(target));
}

export async function variantFigures(folder: UnitModel, target: string, question: string): Promise<ManualFigureRef[]> {
  const { figures, supabase, aborted } = deps();
  if (!figures?.enabled || figures.unavailable || aborted?.() || !wantsFigure(question) || declinesFigures(question)) return [];
  if (!target || resolveVariant(folder, target, [])?.target !== target
    || question.match(MODEL)?.some(m => resolveVariant(folder, m, [])?.target !== target)) return [];
  const doc = docKategoriFor(question, folder);
  if (doc && (!doc.available || /CATALOG/.test(doc.kategori))) return [];

  const page = question.match(/\b(?:lembar|halaman|page|sheet)\s*#?\s*(\d+)\b/i);
  const text = norm(question.replace(page?.[0] ?? '', '').replace(MODEL, ' '));
  const system = /\b(?:hidrolik|hydraulic)\w*\b/.test(text) ? 'hydraulic'
    : /\b(?:wiring|listrik|kelistrikan|electrical|electric)\b/.test(text) ? 'electrical' : '';
  const words = kata(text.replace(/\b(?:gambar\w*|gbr|skema\w*|schematics?|diagram\w*|rangkaian|sirkuit|circuit|wiring|hidrolik\w*|hydraulic\w*|listrik|kelistrikan|electrical|electric|lengkap|full|lembar|penuh|tolong|minta|kirim\w*|tampilkan|lihat|bisa|ada|dong|ya|untuk|utk|show|send|please|me|manual|technical|workshop|operator)\b/g, ' '));
  const sheet = !words.length;
  if (sheet && (!system || (doc && doc.kategori !== 'Circuit Diagram') || !modelHasSource(folder, 'Circuit Diagram'))) return [];
  const terms = sheet ? [`${system} circuit diagram`, system] : words;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      supabase.rpc('match_manual_figures', {
        p_model: folder, p_terms: [...terms.slice(0, 19), target.toLowerCase()], p_part_numbers: [], p_query_embedding: null, p_limit: 30,
      }),
      new Promise(resolve => { timer = setTimeout(() => resolve(null), FIGURE_TIMEOUT_MS); }),
    ]);
    if (result?.error || !Array.isArray(result?.data) || aborted?.()) return [];
    const matches = result.data.filter((c: FigureCandidate & { enabled?: boolean }) => {
      if ((page && c.page_num !== Number(page[1])) || c.enabled === false || !applies(c, folder, target) || !modelHasSource(folder, c.kategori)
        || /CATALOG/.test(c.kategori) || (doc && doc.kategori !== c.kategori)) return false;
      const title = norm(c.title);
      if (sheet) return c.kind === 'sheet' && c.kategori === 'Circuit Diagram' && title.includes(` ${system} circuit diagram `);
      return ['component', 'connector', 'sheet'].includes(c.kind) && (!system || ada(system, title)) && words.every(w => ada(w, title));
    });
    return matches.length === 1 ? [toRef(matches[0])] : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
