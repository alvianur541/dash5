import { UnitModel, Message, AgentEvent, ManualFigureRef } from '../types';
import { sanitizeFigures } from '../lib/figures';
import type { InlinePhoto } from '../lib/fotoLalu';
import { getAuthToken, refreshAuth } from './supabase';

const ASK_IDLE_TIMEOUT_MS = 130_000;
const RETRY_DELAY_MS = 700;
export const PROXY_URL = ((import.meta.env.VITE_VERTEX_PROXY_URL as string | undefined) ?? '/api').replace(/\/$/, '');

type ThinkLevel = 'low' | 'medium' | 'high';

const THINK_OVERRIDE: ThinkLevel | null = (() => {
  try {
    const v = new URLSearchParams(window.location.search).get('think')?.toLowerCase();
    return v === 'low' || v === 'medium' || v === 'high' ? v : null;
  } catch { return null; }
})();

const UJI_MODEL: boolean = (() => {
  try { return new URLSearchParams(window.location.search).get('uji') === '1'; } catch { return false; }
})();

export async function authHeaders(): Promise<Record<string, string>> {
  const token = await getAuthToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return headers;
}

const SIAP_JEDA_MS = 4 * 60_000;
const siapSampai = new Map<UnitModel, number>();

export async function siapkanUnit(model: UnitModel): Promise<void> {
  if (!navigator.onLine || Date.now() < (siapSampai.get(model) ?? 0)) return;
  siapSampai.set(model, Date.now() + SIAP_JEDA_MS);
  try {
    const headers = await authHeaders();
    if (!headers.Authorization) { siapSampai.delete(model); return; }
    const res = await fetch(`${PROXY_URL}/v1/siap?unit=${encodeURIComponent(model)}`, { headers });
    if (!res.ok) siapSampai.delete(model);
  } catch { siapSampai.delete(model); }
}

interface AskBody {
  model: UnitModel;
  userName: string;
  history: Message[];
  userInput: string;
  think?: ThinkLevel;
  uji?: boolean;
  attachments?: InlinePhoto[];
  previousPhoto?: InlinePhoto;
  sessionId?: string;
}

interface AskOptions {
  previousPhoto?: InlinePhoto;
  sessionId?: string;
  signal?: AbortSignal;
}


interface AIResponse {
  text: string;
  figures?: ManualFigureRef[];
  figureSuggestions?: ManualFigureRef[];
}

function orAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(new DOMException('Dibatalkan', 'AbortError'));
    if (signal.aborted) { stop(); return; }
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

