const KURS_IDR = 17977;
const { alamatData, kepalaData } = require('./alamat-data');
const { GOOGLE_RANK_MODEL, USAGE_LOG_ON } = require('./config');
const { providerInfo } = require('./upstream');
const { antreanDb } = require('./antrean-db');
const { simpananDb } = require('./simpanan-db');
const { korpusDb } = require('./korpus');

const { namaModel } = require('../dist/orchestrator.cjs');

const _stat = { mulai: Date.now(), req: [], err: [], transcribe: [] };

const JENDELA_MS = 15 * 60 * 1000;

function catatStat(arr, entri) {
  const batas = Date.now() - JENDELA_MS;
  arr.push(entri);
  while (arr.length && arr[0].t < batas) arr.shift();
  if (arr.length > 2000) arr.splice(0, arr.length - 2000);
}

function persentil(v, p) {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
}


const { createHash, timingSafeEqual } = require('node:crypto');
const sidik = s => createHash('sha256').update(String(s)).digest();

function operator(req) {
  const token = process.env.METRICS_TOKEN || '';
  const kirim = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  return token.length >= 16 && kirim.length > 0 && timingSafeEqual(sidik(kirim), sidik(token));
}

const namaDaftar = v => String(v || '-').split(',').map(s => namaModel(s.trim())).join(', ');

function registerMetrics(app) {
  app.get('/metrics', (req, res) => {
    const config = {
      model: namaDaftar(process.env.VERTEX_MODEL),
      fallback: namaDaftar(process.env.FALLBACK_MODELS),
      intent: namaDaftar(process.env.INTENT_MODEL || 'gemini-3.5-flash-lite'),
      model_id: process.env.VERTEX_MODEL || '-',
      fallback_id: process.env.FALLBACK_MODELS || '-',
      provider: providerInfo().aktif,
      provider_diminta: providerInfo().diminta,
      kunci_gemini_api: providerInfo().kunci,
      reranker: `google ${GOOGLE_RANK_MODEL}`,
      usage_log: USAGE_LOG_ON ? 'on' : 'off',
      uji_model: /^[a-z0-9.-]{3,60}$/.test(process.env.UJI_MODEL || '') ? process.env.UJI_MODEL : '-',
      thinking_diagnosa: process.env.THINKING_DIAGNOSA === 'medium' ? 'medium' : 'low',
      prioritas: process.env.VERTEX_PRIORITY === 'on' ? 'on' : 'off',
      gemini4_lokasi: ['us', 'eu', 'global'].includes(process.env.GEMINI4_LOCATION) ? process.env.GEMINI4_LOCATION : 'us',
      web_pelengkap: ['off', 'medium'].includes((process.env.WEB_PELENGKAP || '').toLowerCase()) ? process.env.WEB_PELENGKAP.toLowerCase() : 'low',
    };
    const uptime = Math.round((Date.now() - _stat.mulai) / 1000);
    if (!operator(req)) return res.json({ status: 'ok', uptime_detik: uptime, config: { model: config.model, fallback: config.fallback, provider: config.provider } });
    const batas = Date.now() - JENDELA_MS;
    const r = _stat.req.filter(x => x.t >= batas);
    const e = _stat.err.filter(x => x.t >= batas);
    const tr = _stat.transcribe.filter(x => x.t >= batas);
    const ttft = r.map(x => x.ttft).filter(Boolean);
    const total = r.map(x => x.total);
    const ragMs = r.map(x => x.rag).filter(Boolean);
    const rerankMs = r.map(x => x.rerank).filter(Boolean);
    const perUnit = {};
    const perRoute = {};
    let biaya = 0, tokenIn = 0, tokenOut = 0, fallback = 0, degraded = 0, groundingUnknown = 0;
    const sebabFallback = {};
    for (const x of r) {
      perUnit[x.unit] = (perUnit[x.unit] || 0) + 1;
      perRoute[x.route] = (perRoute[x.route] || 0) + 1;
      biaya += x.cost; tokenIn += x.in; tokenOut += x.out;
      if (x.fallback) {
        fallback++;
        const s = x.sebabFallback || 'lain';
        sebabFallback[s] = (sebabFallback[s] || 0) + 1;
      }
      if (x.degraded) degraded++;
      if (x.groundingUnknown) groundingUnknown += x.groundingUnknown;
    }
    const menit = Math.max(1, Math.min(15, (Date.now() - _stat.mulai) / 60000));
    res.json({
      status: 'ok',
      uptime_detik: uptime,
      jendela: '15 menit terakhir',
      trafik: {
        request: r.length,
        transcribe: tr.length,
        per_menit: Number((r.length / menit).toFixed(2)),
        per_unit: perUnit,
        per_route: perRoute,
      },
      latensi_ms: {
        ttft_p50: persentil(ttft, 0.5), ttft_p90: persentil(ttft, 0.9), ttft_max: ttft.length ? Math.max(...ttft) : 0,
        rag_p50: persentil(ragMs, 0.5), rerank_p50: persentil(rerankMs, 0.5),
        total_p50: persentil(total, 0.5), total_p90: persentil(total, 0.9), total_max: total.length ? Math.max(...total) : 0,
      },
      kualitas: {
        fallback_model: fallback,
        fallback_sebab: sebabFallback,
        rerank_degraded: degraded,
        grounding_unknown: groundingUnknown,
        error: e.length,
        error_terakhir: e.slice(-3).map(x => ({ sebab: x.sebab, unit: x.unit, menit_lalu: Math.round((Date.now() - x.t) / 60000) })),
      },
      antrean_db: antreanDb.keadaan(),
      simpanan_db: simpananDb.keadaan(),
      korpus_db: korpusDb.keadaan(),
      biaya: {
        token_in: tokenIn, token_out: tokenOut,
        usd: Number(biaya.toFixed(4)),
        idr: Math.round(biaya * KURS_IDR),
      },
      config,
    });
  });
}


