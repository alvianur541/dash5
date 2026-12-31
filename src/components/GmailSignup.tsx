import { useEffect, useState, type FormEvent } from 'react';
import { ChevronDown, Clock, Loader2, ShieldX } from 'lucide-react';
import { JABATAN, kabarLewatEmail } from '../services/akun';
import type { DataDaftar, TahapGmail } from './AuthProvider';
import { LogoGoogle } from './LogoGoogle';

interface GmailSignupProps {
  tahap: TahapGmail;
  email: string;
  nama: string;
  galat: string | null;
  inputClass: string;
  onDaftar: (data: DataDaftar) => Promise<void>;
  onKembali: () => void;
}

const PESAN = {
  menunggu: { Ikon: Clock, judul: 'Menunggu persetujuan', isi: 'Pendaftaran Anda sudah terkirim. Begitu disetujui, halaman ini langsung membuka aplikasi.' },
  ditolak: { Ikon: ShieldX, judul: 'Akses belum diberikan', isi: 'Hubungi pengelola aplikasi ini untuk membuka akses akun Anda.' },
} as const;

export function GmailSignup({ tahap, email, nama: namaAwal, galat, inputClass, onDaftar, onKembali }: GmailSignupProps) {
  const [data, setData] = useState<DataDaftar>({ nama: namaAwal, nik: '', jabatan: '' });
  const [sibuk, setSibuk] = useState(false);
  const [lewatEmail, setLewatEmail] = useState(false);
  useEffect(() => {
    let hidup = true;
    void kabarLewatEmail().then(ada => { if (hidup) setLewatEmail(ada); });
    return () => { hidup = false; };
  }, []);

  const ubah = (bagian: Partial<DataDaftar>) => setData(lama => ({ ...lama, ...bagian }));
  const kirim = async (e: FormEvent) => {
    e.preventDefault();
    setSibuk(true);
    try { await onDaftar(data); } finally { setSibuk(false); }
  };
  const pesan = tahap === 'daftar' ? null : PESAN[tahap];

  return (
    <div className="gmail-panel">
      {pesan && <pesan.Ikon size={34} className="gmail-icon" aria-hidden="true" />}
      <h2>{pesan ? pesan.judul : 'Daftar akun baru'}</h2>
      <p className="gmail-email"><LogoGoogle size={18} /><span>{email}</span></p>
      {pesan ? (
        <>
          <p role="status">{pesan.isi}</p>
          {tahap === 'menunggu' && lewatEmail && <p>Kabarnya juga kami kirim ke email Anda, jadi halaman ini boleh ditutup.</p>}
          {galat && <p role="alert" className="gmail-error">{galat}</p>}
        </>
      ) : (
        <form onSubmit={e => void kirim(e)}>
          <div className="signup-field">
            <label htmlFor="daftar-nama">Nama</label>
            <input id="daftar-nama" value={data.nama} onChange={e => ubah({ nama: e.target.value })} required minLength={2} maxLength={60}
              placeholder="Nama lengkap" autoComplete="name" className={inputClass} />
          </div>
          <div className="signup-field">
            <label htmlFor="daftar-nik">NIK</label>
            <input id="daftar-nik" value={data.nik} onChange={e => ubah({ nik: e.target.value })} required maxLength={12} pattern="\s*[Hh]?\s*[0-9]{1,7}\s*"
              title="Angka NIK, contoh H0001234" placeholder="Contoh: H0001234" autoComplete="off" autoCapitalize="characters" spellCheck={false} className={inputClass} />
          </div>
          <div className="signup-field">
            <label htmlFor="daftar-jabatan">Jabatan</label>
            <div className="signup-select">
              <select id="daftar-jabatan" value={data.jabatan} onChange={e => ubah({ jabatan: e.target.value })} required
                data-kosong={!data.jabatan || undefined} className={inputClass}>
                <option value="" disabled hidden>Pilih jabatan</option>
                {JABATAN.map(j => <option key={j} value={j}>{j}</option>)}
              </select>
              <ChevronDown size={20} aria-hidden="true" />
            </div>
          </div>
          {galat && <p role="alert" className="gmail-error">{galat}</p>}
          <button type="submit" className="gmail-main" disabled={sibuk}>
            {sibuk ? <Loader2 className="w-4 h-4 animate-spin" aria-label="Memproses" /> : 'Kirim pendaftaran'}
          </button>
        </form>
      )}
      <button type="button" className="gmail-back" onClick={onKembali} disabled={sibuk}>Kembali ke halaman masuk</button>
    </div>
  );
}