async function ask(
  body: AskBody,
  onChunk: (text: string) => void,
  onAgentEvent: ((e: AgentEvent) => void) | undefined,
  cancel: AbortSignal | undefined,
): Promise<AIResponse> {
  const ctrl = new AbortController();
  const stop = () => ctrl.abort();
  cancel?.addEventListener('abort', stop);
  if (cancel?.aborted) stop();
  let idle = setTimeout(stop, ASK_IDLE_TIMEOUT_MS);
  const tick = () => { clearTimeout(idle); idle = setTimeout(stop, ASK_IDLE_TIMEOUT_MS); };
  const abortReason = () => (cancel?.aborted ? new DOMException('Dibatalkan', 'AbortError') : new Error('SERVER_DIAM'));

  let text = '';
  let figures: ManualFigureRef[] = [];
  let figureSuggestions: ManualFigureRef[] = [];
  let completed = false;
  let receivedFinal = false;
  let serverError: string | null = null;
  try {
    const send = async () => fetch(`${PROXY_URL}/v1/ask`, {
      method: 'POST', headers: await orAbort(authHeaders(), ctrl.signal), body: JSON.stringify(body), signal: ctrl.signal,
    });
    let res: Response;
    try {
      res = await send();
    } catch {
      if (ctrl.signal.aborted) throw abortReason();
      await new Promise(r => setTimeout(r, RETRY_DELAY_MS));
      if (ctrl.signal.aborted) throw abortReason();
      try {
        res = await send();
      } catch (e) {
        throw ctrl.signal.aborted ? abortReason() : e;
      }
    }
    if (res.status === 401 && await orAbort(refreshAuth().catch(() => false), ctrl.signal)) res = await send();
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.json())?.error ?? ''; } catch {}
      throw new Error(`Ask error ${res.status}${detail ? `: ${detail}` : ''}`);
    }
    if (!res.body) throw new Error('Ask response has no body');

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      let step: ReadableStreamReadResult<Uint8Array>;
      try {
        step = await reader.read();
      } catch (e) {
        if (!ctrl.signal.aborted) throw e;
        throw abortReason();
      }
      if (step.done) break;
      tick();
      buffer += decoder.decode(step.value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const raw = line.slice(6).trim();
        if (!raw) continue;
        let frame: any;
        try { frame = JSON.parse(raw); } catch { continue; }
        switch (frame.ev) {
          case 'text':
            if (frame.text) { text += frame.text; onChunk(frame.text); }
            break;
          case 'agent_event':
            if (frame.event && onAgentEvent) onAgentEvent(frame.event as AgentEvent);
            break;
          case 'figures':
            figures = sanitizeFigures(frame.figures);
            figureSuggestions = sanitizeFigures(frame.suggestions);
            break;
          case 'meta':
            if (typeof frame.full === 'string' && frame.full.trim()) {
              text = frame.full;
              receivedFinal = true;
            }
            break;
          case 'done':
            completed = true;
            break;
          case 'error':
            serverError = String(frame.message || 'Gagal memproses pertanyaan.');
            break;
        }
      }
    }
  } finally {
    clearTimeout(idle);
    cancel?.removeEventListener('abort', stop);
  }

  if (serverError) throw new Error(serverError);
  if (ctrl.signal.aborted) throw abortReason();
  if (!completed || !receivedFinal || !text.trim()) throw new Error('Stream terputus sebelum jawaban selesai.');
  return { text, ...(figures.length ? { figures } : {}), ...(figureSuggestions.length ? { figureSuggestions } : {}) };
}

export async function generateResponseStream(
  model: UnitModel,
  userName: string,
  history: Message[],
  userInput: string,
  onChunk: (text: string) => void,
  onAgentEvent?: (event: AgentEvent) => void,
  { sessionId, signal, previousPhoto }: AskOptions = {},
): Promise<AIResponse> {
  return ask(
    { model, userName, history, userInput, previousPhoto, think: THINK_OVERRIDE ?? undefined, uji: UJI_MODEL || undefined, sessionId },
    onChunk, onAgentEvent, signal,
  );
}

function fileToInline(file: File): Promise<{ mimeType: string; data: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result;
      if (typeof result !== 'string') { reject(new Error('FileReader result bukan string')); return; }
      const [, base64] = result.split(',');
      if (!base64) { reject(new Error('Invalid data URL — missing base64 payload')); return; }
      resolve({ mimeType: file.type, data: base64 });
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export async function generateResponse(
  model: UnitModel,
  userName: string,
  history: Message[],
  userInput: string,
  attachments: File[],
  onChunk: (text: string) => void,
  onAgentEvent?: (event: AgentEvent) => void,
  { sessionId, signal }: AskOptions = {},
): Promise<AIResponse> {
  const settled = await Promise.allSettled(attachments.map(fileToInline));
  const images = settled
    .filter((r): r is PromiseFulfilledResult<{ mimeType: string; data: string }> => r.status === 'fulfilled')
    .map(r => r.value);
  if (images.length === 0) return { text: 'Maaf, gagal membaca file gambar.' };

  return ask(
    { model, userName, history, userInput, attachments: images, think: THINK_OVERRIDE ?? undefined, uji: UJI_MODEL || undefined, sessionId },
    onChunk, onAgentEvent, signal,
  );
}
