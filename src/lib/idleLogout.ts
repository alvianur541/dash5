export const IDLE_LIMIT_MS = 60 * 60 * 1000;
const KEY = 'dash-last-active';
const WRITE_GAP_MS = 30_000;
const ACTIVITY = ['pointerdown', 'keydown', 'touchstart', 'wheel'] as const;

function read(): number | null {
  try {
    const v = Number(localStorage.getItem(KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

export function markActive(now = Date.now()): void {
  try { localStorage.setItem(KEY, String(now)); } catch {}
}

export function clearActivity(): void {
  try { localStorage.removeItem(KEY); } catch {}
}

export function idleExpired(limitMs = IDLE_LIMIT_MS, now = Date.now()): boolean {
  const last = read();
  return last !== null && now - last >= limitMs;
}

export function watchIdle(onIdle: () => void, limitMs = IDLE_LIMIT_MS, pollMs = 60_000): () => void {
  let lastWrite = 0;
  let fired = false;
  if (read() === null) markActive();
  const check = () => {
    if (fired || !idleExpired(limitMs)) return;
    fired = true;
    onIdle();
  };
  const active = () => {
    if (fired) return;
    const now = Date.now();
    if (idleExpired(limitMs, now)) { check(); return; }
    if (now - lastWrite < WRITE_GAP_MS) return;
    lastWrite = now;
    markActive(now);
  };
  const visible = () => { if (document.visibilityState === 'visible') check(); };
  for (const e of ACTIVITY) window.addEventListener(e, active, { passive: true });
  window.addEventListener('focus', check);
  document.addEventListener('visibilitychange', visible);
  const timer = setInterval(check, pollMs);
  check();
  return () => {
    for (const e of ACTIVITY) window.removeEventListener(e, active);
    window.removeEventListener('focus', check);
    document.removeEventListener('visibilitychange', visible);
    clearInterval(timer);
  };
}
