import type { Message, ManualFigureRef } from './types';
import type { Lang } from './templates';

// A change of case is explicit. Never infer it from an assistant's suggestion.
const boundary = /^\s*(?:kasus baru|keluhan baru|ganti unit|pindah unit|unit lain|new case|different machine|switch machine)\b(?!\s*\?)/i;
export function currentCase(history: Message[], input: string): Message[] {
  if (boundary.test(input)) return [];
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].role === 'user' && boundary.test(history[i].content)) return history.slice(i);
  }
  return history;
}

export type FaultHit = { code: string; found: boolean; content: string; failed?: boolean; uncertain?: boolean };
export function classifyFaults(codes: string[], results: PromiseSettledResult<FaultHit>[]) {
  const found: FaultHit[] = [], missing: string[] = [], failed: string[] = [], uncertain: string[] = [];
  codes.forEach((code, i) => {
    const r = results[i];
    if (!r || r.status === 'rejected' || r.value.code !== code || r.value.failed) failed.push(code);
    else if (r.value.uncertain) uncertain.push(code);
    else if (!r.value.found || !r.value.content.trim()) missing.push(code);
    else found.push(r.value);
  });
  return { found, missing, failed, uncertain };
}

export function faultNotice(batch: ReturnType<typeof classifyFaults>, lang: Lang) {
  const en = lang === 'en';
  return [
    batch.failed.length && (en ? 'Manual lookup failed. Please retry' : 'Pencarian manual gagal. Silakan coba lagi'),
    batch.uncertain.length && (en ? 'Insufficient evidence. Confirm code and model' : 'Bukti belum cukup. Konfirmasi kode dan model unit'),
    batch.missing.length && (en ? 'No matching manual entry found' : 'Belum ditemukan di manual unit ini'),
  ].map((label, i) => label ? label + ': ' + [batch.failed, batch.uncertain, batch.missing][i].join(', ') + '.' : '').filter(Boolean).join('\n');
}

// Ignore layout spaces around separators, never drop the prefix, suffix or leading zeroes.
export function mentionsCode(text: string, code: string): boolean {
  const clean = (s: string) => s.toUpperCase()
    .replace(/\b([A-Z]{1,3})[ \t]*:[ \t]*(?=\d)/g, '$1:')
    .replace(/(\d)[ \t]*-[ \t]*(?=[0-9])/g, '$1-');
  const needle = clean(code.trim());
  if (!/^[A-Z0-9:/ -]{2,32}$/.test(needle)) return false;
  const pattern = needle.replace(/^([A-Z]{1,3})(?:[ \t]+|:)(?=\d)/, '$1(?:[ \\t]+|:)');
  return new RegExp('(?:^|[^A-Z0-9/:-])' + pattern + '(?![A-Z0-9/-]|:[0-9])').test(clean(text));
}

export function relatedDiagram(refs: ManualFigureRef[], code: string) {
  const exact = refs.filter(f => f.kind !== 'photo' && f.kind !== 'exploded' &&
    f.pageNum > 0 && f.docName && mentionsCode(f.title, code));
  return exact.length === 1 ? exact : [];
}
