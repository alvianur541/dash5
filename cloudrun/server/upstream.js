const { GOOGLE_RANK_MODEL, LOCATION, PROJECT_ID, UPSTREAM_429_BACKOFF_MS, UPSTREAM_429_RETRIES, VERTEX_API_KEY } = require('./config');

const { GoogleAuth } = require('google-auth-library');

const auth = new GoogleAuth({
  scopes: ['https://www.googleapis.com/auth/cloud-platform'],
});

async function getAccessToken() {
  const client = await auth.getClient();
  const { token } = await client.getAccessToken();
  return token;
}

const GLOBAL_MODEL_RE = /^gemini-(?:[3-9]|[1-9][0-9])(?:[.-]|$)|^gemini-[a-z]+$/;

const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();
const PROVIDER = (process.env.GEMINI_PROVIDER || '').toLowerCase() === 'apikey' && GEMINI_API_KEY ? 'apikey' : 'vertex';
const PROVIDER_DIMINTA = (process.env.GEMINI_PROVIDER || 'vertex').toLowerCase();
const APIKEY_TOLAK = new Set([401, 402, 403, 404]);

function apiKeyUpstream(model, { stream }) {
  const action = stream ? 'streamGenerateContent' : 'generateContent';
  const query  = stream ? '?alt=sse' : '';
  return {
    url: `https://generativelanguage.googleapis.com/v1beta/models/${model}:${action}${query}`,
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
    provider: 'apikey',
  };
}

function providerInfo() {
  return { aktif: PROVIDER, diminta: PROVIDER_DIMINTA, kunci: GEMINI_API_KEY ? 'ada' : 'tidak' };
}
const GEMINI4_RE = /^gemini-4-/;
const GEMINI4_LOCATION = ['us', 'eu', 'global'].includes(process.env.GEMINI4_LOCATION) ? process.env.GEMINI4_LOCATION : 'us';

function modelBase(model) {
  const loc = GEMINI4_RE.test(model) ? GEMINI4_LOCATION : 'global';
  return loc === 'global'
    ? `https://aiplatform.googleapis.com/v1beta1/projects/${PROJECT_ID}/locations/global`
    : `https://aiplatform.${loc}.rep.googleapis.com/v1/projects/${PROJECT_ID}/locations/${loc}`;
}

async function resolveUpstream(model, { stream, provider = PROVIDER } = {}) {
  if (provider === 'apikey' && GEMINI_API_KEY) return apiKeyUpstream(model, { stream });
  const action = stream ? 'streamGenerateContent' : 'generateContent';
  const query  = stream ? '?alt=sse' : '';

  if (GLOBAL_MODEL_RE.test(model)) {
    if (!PROJECT_ID) throw new Error('GOOGLE_CLOUD_PROJECT env var not set');
    const base = `${modelBase(model)}/publishers/google/models/${model}:${action}${query}`;
    if (VERTEX_API_KEY) {
      return {
        url: base,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': VERTEX_API_KEY },
      };
    }
    const token = await getAccessToken();
    return {
      url: base,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    };
  }

  if (!PROJECT_ID) throw new Error('GOOGLE_CLOUD_PROJECT env var not set');
  const token = await getAccessToken();
  return {
    url: `https://${LOCATION}-aiplatform.googleapis.com/v1/projects/${PROJECT_ID}`
       + `/locations/${LOCATION}/publishers/google/models/${model}:${action}${query}`,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  };
}

const STALL_MS_NONSTREAM     = 8_000;
const STALL_MS_EMBED         = 800;
const STALL_MS_INTENT        = 2_000;
const STALL_MS_INTENT_FOTO   = 4_500;
const STALL_MS_RANK          = 900;
const PAYLOAD_FOTO           = 200_000;

const envMs = (name, fallback, max) => Math.min(Math.max(Number(process.env[name]) || fallback, 1_000), max);
const STALL_MS_STREAM_CEPAT  = envMs('STALL_MS_STREAM_CEPAT', 3_500, 10_000);

const STALL_MS_STREAM_MIKIR  = envMs('STALL_MS_STREAM_MIKIR', 12_000, 20_000);

const STALL_MAX = 3;

const BATAS_TOTAL_MS = 60_000;

