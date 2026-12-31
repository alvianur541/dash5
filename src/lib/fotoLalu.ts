import type { Message } from '../types';

export interface InlinePhoto { mimeType: string; data: string }

const FOTO_RE = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/;
const MAKS_PESAN = 5;
const MAKS_HURUF = 600_000;

export function fotoLalu(messages: readonly Message[]): InlinePhoto | undefined {
  for (const m of messages.filter(x => x.role === 'user').slice(-MAKS_PESAN).reverse()) {
    const foto = m.attachments?.find(a => a.length <= MAKS_HURUF && FOTO_RE.test(a))?.match(FOTO_RE);
    if (foto) return { mimeType: foto[1], data: foto[2] };
  }
  return undefined;
}
