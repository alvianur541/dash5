import { deps } from './deps';
import { VRequest, clampThinking, addUsage, MODEL, MODEL_CHAIN, namaModel } from './vertex';

function collapseDegenerateLoops(text: string): string {
  let out = text;
  let prev = '';
  while (prev !== out) {
    prev = out;
    out = out
      .replace(/([^\n]{8,160}?[.!?…]\s*)(?:\1){3,}/g, '$1')
      .replace(/(^[^\n]{4,160}\n)(?:\1){3,}/gm, '$1');
  }
  return out;
}

const tunggu = (ms: number) => new Promise(r => setTimeout(r, ms));

const TAIL_LOOP_RE = /([^\n]{8,120}?[.!?…]\s*)(?:\1){5,}$/;

export const STREAM_CUT_NOTE =
  '\n\n> ⚠️ Jawaban terputus di tengah — koneksi ke AI sempat putus. Kirim ulang pertanyaanmu untuk jawaban lengkap.';
export const STREAM_HALT_NOTE =
  '\n\n> ⚠️ Jawaban terhenti sebelum selesai. Kirim ulang pertanyaanmu, atau ubah sedikit kalimatnya.';
export const STREAM_LONG_NOTE =
  '\n\n> ⚠️ Daftarnya terlalu panjang dan terpotong di sini. Ketik "lanjutkan", atau sebut section/komponen yang dicari supaya daftarnya lebih pendek.';

interface UsageMeta {
  trafficType?: string;
  vertexLocation?: string;
  promptTokenCount?: number; candidatesTokenCount?: number;
  thoughtsTokenCount?: number; cachedContentTokenCount?: number;
}

const SAKIT_MS = 5 * 60_000;
const sakitSampai = new Map<string, number>();
const kuotaPenuh = new Set<string>();
export function resetPemutus(): void { sakitSampai.clear(); kuotaPenuh.clear(); }
function tandaiSakit(model: string, sebab: string): void {
  if (!sakitSampai.has(model)) console.warn('[pemutus] %s ditandai sakit %d mnt (%s)', model, SAKIT_MS / 60_000, sebab);
  sakitSampai.set(model, Date.now() + SAKIT_MS);
  if (sebab === '429') kuotaPenuh.add(model);
  else kuotaPenuh.delete(model);
}
function urutanModel(): string[] {
  const now = Date.now();
  for (const [m, t] of sakitSampai) if (t <= now) { sakitSampai.delete(m); kuotaPenuh.delete(m); }
  const sehat = MODEL_CHAIN.filter(m => !sakitSampai.has(m));
  if (sehat.length === MODEL_CHAIN.length || !sehat.length) return [...MODEL_CHAIN];
  console.warn('[pemutus] lewati dulu %s → %s', MODEL_CHAIN.filter(m => sakitSampai.has(m)).join(','), sehat[0]);
  return [...sehat, ...MODEL_CHAIN.filter(m => sakitSampai.has(m))];
}

function catatSebab(sebab: string): void {
  try { const m = deps().meta; if (!m.fallbackSebab) m.fallbackSebab = sebab; } catch {}
}

function pastDeadline(): boolean {
  const at = deps().deadlineAt;
  return typeof at === 'number' && Date.now() > at - 5_000;
}

