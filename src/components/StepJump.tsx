import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { ChevronUp } from 'lucide-react';
import { useBackClose } from '../hooks/useBackClose';

interface Posisi { index: number; langkah: { nomor: string; judul: string }[] }

const MIN_LANGKAH = 3;

export function StepJump({ scrollRef }: { scrollRef: RefObject<HTMLDivElement | null> }) {
  const [posisi, setPosisi] = useState<Posisi | null>(null);
  const [open, setOpen] = useState(false);
  const elemen = useRef<HTMLElement[]>([]);
  const tujuan = useRef<{ el: HTMLElement; top: number; sampai: boolean } | null>(null);
  const wadah = useRef<HTMLDivElement>(null);
  const tombol = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useBackClose(open, close);

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    let frame = 0;
    let kunci = '';
    const baca = () => {
      frame = 0;
      const kotak = scroll.getBoundingClientRect();
      const tinggi = scroll.clientHeight;
      const sisa = scroll.scrollHeight - scroll.scrollTop - tinggi;
      const turun = Math.min(1, Math.max(0, 1 - sisa / (tinggi * 0.5)));
      const garis = kotak.top + tinggi * (0.35 + 0.4 * turun);
      const jawaban = Array.from(scroll.querySelectorAll<HTMLElement>('.ai-msg-wrap'));
      const aktif = jawaban.filter(el => el.getBoundingClientRect().top <= garis).pop();
      const batas = aktif?.getBoundingClientRect();
      const judul = aktif ? Array.from(aktif.querySelectorAll<HTMLElement>('.md-step')) : [];
      const lewat = !!batas && aktif !== jawaban[jawaban.length - 1] && batas.bottom < garis;
      if (!batas || lewat || judul.length < MIN_LANGKAH || batas.height < tinggi) {
        elemen.current = [];
        if (kunci) { kunci = ''; setPosisi(null); setOpen(false); }
        return;
      }
      elemen.current = judul;
      if (tujuan.current) {
        const dekat = Math.abs(scroll.scrollTop - tujuan.current.top) < 4;
        if (dekat) tujuan.current.sampai = true;
        else if (tujuan.current.sampai) tujuan.current = null;
      }
      const dikunci = tujuan.current ? judul.indexOf(tujuan.current.el) : -1;
      const index = dikunci >= 0 ? dikunci : judul.filter(el => el.getBoundingClientRect().top <= garis).length - 1;
      const langkah = judul.map(el => {
        const nomor = el.querySelector('.md-step-no')?.textContent?.trim() ?? '';
        return { nomor, judul: (el.textContent ?? '').slice(nomor.length).trim() };
      });
      const baru = JSON.stringify([index, langkah]);
      if (baru === kunci) return;
      kunci = baru;
      setPosisi({ index, langkah });
    };
    const jadwal = () => { if (!frame) frame = requestAnimationFrame(baca); };
    const lepas = () => { tujuan.current = null; };
    const pengamat = new ResizeObserver(jadwal);
    pengamat.observe(scroll);
    const daftar = scroll.querySelector('.chat-messages-list');
    if (daftar) pengamat.observe(daftar);
    scroll.addEventListener('scroll', jadwal, { passive: true });
    for (const jenis of ['wheel', 'touchmove', 'pointerdown', 'keydown']) scroll.addEventListener(jenis, lepas, { passive: true });
    jadwal();
    return () => {
      cancelAnimationFrame(frame);
      pengamat.disconnect();
      scroll.removeEventListener('scroll', jadwal);
      for (const jenis of ['wheel', 'touchmove', 'pointerdown', 'keydown']) scroll.removeEventListener(jenis, lepas);
    };
  }, [scrollRef]);

  useEffect(() => {
    if (!open) return;
    wadah.current?.querySelector('[aria-current="step"]')?.scrollIntoView({ block: 'nearest' });
    const luar = (e: PointerEvent) => { if (!wadah.current?.contains(e.target as Node)) setOpen(false); };
    const tutup = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); tombol.current?.focus(); } };
    document.addEventListener('pointerdown', luar);
    document.addEventListener('keydown', tutup);
    return () => {
      document.removeEventListener('pointerdown', luar);
      document.removeEventListener('keydown', tutup);
    };
  }, [open]);

  const tampil = !!posisi;
  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll || !tampil) return;
    scroll.dataset.steps = '';
    return () => { delete scroll.dataset.steps; };
  }, [scrollRef, tampil]);

  if (!posisi) return null;
  const { index, langkah } = posisi;
  const inggris = /^step/i.test(langkah[0].nomor);
  const ringkas = index < 0
    ? `${langkah.length} ${inggris ? 'steps' : 'langkah'}`
    : `${inggris ? 'Step' : 'Langkah'} ${index + 1} ${inggris ? 'of' : 'dari'} ${langkah.length}`;

  function lompat(ke: number) {
    const scroll = scrollRef.current;
    const el = elemen.current[ke];
    setOpen(false);
    tombol.current?.focus({ preventScroll: true });
    if (!scroll || !el) return;
    const jarak = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
    const top = el.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop - jarak;
    tujuan.current = { el, top: Math.min(top, scroll.scrollHeight - scroll.clientHeight), sampai: false };
    const halus = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    scroll.scrollTo({ top, behavior: halus ? 'smooth' : 'auto' });
    setPosisi(p => (p ? { ...p, index: ke } : p));
  }

  return (
    <div ref={wadah} className="step-jump">
      {open && (
        <nav className="step-list" aria-label={inggris ? 'Steps in this answer' : 'Langkah di jawaban ini'}>
          {langkah.map((l, i) => (
            <button key={i} type="button" aria-current={i === index ? 'step' : undefined} onClick={() => lompat(i)}>
              <span aria-hidden="true">{i + 1}</span>
              <span>{l.judul}</span>
            </button>
          ))}
        </nav>
      )}
      <button ref={tombol} type="button" className="step-pill" aria-expanded={open}
        aria-label={`${ringkas}, ${inggris ? 'choose a step' : 'pilih langkah'}`} onClick={() => setOpen(v => !v)}>
        <span>{ringkas}</span>
        <ChevronUp size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
