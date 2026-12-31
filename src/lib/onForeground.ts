export function onForeground(cb: () => void, minGapMs = 15_000, pollMs = 60_000): () => void {
  let last = Date.now();
  let reconnect = !navigator.onLine;
  const offline = () => { reconnect = true; };
  const run = () => {
    if (!navigator.onLine || document.visibilityState !== 'visible' || (!reconnect && Date.now() - last < minGapMs)) return;
    reconnect = false;
    last = Date.now();
    cb();
  };
  document.addEventListener('visibilitychange', run);
  window.addEventListener('focus', run);
  window.addEventListener('offline', offline);
  window.addEventListener('online', run);
  const timer = pollMs > 0 ? setInterval(run, pollMs) : null;
  return () => {
    document.removeEventListener('visibilitychange', run);
    window.removeEventListener('focus', run);
    window.removeEventListener('offline', offline);
    window.removeEventListener('online', run);
    if (timer) clearInterval(timer);
  };
}
