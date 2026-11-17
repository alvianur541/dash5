import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react';
import { m, AnimatePresence } from 'motion/react';
import { X, Crosshair, ZoomIn, ZoomOut, Maximize2, Copy, ImageOff, RotateCcw, Image as ImageIcon } from 'lucide-react';
import type { ManualFigureRef } from '../types';
import { figureObjectUrl, figureSourceLabel, sanitizeFigures } from '../lib/figures';
import { useToast } from './Toast';

type Load = { url: string | null; error: boolean; retry: () => void };

function useFigureUrl(path: string): Load {
  const [state, setState] = useState<{ url: string | null; error: boolean }>({ url: null, error: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setState({ url: null, error: false });
    figureObjectUrl(path)
      .then(url => { if (alive) setState({ url, error: false }); })
      .catch(() => { if (alive) setState({ url: null, error: true }); });
    return () => { alive = false; };
  }, [path, attempt]);
  return { ...state, retry: () => setAttempt(a => a + 1) };
}

const isSchematic = (f: ManualFigureRef) => /circuit|diagram/i.test(f.kategori);

function FigureCard({ figure, onOpen }: { figure: ManualFigureRef; onOpen: () => void }) {
  const { url, error, retry } = useFigureUrl(figure.storagePath);
  return (
    <div className="figure-card">
      <button type="button" className="figure-thumb" onClick={url ? onOpen : retry} aria-label={url ? `Buka gambar: ${figure.title}` : `Muat ulang gambar: ${figure.title}`}
        style={{ aspectRatio: `${figure.width} / ${figure.height}` }}>
        {url && <img src={url} alt={figure.title} decoding="async" draggable={false} />}
        {!url && !error && <span className="figure-loading" aria-hidden="true" />}
        {error && (
          <span className="figure-error">
            <ImageOff size={18} />
            <span>{navigator.onLine ? 'Gambar gagal dimuat — ketuk untuk coba lagi' : 'Offline — gambar belum tersimpan'}</span>
          </span>
        )}
      </button>
      <div className="figure-meta">
        <span className="figure-title">{figure.title}</span>
        <span className="figure-source">{figureSourceLabel(figure)}</span>
      </div>
    </div>
  );
}

export function FigureStrip({ figures: raw, onOpen }: { figures: ManualFigureRef[]; onOpen: (figure: ManualFigureRef) => void }) {
  const figures = useMemo(() => sanitizeFigures(raw), [raw]);
  if (!figures.length) return null;
  return (
    <section className="figure-strip" aria-label="Gambar dari manual">
      <div className="figure-strip-head">Gambar dari manual</div>
      <div className="figure-row">
        {figures.map(f => <FigureCard key={f.id} figure={f} onOpen={() => onOpen(f)} />)}
      </div>
      {figures.some(isSchematic) && (
        <p className="figure-note">Skema rangkaian: menunjukkan posisi di diagram, bukan letak fisik di unit. Part number di gambar hanya referensi — order tetap cek Parts Catalog.</p>
      )}
    </section>
  );
}

export function FigureChips({ figures: raw, onOpen }: { figures: ManualFigureRef[]; onOpen: (figure: ManualFigureRef) => void }) {
  const figures = useMemo(() => sanitizeFigures(raw).slice(0, 3), [raw]);
  if (!figures.length) return null;
  return (
    <nav className="figure-chips" aria-label="Gambar manual lain">
      {figures.map(f => (
        <button key={f.id} type="button" className="figure-chip" onClick={() => onOpen(f)} title={`${f.title} — ${figureSourceLabel(f)}`}>
          <ImageIcon size={13} aria-hidden="true" />
          <span>{chipLabel(f)}</span>
        </button>
      ))}
    </nav>
  );
}