function ringkasTanya(teks, jumlahGambar) {
  const tag = jumlahGambar > 0 ? '[+foto] ' : '';
  return `${tag}chars=${typeof teks === 'string' ? teks.length : 0}`;
}

let kolomBaruGagal = 0;
const COBA_LAGI_MS = 10 * 60_000;

function barisPemakaian(req, d, pakaiKolomBaru) {
  const dasar = {
    user_name: d.userName,
    user_nik: (req.authUser && req.authUser.email || '').split('@')[0] || null,
    session_id: d.sessionId,
    model: d.unit,
    input_tokens: d.usage.input,
    output_tokens: d.usage.output,
    llm_calls: d.usage.calls,
    tools_used: [d.meta.route, d.meta.variant && `varian:${d.meta.variant}`, d.meta.niat && `niat:${d.meta.niat}`, d.meta.baca && `baca:${d.meta.baca}`, d.meta.confidence, d.meta.modelUsed, d.source === 'live' && 'live_tool',
      d.meta.figureTrigger && `figures:${d.meta.figureTrigger}`, d.meta.hedgesStarted && `hedge_started:${d.meta.hedgesStarted}`,
      ...(Array.isArray(d.tahap) ? d.tahap.slice(0, 16) : [])].filter(Boolean),
    cost_usd: Number(d.biaya.toFixed(6)),
    cost_idr: Math.round(d.biaya * KURS_IDR),
  };
  if (!pakaiKolomBaru) return dasar;
  return {
    ...dasar,
    ttft_ms: d.ttft || null,
    total_ms: d.totalMs || null,
    route: d.meta.route || null,
    model_ai: d.meta.modelUsed || null,
    confidence: d.meta.confidence || null,
    fallback_to: d.meta.fallbackTo || null,
    fallback_sebab: d.meta.fallbackSebab || null,
    degraded: d.meta.degraded === true,
    request_id: d.requestId || null,
  };
}

async function kirimPemakaian(req, d, pakaiKolomBaru) {
  return fetch(`${alamatData(req.authToken)}/rest/v1/usage_logs`, {
    method: 'POST',
    headers: {
      ...kepalaData(req.authToken),
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
    body: JSON.stringify(barisPemakaian(req, d, pakaiKolomBaru)),
    signal: AbortSignal.timeout(5_000),
  });
}

async function catatPemakaian(req, d) {
  if (!USAGE_LOG_ON || !req.authToken || !alamatData(req.authToken)) return;
  try {
    const kolomBaru = Date.now() - kolomBaruGagal > COBA_LAGI_MS;
    let r = await kirimPemakaian(req, d, kolomBaru);
    if (!r.ok && r.status === 400 && kolomBaru) {
      const teks = await r.text().catch(() => '');
      if (/column|PGRST204/i.test(teks)) {
        kolomBaruGagal = Date.now();
        console.warn('[usage-log] kolom latensi belum ada di DB — jalankan migration 20260918; pakai kolom lama, coba lagi 10 mnt');
        r = await kirimPemakaian(req, d, false);
      } else {
        console.warn('[usage-log] tolak rid=%s HTTP 400: %s', d.requestId, teks.slice(0, 200));
        return;
      }
    }
    if (!r.ok) {
      const teks = await r.text().catch(() => '');
      console.warn('[usage-log] tolak rid=%s HTTP %d: %s', d.requestId, r.status, teks.slice(0, 200));
    }
  } catch (err) {
    console.warn('[usage-log] gagal simpan rid=%s: %s', d.requestId, err && err.message);
  }
}

const LIVE_COLS = ['session_id', 'model', 'unit', 'duration_ms', 'ready', 'tools', 'reason', 'billed_turns', 'prompt_tokens', 'response_tokens', 'thoughts_tokens', 'input_tokens', 'output_tokens', 'cost_idr', 'cost_complete'];
async function catatLive(req, u) {
  const nik = (req.authUser && req.authUser.email || '').split('@')[0];
  if (!USAGE_LOG_ON || !req.authToken || !alamatData(req.authToken) || !nik) return;
  const row = { session_id: u.session_id, user_nik: nik };
  for (const k of LIVE_COLS.slice(1)) row[k] = u[k] ?? null;
  try {
    const r = await fetch(`${alamatData(req.authToken)}/rest/v1/live_sessions`, {
      method: 'POST',
      headers: { ...kepalaData(req.authToken), 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(row), signal: AbortSignal.timeout(5_000),
    });
    if (!r.ok) console.warn('[live-store] tolak HTTP %d: %s', r.status, (await r.text().catch(() => '')).slice(0, 200));
  } catch (err) { console.warn('[live-store] gagal simpan: %s', err && err.message); }
}

module.exports = { _stat, catatLive, catatPemakaian, catatStat, registerMetrics, ringkasTanya };
