import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type TouchEvent } from 'react';

const FRAME_DEGREES = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330] as const;
const FRAME_URLS = FRAME_DEGREES.map(d => `/unit-models/zx200-360/${String(d).padStart(3, '0')}.webp`);
const FRAME_COUNT = FRAME_DEGREES.length;
const STEP_DEG = 360 / FRAME_COUNT;
const INITIAL_DEG = 60;
const FRAME_ZOOM = 1.15;

function normDeg(d: number): number {
  const r = d % 360;
  return r < 0 ? r + 360 : r;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export function UnitTurntable() {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgsRef = useRef<(HTMLImageElement | null)[]>(Array(FRAME_COUNT).fill(null));
  const stateRef = useRef({
    angle: INITIAL_DEG,
    targetAngle: null as number | null,
    vel: 0,
    dragging: false,
    lastX: 0,
    autoSpin: false,
    ready: false,
  });

  const [autoSpin, setAutoSpin] = useState(false);
  const [ready, setReady] = useState(false);
  const [displayDeg, setDisplayDeg] = useState(INITIAL_DEG);

  const toggleSpin = useCallback(() => {
    setAutoSpin(prev => {
      const next = !prev;
      stateRef.current.autoSpin = next;
      if (next) {
        stateRef.current.targetAngle = null;
        stateRef.current.vel = 0;
      }
      return next;
    });
  }, []);

  useEffect(() => {
    let active = true;
    const loadedImgs: (HTMLImageElement | null)[] = Array(FRAME_COUNT).fill(null);
    imgsRef.current = loadedImgs;

    FRAME_URLS.forEach((src, idx) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (!active) return;
        loadedImgs[idx] = img;
        if (idx === 2 && !stateRef.current.ready) {
          stateRef.current.ready = true;
          setReady(true);
        }
      };
      img.src = src;
    });

    let rafId = 0;
    let lastTime = performance.now();
    let lastShownDeg = INITIAL_DEG;

    const draw = (now: number) => {
      if (!active) return;
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const s = stateRef.current;
      if (s.targetAngle !== null) {
        const diff = ((s.targetAngle - s.angle + 540) % 360) - 180;
        if (Math.abs(diff) < 0.35) {
          s.angle = normDeg(s.targetAngle);
          s.targetAngle = null;
        } else {
          s.angle = normDeg(s.angle + diff * Math.min(1, dt * 11));
        }
      } else if (s.autoSpin && !s.dragging) {
        s.angle = normDeg(s.angle + 44 * dt);
      } else if (!s.dragging && Math.abs(s.vel) > 0.05) {
        s.angle = normDeg(s.angle + s.vel * dt);
        s.vel *= Math.pow(0.04, dt);
        if (Math.abs(s.vel) < 1.2) {
          s.vel = 0;
          s.targetAngle = normDeg(Math.round(s.angle / STEP_DEG) * STEP_DEG);
        }
      }

      const stage = stageRef.current;
      const cv = canvasRef.current;
      if (stage && cv && s.ready) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.max(1, Math.round(stage.clientWidth * dpr));
        const h = Math.max(1, Math.round(stage.clientHeight * dpr));
        if (cv.width !== w || cv.height !== h) {
          cv.width = w;
          cv.height = h;
        }
        const ctx = cv.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, w, h);
          const a = normDeg(s.angle);
          const fPos = (a / 360) * FRAME_COUNT;
          const i0 = Math.floor(fPos) % FRAME_COUNT;
          const i1 = (i0 + 1) % FRAME_COUNT;
          const frac = fPos - Math.floor(fPos);
          const blend = smoothstep(0.32, 0.68, frac);

          const im0 = imgsRef.current[i0] ?? imgsRef.current[2];
          const im1 = imgsRef.current[i1] ?? im0;

          const drawImg = (im: HTMLImageElement | null, alpha: number) => {
            if (!im || !im.naturalWidth) return;
            const scale = Math.min(w / im.naturalWidth, h / im.naturalHeight) * FRAME_ZOOM;
            const dw = im.naturalWidth * scale;
            const dh = im.naturalHeight * scale;
            ctx.globalAlpha = alpha;
            ctx.drawImage(im, (w - dw) * 0.5, (h - dh) * 0.5 - dh * 0.01, dw, dh);
          };

          if (blend <= 0.001 || im0 === im1) {
            drawImg(im0, 1);
          } else if (blend >= 0.999) {
            drawImg(im1, 1);
          } else {
            drawImg(im0, 1 - blend * 0.5);
            drawImg(im1, blend);
          }
          ctx.globalAlpha = 1;
        }
      }

      const rounded = Math.round(normDeg(s.angle)) % 360;
      if (rounded !== lastShownDeg) {
        lastShownDeg = rounded;
        setDisplayDeg(rounded);
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      active = false;
      cancelAnimationFrame(rafId);
    };
  }, []);

  const onPointerDown = useCallback((e: PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.stopPropagation();
    const s = stateRef.current;
    s.dragging = true;
    s.lastX = e.clientX;
    s.vel = 0;
    s.targetAngle = null;
    if (s.autoSpin) {
      s.autoSpin = false;
      setAutoSpin(false);
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  }, []);

  const onPointerMove = useCallback((e: PointerEvent<HTMLDivElement>) => {
    const s = stateRef.current;
    if (!s.dragging) return;
    e.stopPropagation();
    const dx = e.clientX - s.lastX;
    s.lastX = e.clientX;
    const width = Math.max(180, stageRef.current?.clientWidth ?? 360);
    const delta = (dx / width) * 360 * 1.1;
    s.angle = normDeg(s.angle + delta);
    s.vel = delta * 42;
  }, []);

  const endDrag = useCallback((e: PointerEvent<HTMLDivElement>) => {
    const s = stateRef.current;
    if (!s.dragging) return;
    e.stopPropagation();
    s.dragging = false;
    if (Math.abs(s.vel) < 14) {
      s.vel = 0;
      s.targetAngle = normDeg(Math.round(s.angle / STEP_DEG) * STEP_DEG);
    }
  }, []);

  const stopTouch = useCallback((e: TouchEvent<HTMLElement>) => {
    e.stopPropagation();
  }, []);

  const onKeyDown = useCallback((e: KeyboardEvent<HTMLDivElement>) => {
    const s = stateRef.current;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      if (s.autoSpin) {
        s.autoSpin = false;
        setAutoSpin(false);
      }
      s.vel = 0;
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      s.targetAngle = normDeg((Math.round(s.angle / STEP_DEG) + dir) * STEP_DEG);
    } else if (e.key === ' ') {
      e.preventDefault();
      toggleSpin();
    }
  }, [toggleSpin]);

  return (
    <div className="unit-turntable" onTouchStart={stopTouch} onTouchEnd={stopTouch}>
      <div
        ref={stageRef}
        className="unit-turntable-stage"
        role="slider"
        tabIndex={0}
        aria-label="Putar tampilan 360 derajat ZX200-5G"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={displayDeg}
        aria-valuetext={`${displayDeg} derajat`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={onKeyDown}
      >
        {!ready && (
          <img
            className="unit-turntable-fallback"
            src={FRAME_URLS[2]}
            alt=""
            draggable={false}
            width={720}
            height={424}
          />
        )}
        <canvas ref={canvasRef} className="unit-turntable-canvas" aria-hidden="true" />
      </div>
      <button
        type="button"
        className={autoSpin ? 'unit-turntable-line is-spinning' : 'unit-turntable-line'}
        onClick={toggleSpin}
        aria-pressed={autoSpin}
        aria-label={autoSpin ? 'Hentikan putaran 360 derajat' : 'Putar 360 derajat otomatis'}
      >
        <svg viewBox="0 0 240 20" fill="none" aria-hidden="true">
          <path d="M 16 6 Q 58 13.5 96 14.8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M 144 14.8 Q 182 13.5 224 6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M 21 3.6 L 15.2 6 L 20.2 9.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M 219 3.6 L 224.8 6 L 219.8 9.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="unit-turntable-deg">360°</span>
      </button>
    </div>
  );
}