function chipLabel(f: ManualFigureRef): string {
  if (f.kind === 'sheet') return /hydraulic/i.test(f.title) ? 'Diagram hidrolik lengkap' : /electrical/i.test(f.title) ? 'Diagram kelistrikan lengkap' : f.title.replace(/\s*\(lembar penuh\)\s*$/i, '');
  const inti = f.title.replace(/\s+·\s+.*$/, '').replace(/\s*\[\d+\/\d+\]/g, '').replace(/\s*\(Component Layout\)/i, '').replace(/\s*\(\+.*$/, '').replace(/\s+—\s+Hidrolik\s+(Standard|Optional)$/i, (_, v: string) => v === 'Optional' ? ' (Optional)' : '');
  return inti.length > 34 ? `${inti.slice(0, 32).trimEnd()}…` : inti;
}

const MIN_S = 1;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function FigureLightbox({ figure, onClose }: { figure: ManualFigureRef | null; onClose: () => void }) {
  useEffect(() => {
    if (!figure) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [figure, onClose]);
  return (
    <AnimatePresence>
      {figure && (
        <m.div key="figure-lightbox" className="table-modal figure-lightbox" role="dialog" aria-modal="true" aria-label={`Gambar: ${figure.title}`}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
          <LightboxBody figure={figure} onClose={onClose} />
        </m.div>
      )}
    </AnimatePresence>
  );
}

function LightboxBody({ figure, onClose }: { figure: ManualFigureRef; onClose: () => void }) {
  const { url, error, retry } = useFigureUrl(figure.storagePath);
  const toast = useToast();
  const [view, setView] = useState({ s: 1, x: 0, y: 0 });
  const [showFocus, setShowFocus] = useState(true);
  const viewRef = useRef(view);
  viewRef.current = view;
  const stageRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; s: number; mx: number; my: number; x: number; y: number } | null>(null);
  const lastTap = useRef(0);
  const [fit, setFit] = useState({ w: 0, h: 0 });

  useEffect(() => { closeRef.current?.focus(); }, []);
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const ar = figure.width / figure.height;
    const measure = () => {
      const W = el.clientWidth - 16, H = el.clientHeight - 16;
      const w = Math.max(40, Math.min(W, H * ar));
      setFit({ w, h: w / ar });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [figure.width, figure.height]);

  const maxS = fit.w ? Math.max(1.5, Math.min(8, (figure.width / fit.w) * 1.5)) : 4;
  const bound = useCallback((s: number, x: number, y: number) => {
    const W = fit.w, H = fit.h;
    return { s, x: clamp(x, W - W * s, 0), y: clamp(y, H - H * s, 0) };
  }, [fit.w, fit.h]);

  const zoomAt = useCallback((next: number, px: number, py: number) => {
    const { s, x, y } = viewRef.current;
    const s2 = clamp(next, MIN_S, maxS);
    setView(bound(s2, px - (px - x) * (s2 / s), py - (py - y) * (s2 / s)));
  }, [bound, maxS]);

  const local = (e: { clientX: number; clientY: number }) => {
    const r = stageRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onPointerDown = (e: ReactPointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, local(e));
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const { s, x, y } = viewRef.current;
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, s, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, x, y };
    } else if (pointers.current.size === 1) {
      const now = Date.now();
      if (now - lastTap.current < 300) {
        const p = local(e);
        zoomAt(viewRef.current.s > 1.2 ? 1 : Math.min(2.5, maxS), p.x, p.y);
        lastTap.current = 0;
      } else lastTap.current = now;
    }
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const cur = local(e);
    pointers.current.set(e.pointerId, cur);
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const p = pinch.current;
      const s2 = clamp(p.s * (Math.hypot(a.x - b.x, a.y - b.y) / p.d), MIN_S, maxS);
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      setView(bound(s2, mx - (p.mx - p.x) * (s2 / p.s), my - (p.my - p.y) * (s2 / p.s)));
    } else if (pointers.current.size === 1 && viewRef.current.s > 1) {
      const { s, x, y } = viewRef.current;
      setView(bound(s, x + cur.x - prev.x, y + cur.y - prev.y));
    }
  };
  const onPointerUp = (e: ReactPointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  };
  const onWheel = (e: ReactWheelEvent) => {
    const p = local(e);
    zoomAt(viewRef.current.s * Math.exp(-e.deltaY * 0.0015), p.x, p.y);
  };
  const step = (k: number) => zoomAt(viewRef.current.s * k, fit.w / 2, fit.h / 2);

  const copyPn = async (pn: string) => {
    try { await navigator.clipboard.writeText(pn); toast(`Disalin: ${pn}`); } catch {}
  };

  return (
    <>
      <div className="table-modal-bar">
        <span className="table-modal-title figure-lightbox-title">{figure.title}</span>
        <div className="table-modal-actions">
          {!!figure.focus?.length && (
            <button className="table-modal-btn" onClick={() => setShowFocus(v => !v)} aria-pressed={showFocus}
              aria-label={showFocus ? 'Sembunyikan sorotan komponen' : 'Tampilkan sorotan komponen'} title="Sorotan komponen">
              <Crosshair size={16} style={showFocus ? { color: 'var(--accent-main)' } : undefined} />
            </button>
          )}
          <button className="table-modal-btn figure-zoom-btn" onClick={() => step(1 / 1.6)} aria-label="Perkecil"><ZoomOut size={16} /></button>
          <button className="table-modal-btn figure-zoom-btn" onClick={() => step(1.6)} aria-label="Perbesar" disabled={view.s >= maxS - 0.01}><ZoomIn size={16} /></button>
          <button className="table-modal-btn" onClick={() => setView({ s: 1, x: 0, y: 0 })} aria-label="Ukuran awal" disabled={view.s === 1}><Maximize2 size={15} /></button>
          <button ref={closeRef} className="table-modal-btn" onClick={onClose} aria-label="Tutup"><X size={17} /></button>
        </div>
      </div>
      <div className="figure-lightbox-body" ref={bodyRef}>
        {url ? (
          <div className="figure-stage" ref={stageRef} style={{ width: fit.w, height: fit.h }}
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onWheel={onWheel}>
            <div className="figure-canvas" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}>
              <img src={url} alt={figure.title} draggable={false} />
              {showFocus && figure.focus?.map((b, i) => (
                <i key={i} className="figure-focus" style={{ left: `${b[0] * 100}%`, top: `${b[1] * 100}%`, width: `${b[2] * 100}%`, height: `${b[3] * 100}%` }} />
              ))}
            </div>
          </div>
        ) : error ? (
          <button className="figure-retry" onClick={retry}><RotateCcw size={15} /> Muat ulang gambar</button>
        ) : <span className="figure-loading figure-loading-lg" aria-label="Memuat gambar" />}
      </div>
      <div className="figure-lightbox-foot">
        <span className="figure-source">{figure.docName} · Hal. {figure.pageNum}{figure.figCode ? ` · ${figure.figCode}` : ''}</span>
        {!!figure.partNumbers?.length && (
          <div className="figure-pn-row">
            <span className="figure-pn-label">Part no. di gambar:</span>
            {figure.partNumbers.map(pn => (
              <button key={pn} className="figure-pn" onClick={() => copyPn(pn)} aria-label={`Salin part number ${pn}`}>
                <Copy size={12} /> {pn}
              </button>
            ))}
          </div>
        )}
        {isSchematic(figure) && <span className="figure-note">Skema rangkaian — bukan letak fisik. PN di gambar hanya referensi.</span>}
      </div>
    </>
  );
}

export default FigureStrip;
