import { useCallback, useEffect, useRef, useState } from 'react';
import { useCekBerkala } from './useCekBerkala';
import { daftarAkun, GalatAkun, putuskanAkun, type AkunGmail, type TindakanAkun } from '../services/akun';

const PESAN: Record<string, string> = {
  nik_dipakai: 'Akun dengan NIK ini sudah terhubung ke Gmail lain.',
  email_dipakai: 'Gmail ini sudah dipakai akun lain.',
  akun_sendiri: 'Akun Anda sendiri tidak bisa diubah di sini.',
  belum_dicabut: 'Cabut akses akun ini dulu.',
  akun_lama: 'Akun lama tidak bisa dihapus di sini.',
  status_berubah: 'Status akun berubah. Periksa kembali daftar akun.',
  belum_terhapus: 'Akses sudah dicabut, tetapi penghapusan belum terkonfirmasi. Periksa daftar akun.',
  koneksi: 'Gagal terhubung ke server.',
};

const JEDA_CEK_MS = 30_000;

const pesanAkun = (err: unknown): string =>
  (err instanceof GalatAkun && PESAN[err.kode]) || 'Belum berhasil. Coba lagi.';

export function useAkunGmail(aktif: boolean) {
  const [akun, setAkun] = useState<AkunGmail[] | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [kabar, setKabar] = useState<string | null>(null);

  const versi = useRef(0);
  const muat = useCallback(async (senyap = false) => {
    if (!aktif) return;
    const urutan = ++versi.current;
    try {
      const daftar = await daftarAkun();
      if (urutan !== versi.current) return;
      setAkun(daftar);
      if (!senyap) setGalat(null);
    } catch (err) {
      if (!senyap && urutan === versi.current) setGalat(pesanAkun(err));
    }
  }, [aktif]);

  const segarkan = useCallback(() => muat(true), [muat]);
  useCekBerkala(aktif ? segarkan : null, JEDA_CEK_MS);

  const putuskan = useCallback(async ({ id, email }: AkunGmail, tindakan: TindakanAkun) => {
    setKabar(null);
    try {
      const { surat, status } = await putuskanAkun(id, tindakan);
      if (status === 'dihapus') setAkun(list => list?.filter(a => a.id !== id) ?? null);
      await muat();
      if (surat === 'terkirim') setKabar(`Email pemberitahuan terkirim ke ${email}.`);
      if (surat === 'gagal') setGalat(`Akun sudah disetujui, tetapi email ke ${email} gagal terkirim.`);
    } catch (err) {
      await muat();
      setGalat(pesanAkun(err));
    }
  }, [muat]);

  useEffect(() => { void muat(); }, [muat]);

  const lupakanKabar = useCallback(() => setKabar(null), []);

  return { akun, galat, kabar, lupakanKabar, muat, putuskan, menunggu: akun?.filter(a => a.status === 'menunggu').length ?? 0 };
}
