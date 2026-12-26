import { useLayoutEffect, useRef } from 'react';
import { Mic } from 'lucide-react';

function rapatkan(bubble: HTMLElement, teks: HTMLElement) {
  bubble.style.width = '';
  const range = document.createRange();
  range.selectNodeContents(teks);
  const kanan = Math.max(...Array.from(range.getClientRects(), r => r.right));
  const kotak = bubble.getBoundingClientRect();
  if (!Number.isFinite(kanan) || !kotak.width) return;
  const skala = kotak.width / bubble.offsetWidth;
  const sisa = (kotak.right - kanan) / skala - parseFloat(getComputedStyle(bubble).paddingRight);
  if (sisa > 2) bubble.style.width = `${Math.ceil(bubble.offsetWidth - sisa) + 1}px`;
}

export function UserBubble({ text, voice }: { text: string; voice: boolean }) {
  const bubble = useRef<HTMLDivElement>(null);
  const teks = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const kotak = bubble.current;
    const isi = teks.current;
    const baris = kotak?.closest('.msg-user');
    if (!kotak || !isi || !baris) return;
    let lebar = 0;
    const ukur = () => {
      const kini = baris.clientWidth;
      if (kini === lebar) return;
      lebar = kini;
      rapatkan(kotak, isi);
    };
    ukur();
    const pengamat = new ResizeObserver(ukur);
    pengamat.observe(baris);
    let aktif = true;
    void document.fonts?.ready.then(() => { if (aktif) rapatkan(kotak, isi); });
    return () => { aktif = false; pengamat.disconnect(); };
  }, [text, voice]);

  return (
    <div ref={bubble} className="user-bubble">
      {voice && <Mic size={14} strokeWidth={2} className="voice-message-icon" role="img" aria-label="Dikirim lewat suara" />}
      <span ref={teks}>{text}</span>
    </div>
  );
}