async function fetchAntiMacet(url, opts, signal, label, stallMs = STALL_MS_NONSTREAM, maxParallel = STALL_MAX) {
  if (signal && signal.aborted) throw new Error('Dibatalkan sebelum request');
  const ctrls = [];
  const timers = [];
  let selesai = false, jalan = 0, dikirim = 0, errTerakhir = null, ditolak = null;
  const batalSemua = () => { for (const c of ctrls) c.abort(); };
  if (signal) signal.addEventListener('abort', batalSemua);

  let menang = false;
  try {
    const res = await new Promise((resolve, reject) => {
      const tutup = (fn, nilai, menang) => {
        if (selesai) return;
        selesai = true;
        for (const t of timers) clearTimeout(t);
        for (const c of ctrls) if (c !== menang) c.abort();
        fn(nilai);
      };
      const lepasDitolak = () => tutup(resolve, ditolak.res, ditolak.ctrl);
      const kirim = () => {
        if (selesai || dikirim >= STALL_MAX || jalan + (ditolak ? 1 : 0) >= maxParallel) return;
        const ke = ++dikirim;
        jalan++;
        const ctrl = new AbortController();
        ctrls.push(ctrl);
        if (ke > 1) console.warn('[upstream] %s macet >%d dtk — kirim koneksi cadangan (%d/%d)',
          label, stallMs / 1000, ke, STALL_MAX);
        fetch(url, { ...opts, signal: ctrl.signal }).then(
          res => {
            if (res.status !== 429) return tutup(resolve, res, ctrl);
            jalan--;
            if (ditolak) ctrl.abort(); else ditolak = { res, ctrl };
            if (jalan === 0) return lepasDitolak();
            timers.push(setTimeout(lepasDitolak, stallMs));
          },
          err => {
            jalan--;
            errTerakhir = err;
            if (signal && signal.aborted) return tutup(reject, err);
            if (jalan === 0) {
              if (ditolak) lepasDitolak();
              else if (dikirim >= STALL_MAX) tutup(reject, err);
              else kirim();
            }
          },
        );
        if (ke < STALL_MAX) timers.push(setTimeout(kirim, stallMs));
      };
      timers.push(setTimeout(
        () => tutup(reject, errTerakhir || new Error('Upstream tidak menjawab')), BATAS_TOTAL_MS));
      kirim();
    });
    menang = true;
    return res;
  } finally {
    if (signal && !menang) signal.removeEventListener('abort', batalSemua);
  }
}

async function heliumStream(headers, payload, signal, requestId) {
  const batas = signal ?? AbortSignal.timeout(BATAS_TOTAL_MS);
  for (const loc of ['us', 'global']) {
    batas.throwIfAborted();
    const host = loc === 'us' ? 'aiplatform.us.rep.googleapis.com' : 'aiplatform.googleapis.com';
    const url = `https://${host}/v1/projects/${PROJECT_ID}/locations/${loc}/publishers/google/models/gemini-helium:streamGenerateContent?alt=sse`;
    const start = Date.now();
    const res = await fetch(url, { method: 'POST', headers, body: payload, signal: batas, redirect: 'error' });
    console.info('[helium] rid=%s location=%s status=%d header_ms=%d', requestId, loc, res.status, Date.now() - start);
    if (loc === 'global' || res.status !== 429) return res;
    await res.body?.cancel().catch(() => {});
  }
}

async function vertexFetch(model, body, { stream, signal, label, requestId = '-' }) {
  const tAuth = Date.now();
  const r0 = await resolveUpstream(model, { stream });
  const { provider } = r0;
  let { url, headers } = r0;
  const msAuth = Date.now() - tAuth;
  const payload = JSON.stringify(body);
  const tFetch = Date.now();
  const lvl = body && body.generationConfig && body.generationConfig.thinkingConfig
    ? body.generationConfig.thinkingConfig.thinkingLevel : undefined;
  const cariWeb = Array.isArray(body && body.tools) && body.tools.some(t => t && t.googleSearch);
  const mikirPanjang = lvl === 'medium' || lvl === 'high' || cariWeb;
  const stallMs = !stream
    ? (/flash-lite/i.test(model) ? (payload.length > PAYLOAD_FOTO ? STALL_MS_INTENT_FOTO : STALL_MS_INTENT) : STALL_MS_NONSTREAM)
    : (mikirPanjang ? STALL_MS_STREAM_MIKIR : STALL_MS_STREAM_CEPAT);
  const prioritas = h => {
    if (process.env.VERTEX_PRIORITY !== 'on' || model !== process.env.VERTEX_MODEL || !GLOBAL_MODEL_RE.test(model)) return;
    if (!stream && model !== 'gemini-helium') return;
    h['X-Vertex-AI-LLM-Request-Type'] = 'shared';
    h['X-Vertex-AI-LLM-Shared-Request-Type'] = 'priority';
  };
  if (provider !== 'apikey') prioritas(headers);
  const send = () => stream && model === 'gemini-helium' && headers['X-Vertex-AI-LLM-Shared-Request-Type'] === 'priority'
    ? heliumStream(headers, payload, signal, requestId)
    : fetchAntiMacet(url, { method: 'POST', headers, body: payload }, signal, label, stallMs, stream ? 2 : STALL_MAX);
  let upstream;
  let gagalKunci = '';
  try {
    upstream = await send();
    if (provider === 'apikey' && APIKEY_TOLAK.has(upstream.status)) {
      const teks = await upstream.text().catch(() => '');
      gagalKunci = `HTTP ${upstream.status} ${teks.slice(0, 160).replace(/\s+/g, ' ')}`;
    }
  } catch (err) {
    if (provider !== 'apikey' || (signal && signal.aborted)) throw err;
    gagalKunci = String((err && err.message) || err).slice(0, 160);
  }
  if (gagalKunci) {
    console.warn('[apikey] %s %s ditolak (%s) — pakai Vertex', label, model, gagalKunci);
    ({ url, headers } = await resolveUpstream(model, { stream, provider: 'vertex' }));
    prioritas(headers);
    upstream = await send();
  }
  const msFetch = Date.now() - tFetch;
  if (msAuth > 1000 || msFetch > 3000) {
    console.warn('[upstream] LAMBAT %s auth=%dms fetch=%dms status=%d', label, msAuth, msFetch, upstream.status);
  }
  for (let i = 0; !stream && upstream.status === 429 && i < UPSTREAM_429_RETRIES; i++) {
    const waitMs = UPSTREAM_429_BACKOFF_MS[i];
    console.warn(`Vertex 429 (${label}) — tunggu ${waitMs}ms lalu coba lagi (${i + 1}/${UPSTREAM_429_RETRIES})`);
    await new Promise(r => setTimeout(r, waitMs));
    if (signal && signal.aborted) break;
    upstream = await fetchAntiMacet(url, { method: 'POST', headers, body: payload }, signal, label, stallMs);
  }
  return upstream;
}

