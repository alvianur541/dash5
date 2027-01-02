import { useEffect, useState } from 'react';
import { m, AnimatePresence } from 'motion/react';
import { Loader2, MailCheck, X } from 'lucide-react';
import { useBackClose } from '../hooks/useBackClose';
import type { useAkunGmail } from '../hooks/useAkunGmail';
import type { AkunGmail, StatusAkun, TindakanAkun } from '../services/akun';

interface AccountsDialogProps {
  open: boolean;
  onClose: () => void;
  data: ReturnType<typeof useAkunGmail>;
}

const BAGIAN: { status: StatusAkun; judul: string }[] = [
  { status: 'menunggu', judul: 'Menunggu' },
  { status: 'disetujui', judul: 'Punya akses' },
  { status: 'ditolak', judul: 'Tidak punya akses' },
];

const TOMBOL: Record<TindakanAkun, { teks: string; yakin?: string; kelas: string }> = {
  tolak: { teks: 'Tolak', kelas: 'account-plain' },
  setujui: { teks: 'Setujui', kelas: 'account-main' },
  cabut: { teks: 'Cabut akses', yakin: 'Ya, cabut', kelas: 'account-danger' },
  hapus: { teks: 'Hapus', yakin: 'Ya, hapus', kelas: 'account-plain' },
};

const PERINGATAN_HAPUS = 'Akun dan semua riwayat chatnya akan dihapus permanen.';
const PERINGATAN_NONAKTIF = 'Akun tidak bisa dipakai lagi. Riwayat chatnya tetap tersimpan.';

const peringatan = (akun: AkunGmail): string =>
  akun.hapus_permanen === false ? PERINGATAN_NONAKTIF : PERINGATAN_HAPUS;

const pilihan = (akun: AkunGmail): TindakanAkun[] => {
  if (akun.status === 'menunggu') return ['tolak', 'setujui'];
  if (akun.status === 'disetujui') return ['cabut'];
  return [akun.bisa_dihapus ? 'hapus' : 'setujui'];
};

function BarisAkun({ akun, onPutus }: { akun: AkunGmail; onPutus: (akun: AkunGmail, tindakan: TindakanAkun) => Promise<void> }) {
  const [yakin, setYakin] = useState<TindakanAkun | null>(null);
  const [jalan, setJalan] = useState<TindakanAkun | null>(null);
  const putus = async (tindakan: TindakanAkun) => {
    setJalan(tindakan);
    try { await onPutus(akun, tindakan); } finally { setJalan(null); setYakin(null); }
  };
  const tekan = (tindakan: TindakanAkun) => {
    if (TOMBOL[tindakan].yakin && yakin !== tindakan) setYakin(tindakan);
    else void putus(tindakan);
  };
  return (
    <li className="account-row" data-status={akun.status} data-yakin={yakin ?? undefined}>
      <div className="account-info">
        <strong>{akun.nama || akun.email}</strong>
        {akun.nama && <span>{akun.email}</span>}
        {akun.nik_dipakai && akun.status === 'menunggu' && <span className="account-warn">NIK ini milik akun lama {akun.nik_dipakai}</span>}
        {yakin && <span role="alert" className="account-warn">{peringatan(akun)}</span>}
      </div>
      <div className="account-actions">
        {yakin && <button type="button" className="account-plain" disabled={!!jalan} onClick={() => setYakin(null)}>Batal</button>}
        {(yakin ? [yakin] : pilihan(akun)).map(t => (
          <button key={t} type="button" className={yakin ? 'account-danger' : TOMBOL[t].kelas} disabled={!!jalan} onClick={() => tekan(t)}>
            {jalan === t ? <Loader2 size={16} className="animate-spin" aria-label="Memproses" /> : yakin ? TOMBOL[t].yakin : TOMBOL[t].teks}
          </button>
        ))}
      </div>
    </li>
  );
}

export function AccountsDialog({ open, onClose, data }: AccountsDialogProps) {
  const { akun, galat, kabar, lupakanKabar, muat, putuskan } = data;
  useBackClose(open, onClose);
  useEffect(() => {
    if (!open) return;
    lupakanKabar();
    void muat();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, muat, lupakanKabar]);

  return (
    <AnimatePresence>
      {open && (
        <m.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="vv-fill z-50 flex items-end sm:items-center justify-center bg-black/60"
          onClick={onClose}
        >
          <m.div
            initial={{ opacity: 0, y: 32, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.32, 0.72, 0, 1] }}
            role="dialog"
            aria-modal="true"
            aria-label="Daftar Account"
            className="help-dialog"
            onClick={e => e.stopPropagation()}
          >
            <div className="help-head">
              <h2>Daftar Account</h2>
              <button type="button" onClick={onClose} aria-label="Tutup Daftar Account"><X size={22} /></button>
            </div>
            <div className="help-body scrollbar-hide">
              {galat && <p role="alert" className="account-warn account-error">{galat}</p>}
              {kabar && !galat && <p role="status" className="account-sent"><MailCheck size={18} aria-hidden="true" /><span>{kabar}</span></p>}
              {!akun && !galat && <p className="help-loading"><Loader2 size={18} className="animate-spin" aria-hidden="true" />Memuat daftar akun</p>}
              {akun && !akun.length && <p>Belum ada pendaftar.</p>}
              {akun && BAGIAN.map(({ status, judul }) => {
                const isi = akun.filter(a => a.status === status);
                return isi.length > 0 && (
                  <section key={status}>
                    <h3>{judul}</h3>
                    <ul className="help-box">{isi.map(a => <BarisAkun key={a.id} akun={a} onPutus={putuskan} />)}</ul>
                  </section>
                );
              })}
            </div>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
