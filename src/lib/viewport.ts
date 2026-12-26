const TYPING = 'input, textarea, [contenteditable="true"]';
const KEYBOARD_MIN = 150;

export function trackVisualViewport(): void {
  const vv = window.visualViewport;
  if (!vv) return;
  const root = document.documentElement;
  const touch = window.matchMedia('(pointer: coarse)');
  let width = window.innerWidth;
  let full = 0;
  const sync = () => {
    if (vv.scale > 1.01 || vv.height <= 0) return;
    if (window.innerWidth !== width) { width = window.innerWidth; full = 0; }
    full = Math.max(full, window.innerHeight, vv.height);
    const typing = touch.matches && !!document.activeElement?.matches(TYPING);
    root.toggleAttribute('data-keyboard', window.innerHeight - vv.height > 100 || (typing && full - vv.height > KEYBOARD_MIN));
    root.style.setProperty('--app-h', `${Math.round(vv.height)}px`);
    if (vv.offsetTop > 0 || window.scrollY > 0) window.scrollTo(0, 0);
  };
  document.addEventListener('gesturestart', e => e.preventDefault(), { passive: false });
  vv.addEventListener('resize', sync);
  vv.addEventListener('scroll', sync);
  window.addEventListener('resize', sync);
  window.addEventListener('pageshow', sync);
  sync();
}
