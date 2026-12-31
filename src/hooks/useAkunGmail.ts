import { useCallback, useEffect, useState } from 'react';
import { useCekBerkala } from './useCekBerkala';
import { daftarAkun, GalatAkun, putuskanAkun, type AkunGmail, type TindakanAkun } from '../services/akun';

const PESAN: Record<string, string> = {
  nik_dipakai: 'Akun dengan NIK ini sudah terhubung ke Gmail lain.',
  email_dipakai: 'Gmail ini sudah dipakai akun lain.',
  akun_sendiri: 'Akun Anda sendiri tidak bisa diubah di sini.',
  belum_dicabut: 'Cabut akses akun ini dulu.',
  akun_lama: 'Akun lama tidak bisa dihapus di sini.',
  koneksi: 'Gagal terhubung ke server.',
};

const JEDA_CEK_MS = 30_000;

const pesanAkun = (err: unknown): string =>
  (err instanceof GalatAkun && PESAN[err.kode]) || 'Belum berhasil. Coba lagi.';

export function useAkunGmail(aktif: boolean) {
  const [akun, setAkun] = useState<AkunGmail[] | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [kabar, setKabar] = useState<string | null>(null);

  const muat = useCallback(async () => {
    if (!aktif) return;
    try { setAkun(await daftarAkun()); setGalat(null); } catch (err) { setGalat(pesanAkun(err)); }
  }, [aktif]);

  const segarkan = useCallback(async () => { setAkun(await daftarAkun()); }, []);
  useCekBerkala(aktif ? segarkan : null, JEDA_CEK_MS);

  const putuskan = useCallback(async ({ id, email }: AkunGmail, tindakan: TindakanAkun) => {
    setKabar(null);
    try {
      const { surat } = await putuskanAkun(id, tindakan);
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
