import { useCallback, useLayoutEffect, useRef, useState } from 'react';

type Theme = 'dark' | 'light';

const THEME_COLOR: Record<Theme, string> = { dark: '#0B0B0D', light: '#FFFFFF' };
const THEME_FADE_MS = 220;

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() =>
    document.documentElement.classList.contains('light-theme') ? 'light' : 'dark'
  );
  const fade = useRef(false);

  useLayoutEffect(() => {
    const root = document.documentElement;
    if (root.classList.contains(`${theme}-theme`) && root.style.colorScheme === theme) return;

    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const mode = fade.current && !reduce ? 'theme-fading' : 'theme-switching';
    fade.current = false;
    root.classList.remove('theme-fading', 'theme-switching');
    root.classList.add(mode);
    root.classList.toggle('dark-theme', theme === 'dark');
    root.classList.toggle('light-theme', theme === 'light');
    root.style.colorScheme = theme;
    document.querySelectorAll('meta[name="theme-color"]').forEach(el => el.remove());
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.content = THEME_COLOR[theme];
    document.head.appendChild(meta);
    try { localStorage.setItem('dash-theme-v2', theme); } catch {}

    let frame = 0;
    let timer = 0;
    if (mode === 'theme-fading') {
      timer = window.setTimeout(() => root.classList.remove('theme-fading'), THEME_FADE_MS + 80);
    } else {
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => root.classList.remove('theme-switching'));
      });
    }
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      root.classList.remove('theme-switching', 'theme-fading');
    };
  }, [theme]);

  const toggle = useCallback(() => {
    fade.current = true;
    setTheme(current => current === 'dark' ? 'light' : 'dark');
  }, []);

  return { theme, toggle };
}