async function embedQuery(query, taskType = 'RETRIEVAL_QUERY', signal) {
  if (!PROJECT_ID) throw new Error('GOOGLE_CLOUD_PROJECT env var not set');
  const url =
    `https://${LOCATION}-aiplatform.googleapis.com/v1/projects/${PROJECT_ID}` +
    `/locations/${LOCATION}/publishers/google/models/gemini-embedding-001:predict`;
  const gToken = await getAccessToken();
  const tEmb = Date.now();
  const upstream = await fetchAntiMacet(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${gToken}` },
    body: JSON.stringify({
      instances: [{ content: query, task_type: taskType }],
      parameters: { outputDimensionality: 3072 },
    }),
  }, signal, '/v1/embed', STALL_MS_EMBED);
  const msEmb = Date.now() - tEmb;
  if (msEmb > 3000) console.warn('[upstream] LAMBAT /v1/embed fetch=%dms', msEmb);
  const raw = await upstream.text();
  let data = null;
  try { data = JSON.parse(raw); } catch {}
  if (!upstream.ok || !data) {
    console.error('Vertex embed error HTTP %d:', upstream.status, (data ? JSON.stringify(data) : raw).slice(0, 300));
    const e = new Error(`Embedding gagal (HTTP ${upstream.status})`);
    e.status = upstream.status; e.data = data;
    throw e;
  }
  const values = data?.predictions?.[0]?.embeddings?.values;
  if (!Array.isArray(values) || values.length !== 3072) throw new Error('Embedding: values invalid');
  return values;
}

const GOOGLE_RANK_TIMEOUT_MS = 3_500;

async function retryRank(fn) {
  try { return await fn(); } catch (err) {
    if (!(err.name === 'TimeoutError' || /timeout/i.test(err.message) || err.status >= 500)) throw err;
    console.warn('[rerank] Google %s — coba sekali lagi', err.status || 'timeout');
    return fn();
  }
}

function rankTitle(content) {
  const section = content.match(/^Section:[^\n]*/m)?.[0];
  if (section) return section.slice(0, 200);
  const chapter = content.match(/^Chapter:\s*([^\n]*)\nTopic:\s*([^\n]*)/m);
  return chapter ? `Section: ${chapter[1]} - ${chapter[2]}`.slice(0, 200) : '';
}

async function googleRerank(query, documents, topN, signal) {
  if (!PROJECT_ID) throw new Error('GOOGLE_CLOUD_PROJECT env var not set');
  const token = await getAccessToken();
  const records = documents.map((content, i) => {
    const title = rankTitle(content);
    return title ? { id: String(i), title, content } : { id: String(i), content };
  });
  return retryRank(async () => {
  if (signal && signal.aborted) throw new Error('Rerank dibatalkan');
  const batas = AbortSignal.timeout(GOOGLE_RANK_TIMEOUT_MS);
  const reqSignal = signal ? AbortSignal.any([batas, signal]) : batas;
  const upstream = await fetchAntiMacet(
    `https://discoveryengine.googleapis.com/v1/projects/${PROJECT_ID}/locations/global/rankingConfigs/default_ranking_config:rank`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'x-goog-user-project': PROJECT_ID },
      body: JSON.stringify({ model: GOOGLE_RANK_MODEL, query, topN, ignoreRecordDetailsInResponse: true, records }),
    }, reqSignal, 'rerank', STALL_MS_RANK).catch(err => { throw batas.aborted && !(signal && signal.aborted) ? batas.reason : err; });
  const data = await upstream.json().catch(() => { if (batas.aborted) throw batas.reason; return {}; });
  if (!upstream.ok) {
    const e = new Error(`Google rank ${upstream.status}: ${data?.error?.message?.slice(0, 160) ?? ''}`);
    e.status = upstream.status;
    throw e;
  }
  return (data.records || []).map(r => ({ index: Number(r.id), score: r.score ?? 0 }));
  });
}

module.exports = { STALL_MAX, providerInfo, retryRank, embedQuery, fetchAntiMacet, getAccessToken, googleRerank, resolveUpstream, vertexFetch };
