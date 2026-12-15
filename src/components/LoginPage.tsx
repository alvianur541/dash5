import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, LogIn, Loader2, Sun, Moon, Eye, EyeOff } from 'lucide-react';
import { m, AnimatePresence, type Variants } from 'motion/react';
import { cn } from '../lib/utils';
import { useAuth } from './AuthProvider';
import { setRevealOrigin } from '../lib/revealOrigin';

const EASE = [0.22, 1, 0.36, 1] as const;

const stage: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.075, delayChildren: 0.08 } },
};

const rise: Variants = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.55, ease: EASE } },
};

const logoIn: Variants = {
  hidden: { opacity: 0, scale: 0.86 },
  show: { opacity: 1, scale: 1, transition: { type: 'spring', stiffness: 210, damping: 20, mass: 0.9 } },
};

const glowIn: Variants = {
  hidden: { opacity: 0, scale: 0.6 },
  show: { opacity: 1, scale: 1, transition: { duration: 1.1, ease: EASE } },
};

const SHAKE: Keyframe[] = [0, -10, 9, -6, 4, -2, 0].map(x => ({ transform: `translateX(${x}px)` }));

interface LoginPageProps {
  theme: 'dark' | 'light';
  onThemeToggle: () => void;
}

export function LoginPage({ theme, onThemeToggle }: LoginPageProps) {
  const { login, authError } = useAuth();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const formRef = useRef<HTMLFormElement | null>(null);

  const isDark = theme === 'dark';

  useEffect(() => {
    const el = formRef.current;
    if (!authError || !el?.animate) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    el.animate(SHAKE, { duration: 460, easing: 'cubic-bezier(0.36, 0.07, 0.19, 0.97)' });
  }, [authError]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const tombol = formRef.current?.querySelector('button[type="submit"]');
    setRevealOrigin(tombol);
    setLoginLoading(true);
    try { await login(username, password); setRevealOrigin(tombol); } finally { setLoginLoading(false); }
  };

  const inputClass = cn(
    "w-full px-4 py-3 rounded-xl text-[16px] outline-none transition-[border-color,box-shadow,background-color] duration-200",
    "bg-[var(--bg-card)] border text-[var(--text-primary)] placeholder-[var(--text-muted)]",
    "focus:ring-4 focus:ring-[var(--accent-main)]/15 focus:border-[var(--accent-main)]/60",
    isDark ? "border-[var(--border-main)]" : "border-black/10 shadow-sm"
  );

  return (
    <div className="relative h-full w-full overflow-y-auto overflow-x-hidden flex flex-col items-center px-6 bg-[var(--bg-app)] login-stage">
      <m.button
        onClick={onThemeToggle}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1, transition: { delay: 0.5, duration: 0.4 } }}
        whileTap={{ scale: 0.9 }}
        className={cn(
          "login-theme-btn p-2.5 rounded-xl transition-colors text-[var(--text-muted)] hover:text-[var(--text-primary)]",
          isDark ? "bg-white/5 hover:bg-white/10" : "bg-black/5 hover:bg-black/10"
        )}
        aria-label={isDark ? 'Tema terang' : 'Tema gelap'}
      >
        {isDark ? <Sun size={16} /> : <Moon size={16} />}
      </m.button>

      <m.div
        variants={stage}
        initial="hidden"
        animate="show"
        className="relative w-full max-w-[368px] flex flex-col items-center gap-8 my-auto shrink-0"
      >
        <div className="relative flex flex-col items-center gap-3">
          <m.span variants={glowIn} className="login-glow" aria-hidden="true" />
          <m.div variants={logoIn} className="relative flex items-center justify-center">
            <img
              src={isDark ? '/hexindo-logo-3d-dark-v2.webp' : '/hexindo-logo-3d-light-v2.webp'}
              srcSet={isDark ? '/hexindo-logo-3d-dark-512-v2.webp 512w, /hexindo-logo-3d-dark-v2.webp 900w' : '/hexindo-logo-3d-light-512-v2.webp 512w, /hexindo-logo-3d-light-v2.webp 900w'}
              sizes="(max-width: 341px) 75vw, 256px"
              alt="Hexindo"
              width={900}
              height={200}
              className="login-logo"
              fetchPriority="high"
            />
          </m.div>
          <m.h1 variants={rise} className="relative text-[20px] font-bold tracking-tight text-[var(--text-primary)]">
            Hexindo Technical Assistant
          </m.h1>
        </div>

        <form ref={formRef} onSubmit={handleLogin} className="w-full space-y-4">
          <m.div variants={rise}>
            <label htmlFor="login-id" className="login-label">ID pengguna</label>
            <input
              id="login-id"
              type="text"
              value={username}
              onChange={e => setUsername(e.target.value)}
              required
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className={inputClass}
            />
          </m.div>
          <m.div variants={rise}>
            <label htmlFor="login-password" className="login-label">Kata sandi</label>
            <div className="relative">
              <input
                id="login-password"
                type={showPw ? 'text' : 'password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
                autoComplete="current-password"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className={cn(inputClass, 'pr-12')}
              />
              <button
                type="button"
                onClick={() => setShowPw(v => !v)}
                className="absolute right-1 top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                aria-label={showPw ? 'Sembunyikan password' : 'Lihat password'}
                aria-pressed={showPw}
              >
                {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </m.div>

          <AnimatePresence>
            {authError && (
              <m.div
                initial={{ opacity: 0, height: 0, y: -4 }}
                animate={{ opacity: 1, height: 'auto', y: 0 }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.25, ease: EASE }}
                role="alert"
                className="overflow-hidden"
              >
                <div className="flex items-center gap-2.5 text-[var(--status-danger)] bg-red-500/8 border border-red-500/15 px-3 py-2.5 rounded-xl">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span className="text-[13px]">{authError}</span>
                </div>
              </m.div>
            )}
          </AnimatePresence>

          <m.div variants={rise} className="pt-1">
            <m.button
              type="submit"
              disabled={loginLoading}
              whileHover={loginLoading ? undefined : { y: -1 }}
              whileTap={loginLoading ? undefined : { scale: 0.975 }}
              className="login-submit w-full h-12 bg-[var(--accent-solid)] text-white font-semibold rounded-xl flex items-center justify-center gap-2 disabled:cursor-not-allowed text-[16px]"
            >
              <AnimatePresence mode="wait" initial={false}>
                {loginLoading ? (
                  <m.span key="wait" className="flex items-center gap-2"
                    initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }}
                    transition={{ duration: 0.18 }}>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Memeriksa…</span>
                  </m.span>
                ) : (
                  <m.span key="go" className="flex items-center gap-2"
                    initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.18 }}>
                    <span>Masuk</span>
                    <LogIn className="login-submit-icon w-4 h-4" />
                  </m.span>
                )}
              </AnimatePresence>
            </m.button>
          </m.div>
        </form>
      </m.div>
    </div>
  );
}
