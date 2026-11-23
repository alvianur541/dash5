import { useCallback, useLayoutEffect, useState } from 'react';
import { flushSync } from 'react-dom';

type Theme = 'dark' | 'light';

const THEME_COLOR: Record<Theme, string> = { dark: '#0B0B0D', light: '#FAF9F5' };

function initialTheme(): Theme {
  return document.documentElement.classList.contains('light-theme') ? 'light' : 'dark';
}

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.classList.remove('dark-theme', 'light-theme');
  root.classList.add(`${theme}-theme`);
  root.style.backgroundColor = THEME_COLOR[theme];
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
  document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')
    ?.setAttribute('content', theme === 'dark' ? 'black-translucent' : 'default');
  try { localStorage.setItem('dash-theme', theme); } catch { /* Theme still applies for this session. */ }
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  useLayoutEffect(() => { applyTheme(theme); }, [theme]);

  const toggle = useCallback(() => {
    const root = document.documentElement;
    root.classList.add('theme-switching');
    flushSync(() => setTheme(previous => previous === 'light' ? 'dark' : 'light'));
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')));
  }, []);

  return { theme, toggle };
}
