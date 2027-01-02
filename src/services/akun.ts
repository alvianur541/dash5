import { getAuthToken, supabase, supabaseUrl } from './supabase';

const BATAS_MS = 20_000;

export const JABATAN = ['Teknisi', 'Section Head', 'Unit Head', 'Manager'] as const;

export type StatusAkun = 'menunggu' | 'disetujui' | 'ditolak';
export type TindakanAkun = 'setujui' | 'tolak' | 'cabut' | 'hapus';

export interface AkunGmail {
  id: string;
  email: string;
  nama: string | null;
  status: StatusAkun;
  nik_dipakai: string | null;
  bisa_dihapus?: boolean;
  hapus_permanen?: boolean;
}

export class GalatAkun extends Error {
  constructor(readonly kode: string) { super(kode); }
}

const jalurGoogle = !!supabaseUrl && /\/google$/.test(supabaseUrl);

async function minta<T>(jalur: string, isi?: unknown, token?: string | null): Promise<T> {
  const ctrl = new AbortController();
  const pewaktu = setTimeout(() => ctrl.abort(), BATAS_MS);
  try {
    const r = await fetch(`${supabaseUrl}${jalur}`, {
      method: isi ? 'POST' : 'GET',
      headers: { ...(isi ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: isi ? JSON.stringify(isi) : undefined,
      signal: ctrl.signal,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new GalatAkun(typeof data.error_code === 'string' ? data.error_code : `http_${r.status}`);
    return data as T;
  } catch (err) {
    throw err instanceof GalatAkun ? err : new GalatAkun('koneksi');
  } finally {
    clearTimeout(pewaktu);
  }
}

interface Setelan { google_client_id: string | null; kabar_email?: boolean }
let setelan: Promise<Setelan | null> | null = null;

function bacaSetelan(): Promise<Setelan | null> {
  if (!supabase || !jalurGoogle) return Promise.resolve(null);
  setelan ??= minta<Setelan>('/auth/v1/settings').catch(() => { setelan = null; return null; });
  return setelan;
}

export const idKlienGmail = async (): Promise<string | null> => (await bacaSetelan())?.google_client_id ?? null;
export const kabarLewatEmail = async (): Promise<boolean> => (await bacaSetelan())?.kabar_email === true;

export const daftarGmail = (isi: { id_token: string; nonce: string; nama: string; nik: string; jabatan: string }) =>
  minta<{ status: StatusAkun }>('/auth/v1/daftar', isi);

export const daftarAkun = async () => minta<AkunGmail[]>('/kelola/akun', undefined, await getAuthToken());

type HasilAkun = { status: StatusAkun | 'dihapus'; surat?: 'terkirim' | 'gagal' | 'mati' };

const kirim = async (id: string, tindakan: Exclude<TindakanAkun, 'cabut'>) =>
  minta<HasilAkun>('/kelola/akun', { id, tindakan }, await getAuthToken());

export async function putuskanAkun(id: string, tindakan: TindakanAkun): Promise<HasilAkun> {
  if (tindakan !== 'cabut') return kirim(id, tindakan);
  const hasil = await kirim(id, 'tolak');
  if (hasil.status !== 'ditolak') throw new GalatAkun('status_berubah');
  try {
    const akun = (await daftarAkun()).find(a => a.id === id);
    if (!akun) return { status: 'dihapus' };
    if (akun.status !== 'ditolak') throw new GalatAkun('status_berubah');
    if (akun.bisa_dihapus !== true) return hasil;
    const hapus = await kirim(id, 'hapus');
    if (hapus.status !== 'dihapus') throw new GalatAkun('belum_terhapus');
    return hapus;
  } catch (err) {
    if (err instanceof GalatAkun && ['status_berubah', 'belum_dicabut'].includes(err.kode)) throw new GalatAkun('status_berubah');
    throw new GalatAkun('belum_terhapus');
  }
}