export function looksComplete(text: string): boolean {
  const t = text.trim();
  return t.length >= 300 || /[.!?…:)\]`|*_]$/.test(t);
}

export async function callProxyStream(
  body: VRequest,
  onChunk: (text: string) => void,
  enableGoogleSearch = false,
): Promise<string> {
  const STREAM_TIMEOUT_MS = 90_000;
  const FIRST_TOKEN_TIMEOUT_MS = 45_000;

  const MAX_ATTEMPT = Math.max(3, MODEL_CHAIN.length);
  let attempt = 0;
  let fullText = '';
  let modelUsed = MODEL;
  let usage: UsageMeta | null = null;
  const uji = deps().modelUji;
  const chain = uji ? [uji, ...urutanModel().filter(m => m !== uji)] : urutanModel();
  const heliumTrial = MODEL === 'gemini-helium' && process.env.VERTEX_PRIORITY === 'on';
  const modelAt = (n: number) => chain[Math.min(n - 1, chain.length - 1)];

  while (true) {
    attempt++;
    fullText = '';
    deps().meta.webSources = undefined;
    usage = null;
    modelUsed = modelAt(attempt);
    if (attempt === 1 && modelUsed !== MODEL) {
      try { deps().meta.fallbackTo = modelUsed; } catch {}
      catatSebab('pemutus');
    }
    if (attempt > 1) {
      console.warn('[fallback] percobaan %d → model %s', attempt, modelUsed);
      try { deps().meta.fallbackTo = modelUsed; } catch {}
    }
    let upstreamError: string | null = null;
    let quotaFull = false;
    let hardCut = false;
    let finishReason: string | null = null;

    const ctrl = new AbortController();
    const hardTimer = setTimeout(() => { hardCut = true; ctrl.abort(); }, STREAM_TIMEOUT_MS);

    let firstTokenSeen = false;
    let streamHidup    = false;
    const watchdog = setTimeout(() => {
      if (!streamHidup) {
        console.warn('[stream] %d dtk tanpa satu chunk pun — batalkan & ulang', FIRST_TOKEN_TIMEOUT_MS / 1000);
        ctrl.abort();
      }
    }, FIRST_TOKEN_TIMEOUT_MS);

    type Lane = {
      model: string;
      ctrl: AbortController;
      done: boolean;
      usage?: UsageMeta;
      sources?: Array<{ title?: string; uri?: string }>;
    };
    const lanes: Lane[] = [];
    const running: Promise<void>[] = [];
    let winner: Lane | null = null;
    const ambil = (lane: Lane) => {
      if (winner) return;
      winner = lane;
      sakitSampai.delete(lane.model);
      for (const l of lanes) if (l !== lane) l.ctrl.abort();
      if (lane.model !== modelUsed) {
        console.warn('[hedge] %s lebih dulu menjawab dari %s', lane.model, modelUsed);
        modelUsed = lane.model;
        try { deps().meta.fallbackTo = modelUsed; } catch {}
        catatSebab('hedge');
      }
    };
    const masihAdaLain = (lane: Lane) => !winner && lanes.some(l => l !== lane && !l.done && !l.ctrl.signal.aborted);
    const startLane = (m: string) => {
      const lane: Lane = { model: m, ctrl: new AbortController(), done: false };
      lanes.push(lane);
      if (ctrl.signal.aborted) lane.ctrl.abort();
      ctrl.signal.addEventListener('abort', () => lane.ctrl.abort());
      const stopped = new Promise<void>(resolve => lane.ctrl.signal.addEventListener('abort', () => resolve(), { once: true }));
      const request = clampThinking(body, m);
      const last = request.contents.at(-1);
      const tag = last?.parts.findIndex(p => 'text' in p && p.text.startsWith('[Teknisi:')) ?? -1;
      const payload = m !== MODEL && last?.role === 'user' && tag >= 0 ? {
        ...request, contents: [...request.contents.slice(0, -1), { ...last, parts: last.parts.map((p, i) =>
          i === tag && 'text' in p ? { ...p, text: p.text.replace(` | Model AI: ${namaModel(MODEL)} |`, ` | Model AI: ${namaModel(m)} |`) } : p) }],
      } : request;
      const task = deps().stream(payload, m, c => {
        if (lane.ctrl.signal.aborted || (winner && winner !== lane)) return;
        if (c.error && masihAdaLain(lane)) { lane.ctrl.abort(); return; }

        if (c.error) {
          if (c.code === 429 && !firstTokenSeen) { quotaFull = true; ctrl.abort(); return; }
          upstreamError = String(c.error);
          ctrl.abort();
          return;
        }
        if (c.live && !streamHidup) { streamHidup = true; clearTimeout(watchdog); }
        if (c.usageMetadata) lane.usage = c.usageMetadata;
        if (c.sources?.length) lane.sources = c.sources;
        if (c.text) ambil(lane);
        if (winner !== lane) return;
        usage = lane.usage ?? null;
        deps().meta.webSources = lane.sources;
        if (c.finishReason) finishReason = c.finishReason;
        if (c.text) {
          firstTokenSeen = true;
          fullText += c.text; onChunk(c.text);
          if (fullText.length > 400 && TAIL_LOOP_RE.test(fullText.slice(-800))) {
            console.warn('[stream] degenerate loop terdeteksi — stream dihentikan dini');
            ctrl.abort();
          }
        }
      }, { enableGoogleSearch, signal: lane.ctrl.signal }).then(
        () => { lane.done = true; },
        err => {
          lane.done = true;
          if (lane.ctrl.signal.aborted || masihAdaLain(lane)) return;
          if (!ctrl.signal.aborted) upstreamError = (err as Error)?.message ?? 'Stream gagal';
        },
      );
      running.push(Promise.race([task, stopped]));
    };
    const alternatif = chain.filter(m => m !== modelUsed && !(heliumTrial && attempt > 1 && m === MODEL));
    const cadangan = alternatif.find(m => !sakitSampai.has(m)) ?? alternatif.find(m => !kuotaPenuh.has(m));
    const lvl = clampThinking(body, modelUsed).generationConfig?.thinkingConfig?.thinkingLevel;
    const fast = lvl === 'low' || lvl === 'minimal';
    const hedgeMs = Number(process.env.HEDGE_MS) || (!fast ? 20_000 : enableGoogleSearch ? 10_000 : 7_500);
    const hedgeTimer = cadangan ? setTimeout(() => {
      if (!winner && !ctrl.signal.aborted && !lanes[0]?.done && !pastDeadline()) {
        console.warn('[hedge] %s belum menjawab %d dtk — kirim %s paralel', modelUsed, hedgeMs / 1000, cadangan);
        const meta = deps().meta;
        meta.hedgesStarted = (meta.hedgesStarted ?? 0) + 1;
        startLane(cadangan);
      }
    }, hedgeMs) : null;

    try {
      startLane(modelUsed);
      for (let n = 0; n !== running.length;) { n = running.length; await Promise.all(running); }
    } finally {
      if (hedgeTimer) clearTimeout(hedgeTimer);
      clearTimeout(watchdog);
      clearTimeout(hardTimer);
    }

    if (deps().aborted?.()) throw new Error('DIBATALKAN_KLIEN');

    if (quotaFull) {
      if (attempt < MAX_ATTEMPT && !pastDeadline()) {
        console.warn('[fallback] %s 429 (kapasitas penuh) — pindah model', modelUsed);
        catatSebab('429');
        if (!heliumTrial || modelUsed !== MODEL) tandaiSakit(modelUsed, '429');
        continue;
      }
      throw new Error('KUOTA_PENUH');
    }

    if (hardCut && fullText.trim()) {
      console.warn('[stream] batas %d dtk tercapai setelah %d huruf — jawaban dipotong', STREAM_TIMEOUT_MS / 1000, fullText.trim().length);
      fullText += STREAM_CUT_NOTE;
      onChunk(STREAM_CUT_NOTE);
      break;
    }

    if (upstreamError) {
      if (fullText.trim()) {
        console.warn('[stream] upstream error setelah sebagian teks:', upstreamError);
        fullText += STREAM_CUT_NOTE;
        onChunk(STREAM_CUT_NOTE);
        break;
      }
      if (attempt < MAX_ATTEMPT && !pastDeadline()) {
        console.warn('[stream] upstream gagal (%s) — percobaan %d/%d, pindah model', upstreamError, attempt, MAX_ATTEMPT);
        catatSebab('error');
        if (!heliumTrial || modelUsed !== MODEL) await tunggu(300);
        continue;
      }
      throw new Error(`Stream terputus: ${upstreamError}`);
    }

    const canRetry = attempt < MAX_ATTEMPT && !pastDeadline();
    if (!firstTokenSeen && !fullText.trim() && canRetry) {
      console.warn('[stream] tak ada token sama sekali — percobaan %d/%d, pindah model', attempt, MAX_ATTEMPT);
      catatSebab('hang');
      if (!heliumTrial || modelUsed !== MODEL) {
        tandaiSakit(modelUsed, 'hang');
        await tunggu(300);
      }
      continue;
    }
    if (!finishReason && fullText.trim()) {
      if (canRetry) {
        console.warn('[stream] jawaban sepotong (%d huruf, tanpa finishReason) — percobaan %d/%d, ulangi', fullText.trim().length, attempt, MAX_ATTEMPT);
        catatSebab('sepotong');
        onChunk('\n\n');
        await tunggu(attempt * 900);
        continue;
      }
      console.warn('[stream] jawaban tetap terputus setelah %d percobaan (%d huruf) — beri catatan', attempt, fullText.trim().length);
      fullText += STREAM_CUT_NOTE;
      onChunk(STREAM_CUT_NOTE);
      break;
    }
    if (finishReason === 'MAX_TOKENS') {
      console.warn('[stream] finishReason=MAX_TOKENS setelah %d huruf — batas panjang, tidak diulang', fullText.trim().length);
      fullText += STREAM_LONG_NOTE;
      onChunk(STREAM_LONG_NOTE);
    } else if (finishReason && finishReason !== 'STOP') {
      if (canRetry) {
        console.warn('[stream] finishReason=%s setelah %d huruf — percobaan %d/%d, ulangi', finishReason, fullText.trim().length, attempt, MAX_ATTEMPT);
        catatSebab('finish');
        if (fullText) onChunk('\n\n');
        await tunggu(attempt * 900);
        continue;
      }
      console.warn('[stream] finishReason=%s tetap setelah %d percobaan — beri catatan', finishReason, attempt);
      fullText += STREAM_HALT_NOTE;
      onChunk(STREAM_HALT_NOTE);
    }
    break;
  }

  const u = usage as UsageMeta | null;
  addUsage(u?.promptTokenCount, u?.candidatesTokenCount, u?.thoughtsTokenCount, u?.cachedContentTokenCount, modelUsed, u?.trafficType, u?.vertexLocation);
  if (modelUsed === 'gemini-helium') console.info('[vertex-tier] model=%s tier=%s', modelUsed, u?.trafficType ?? 'unknown');
  const inp = u?.promptTokenCount ?? 0;
  const cache = u?.cachedContentTokenCount ?? 0;
  deps().meta.modelUsed = modelUsed;
  console.info('[tokens] model=%s think=%s%s in=%d (prompt-cache %d%%) out=%d thinking=%d',
    modelUsed, clampThinking(body, modelUsed).generationConfig?.thinkingConfig?.thinkingLevel,
    deps().thinkOverride ? ' (override, cache jawaban dilewati)' : '',
    inp, inp ? Math.round((cache / inp) * 100) : 0,
    u?.candidatesTokenCount ?? 0, u?.thoughtsTokenCount ?? 0);
  return collapseDegenerateLoops(fullText);
}
