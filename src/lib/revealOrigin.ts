export type RevealOrigin = { x: number; y: number; r: number };

const BERLAKU_MS = 15000;
let titik: { x: number; y: number; t: number } | null = null;

export function setRevealOrigin(el: Element | null | undefined): void {
  if (!el || typeof el.getBoundingClientRect !== 'function') return;
  const b = el.getBoundingClientRect();
  titik = { x: b.left + b.width / 2, y: b.top + b.height / 2, t: Date.now() };
}

export function clearRevealOrigin(): void { titik = null; }

export function revealOrigin(w: number, h: number, now = Date.now()): RevealOrigin | null {
  if (!titik || now - titik.t > BERLAKU_MS || !(w > 0 && h > 0)) return null;
  const x = Math.min(Math.max(titik.x, 0), w), y = Math.min(Math.max(titik.y, 0), h);
  return { x, y, r: Math.ceil(Math.hypot(Math.max(x, w - x), Math.max(y, h - y))) + 2 };
}

export const lingkaran = (o: RevealOrigin, r: number) => `circle(${Math.max(0, r)}px at ${Math.round(o.x)}px ${Math.round(o.y)}px)`;
