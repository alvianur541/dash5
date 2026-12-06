import { useEffect, useRef, useState } from 'react';
import type { ModelViewerElement } from '@google/model-viewer';
import { Rotate3D, X } from 'lucide-react';
import modelUrl from '../assets/zx200.glb?url';
import colorModelUrl from '../assets/zx200-colors.glb?url';
import { UnitIcon } from './UnitIcons';

async function hasOrangePaint(viewer: ModelViewerElement): Promise<boolean | null> {
  try {
    const frame = new Image();
    frame.src = viewer.toDataURL();
    await frame.decode();
    const sample = document.createElement('canvas');
    sample.width = 48;
    sample.height = 36;
    const context = sample.getContext('2d');
    if (!context) return null;
    context.drawImage(frame, 0, 0, sample.width, sample.height);
    const { data } = context.getImageData(0, 0, sample.width, sample.height);
    let painted = 0;
    let visible = 0;
    for (let offset = 0; offset < data.length; offset += 4) {
      const [r, g, b, a] = [data[offset], data[offset + 1], data[offset + 2], data[offset + 3]];
      if (a < 180) continue;
      visible += 1;
      if (r > 90 && r - g > 24 && g - b > 10) painted += 1;
    }
    return visible >= 24 ? painted >= 6 : null;
  } catch {
    return null;
  }
}

export function ExcavatorPreview() {
  const [view, setView] = useState<'photo' | 'loading' | 'ready' | 'error'>('photo');
  const active = view === 'loading' || view === 'ready';
  const mount = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const attempt = useRef(0);
  const preferVertexColors = useRef(false);

  useEffect(() => {
    if (!active || !mount.current) return;
    const container = mount.current;
    const events = new AbortController();
    const fail = () => {
      if (!events.signal.aborted) setView('error');
    };
    let timeout = window.setTimeout(fail, 45000);
    import('@google/model-viewer').then(() => {
      if (events.signal.aborted) return;
      const viewer = document.createElement('model-viewer');
      viewer.setAttribute('alt', 'Model 3D ekskavator ZX200. Geser atau gunakan tombol panah untuk memutar.');
      viewer.setAttribute('camera-controls', '');
      viewer.setAttribute('disable-pan', '');
      viewer.setAttribute('touch-action', 'pan-y');
      viewer.setAttribute('camera-orbit', '22deg 76deg 90%');
      viewer.setAttribute('exposure', '0.92');
      viewer.setAttribute('interaction-prompt', 'none');
      viewer.setAttribute('shadow-intensity', '0.55');
      viewer.setAttribute('shadow-softness', '0.85');
      let usingVertexColors = preferVertexColors.current;
      const loadModel = () => {
        const url = usingVertexColors ? colorModelUrl : modelUrl;
        viewer.src = attempt.current ? `${url}#retry-${attempt.current}` : url;
      };
      viewer.addEventListener('error', fail, { signal: events.signal });
      viewer.addEventListener('load', async () => {
        const size = viewer.getDimensions();
        if (![size.x, size.y, size.z].every(n => Number.isFinite(n) && n > 0)) {
          fail();
          return;
        }
        const hasPaint = await hasOrangePaint(viewer);
        if (events.signal.aborted) return;
        window.clearTimeout(timeout);
        if (hasPaint !== true && !usingVertexColors) {
          usingVertexColors = true;
          timeout = window.setTimeout(fail, 45000);
          loadModel();
          return;
        }
        if (hasPaint === false) {
          fail();
          return;
        }
        preferVertexColors.current = usingVertexColors;
        setView('ready');
        if (document.activeElement === closeButton.current) viewer.focus();
      }, { signal: events.signal });
      container.append(viewer);
      loadModel();
    }).catch(fail);
    return () => {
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
      {active && <div ref={mount} className="excavator-view" data-ready={view === 'ready'} />}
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
