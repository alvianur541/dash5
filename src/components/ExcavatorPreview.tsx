import { useEffect, useRef, useState } from 'react';
import { Rotate3D, X } from 'lucide-react';
import modelUrl from '../assets/zx200.glb?url';
import { UnitIcon } from './UnitIcons';

export function ExcavatorPreview() {
  const [view, setView] = useState<'photo' | 'loading' | 'ready' | 'error'>('photo');
  const active = view === 'loading' || view === 'ready';
  const mount = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const attempt = useRef(0);

  useEffect(() => {
    if (!active || !mount.current) return;
    const container = mount.current;
    let cancelled = false;
    const fail = () => {
      if (!cancelled) setView('error');
    };
    const timeout = window.setTimeout(fail, 30000);
    const events = new AbortController();
    import('@google/model-viewer').then(() => {
      if (cancelled) return;
      const viewer = document.createElement('model-viewer');
      viewer.setAttribute('alt', 'Model 3D ekskavator ZX200. Geser atau gunakan tombol panah untuk memutar.');
      viewer.setAttribute('camera-controls', '');
      viewer.setAttribute('disable-pan', '');
      viewer.setAttribute('touch-action', 'pan-y');
      viewer.setAttribute('camera-orbit', '22deg 78deg 86%');
      viewer.setAttribute('exposure', '0.92');
      viewer.setAttribute('interaction-prompt', 'none');
      viewer.setAttribute('shadow-intensity', '0.5');
      viewer.addEventListener('error', fail, { signal: events.signal });
      viewer.addEventListener('load', () => {
        window.clearTimeout(timeout);
        const size = (viewer as HTMLElement & { getDimensions(): { x: number; y: number; z: number } }).getDimensions();
        if (![size.x, size.y, size.z].every(n => Number.isFinite(n) && n > 0)) {
          fail();
          return;
        }
        setView('ready');
        if (document.activeElement === closeButton.current) viewer.focus();
      }, { once: true, signal: events.signal });
      // A failed load can be retained by model-viewer's in-memory cache.
      viewer.setAttribute('src', attempt.current ? `${modelUrl}#retry-${attempt.current}` : modelUrl);
      container.append(viewer);
    }).catch(fail);
    return () => {
      cancelled = true;
      events.abort();
      window.clearTimeout(timeout);
      container.replaceChildren();
    };
  }, [active]);

  function close() {
    setView('photo');
    requestAnimationFrame(() => trigger.current?.focus());
  }

  return (
    <div className="excavator-preview">
      {view !== 'ready' && <UnitIcon model="ZX200-5G" width={224} />}
      {active && <div ref={mount} className="excavator-view" />}
      {active ? (
        <button className="excavator-close" ref={closeButton} type="button" aria-label="Kembali ke foto ZX200" onClick={close}>
          <X size={16} />
        </button>
      ) : (
        <button className="excavator-open" type="button" ref={trigger} onClick={() => {
          if (view === 'error') attempt.current += 1;
          setView('loading');
          requestAnimationFrame(() => closeButton.current?.focus());
        }}>
          <Rotate3D size={15} aria-hidden="true" /> {view === 'error' ? 'Coba lagi' : 'Putar 3D'}
        </button>
      )}
      <span role="status" className="excavator-hint">
        {view === 'loading' && 'Memuat model…'}
        {view === 'ready' && 'Geser untuk memutar'}
        {view === 'error' && 'Model 3D belum tersedia'}
      </span>
    </div>
  );
}
