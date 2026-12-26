import { useEffect } from 'react';

const RELOAD_KEY = 'dash-chunk-reload';
const RELOAD_GAP_MS = 5 * 60_000;
const RECHECK_MS = 3_000;
const CHUNK_RE = /dynamically imported module|importing a module script failed|unable to preload css|not a valid javascript mime type/i;

const busy = new Set<string>();
let timer: ReturnType<typeof setInterval> | null = null;

export function isChunkError(err: unknown): boolean {
  return CHUNK_RE.test(String((err as Error)?.message ?? err ?? ''));
}

export function canReload(): boolean {
  return busy.size === 0 && navigator.onLine && !document.querySelector('[role="dialog"], [role="alertdialog"], dialog[open]');
}

export function setBusy(key: string, on: boolean): void {
  if (on) busy.add(key);
  else busy.delete(key);
}

export function useBusy(key: string, on: boolean): void {
  useEffect(() => {
    setBusy(key, on);
    return () => setBusy(key, false);
  }, [key, on]);
}

export function reloadWhenIdle(reload: () => void = () => window.location.reload()): void {
  if (timer) return;
  const attempt = () => {
    if (!canReload()) return;
    if (timer) clearInterval(timer);
    timer = null;
    reload();
  };
  timer = setInterval(attempt, RECHECK_MS);
  attempt();
}

export function claimChunkReload(now = Date.now()): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY)) || 0;
    if (now - last < RELOAD_GAP_MS) return false;
    sessionStorage.setItem(RELOAD_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

export function preloadChunks(): void {
  const load = () => {
    void document.fonts?.load('500 14px "Geist Mono"').catch(() => {});
    for (const chunk of [import('../components/Markdown'), import('../components/FigureStrip'), import('./tableImage')]) {
      chunk.catch(() => {});
    }
  };
  if ('requestIdleCallback' in window) window.requestIdleCallback(load, { timeout: 4000 });
  else setTimeout(load, 1500);
}
