const express = require('express');

const { setGlobalDispatcher, Agent } = require('undici');

setGlobalDispatcher(new Agent({
  keepAliveTimeout: 30_000,
  keepAliveMaxTimeout: 30_000,
  connect: { timeout: 10_000 },
}));

const orch = require('./dist/orchestrator.cjs');
const { rateLimit, securityHeaders, verifyToken } = require('./server/auth');
const { ALLOWED_MODELS, BASE64_RE, HISTORY_MAX_CHARS, HISTORY_MAX_MSG, IMAGE_MAX_BYTES, IMAGE_MIME_ALLOWED, REQUEST_DEADLINE_MS, UPSTREAM_TIMEOUT_MS, imageMagicMatches } = require('./server/config');
const { GOOGLE_AKTIF, alamatData, alamatUtama, kepalaData } = require('./server/alamat-data');
const { _stat, catatLive, catatPemakaian, catatStat, registerMetrics, ringkasTanya } = require('./server/observability');
const { embedQuery, getAccessToken, googleRerank, vertexFetch } = require('./server/upstream');
const registerTranscribe = require('./server/transcribe');

const ASK_MODELS = new Set(orch.UNIT_MODELS);

const FIGURES_ON = process.env.ENABLE_MANUAL_FIGURES === 'true';
const FIGURES_MODELS = new Set((process.env.MANUAL_FIGURES_MODELS ?? 'ZX200-5G,ZX48U-5A,ZX138MF-5G,ZX65USB-5A,ZW140,KCM 60ZV').split(',').map(s => s.trim()).filter(Boolean));
const FIGURES_AUTO_ON_PN = process.env.MANUAL_FIGURES_AUTO_ON_PN === 'true';
const FIGURES_AUTO = process.env.MANUAL_FIGURES_AUTO !== 'false';

const WEB_EXCLUDE_DOMAINS = (process.env.WEB_EXCLUDE_DOMAINS
  ?? 'scribd.com,slideshare.net,studocu.com,manualslib.com,heavyequipmentforums.com,reddit.com,quora.com,youtube.com,facebook.com,instagram.com,tiktok.com,pinterest.com,alibaba.com,aliexpress.com,ebay.com,amazon.com,tokopedia.com,shopee.co.id,bukalapak.com')
  .split(',').map(s => s.trim().toLowerCase()).filter(Boolean);

const UJI_MODEL = /^[a-z0-9.-]{3,60}$/.test(process.env.UJI_MODEL || '') ? process.env.UJI_MODEL : '';
const UJI_MODEL_USERS = new Set((process.env.UJI_MODEL_USERS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean));

const app = express();
let requestCount = 0;

const BIG_BODY_PATHS = new Set(['/v1/transcribe', '/v1/ask']);

const smallJson = express.json({ limit: '1mb' });

const bigJson   = express.json({ limit: '20mb' });

securityHeaders(app);

if (GOOGLE_AKTIF) require('./server/google').pasangGoogle(app);

app.use((req, res, next) => (BIG_BODY_PATHS.has(req.path) ? next() : smallJson(req, res, next)));

app.get('/health', (_req, res) => res.json({ status: 'ok' }));
app.get('/v1/live/access', verifyToken, rateLimit, (req, res) => res.json({
  allowed: process.env.LIVE_VOICE_ENABLED === 'true' && require('./server/live-voice').liveAllowed(req.authUser.id),
}));

registerMetrics(app);

registerTranscribe(app, { verifyToken, rateLimit, bigJson });

const { PostgrestClient } = require('@supabase/postgrest-js');
const { antreanDb, buatFetchAntre } = require('./server/antrean-db');
const { simpananDb } = require('./server/simpanan-db');
const { korpusDb } = require('./server/korpus');

function sesiTeknisi(token) {
  const antre = buatFetchAntre(antreanDb, { tunda: 10_000 });
  return { token, ambil: antre.fetch };
}

