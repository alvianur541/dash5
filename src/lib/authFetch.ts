type Ambil = typeof fetch;

const JEDA_MASUK_MS = [2_000, 5_000];
const TOKEN_RE = /\/auth\/v1\/token\?(?:.*&)?grant_type=(password|refresh_token)\b/;

const tunggu = (ms: number, signal?: AbortSignal | null) => new Promise<void>(selesai => {
  const pewaktu = setTimeout(selesai, ms);
  signal?.addEventListener('abort', () => { clearTimeout(pewaktu); selesai(); }, { once: true });
});

export function buatAuthFetch(ambil: Ambil = (...a) => fetch(...a), jeda: number[] = JEDA_MASUK_MS): Ambil {
  return async (input, init) => {
    const jenis = TOKEN_RE.exec(input instanceof Request ? input.url : String(input))?.[1];
    let res = await ambil(input, init);
    if (!jenis || res.status !== 429) return res;
    if (jenis === 'refresh_token') return new Response(null, { status: 503 });
    for (const ms of jeda) {
      await tunggu(ms * (0.7 + Math.random() * 0.6), init?.signal);
      if (init?.signal?.aborted) return res;
      res = await ambil(input, init);
      if (res.status !== 429) return res;
    }
    return res;
  };
}
