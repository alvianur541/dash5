export function trackVisualViewport(): void {
  const vv = window.visualViewport;
  if (!vv) return;
  const root = document.documentElement;
  const sync = () => {
    if (vv.scale > 1.01 || vv.height <= 0) return;
    root.style.setProperty('--app-h', `${Math.round(vv.height)}px`);
    root.style.setProperty('--app-top', `${Math.max(0, Math.round(vv.offsetTop))}px`);
  };
  document.addEventListener('gesturestart', e => e.preventDefault(), { passive: false });
  vv.addEventListener('resize', sync);
  vv.addEventListener('scroll', sync);
  window.addEventListener('pageshow', sync);
  sync();
}
