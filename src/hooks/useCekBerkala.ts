import { useEffect } from 'react';

const JEDA_MS = 15_000;

export function useCekBerkala(cek: (() => Promise<void>) | null, jeda = JEDA_MS) {
  useEffect(() => {
    if (!cek) return;
    let sibuk = false;
    const jalankan = () => {
      if (sibuk || document.hidden) return;
      sibuk = true;
      void cek().catch(() => null).finally(() => { sibuk = false; });
    };
    const jam = setInterval(jalankan, jeda);
    document.addEventListener('visibilitychange', jalankan);
    return () => { clearInterval(jam); document.removeEventListener('visibilitychange', jalankan); };
  }, [cek, jeda]);
}
