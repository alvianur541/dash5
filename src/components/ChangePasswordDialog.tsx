import { useCallback, useEffect, useRef, useState } from 'react';
import { m, AnimatePresence } from 'motion/react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { supabase } from '../services/supabase';
import { useAuth } from './AuthProvider';
import { useBackClose } from '../hooks/useBackClose';

const INPUT_CLASS = 'password-field w-full px-4 py-2.5 rounded-full text-[16px] bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-primary)] transition-colors';

const MIN_PASSWORD = 10;

export function passwordProblem(password: string, email?: string | null): string | null {
  if (password.length < MIN_PASSWORD) return `Password minimal ${MIN_PASSWORD} karakter.`;
  const lower = password.toLowerCase();
  const account = (email ?? '').split('@')[0].toLowerCase();
  if (/^h?\d+$/.test(lower) || (account.length >= 4 && lower.includes(account))) return 'Jangan pakai NIK, angka saja, atau nama akun sebagai password.';
  return null;
}

function pwErrorText(msg = ''): string {
  if (/different from the old/i.test(msg)) return 'Password baru harus berbeda dari password lama.';
  if (/weak|at least|characters/i.test(msg)) return 'Password terlalu lemah. Pakai minimal 10 karakter, campur huruf dan angka.';
  if (/network|fetch/i.test(msg)) return 'Gagal terhubung ke server. Cek koneksi kamu.';
  if (/session|jwt|expired/i.test(msg)) return 'Sesi login habis. Keluar lalu masuk lagi, kemudian ulangi.';
  return 'Gagal ganti password. Coba lagi.';
}

export function ChangePasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user } = useAuth();
  const isDemo = user?.isDemoAccount === true;
  const [pwNew, setPwNew] = useState('');
  const [pwConfirm, setPwConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const close = useCallback(() => {
    if (loading) return;
    if (closeTimerRef.current) { clearTimeout(closeTimerRef.current); closeTimerRef.current = null; }
    setPwNew(''); setPwConfirm(''); setError(null); setSuccess(false);
    onClose();
  }, [loading, onClose]);

  useEffect(() => () => { if (closeTimerRef.current) clearTimeout(closeTimerRef.current); }, []);

  useBackClose(open, close);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isDemo) return;
    setError(null);
    const problem = passwordProblem(pwNew, user?.email);
    if (problem) { setError(problem); return; }
    if (pwNew !== pwConfirm) { setError('Password tidak cocok.'); return; }
    if (!supabase) { setError('Layanan tidak tersedia.'); return; }
    setLoading(true);
    const { error: err } = await supabase.auth.updateUser({ password: pwNew });
    if (err) { setLoading(false); setError(pwErrorText(err.message)); return; }
    if (user?.email) await supabase.auth.signInWithPassword({ email: user.email, password: pwNew }).catch(() => null);
    await supabase.auth.signOut({ scope: 'others' }).catch(() => null);
    setLoading(false);
    setSuccess(true);
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      setPwNew(''); setPwConfirm(''); setSuccess(false); onClose();
    }, 1500);
  };

  return (
    <AnimatePresence>
      {open && (
        <m.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="vv-fill z-50 flex items-center justify-center bg-black/70 px-4"
          onClick={close}
        >
          <m.div
            role="dialog"
            aria-modal="true"
            aria-label="Ganti Password"
            initial={{ opacity: 0, scale: 0.95, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 8 }}
            transition={{ duration: 0.15 }}
            className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl p-5 w-full max-w-[320px] shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <p className="text-[var(--text-primary)] font-heading font-semibold text-[17px] mb-4">Ganti Password</p>
            {isDemo ? (
              <div className="space-y-3 text-[13px] text-[var(--text-secondary)]">
                <p>Akun demo tidak bisa ubah password.</p>
                <button type="button" onClick={close}>Tutup</button>
              </div>
            ) : success ? (
              <div className="flex flex-col items-center gap-2 py-4">
                <CheckCircle2 className="w-8 h-8 text-green-400" />
                <p className="text-[13px] text-[var(--text-secondary)]">Password berhasil diubah!</p>
              </div>
            ) : (
              <form onSubmit={submit} className="space-y-2.5">
                <label className="grid gap-1.5 text-[13px] font-medium text-[var(--text-secondary)]">
                  <span>Password baru</span>
                  <input
                    type="password"
                    value={pwNew}
                    onChange={e => setPwNew(e.target.value)}
                    required
                    minLength={MIN_PASSWORD}
                    autoComplete="new-password"
                    autoFocus
                    className={INPUT_CLASS}
                  />
                </label>
                <label className="grid gap-1.5 text-[13px] font-medium text-[var(--text-secondary)]">
                  <span>Konfirmasi password</span>
                  <input
                    type="password"
                    value={pwConfirm}
                    onChange={e => setPwConfirm(e.target.value)}
                    required
                    autoComplete="new-password"
                    className={INPUT_CLASS}
                  />
                </label>
                {error && <p role="alert" className="text-[12px] text-[var(--status-danger)]">{error}</p>}
                <div className="flex gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={close}
                    className="flex-1 h-11 rounded-full border border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-primary)] text-[13px] font-medium transition-colors"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="flex-1 h-11 rounded-full bg-[var(--accent-main)] hover:brightness-110 text-white text-[13px] font-semibold transition-all disabled:opacity-50 flex items-center justify-center"
                  >
                    {loading ? <Loader2 size={14} className="animate-spin" /> : 'Simpan'}
                  </button>
                </div>
              </form>
            )}
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
