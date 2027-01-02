import type { Message } from '../types';

const AKHIRAN = 'PS|PI|RMI|HP[AB]?';
const POTONGAN_RE = new RegExp(String.raw`(?<![\w:.,-])(\d{4,7})(?:[\s-]*(${AKHIRAN}))?(?![\w-]|[.,]\d|\s*(?:jam|hours?|hm|km|kg|mm|cm|rpm|bar|psi|kpa|mpa|volt|liter|ltr|rb|ribu|juta|unit)\b)`, 'i');
const PN_RE = /\b(?=[A-Z0-9-]*\d{4})[A-Z0-9][A-Z0-9-]{6,21}\b/g;
const AKHIRAN_RE = new RegExp(String.raw`^([A-Z0-9-]*\d)-?(?:${AKHIRAN})$`);
const MAKS_KATA = 10;

export const pnTanpaAkhiran = (pn: string): string | null => AKHIRAN_RE.exec(pn.toUpperCase())?.[1] ?? null;

export function lengkapiPn(pesan: string, history: readonly Message[]): string {
  if (pesan.trim().split(/\s+/).length > MAKS_KATA) return pesan;
  const potongan = POTONGAN_RE.exec(pesan);
  const jawaban = history.at(-1)?.role === 'assistant' ? history.at(-1)!.content : '';
  if (!potongan || !jawaban) return pesan;
  const dasar = new Set((jawaban.match(PN_RE) ?? []).map(pn => pnTanpaAkhiran(pn) ?? pn)
    .filter(pn => pn.length > potongan[1].length && pn.replace(/-/g, '').endsWith(potongan[1])));
  if (dasar.size !== 1) return pesan;
  return pesan.replace(potongan[0], [...dasar][0] + (potongan[2] ?? '').toUpperCase());
}
