import type { ManualFigureRef } from '../types';

export type FigureSegment = { kind: 'md'; text: string } | { kind: 'fig'; figures: ManualFigureRef[] };

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'onto', 'using', 'used', 'when', 'while', 'during', 'after', 'before',
  'gambar', 'urai', 'hal', 'langkah', 'foto', 'halaman', 'brosur', 'standard', 'optional', 'hidrolik', 'lembar', 'penuh', 'component',
  'layout', 'section', 'page', 'manual', 'others', 'other', 'general']);
const LEMAH = new Set(['valve', 'motor', 'pump', 'device', 'system', 'sensor', 'switch', 'cylinder', 'control', 'circuit', 'unit',
  'operation', 'outline', 'assembly', 'disassembly', 'removal', 'installation', 'structure', 'engine', 'pressure', 'electrical', 'hydraulic']);

const norm = (s: string) => ` ${s.toLowerCase().replace(/[^0-9a-z]+/g, ' ').trim()} `;

export function figureTokens(title: string): string[] {
  const inti = title
    .replace(/^(?:Foto|Halaman brosur):\s*/i, '')
    .replace(/\s+·\s+.*$/, '')
    .replace(/\s*\[\d+\/\d+\]/g, '')
    .replace(/\s+—\s+gambar urai.*$/i, '')
    .replace(/\(hal\.[^)]*\)/gi, '');
  return [...new Set(norm(inti).trim().split(' ').filter(w => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w)))];
}

function blocks(md: string): string[] {
  const out: string[] = [];
  let cur: string[] = [];
  let fence = false;
  for (const line of md.split('\n')) {
    if (/^\s*(?:```|~~~)/.test(line)) fence = !fence;
    if (!fence && !line.trim()) {
      if (cur.length) out.push(cur.join('\n'));
      cur = [];
      continue;
    }
    cur.push(line);
  }
  if (cur.length) out.push(cur.join('\n'));
  return out;
}

function skor(block: string, tokens: string[], langkah: string | null): number {
  const hay = norm(block);
  const ada = (w: string) => hay.includes(` ${w} `) || (w.length >= 4 && hay.includes(` ${w}s `));
  let s = tokens.reduce((n, w) => n + (ada(w) ? (LEMAH.has(w) ? 0.5 : 1) : 0), 0);
  for (let i = 0; i + 1 < tokens.length; i++) if (hay.includes(` ${tokens[i]} ${tokens[i + 1]} `)) s += 1;
  if (langkah && new RegExp(`(?:^|\\n)\\s*${langkah}[.)]\\s`).test(block)) s += 2;
  return s;
}

export function placeFigures(md: string, figures: ManualFigureRef[]): FigureSegment[] {
  const bs = blocks(md);
  const slot = new Map<number, ManualFigureRef[]>();
  const akhir: ManualFigureRef[] = [];
  for (const f of figures) {
    if (f.kind === 'photo' || bs.length < 2) { akhir.push(f); continue; }
    const tokens = figureTokens(f.title);
    const langkah = /\blangkah\s+(\d+)\b/i.exec(f.title)?.[1] ?? null;
    let best = -1, nilai = 0;
    bs.forEach((b, i) => {
      const s = skor(b, tokens, langkah);
      if (s > nilai) { nilai = s; best = i; }
    });
    if (best < 0 || nilai < 1.5) { akhir.push(f); continue; }
    if (/^#{1,6}\s/.test(bs[best]) && !bs[best].includes('\n') && best + 1 < bs.length) best += 1;
    while (best + 1 < bs.length && /^(?: {2,}|\t)\S/.test(bs[best + 1])) best++;
    if (best === bs.length - 1) { akhir.push(f); continue; }
    slot.set(best, [...(slot.get(best) ?? []), f]);
  }
  const out: FigureSegment[] = [];
  let buf: string[] = [];
  bs.forEach((b, i) => {
    buf.push(b);
    const fs = slot.get(i);
    if (fs) {
      out.push({ kind: 'md', text: buf.join('\n\n') }, { kind: 'fig', figures: fs });
      buf = [];
    }
  });
  if (buf.length) out.push({ kind: 'md', text: buf.join('\n\n') });
  if (akhir.length) out.push({ kind: 'fig', figures: akhir });
  return out;
}

export function uniqueFigures(...lists: Array<ManualFigureRef[] | undefined>): ManualFigureRef[] {
  const seen = new Set<string>();
  return lists.flatMap(l => l ?? []).filter(f => !seen.has(f.storagePath) && !!seen.add(f.storagePath));
}

export function citedFigure(label: string, figures: ManualFigureRef[]) {
  const source = label.replace(/^sumber\s*:\s*/i, '').trim().toLowerCase();
  const page = source.match(/^(.+?)[\s,·—–-]+(?:hal(?:aman)?|page|p)\.?\s*(\d+)\.?$/);
  if (!page) return;
  const matches = figures.filter(f => f.docName?.trim().toLowerCase() === page[1] && f.pageNum === Number(page[2]));
  return matches.length === 1 ? matches[0] : undefined;
}
