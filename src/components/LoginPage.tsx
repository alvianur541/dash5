import React, { useEffect, useRef, useState } from 'react';
import { LogIn, Loader2, Sun, Moon, Eye, EyeOff } from 'lucide-react';
import { m, AnimatePresence, type Variants } from 'motion/react';
import { cn } from '../lib/utils';
import { useAuth } from './AuthProvider';
import { setRevealOrigin } from '../lib/revealOrigin';
import { useBusy } from '../lib/appUpdate';
import { SESSION_ENDED, textNotice } from '../lib/notice';
import { NoticeCard } from './StatusNotice';
import { VideoDemoLink } from './VideoDemoLink';
import { GmailSignup } from './GmailSignup';
import { LogoGoogle } from './LogoGoogle';
import { idKlienGmail } from '../services/akun';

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

const SHAKE: Keyframe[] = [0, -10, 9, -6, 4, -2, 0].map(x => ({ transform: `translateX(${x}px)` }));

interface LoginPageProps {
  theme: 'dark' | 'light';
  onThemeToggle: () => void;
}

export function LoginPage({ theme, onThemeToggle }: LoginPageProps) {
  const { login, authError, sessionEnded, gmail, bukaGmail, kirimDaftar, tutupGmail } = useAuth();
  const notice = authError ? textNotice(authError) : sessionEnded ? SESSION_ENDED : null;

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [adaGmail, setAdaGmail] = useState(false);
  const [menujuGmail, setMenujuGmail] = useState(false);
  const formRef = useRef<HTMLFormElement | null>(null);
  useBusy('login', !!username || !!password || loginLoading || menujuGmail || !!gmail);

  useEffect(() => {
    let hidup = true;
    void idKlienGmail().then(id => { if (hidup) setAdaGmail(!!id); });
    return () => { hidup = false; };
  }, []);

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

  const keGmail = async () => {
    setMenujuGmail(true);
    try { await bukaGmail(); } finally { setMenujuGmail(false); }
  };

  const inputClass = cn(
    "login-field login-input w-full rounded-full text-[16px] outline-none",
    "bg-[var(--bg-card)] border text-[var(--text-primary)]",
    "focus:ring-4 focus:ring-[var(--accent-main)]/15 focus:border-[var(--accent-main)]/60",
    "border-[var(--field-border)] shadow-[0_1px_3px_0_var(--field-shadow),0_1px_2px_-1px_var(--field-shadow)]"
  );
  const invalid = authError ? true : undefined;

  return (
    <div className="relative h-full w-full overflow-y-auto overflow-x-hidden flex flex-col items-center px-6 bg-[var(--bg-app)] login-stage">
      <m.button
        onClick={onThemeToggle}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1, transition: { delay: 0.5, duration: 0.4 } }}
        whileTap={{ scale: 0.9 }}
        className="login-theme-btn p-2.5 rounded-full transition-colors text-[var(--text-muted)] hover:text-[var(--text-primary)] bg-[var(--ghost-bg)] hover:bg-[var(--ghost-bg-hover)]"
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
        <div className="login-brand flex flex-col items-center">
          <m.div variants={logoIn} className="flex flex-col items-center">
            <VideoDemoLink>
              <img src="/landcros-logo-v1.svg" alt="LANDCROS" width={1167} height={259} className="login-logo" fetchPriority="high" />
            </VideoDemoLink>
          </m.div>
          <m.h1 variants={rise} className="login-title">
            Hexindo Technical Assistant
          </m.h1>
        </div>

        {gmail ? (
          <GmailSignup key={gmail.tahap} tahap={gmail.tahap} email={gmail.tanda.email} nama={gmail.tanda.nama} galat={authError}
            inputClass={inputClass} onDaftar={kirimDaftar} onKembali={tutupGmail} />
        ) : (
        <form ref={formRef} onSubmit={handleLogin} className="w-full space-y-3">
          <m.div variants={rise} className="login-float">
            <input
              id="login-id"
              type="text"
              value={username}
              onChange={e => setUsername(e.target.value)}
              required
              placeholder=" "
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={invalid}
              className={inputClass}
            />
            <label htmlFor="login-id" className="login-float-label">ID</label>
          </m.div>
          <m.div variants={rise} className="login-float">
            <input
              id="login-password"
              type={showPw ? 'text' : 'password'}
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
              placeholder=" "
              autoComplete="current-password"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={invalid}
              className={cn(inputClass, 'pr-12')}
            />
            <label htmlFor="login-password" className="login-float-label">Password</label>
            <button
              type="button"
              onClick={() => setShowPw(v => !v)}
              className="login-eye absolute right-1.5 top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              aria-label={showPw ? 'Sembunyikan password' : 'Lihat password'}
              aria-pressed={showPw}
            >
              {showPw ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </m.div>

          <AnimatePresence mode="wait">
            {notice && (
              <m.div
                key={notice.key}
                initial={{ opacity: 0, height: 0, y: -4 }}
                animate={{ opacity: 1, height: 'auto', y: 0 }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.25, ease: EASE }}
                className="login-notice overflow-hidden"
              >
                <NoticeCard notice={notice} />
              </m.div>
            )}
          </AnimatePresence>

          <m.div variants={rise} className="pt-1">
            <m.button
              type="submit"
              disabled={loginLoading}
              whileHover={loginLoading ? undefined : { y: -1 }}
              whileTap={loginLoading ? undefined : { scale: 0.975 }}
              className="login-submit w-full h-[54px] bg-[var(--accent-main)] text-white font-bold rounded-full flex items-center justify-center gap-2 disabled:cursor-not-allowed text-[18px]"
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
          {adaGmail && (
            <m.div variants={rise} className="login-gmail-area">
              <span aria-hidden="true">atau</span>
              <button type="button" className="login-gmail" disabled={menujuGmail || loginLoading} onClick={() => void keGmail()}>
                {menujuGmail ? <Loader2 size={20} className="animate-spin" aria-hidden="true" /> : <LogoGoogle />}
                <span>Masuk / Daftar dengan Google</span>
              </button>
            </m.div>
          )}
        </form>
        )}
      </m.div>
    </div>
  );
}
