import { deps, type RerankSource } from './deps';

export type Confidence = 'high' | 'medium' | 'low' | 'unknown';
type EvidenceRole = 'retrieved' | 'literal_pn' | 'serial_bulletin' | 'oh_package' | 'procedure' | 'numeric' | 'symptom';
export interface EvidenceDocument {
  document_id: number | string | null;
  source: string | null;
  section: string | null;
  document: string | null;
  model: string | null;
  content: string;
  evidence_role: EvidenceRole;
  score?: number;
  score_source?: RerankSource;
  aspects?: readonly string[];
}
const records = new WeakMap<object, Map<string, EvidenceDocument>>();
export function evidenceDocument(row: { id?: number | string; content: string; metadata?: any }, role: EvidenceRole = 'retrieved'): EvidenceDocument {
  const field = (name: string) => row.content.match(new RegExp(`^(?:${name}):\\s*([^\\n]+)`, 'm'))?.[1]?.trim() ?? null;
  return { document_id: row.id ?? null, source: row.metadata?.Kategori ?? field('Kategori|Category|Document Type'),
    section: field('Section|Topic'), document: field('Document|Catalog'), model: row.metadata?.Model ?? field('Model'),
    content: row.content, evidence_role: role === 'retrieved' && /^Section:[^\n]*(?:procedure|troubleshoot|inspection method)/im.test(row.content) ? 'procedure' : role };
}
export function registerEvidence(rows: Array<{ id?: number | string; content?: string; metadata?: any }>): void {
  try {
    const owner = deps();
    let map = records.get(owner);
    if (!map) { map = new Map(); records.set(owner, map); }
    for (const r of rows) if (typeof r.content === 'string') {
      const known = map.get(r.content);
      if (r.id !== undefined || known?.document_id == null) map.set(r.content, evidenceDocument({ ...r, content: r.content }));
    }
  } catch {}
}
export function evidenceFor(content: string, role: EvidenceRole = 'retrieved'): EvidenceDocument {
  let known: EvidenceDocument | undefined;
  try { known = records.get(deps())?.get(content); } catch {}
  const doc = known ?? evidenceDocument({ content });
  return { ...doc, evidence_role: role === 'retrieved' ? doc.evidence_role : role };
}
export function evidenceBlocks(content: string, role: EvidenceRole = 'retrieved'): EvidenceDocument[] {
  if (!content) return [];
  let matches: EvidenceDocument[] = [];
  try { matches = [...(records.get(deps())?.values() ?? [])].filter(d => content.includes(d.content)); } catch {}
  const remainder = matches.reduce((text, d) => text.replace(d.content, ''), content).replace(/\n\n---\n\n/g, '').trim();
  if (remainder) return [evidenceFor(content, role)];
  return matches.length ? matches.map(d => ({ ...d, evidence_role: role === 'retrieved' ? d.evidence_role : role })) : [evidenceFor(content, role)];
}
export function evidenceDocuments(content: string): EvidenceDocument[] {
  if (!content) return [];
  try {
    return [...(records.get(deps())?.values() ?? [])].filter(d => d.document_id != null && d.content.length > 0
      && (content.includes(d.content) || (d.content.length > 400 && content.includes(d.content.slice(0, 400)))));
  } catch { return []; }
}
const rapat = (teks: string): string => teks.trim().replace(/\s+/g, ' ');
const KEPALA_DOKUMEN_RE = /^(?:Section|Topic)\s*:/i;

export function tanpaUlangan<T extends { content: string } & Partial<Pick<EvidenceDocument, 'model' | 'source' | 'document' | 'section'>>>(docs: readonly T[]): T[] {
  const rows = docs.map(d => d.content.split('\n').map(rapat).filter(Boolean));
  const bodies = rows.map(lines => lines.filter(line => !KEPALA_DOKUMEN_RE.test(line)).join('\n'));
  const judul = rows.map(lines => lines.filter(line => KEPALA_DOKUMEN_RE.test(line))
    .map(line => line.replace(/ - inti$/, '')).join('\n'));
  return docs.filter((_, i) => !bodies[i] || !bodies.some((other, j) => j !== i && judul[i] === judul[j]
    && docs[i].model === docs[j].model && docs[i].source === docs[j].source && docs[i].document === docs[j].document
    && docs[i].section === docs[j].section
    && (other.length > bodies[i].length || (other === bodies[i] && j < i))
    && `\n${other}\n`.includes(`\n${bodies[i]}\n`)));
}

export const assembleEvidence = (docs: readonly EvidenceDocument[]): string => docs.map(d => d.content).join('\n\n---\n\n');
export function weakestConfidence(values: Array<Confidence | undefined>): Confidence {
  if (!values.length || values.some(v => !v || v === 'unknown')) return 'unknown';
  if (values.includes('low')) return 'low';
  return values.includes('medium') ? 'medium' : 'high';
}
