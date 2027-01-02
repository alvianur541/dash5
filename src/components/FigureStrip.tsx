import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react';
import { m, AnimatePresence, useReducedMotion } from 'motion/react';
import { X, Crosshair, ZoomIn, ZoomOut, Maximize2, Copy, ImageOff, RotateCcw, ChevronLeft, ChevronRight, Download } from 'lucide-react';
import type { ManualFigureRef } from '../types';
import { figureObjectUrl, figureCardLabel, sanitizeFigures } from '../lib/figures';
import { useToast } from './Toast';
import { useBackClose } from '../hooks/useBackClose';

type Load = { url: string | null; error: boolean; retry: () => void };

function useFigureUrl(path: string): Load {
  const [state, setState] = useState<{ path: string; url: string | null; error: boolean }>({ path, url: null, error: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setState({ path, url: null, error: false });
    figureObjectUrl(path)
      .then(url => { if (alive) setState({ path, url, error: false }); })
      .catch(() => { if (alive) setState({ path, url: null, error: true }); });
    return () => { alive = false; };
  }, [path, attempt]);
  return { url: state.path === path ? state.url : null, error: state.path === path && state.error, retry: () => setAttempt(a => a + 1) };
}

import { plainCopy } from '../../cloudrun/src/plainCopy';

const isSchematic = (f: ManualFigureRef) => /circuit|diagram/i.test(f.kategori);

const thumbRatio = (f: ManualFigureRef) =>
  f.width > 0 && f.height > 0 ? Math.min(1.9, Math.max(0.8, f.width / f.height)) : 4 / 3;

function FigureCaption({ label }: { label: string }) {
  const [name, ...rest] = plainCopy(label).split(' · ');
  const meta = rest.join(' · ');
  const caps = /[A-Z]/.test(name) && name === name.toUpperCase();
  return (
    <span className="figure-caption">
      <span className={caps ? 'figure-caption-name is-caps' : 'figure-caption-name'}>{name}</span>
      {meta && <span className="figure-caption-meta">{meta}</span>}
    </span>
  );
}

function FigureCard({ figure, onOpen }: { figure: ManualFigureRef; onOpen: () => void }) {
  const { url, error } = useFigureUrl(figure.storagePath);
  return (
    <button type="button" className="figure-card" onClick={onOpen}
      aria-label={`Buka gambar: ${plainCopy(figure.title)}`} aria-haspopup="dialog">
      <span className={figure.kind === 'photo' ? 'figure-thumb' : 'figure-thumb is-diagram'} style={{ aspectRatio: thumbRatio(figure) }}>
        {url && <img src={url} alt="" decoding="async" draggable={false} />}
        {!url && !error && <span className="figure-loading" aria-hidden="true" />}
        {error && (
          <span className="figure-error">
            <ImageOff size={16} />
            <span>{navigator.onLine ? 'Pratinjau gagal dimuat' : 'Pratinjau tidak tersedia offline'}</span>
          </span>
        )}
      </span>
      <FigureCaption label={figureCardLabel(figure)} />
    </button>
  );
}

export function FigureStrip({ figures: raw, onOpen }: { figures: ManualFigureRef[]; onOpen: (figure: ManualFigureRef) => void }) {
  const figures = useMemo(() => sanitizeFigures(raw), [raw]);
  if (!figures.length) return null;
  const isPhotoOnly = figures.every(f => f.kind === 'photo');
  return (
    <section className="figure-strip" aria-label={isPhotoOnly ? 'Foto unit dari brosur' : 'Gambar dari manual'}>
      <div className={`figure-grid${isPhotoOnly ? '' : ' technical-grid'}${figures.length === 1 ? ' is-single' : ''}`}>
        {figures.map(f => <FigureCard key={f.id} figure={f} onOpen={() => onOpen(f)} />)}
      </div>
    </section>
  );
}

const MIN_S = 1;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function FigureLightbox({ figure, figures, onSelect, onClose }: { figure: ManualFigureRef | null; figures?: ManualFigureRef[]; onSelect?: (figure: ManualFigureRef) => void; onClose: () => void }) {
  const list = useMemo(() => sanitizeFigures(figures ?? []), [figures]);
  const dialogRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  useBackClose(!!figure, onClose);
  const pos = figure ? list.findIndex(f => f.id === figure.id) : -1;
  const go = useCallback((dir: -1 | 1) => {
    if (pos < 0 || list.length < 2 || !onSelect) return;
    onSelect(list[(pos + dir + list.length) % list.length]);
  }, [pos, list, onSelect]);
  useEffect(() => {
    if (!figure) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'Tab') {
        const controls = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), summary') ?? [])
          .filter(el => el.getClientRects().length > 0);
        const first = controls[0], last = controls[controls.length - 1];
        if (first && last && document.activeElement === (e.shiftKey ? first : last)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [figure, onClose, go]);
  return (
    <AnimatePresence>
      {figure && (
        <m.div ref={dialogRef} key="figure-lightbox" className="table-modal figure-lightbox" role="dialog" aria-modal="true" aria-label={`Gambar: ${plainCopy(figure.title)}`}
          initial={reduceMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduceMotion ? 0 : 0.15 }}>
          <LightboxBody figure={figure} galleryCount={list.length} galleryIndex={pos} onPrev={pos >= 0 && list.length > 1 && onSelect ? () => go(-1) : undefined} onNext={pos >= 0 && list.length > 1 && onSelect ? () => go(1) : undefined} onClose={onClose} />
        </m.div>
      )}
    </AnimatePresence>
  );
}

