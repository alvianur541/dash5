const KUNCI = 'dash-gmail-login';
const UMUR_MS = 10 * 60_000;
const ALAMAT = 'https://accounts.google.com/o/oauth2/v2/auth';

export interface TandaGmail {
  token: string;
  nonce: string;
  email: string;
  nama: string;
}

export type HasilGmail = TandaGmail | 'batal' | 'gagal' | null;

function acak(): string {
  const isi = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...isi)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sidik(teks: string): Promise<string> {
  const isi = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(teks));
  return [...new Uint8Array(isi)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function isiToken(token: string): Record<string, unknown> {
  try {
    const mentah = atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(mentah, c => c.charCodeAt(0)))) as Record<string, unknown>;
  } catch {
    return {};
  }
}

const teks = (nilai: unknown) => (typeof nilai === 'string' ? nilai : '');

export async function alamatGmail(idKlien: string, asal: string): Promise<string> {
  const nonce = acak();
  const state = acak();
  localStorage.setItem(KUNCI, JSON.stringify({ nonce, state, sampai: Date.now() + UMUR_MS }));
  const isi = new URLSearchParams({
    client_id: idKlien, redirect_uri: `${asal}/`, response_type: 'id_token', scope: 'openid email profile',
    nonce: await sidik(nonce), state, prompt: 'select_account',
  });
  return `${ALAMAT}?${isi}`;
}

export function bacaHasilGmail(hash: string, bersihkan: () => void): HasilGmail {
  const isi = new URLSearchParams(hash.replace(/^#/, ''));
  if (!isi.has('state') || !(isi.has('id_token') || isi.has('error'))) return null;
  bersihkan();
  let simpanan: { nonce?: string; state?: string; sampai?: number } = {};
  try {
    simpanan = JSON.parse(localStorage.getItem(KUNCI) || '{}');
    localStorage.removeItem(KUNCI);
  } catch {}
  if (isi.get('error') === 'access_denied') return 'batal';
  const token = isi.get('id_token');
  if (!token || !simpanan.nonce || simpanan.state !== isi.get('state') || Date.now() > (simpanan.sampai ?? 0)) return 'gagal';
  const klaim = isiToken(token);
  return { token, nonce: simpanan.nonce, email: teks(klaim.email), nama: teks(klaim.name) };
}

const hasilAwal: HasilGmail = typeof window === 'undefined'
  ? null
  : bacaHasilGmail(window.location.hash, () => window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search));

export const hasilGmail = (): HasilGmail => hasilAwal;