function pembacaKorpus(req) {
  if (req.authUser.audience !== 'technician' || alamatData(req.authToken) !== alamatUtama()) return null;
  const sesi = sesiTeknisi(req.authToken);
  return (url, opsi, selama) => korpusDb.jawabTunggu(url, opsi, sesi, selama);
}

function pembacaManual(req) {
  return req.authUser.audience === 'technician' && alamatData(req.authToken) === alamatUtama() ? korpusDb.manual : () => null;
}

function sseWrite(res, event, payload) {
  if (res.writableEnded) return;
  res.write(`data: ${JSON.stringify({ ev: event, ...payload })}\n\n`);
}

async function vertexStreamParsed(model, body, onChunk, signal, requestId) {
  const t0 = Date.now();
  let tHeader = 0, tChunk1 = 0;
  const upstream = await vertexFetch(model, body, { stream: true, signal, label: '/v1/ask', requestId });
  tHeader = Date.now() - t0;
  if (!upstream.ok) {
    const errText = await upstream.text();
    let reason = '', message = '';
    try { const e = JSON.parse(errText).error; reason = e.status || ''; message = e.message || ''; } catch {}
    console.error('[upstream] %s HTTP %d %s: %s', model, upstream.status, reason, (message || errText).slice(0, 160).replace(/\s+/g, ' '));
    onChunk({ error: `Upstream ${upstream.status} ${reason}`.trim(), code: upstream.status });
    return;
  }
  const usHelium = model === 'gemini-helium' && upstream.url?.startsWith('https://aiplatform.us.rep.googleapis.com/');
  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!tChunk1) {
        tChunk1 = Date.now() - t0;
        console.info('[vertex-stream] rid=%s model=%s header=%dms chunk1=%dms', requestId, model, tHeader, tChunk1);
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const jsonStr = line.slice(6).trim();
        if (!jsonStr || jsonStr === '[DONE]') continue;
        let json;
        try { json = JSON.parse(jsonStr); } catch { continue; }
        if (json.error) { onChunk({ error: String(json.error.message || json.error), code: json.error.code }); return; }
        const cand = json.candidates && json.candidates[0];
        if (cand && cand.finishReason && cand.finishReason !== 'STOP') {
          console.warn('[vertex-stream] finishReason=%s', cand.finishReason);
        }
        if (json.promptFeedback && json.promptFeedback.blockReason) {
          console.warn('[vertex-stream] blockReason=%s', json.promptFeedback.blockReason);
        }
        const parts = (cand && cand.content && cand.content.parts) || [];
        const text = parts.filter(p => p.text && !p.thought).map(p => p.text).join('');
        const gm = cand && cand.groundingMetadata;
        const sources = gm && Array.isArray(gm.groundingChunks)
          ? gm.groundingChunks.filter(g => g && g.web).map(g => ({ title: g.web.title, uri: g.web.uri })) : undefined;
        if (gm && Array.isArray(gm.webSearchQueries) && gm.webSearchQueries.length) {
          console.info('[web] rid=%s cari=%s', requestId, JSON.stringify(gm.webSearchQueries).slice(0, 300));
        }
        if (usHelium && json.usageMetadata) json.usageMetadata.vertexLocation = 'us';
        onChunk({ text, usageMetadata: json.usageMetadata, live: true, finishReason: cand && cand.finishReason, sources });
      }
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}

const sedangSiap = new Set();
app.get('/v1/siap', verifyToken, async (req, res) => {
  const unit = String(req.query.unit || '');
  if (!ASK_MODELS.has(unit)) return res.status(400).json({ error: 'Model unit tidak dikenal' });
  const alamat = alamatData(req.authToken);
  if (req.authUser.audience !== 'technician' || !alamat || alamat !== alamatUtama() || sedangSiap.has(unit)) return res.sendStatus(204);
  sedangSiap.add(unit);
  const t0 = Date.now();
  let siap = false;
  try {
    const gambar = FIGURES_ON && FIGURES_MODELS.has(unit);
    siap = (await korpusDb.siapkan(unit, sesiTeknisi(req.authToken), gambar)).every(Boolean);
    const antre = buatFetchAntre(antreanDb, { mulai: t0 + 10_000, korpus: pembacaKorpus(req) });
    const supabase = new PostgrestClient(`${alamat}/rest/v1`, {
      headers: kepalaData(req.authToken),
      fetch: antre.fetch,
    });
    await orch.runWithDeps({ supabase, manual: pembacaManual(req), audience: 'technician', usage: orch.newUsage(), meta: {} }, () => orch.siapkanUnit(unit, gambar));
    if (Date.now() - t0 > 500) console.info('[siap] %s %dms', unit, Date.now() - t0);
  } catch (err) {
    siap = false;
    console.warn('[siap] %s gagal: %s', unit, err.message);
  } finally {
    sedangSiap.delete(unit);
  }
  res.sendStatus(siap ? 204 : 503);
});

