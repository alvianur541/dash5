
import React, { useCallback, createContext, useContext, useState, useEffect, useRef } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '../services/supabase';
import { clearSyncedHistory } from '../services/storage';
import { clearFigureCaches } from '../lib/figures';
import { watchIdle, idleExpired, markActive, clearActivity } from '../lib/idleLogout';

async function endSession(uid?: string): Promise<void> {
  if (uid) clearSyncedHistory(uid);
  await supabase?.auth.signOut().catch(() => null);
  await clearFigureCaches().catch(() => null);
  try {
    for (const k of Object.keys(localStorage)) if (/^sb-.+-auth-token/.test(k)) localStorage.removeItem(k);
  } catch {}
  clearActivity();
}

interface AuthUser {
  uid: string;
  displayName: string;
  role: string;
  email: string | null;
  isDemoAccount: boolean;
}

interface AuthContextType {
  user: AuthUser | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  authError: string | null;
  sessionEnded: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function toAuthUser(u: User): AuthUser {
  const meta = u.user_metadata || {};
  return {
    uid: u.id,
    displayName: meta.display_name || 'Operator',
    role: meta.role || 'Field Technician',
    email: u.email ?? null,
    isDemoAccount: u.app_metadata?.demo === true || u.email?.toLowerCase() === 'h000@dash5.internal',
  };
}

async function resolveAuthEmail(input: string): Promise<string> {
  const trimmed = input.trim();
  if (trimmed.includes('@')) return trimmed;
  const fallback = `${trimmed.toLowerCase()}@dash5.internal`;
  if (!supabase) return fallback;
  try {
    const { data } = await supabase.rpc('resolve_auth_email', { p_nik: trimmed });
    return typeof data === 'string' && data ? data : fallback;
  } catch {
    return fallback;
  }
}

const keepSame = (next: AuthUser) => (prev: AuthUser | null) => (prev && JSON.stringify(prev) === JSON.stringify(next) ? prev : next);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [sessionEnded, setSessionEnded] = useState(false);
  const leaving = useRef(false);

  useEffect(() => {
    if (!supabase) { setLoading(false); return; }

    const timeout = setTimeout(() => setLoading(false), 5000);

    supabase.auth.getSession().then(async ({ data: { session } }) => {
      clearTimeout(timeout);
      if (session?.user && idleExpired()) {
        await endSession(session.user.id);
      } else if (session?.user) {
        setUser(toAuthUser(session.user));
      }
      setLoading(false);
    }).catch(() => { clearTimeout(timeout); setLoading(false); });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        if (!leaving.current && !idleExpired()) setSessionEnded(true);
        setUser(null);
      }
      if (event === 'SIGNED_IN' && session?.user) setUser(keepSame(toAuthUser(session.user)));
    });

    return () => { clearTimeout(timeout); subscription.unsubscribe(); };
  }, []);

  const login = async (username: string, password: string) => {
    setAuthError(null);
    if (!supabase) { setAuthError('Layanan tidak tersedia.'); return; }

    const authEmail = await resolveAuthEmail(username);
    const { data, error } = await supabase.auth.signInWithPassword({
      email: authEmail,
      password,
    });

    if (error || !data.user) {
      const msg = error?.message ?? '';
      if (msg.includes('invalid_credentials') || msg.includes('Invalid login')) {
        setAuthError('Username atau password salah.');
      } else if (!navigator.onLine || error?.name === 'AuthRetryableFetchError' || /network|fetch|load failed/i.test(msg)) {
        setAuthError(navigator.onLine ? 'Gagal terhubung ke server' : 'Tidak ada sinyal');
      } else if (/rate limit|too many/i.test(msg)) {
        setAuthError('Terlalu banyak percobaan, tunggu beberapa menit');
      } else {
        console.warn('[auth] login gagal:', msg);
        setAuthError('Login gagal, coba lagi');
      }
      return;
    }

    markActive();
    leaving.current = false;
    setSessionEnded(false);
    setUser(keepSame(toAuthUser(data.user)));
  };

  const logout = useCallback(async () => {
    leaving.current = true;
    await endSession(user?.uid);
    setAuthError(null);
    setUser(null);
  }, [user?.uid]);

  const uid = user?.uid;
  useEffect(() => {
    if (!uid) return;
    return watchIdle(() => { void logout(); });
  }, [uid, logout]);

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, authError, sessionEnded }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}
