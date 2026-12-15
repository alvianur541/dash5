import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

type Theme = 'dark' | 'light';

const THEME_COLOR: Record<Theme, string> = { dark: '#0B0B0D', light: '#FAF9F5' };
const THEME_FADE_MS = 220;

function initialTheme(): Theme {
  const stored = localStorage.getItem('dash-theme');
  if (stored === 'light' || stored === 'dark') return stored;
  const h = new Date().getHours();
  return h >= 6 && h < 17 ? 'light' : 'dark';
}

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.classList.remove('dark-theme', 'light-theme');
  root.classList.add(`${theme}-theme`);
  root.style.colorScheme = theme;
  localStorage.setItem('dash-theme', theme);
  document.querySelectorAll('meta[name="theme-color"]').forEach(el => el.remove());
  const meta = document.createElement('meta');
  meta.name = 'theme-color';
  meta.content = THEME_COLOR[theme];
  document.head.appendChild(meta);
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const current = useRef(theme);
  current.current = theme;

  useEffect(() => { applyTheme(theme); }, [theme]);

  const fadeTimer = useRef<number | undefined>(undefined);

  const toggle = useCallback(() => {
    const next: Theme = current.current === 'dark' ? 'light' : 'dark';
    const root = document.documentElement;
    const instant = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    window.clearTimeout(fadeTimer.current);
    root.classList.remove('theme-fading', 'theme-switching');
    root.classList.add(instant ? 'theme-switching' : 'theme-fading');
    applyTheme(next);
    flushSync(() => setTheme(next));
    if (instant) {
      requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')));
      return;
    }
    fadeTimer.current = window.setTimeout(() => root.classList.remove('theme-fading'), THEME_FADE_MS + 80);
  }, []);

  return { theme, toggle };
}