const FOTO_LALU_MAKS_HURUF = 600_000;
function bacaFotoLalu(a) {
  if (!a || typeof a.mimeType !== 'string' || typeof a.data !== 'string' || a.data.length > FOTO_LALU_MAKS_HURUF) return null;
  return IMAGE_MIME_ALLOWED.has(a.mimeType) && BASE64_RE.test(a.data) && imageMagicMatches(a.mimeType, a.data) ? { mimeType: a.mimeType, data: a.data } : null;
}

app.post('/v1/ask', verifyToken, rateLimit, bigJson, async (req, res) => {
  const b = req.body || {};
  const unit = typeof b.model === 'string' ? b.model : '';
  if (!ASK_MODELS.has(unit)) return res.status(400).json({ error: 'Model unit tidak dikenal' });
  const alamat = alamatData(req.authToken);
  if (!alamat) return res.status(503).json({ error: 'Database belum dikonfigurasi' });

  const rawName = (req.authUser.user_metadata && typeof req.authUser.user_metadata.display_name === 'string' && req.authUser.user_metadata.display_name.trim())
    || (typeof b.userName === 'string' ? b.userName : '');
  const userName = rawName.replace(/[^\p{L}\p{N} .'-]/gu, '').trim().slice(0, 40) || 'Teknisi';
  const akun = (req.authUser.email || '').split('@')[0].replace(/[^\w.+-]/g, '').slice(0, 64) || req.authUser.id;
  const history  = (Array.isArray(b.history) ? b.history.slice(-HISTORY_MAX_MSG) : [])
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map(m => ({ role: m.role, content: m.content.slice(0, HISTORY_MAX_CHARS) }));
  const think    = ['low', 'medium'].includes(b.think) ? b.think : null;
  const modelUji = b.uji === true && UJI_MODEL && UJI_MODEL_USERS.has(akun.toLowerCase()) ? UJI_MODEL : null;
  const rawImages = Array.isArray(b.attachments) ? b.attachments.slice(0, 1) : [];
  const images = [];
  for (const a of rawImages) {
    if (!a || typeof a.mimeType !== 'string' || typeof a.data !== 'string') continue;
    const mime = a.mimeType.split(';')[0].trim().toLowerCase();
    if (!IMAGE_MIME_ALLOWED.has(mime)) return res.status(415).json({ error: `Format gambar tidak didukung: ${mime}` });
    if (!BASE64_RE.test(a.data)) return res.status(400).json({ error: 'Data gambar bukan base64' });
    const decodedBytes = Math.floor(a.data.replace(/\s/g, '').length * 3 / 4);
    if (decodedBytes > IMAGE_MAX_BYTES) return res.status(413).json({ error: `Gambar terlalu besar (${Math.round(decodedBytes / 1048576)} MB, maks ${IMAGE_MAX_BYTES / 1048576} MB)` });
    if (!imageMagicMatches(mime, a.data)) return res.status(415).json({ error: 'Isi gambar tidak cocok dengan formatnya' });
    images.push({ mimeType: mime, data: a.data });
  }

  const fotoLalu = images.length ? null : bacaFotoLalu(b.previousPhoto);

  const userInput = typeof b.userInput === 'string' ? b.userInput : '';
  if (userInput.length > HISTORY_MAX_CHARS) return res.status(413).json({ error: `Pertanyaan terlalu panjang (maks ${HISTORY_MAX_CHARS} karakter)` });
  if (!userInput.trim() && images.length === 0) {
    return res.status(400).json({ error: 'userInput atau attachments wajib diisi' });
  }

  const requestId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  const ctrl = new AbortController();
  res.on('close', () => { if (!res.writableFinished) ctrl.abort(); });
  const deadlineAt = Date.now() + REQUEST_DEADLINE_MS;
  let deadlineHit = false;
  const deadlineTimer = setTimeout(() => { deadlineHit = true; ctrl.abort(); }, REQUEST_DEADLINE_MS);

  const antre = buatFetchAntre(antreanDb, { signal: ctrl.signal, simpanan: req.authUser.audience === 'technician' ? simpananDb : null, korpus: pembacaKorpus(req),
    onAntre: menunggu => sseWrite(res, 'agent_event', { event: { type: 'thinking', message: menunggu ? 'Sebentar, sedang antre…' : 'Antrean selesai' } }) });
  const supabase = new PostgrestClient(`${alamat}/rest/v1`, {
    headers: kepalaData(req.authToken),
    fetch: antre.fetch,
  });

  const deps = {
    requestId,
    supabase,
    manual: pembacaManual(req),
    antreGambarMs: antre.antreGambarMs,
    ramai: antre.ramai,
    thinkOverride: think,
    modelUji,
    langHint: ['id', 'en'].includes(b.lang) ? b.lang : undefined,
    fotoLalu,
    audience: req.authUser.audience === 'technician' ? 'technician' : 'customer',
    figures: { photoFault: FIGURES_ON && process.env.PHOTO_FAULT_FIGURES === 'true' && images.length > 0 && b.source !== 'live' && FIGURES_MODELS.has(unit),
      unavailable: FIGURES_ON && b.source !== 'live' && !FIGURES_MODELS.has(unit), enabled: FIGURES_ON && (b.source !== 'live' || (process.env.LIVE_MANUAL_FIGURES === 'true' && req.authUser.audience === 'technician')) && images.length === 0 && FIGURES_MODELS.has(unit), autoOnPn: FIGURES_AUTO_ON_PN, auto: FIGURES_AUTO },
    usage: orch.newUsage(),
    meta: {},
    deadlineAt,
    aborted: () => ctrl.signal.aborted,
    embed: (text) => embedQuery(text, 'RETRIEVAL_QUERY', ctrl.signal),
    webPrice: (pn) => orch.fetchHexParts(pn, ctrl.signal),
    rerank: async (query, documents, topN) => {
      try {
        return { results: await googleRerank(query, documents, topN, ctrl.signal), source: 'google' };
      } catch (err) {
        console.warn('[rerank] Google gagal (%s)', err.message);
        return { results: [], error: err.message || 'Rerank gagal' };
      }
    },
    generate: async (body, model, enableGoogleSearch) => {
      if (!ALLOWED_MODELS.has(model) && model !== orch.INTENT_MODEL && model !== modelUji) throw new Error(`Model tidak diizinkan: ${model}`);
      const payload = { ...body };
      if (enableGoogleSearch) payload.tools = [...(payload.tools || []), { googleSearch: {} }];
      const callCtrl = new AbortController();
      const timer = setTimeout(() => callCtrl.abort(), UPSTREAM_TIMEOUT_MS);
      const signal = AbortSignal.any([callCtrl.signal, ctrl.signal]);
      try {
        const upstream = await vertexFetch(model, payload, { stream: false, signal, label: '/v1/ask' });
        const raw = await upstream.text();
        let data = null;
        try { data = JSON.parse(raw); } catch {}
        if (!upstream.ok || !data) throw new Error(`Vertex AI error ${upstream.status}: ${(data ? JSON.stringify(data) : raw).slice(0, 300)}`);
        return data;
      } finally { clearTimeout(timer); }
    },
    stream: async (body, model, onChunk, opts = {}) => {
      if (!ALLOWED_MODELS.has(model) && model !== orch.INTENT_MODEL && model !== modelUji) throw new Error(`Model tidak diizinkan: ${model}`);
      const payload = { ...body };
      const saring = opts.enableGoogleSearch && WEB_EXCLUDE_DOMAINS.length > 0;
      if (opts.enableGoogleSearch) payload.tools = [...(payload.tools || []), { googleSearch: saring ? { exclude_domains: WEB_EXCLUDE_DOMAINS } : {} }];
      const signal = opts.signal ? AbortSignal.any([opts.signal, ctrl.signal]) : ctrl.signal;
      await vertexStreamParsed(model, payload, onChunk, signal, requestId);
    },
  };

  const tMulai = Date.now();
  orch.instrumentDeps(deps);
  const processFirstRequest = requestCount++ === 0;
  let ttft = 0;
  const onChunk = (text) => {
    if (!ttft) { ttft = Date.now() - tMulai; void orch.stage('first_text', async () => {}); }
    sseWrite(res, 'text', { text });
  };
  const onEvent = (event) => sseWrite(res, 'agent_event', { event });

  try {
    const answer = await orch.runWithDeps(deps, () => orch.stage('request', async () => {
      if (images.length > 0) {
        return orch.generateResponse(unit, userName, history, userInput, images, onChunk, onEvent);
      }
      return orch.generateResponseStream(unit, userName, history, userInput, onChunk, onEvent);
    }, { process_first_request: processFirstRequest }));
    const totalMs = Date.now() - tMulai;
    const m = deps.meta;
    const tahap = orch.ringkasTahap(m.stages);
    const tunggu = Object.entries(antre.tungguMs()).map(([nama, ms]) => [nama, Math.round(ms)]);
    tahap.unshift(...tunggu.filter(([, ms]) => ms >= 100).map(([nama, ms]) => `t:${nama}:${ms}`));
    console.info('[timings] %s', JSON.stringify({ rid: requestId, auth_ms: req.authMs, ttft_ms: ttft,
      total_ms: totalMs, hedge_started: m.hedgesStarted ?? 0, hedge_won: m.fallbackSebab === 'hedge',
      grounding_unknown: m.groundingUnknown, figure_count: m.figures?.length ?? 0, tunggu: { ...Object.fromEntries(tunggu), gambar: Math.round(antre.antreGambarMs()) }, tahap }));
    const jawabanAkhir = modelUji && answer ? `${answer.trimEnd()}\n\nModel uji: ${m.modelUsed || '-'} · huruf pertama ${(ttft / 1000).toFixed(1)} dtk · selesai ${(totalMs / 1000).toFixed(1)} dtk` : answer;
    const biaya = deps.usage.cost || 0;
    console.info(
      '[ask] rid=%s user=%s unit=%s q="%s" route=%s conf=%s model=%s ' +
      'ttft=%d rag=%d rerank=%d total=%d in=%d out=%d calls=%d cost=%s%s%s',
      requestId, akun, unit, ringkasTanya(userInput, images.length),
      m.route || '-', m.confidence || '-', m.modelUsed || orch.MODEL,
      ttft, m.msRag || 0, m.msRerank || 0, totalMs,
      deps.usage.input, deps.usage.output, deps.usage.calls,
      biaya.toFixed(5),
      (m.degraded ? ' degraded=1' : '') + (m.figureTrigger ? ` figs=${m.figureTrigger}` : ''),
      m.fallbackTo ? ` fallback=${m.fallbackTo}${m.fallbackSebab ? `(${m.fallbackSebab})` : ''}` : '');
    catatPemakaian(req, {
      requestId, userName, unit, usage: deps.usage, meta: m, tahap,
      ttft, totalMs, biaya, sessionId: typeof b.sessionId === 'string' ? b.sessionId.slice(0, 100) : null, source: b.source === 'live' ? 'live' : undefined,
    });
    catatStat(_stat.req, {
      t: Date.now(), ttft, total: totalMs, rag: m.msRag || 0, rerank: m.msRerank || 0, unit, route: m.route || '-',
      in: deps.usage.input, out: deps.usage.output,
      cost: biaya, fallback: !!m.fallbackTo, sebabFallback: m.fallbackSebab || null, degraded: m.degraded === true,
      groundingUnknown: m.groundingUnknown || 0,
    });
    const usulGambar = Array.isArray(m.figureSuggestions) ? m.figureSuggestions : [];
    if ((Array.isArray(m.figures) && m.figures.length) || usulGambar.length) sseWrite(res, 'figures', { figures: m.figures || [], suggestions: usulGambar });
    const fotoPart = orch.fotoDiJawaban(m.partPhotos, jawabanAkhir);
    sseWrite(res, 'meta', {
      usage: deps.usage,
      model: deps.meta.modelUsed || orch.MODEL,
      cacheable: deps.meta.cacheable === true && !modelUji,
      full: orch.plainCopy(jawabanAkhir),
      ...(fotoPart.length ? { partPhotos: fotoPart } : {}),
    });
  } catch (err) {
    if (ctrl.signal.aborted && !deadlineHit) {
      console.info('[ask] rid=%s dibatalkan klien setelah %dms', requestId, Date.now() - tMulai);
      return;
    }
    const kuota = err && err.message === 'KUOTA_PENUH';
    const sebab = deadlineHit ? 'deadline' : kuota ? 'kuota-penuh' : 'exception';
    console.error('[ask-error] rid=%s user=%s unit=%s q="%s" after=%dms sebab=%s | %s',
      requestId, akun, unit, ringkasTanya(userInput, images.length), Date.now() - tMulai, sebab,
      (err && err.stack) || err);
    catatStat(_stat.err, { t: Date.now(), unit, sebab });
    sseWrite(res, 'error', { message: kuota ? 'KUOTA_PENUH' : deadlineHit ? 'Waktu proses habis — coba kirim ulang pertanyaanmu.' : 'Gagal memproses pertanyaan.' });
  } finally {
    clearTimeout(deadlineTimer);
    if (!res.writableEnded) { sseWrite(res, 'done', {}); res.end(); }
  }
});

const PORT = process.env.PORT || 8080;
const server = require('node:http').createServer(app);
require('./server/live-voice').registerLiveVoice(server, {
  verifyToken, units: ASK_MODELS, store: catatLive, detectLang: orch.detectLang,
  ask: async (token, unit, question, signal, history, userName, lang) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/v1/ask`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: unit, userInput: question, history, userName, source: 'live', think: 'low', lang }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(90000)]),
    });
    if (!response.ok) throw new Error('Technical agent unavailable');
    const reader = response.body.getReader();
    let buffer = '', answer = '', bytes = 0, visual = null;
    const decoder = new TextDecoder();
    try {
      while (true) {
        const { done, value } = await reader.read(); if (done) break;
        bytes += value.length; if (bytes > 256000) throw new Error('Answer too large');
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n'); buffer = lines.pop() || '';
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          let event;
          try { event = JSON.parse(line.slice(6)); } catch { continue; }
          if (event.ev === 'error') throw new Error('Technical agent failed');
          if (event.ev === 'figures' && process.env.LIVE_MANUAL_FIGURES === 'true') {
            visual = { figures: Array.isArray(event.figures) ? event.figures.slice(0, 4) : [],
              figureSuggestions: Array.isArray(event.suggestions) ? event.suggestions.slice(0, 3) : [] };
          }
          if (event.ev === 'meta' && typeof event.full === 'string') answer = event.full;
        }
      }
    } finally { await reader.cancel().catch(() => {}); }
    if (!answer.trim() || answer.length > 24000) throw new Error('No bounded answer');
    return visual ? { text: answer, ...visual } : answer;
  },
});
server.listen(PORT, () => {
  console.info('[boot] Dash5 proxy siap di port %d (node %s)', PORT, process.version);
  getAccessToken()
    .then(() => console.info('[boot] kredensial GCP siap'))
    .catch(e => console.warn('[boot] kredensial GCP belum siap:', e && e.message));
});
