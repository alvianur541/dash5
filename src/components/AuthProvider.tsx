
import React, { useCallback, createContext, useContext, useState, useEffect, useMemo, useRef } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '../services/supabase';
import { clearSyncedHistory } from '../services/storage';
import { clearFigureCaches } from '../lib/figures';
import { alamatGmail, hasilGmail, type TandaGmail } from '../lib/gmail';
import { daftarGmail, GalatAkun, idKlienGmail } from '../services/akun';
import { watchIdle, idleExpired, markActive, clearActivity } from '../lib/idleLogout';
import { useCekBerkala } from '../hooks/useCekBerkala';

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
  pengelola: boolean;
}

export type TahapGmail = 'daftar' | 'menunggu' | 'ditolak';
export interface DataDaftar { nama: string; nik: string; jabatan: string }

interface GmailState {
  tahap: TahapGmail;
  tanda: TandaGmail;
}

interface AuthContextType {
  user: AuthUser | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  authError: string | null;
  sessionEnded: boolean;
  gmail: GmailState | null;
  bukaGmail: () => Promise<void>;
  kirimDaftar: (data: DataDaftar) => Promise<void>;
  tutupGmail: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function toAuthUser(u: User): AuthUser {
  const meta = u.user_metadata || {};
  return {
    uid: u.id,
    displayName: meta.display_name || 'Operator',
    role: meta.jabatan || meta.role || 'Field Technician',
    email: u.email ?? null,
    isDemoAccount: u.app_metadata?.demo === true || u.email?.toLowerCase() === 'h000@dash5.internal',
    pengelola: u.app_metadata?.pengelola === true,
  };
}

const GMAIL_GAGAL = 'Login Google gagal, coba lagi';

const TAHAP: Record<string, TahapGmail> = { gmail_baru: 'daftar', gmail_menunggu: 'menunggu', gmail_ditolak: 'ditolak' };

const GALAT_DAFTAR: Record<string, string> = {
  nama_salah: 'Nama belum benar. Pakai huruf saja.',
  nik_salah: 'NIK belum benar. Contoh: H0001234',
  jabatan_salah: 'Pilih jabatan dulu',
  over_request_rate_limit: 'Terlalu banyak percobaan, tunggu beberapa menit',
  bad_id_token: 'Waktu habis, masuk dengan Google lagi',
  koneksi: 'Gagal terhubung ke server',
};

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
  const [gmail, setGmail] = useState<GmailState | null>(null);
  const leaving = useRef(false);
  const gmailDipakai = useRef(false);

  const berhasil = useCallback((u: User) => {
    markActive();
    leaving.current = false;
    setSessionEnded(false);
    setAuthError(null);
    setGmail(null);
    setUser(keepSame(toAuthUser(u)));
  }, []);

  const masukGmail = useCallback(async (tanda: TandaGmail, diam = false) => {
    if (!supabase) return;
    if (!diam) setAuthError(null);
    const { data, error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: tanda.token, nonce: tanda.nonce });
    if (data.user) { berhasil(data.user); return; }
    const tahap = TAHAP[error?.code ?? ''];
    if (tahap) setGmail(lama => (diam && (lama?.tanda !== tanda || lama.tahap === tahap) ? lama : { tahap, tanda }));
    else if (diam && error?.code === 'bad_id_token') {
      setGmail(null);
      setAuthError('Masuk dengan Google lagi');
    } else if (!diam) {
      if (error?.code === 'bad_id_token') setGmail(null);
      setAuthError(!navigator.onLine ? 'Tidak ada sinyal' : error?.code === 'user_banned' ? 'Akun ini sudah tidak aktif' : GMAIL_GAGAL);
    }
  }, [berhasil]);

  useEffect(() => {
    if (!supabase) { setLoading(false); return; }

    const lanjutkanSesi = async () => {
      const { data: { session } } = await supabase!.auth.getSession();
      if (session?.user && idleExpired()) await endSession(session.user.id);
      else if (session?.user) setUser(toAuthUser(session.user));
    };
    const tanda = gmailDipakai.current ? null : hasilGmail();
    gmailDipakai.current = true;
    const lewatGmail = tanda !== null && typeof tanda === 'object';
    if (tanda === 'gagal') setAuthError(GMAIL_GAGAL);

    const timeout = setTimeout(() => setLoading(false), lewatGmail ? 15_000 : 5_000);
    (lewatGmail ? masukGmail(tanda).catch(() => setAuthError(GMAIL_GAGAL)) : lanjutkanSesi().catch(() => null))
      .finally(() => { clearTimeout(timeout); setLoading(false); });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        if (!leaving.current && !idleExpired()) setSessionEnded(true);
        setUser(null);
      }
      if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session?.user) setUser(keepSame(toAuthUser(session.user)));
    });

    return () => { clearTimeout(timeout); subscription.unsubscribe(); };
  }, [masukGmail]);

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

    berhasil(data.user);
  };

  const bukaGmail = useCallback(async () => {
    setAuthError(null);
    const idKlien = await idKlienGmail();
    if (!idKlien) { setAuthError(navigator.onLine ? 'Gagal terhubung ke server' : 'Tidak ada sinyal'); return; }
    window.location.assign(await alamatGmail(idKlien, window.location.origin));
    await new Promise(selesai => setTimeout(selesai, 8000));
  }, []);

  const kirimDaftar = useCallback(async (data: DataDaftar) => {
    if (!gmail) return;
    setAuthError(null);
    try {
      const { token, nonce } = gmail.tanda;
      const { status } = await daftarGmail({ id_token: token, nonce, ...data });
      if (status === 'disetujui') await masukGmail(gmail.tanda);
      else setGmail({ tahap: status, tanda: gmail.tanda });
    } catch (err) {
      setAuthError(GALAT_DAFTAR[err instanceof GalatAkun ? err.kode : ''] ?? 'Pendaftaran gagal, coba lagi');
    }
  }, [gmail, masukGmail]);

  const menunggu = gmail?.tahap === 'menunggu' ? gmail.tanda : null;
  useCekBerkala(useMemo(() => (menunggu ? () => masukGmail(menunggu, true) : null), [menunggu, masukGmail]));
  const tutupGmail = useCallback(() => { setGmail(null); setAuthError(null); }, []);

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
    <AuthContext.Provider value={{ user, loading, login, logout, authError, sessionEnded, gmail, bukaGmail, kirimDaftar, tutupGmail }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}
