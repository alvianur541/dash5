const { ALLOWED_ORIGINS, AUTH_CACHE_TTL_MS, MAX_INFLIGHT_PER_USER, MAX_PER_HARI, MAX_PER_JAM, RATE_LIMIT_PER_MIN, SUPABASE_ANON_KEY, SUPABASE_URL } = require('./config');
const { GOOGLE_AKTIF, dariGoogle } = require('./alamat-data');

const _rateBuckets = new Map();
const _inflight = new Map();
const _jatah = new Map();
const JENDELA_JATAH = [[3_600_000, MAX_PER_JAM], [86_400_000, MAX_PER_HARI]];

function jatahHabis(key, now) {
  let j = _jatah.get(key);
  if (!j) { j = JENDELA_JATAH.map(([ms]) => ({ count: 0, reset: now + ms })); _jatah.set(key, j); }
  j.forEach((w, i) => { if (now >= w.reset) { w.count = 0; w.reset = now + JENDELA_JATAH[i][0]; } });
  if (j.some((w, i) => w.count >= JENDELA_JATAH[i][1])) return true;
  j.forEach(w => { w.count++; });
  if (_jatah.size > 2000) for (const [k, v] of _jatah) if (v.every(w => now >= w.reset)) _jatah.delete(k);
  return false;
}

function rateLimit(req, res, next) {
  const key = (req.authUser && req.authUser.id) || req.ip || 'anon';
  const now = Date.now();
  let b = _rateBuckets.get(key);
  if (!b || now >= b.reset) { b = { count: 0, reset: now + 60_000 }; _rateBuckets.set(key, b); }
  b.count++;
  if (_rateBuckets.size > 2000) {
    for (const [k, v] of _rateBuckets) if (now >= v.reset) _rateBuckets.delete(k);
  }
  if (b.count > RATE_LIMIT_PER_MIN) {
    return res.status(429).json({ error: 'Terlalu banyak request. Tunggu sebentar lalu coba lagi.' });
  }
  const jalan = _inflight.get(key) || 0;
  if (jalan >= MAX_INFLIGHT_PER_USER) {
    return res.status(429).json({ error: 'Masih ada pertanyaan yang diproses. Tunggu jawabannya selesai.' });
  }
  if (req.method === 'POST' && jatahHabis(key, now)) {
    console.warn('[jatah] akun=%s mencapai batas pemakaian', String(key).slice(0, 8));
    return res.status(429).json({ error: 'Batas pemakaian akun ini tercapai. Coba lagi nanti.' });
  }
  _inflight.set(key, jalan + 1);
  let lepas = false;
  res.on('close', () => {
    if (lepas) return;
    lepas = true;
    const sisa = (_inflight.get(key) || 1) - 1;
    if (sisa > 0) _inflight.set(key, sisa); else _inflight.delete(key);
  });
  next();
}

function securityHeaders(app) {
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && ALLOWED_ORIGINS.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Max-Age', '600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
}

const BENTUK_JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

async function verifyToken(req, res, next) {
  if (!GOOGLE_AKTIF && (!SUPABASE_URL || !SUPABASE_ANON_KEY)) {
    console.error('Auth misconfigured: SUPABASE_URL/SUPABASE_ANON_KEY missing — rejecting request');
    return res.status(503).json({ error: 'Auth service misconfigured' });
  }
  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Bearer ') || authHeader.length > 4096) {
    return res.status(401).json({ error: 'Missing authorization token' });
  }
  const token = authHeader.slice(7);
  if (!BENTUK_JWT.test(token)) return res.status(401).json({ error: 'Invalid or expired token' });
  try {
    const started = Date.now();
    const user = await fetchAuthUser(token);
    req.authMs = Date.now() - started;
    if (!user || !user.id) return res.status(401).json({ error: 'Invalid or expired token' });
    req.authUser = user;
    req.authToken = token;
    next();
  } catch (err) {
    console.error('Token verification error:', err?.message);
    return res.status(503).json({ error: 'Auth service unavailable' });
  }
}

const _userCache = new Map();
const _tolakCache = new Map();
const TOLAK_TTL_MS = 30_000;
const MAKS_SESI_DIINGAT = 5_000;
const _berjalan = new Map();

function simpan(map, key, value) {
  if (map.size >= MAKS_SESI_DIINGAT) map.delete(map.keys().next().value);
  map.set(key, value);
}

async function isCustomerAccount(token) {
  for (let coba = 1; ; coba++) {
    try {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/is_customer`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
        body: '{}', signal: AbortSignal.timeout(3500),
      });
      if (!r.ok) throw new Error(`audience ${r.status}`);
      return await r.json() !== false;
    } catch (err) {
      if (coba >= 2) throw err;
    }
  }
}

function fetchAuthUser(token) {
  const jalan = _berjalan.get(token);
  if (jalan) return jalan;
  const kerja = lookupAuthUser(token).finally(() => _berjalan.delete(token));
  _berjalan.set(token, kerja);
  return kerja;
}

async function penggunaGoogle(token) {
  const { pengguna, periksaToken } = require('./google/kunci');
  const klaim = await periksaToken(token);
  return klaim && { ...pengguna(klaim), audience: klaim.app_metadata.audience };
}

async function lookupAuthUser(token) {
  if (dariGoogle(token)) return penggunaGoogle(token);
  if (!SUPABASE_URL) return null;
  const hit = _userCache.get(token);
  if (hit && Date.now() < hit.expiresAt) return hit.user;
  const tolak = _tolakCache.get(token);
  if (tolak && Date.now() < tolak) return null;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { 'Authorization': `Bearer ${token}`, 'apikey': SUPABASE_ANON_KEY },
    signal: AbortSignal.timeout(8_000),
  });
  if (!r.ok) {
    _userCache.delete(token);
    if (r.status === 429 || r.status >= 500) throw new Error(`auth ${r.status}`);
    if (r.status === 401 || r.status === 403) simpan(_tolakCache, token, Date.now() + TOLAK_TTL_MS);
    return null;
  }
  const user = await r.json();
  if (!user?.id) return null;
  const role = user.app_metadata?.audience;
  user.audience = role === 'technician' ? 'technician' : 'customer';
  if (role == null && !await isCustomerAccount(token)) user.audience = 'technician';
  let expiresAt = Date.now() + AUTH_CACHE_TTL_MS;
  try {
    const exp = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).exp;
    if (typeof exp === 'number' && Number.isFinite(exp)) expiresAt = Math.min(expiresAt, exp * 1000);
  } catch {}
  simpan(_userCache, token, { user, expiresAt });
  return user;
}

module.exports = { rateLimit, securityHeaders, verifyToken };