function LightboxBody({ figure, galleryCount = 0, galleryIndex = -1, onPrev, onNext, onClose }: {
  figure: ManualFigureRef; galleryCount?: number; galleryIndex?: number; onPrev?: () => void; onNext?: () => void; onClose: () => void;
}) {
  const { url, error, retry } = useFigureUrl(figure.storagePath);
  const toast = useToast();
  const [panZoom, setView] = useState({ s: 1, x: 0, y: 0 });
  const [showFocus, setShowFocus] = useState(true);
  const stageRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; s: number; mx: number; my: number; x: number; y: number } | null>(null);
  const tapStart = useRef<{ x: number; y: number; time: number } | null>(null);
  const swipe = useRef<typeof tapStart.current>(null);
  const lastTap = useRef<typeof tapStart.current>(null);
  const [viewport, setViewport] = useState({ w: 0, h: 0 });

  useEffect(() => {
    setView({ s: 1, x: 0, y: 0 });
    pointers.current.clear();
    pinch.current = swipe.current = tapStart.current = lastTap.current = null;
  }, [figure.id]);
  useEffect(() => {
    const opener = document.activeElement;
    closeRef.current?.focus();
    return () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true }); };
  }, []);
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const measure = () => {
      setViewport({ w: el.clientWidth, h: el.clientHeight });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fit = Math.max(0, Math.min((viewport.w - 16) / figure.width, (viewport.h - 16) / figure.height));
  const width = figure.width * fit, height = figure.height * fit;
  const maxS = fit ? clamp(1.5 / fit, 1.5, 8) : 4;
  const bound = (scale: number, x: number, y: number) => {
    const s = clamp(scale, MIN_S, maxS);
    const dx = Math.max(0, (width * s - viewport.w) / 2);
    const dy = Math.max(0, (height * s - viewport.h) / 2);
    return { s, x: clamp(x, -dx, dx), y: clamp(y, -dy, dy) };
  };
  const view = bound(panZoom.s, panZoom.x, panZoom.y);

  const zoomAt = (factor: number, px: number, py: number) => {
    setView(prev => {
      const { s, x, y } = bound(prev.s, prev.x, prev.y);
      const next = clamp(s * factor, MIN_S, maxS);
      return bound(next, px - (px - x) * next / s, py - (py - y) * next / s);
    });
  };

  const local = (e: { clientX: number; clientY: number }) => {
    const r = stageRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
  };

  const onPointerDown = (e: ReactPointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const point = local(e);
    pointers.current.set(e.pointerId, point);
    if (pointers.current.size === 2) {
      swipe.current = tapStart.current = lastTap.current = null;
      const [a, b] = [...pointers.current.values()];
      const { s, x, y } = view;
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, s, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, x, y };
    } else if (pointers.current.size === 1) {
      tapStart.current = { ...point, time: Date.now() };
      swipe.current = view.s <= 1.01 ? tapStart.current : null;
    }
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const cur = local(e);
    const tap = tapStart.current;
    if (tap && Math.hypot(cur.x - tap.x, cur.y - tap.y) > 8) tapStart.current = lastTap.current = null;
    pointers.current.set(e.pointerId, cur);
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const p = pinch.current;
      const s2 = clamp(p.s * (Math.hypot(a.x - b.x, a.y - b.y) / p.d), MIN_S, maxS);
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      setView(bound(s2, mx - (p.mx - p.x) * (s2 / p.s), my - (p.my - p.y) * (s2 / p.s)));
    } else if (pointers.current.size === 1 && view.s > 1) {
      setView(state => {
        const { s, x, y } = bound(state.s, state.x, state.y);
        return bound(s, x + cur.x - prev.x, y + cur.y - prev.y);
      });
    }
  };
  const onPointerUp = (e: ReactPointerEvent) => {
    const tap = tapStart.current, last = lastTap.current;
    const now = Date.now();
    if (swipe.current && e.type === 'pointerup' && view.s <= 1.01 && now - swipe.current.time < 700) {
      const end = local(e);
      const dx = end.x - swipe.current.x;
      if (Math.abs(dx) > Math.max(54, Math.abs(end.y - swipe.current.y) * 1.6)) {
        if (dx < 0) onNext?.(); else onPrev?.();
      }
    }
    swipe.current = null;
    if (tap && e.type === 'pointerup' && now - tap.time < 300) {
      if (last && now - last.time < 300 && Math.hypot(last.x - tap.x, last.y - tap.y) < 24) {
        zoomAt((view.s > 1.2 ? 1 : 2.5) / view.s, tap.x, tap.y);
        lastTap.current = null;
      } else lastTap.current = { ...tap, time: now };
    }
    tapStart.current = null;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  };
  const onWheel = (e: ReactWheelEvent) => {
    const p = local(e);
    zoomAt(Math.exp(-e.deltaY * 0.0015), p.x, p.y);
  };
  const step = (factor: number) => zoomAt(factor, 0, 0);

  const copyPn = async (pn: string) => {
    try { await navigator.clipboard.writeText(pn); toast(`Disalin: ${pn}`); } catch {}
  };
  const saveFile = () => {
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `${figure.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'diagram'}.webp`;
    a.click();
    toast('Gambar diunduh');
  };

  return (
    <>
      <div className="table-modal-bar">
        <div className="figure-lightbox-head">
          <span className="table-modal-title figure-lightbox-title">{plainCopy(figure.title)}</span>
          {galleryCount > 1 && galleryIndex >= 0 && (
            <span className="figure-gallery-count">{galleryIndex + 1}/{galleryCount}</span>
          )}
        </div>
        <div className="table-modal-actions">
          {onPrev && onNext && (
            <>
              <button className="table-modal-btn" onClick={onPrev} aria-label="Gambar sebelumnya"><ChevronLeft size={17} /></button>
              <button className="table-modal-btn" onClick={onNext} aria-label="Gambar berikutnya"><ChevronRight size={17} /></button>
            </>
          )}
          {!!figure.focus?.length && (
            <button className="table-modal-btn" onClick={() => setShowFocus(v => !v)} aria-pressed={showFocus}
              aria-label={showFocus ? 'Sembunyikan sorotan komponen' : 'Tampilkan sorotan komponen'} title="Sorotan komponen">
              <Crosshair size={16} style={showFocus ? { color: 'var(--accent-main)' } : undefined} />
            </button>
          )}
          {view.s > 1.05 && (
            <button className="figure-zoom-badge" onClick={() => setView({ s: 1, x: 0, y: 0 })} aria-label="Reset zoom">
              {view.s.toFixed(1)}×
            </button>
          )}
          <button className="table-modal-btn figure-zoom-btn" onClick={() => step(1 / 1.6)} aria-label="Perkecil" disabled={view.s <= 1.01}><ZoomOut size={16} /></button>
          <button className="table-modal-btn figure-zoom-btn" onClick={() => step(1.6)} aria-label="Perbesar" disabled={view.s >= maxS - 0.01}><ZoomIn size={16} /></button>
          <button className="table-modal-btn figure-zoom-btn" onClick={() => setView({ s: 1, x: 0, y: 0 })} aria-label="Ukuran awal" disabled={view.s === 1}><Maximize2 size={15} /></button>
          {url && <button className="table-modal-btn" onClick={saveFile} aria-label="Unduh gambar" title="Unduh gambar"><Download size={16} /></button>}
          <button ref={closeRef} className="table-modal-btn" onClick={onClose} aria-label="Tutup"><X size={17} /></button>
        </div>
      </div>
      <div className="figure-lightbox-body" ref={bodyRef}>
        {url ? (
          <div className="figure-stage" ref={stageRef}
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onWheel={onWheel}>
            <div className="figure-canvas" style={{ width, height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}>
              <img src={url} alt={plainCopy(figure.title)} draggable={false} />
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
        <span className="figure-source">{figure.kategori ? `${figure.kategori} · ` : ''}{figure.docName}{figure.kategori === 'FOTO PART' ? '' : ` · Hal. ${figure.pageNum}`}{figure.figCode ? ` · ${figure.figCode}` : ''}</span>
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
        {figure.legend && (
          <details className="figure-legend" open={figure.legend.length < 220}>
            <summary>Keterangan nomor</summary>
            <p>{figure.legend.replace(/;\s+(?=\d{1,3}\s*[-:.])/g, '\n')}</p>
          </details>
        )}
        {isSchematic(figure) && <span className="figure-note">Skema ini menunjukkan rangkaian, bukan letak fisik komponen. PN di gambar hanya referensi.</span>}
      </div>
    </>
  );
}

export default FigureStrip;
