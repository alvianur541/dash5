import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type TouchEvent } from 'react';

const FRAME_DEGREES = [
  0, 16, 34, 41, 48, 54, 60, 74, 84, 92, 106, 120, 127, 134, 141, 148, 164,
  180, 194, 208, 215, 222, 234, 240, 246, 258, 264, 270, 285, 298, 304, 310, 322, 328, 334, 346,
] as const;
const FRAME_URLS = FRAME_DEGREES.map(d => `/unit-models/zx200-360/${String(d).padStart(3, '0')}.webp`);
const FRAME_COUNT = FRAME_DEGREES.length;
const HERO_INDEX = 6;
const INITIAL_DEG = FRAME_DEGREES[HERO_INDEX];

function normDeg(d: number): number {
  const r = d % 360;
  return r < 0 ? r + 360 : r;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function findSpan(angle: number): { i0: number; i1: number; frac: number; span: number } {
  const a = normDeg(angle);
  for (let i = 0; i < FRAME_COUNT; i++) {
    const d0 = FRAME_DEGREES[i];
    const next = (i + 1) % FRAME_COUNT;
    const d1 = next === 0 ? 360 : FRAME_DEGREES[next];
    if (a >= d0 && a < d1) {
      const span = d1 - d0;
      return { i0: i, i1: next, frac: (a - d0) / span, span };
    }
  }
  const last = FRAME_COUNT - 1;
  return { i0: last, i1: 0, frac: 0, span: 360 - FRAME_DEGREES[last] };
}

function nearestIndex(angle: number): number {
  const a = normDeg(angle);
  let best = 0;
  let bestDist = 360;
  for (let i = 0; i < FRAME_COUNT; i++) {
    const raw = Math.abs(FRAME_DEGREES[i] - a);
    const dist = Math.min(raw, 360 - raw);
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  return best;
}

function nearestLoaded(imgs: (HTMLImageElement | null)[], index: number): HTMLImageElement | null {
  if (imgs[index]) return imgs[index];
  for (let offset = 1; offset < FRAME_COUNT; offset++) {
    const right = imgs[(index + offset) % FRAME_COUNT];
    if (right) return right;
    const left = imgs[(index - offset + FRAME_COUNT) % FRAME_COUNT];
    if (left) return left;
  }
  return null;
}

export function UnitTurntable() {
  const stageRef = useRef<HTMLDivElement>(null);
  const tiltRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dotRef = useRef<SVGCircleElement>(null);
  const imgsRef = useRef<(HTMLImageElement | null)[]>(Array(FRAME_COUNT).fill(null));
  const stateRef = useRef({
    angle: INITIAL_DEG as number,
    targetAngle: null as number | null,
    vel: 0,
    dragging: false,
    lineDrag: false,
    lineMoved: false,
    lineStartX: 0,
    lastX: 0,
    autoSpin: false,
    ready: false,
    tiltX: 0,
    tiltY: 0,
    targetTiltX: 0,
    targetTiltY: 0,
  });

  const [autoSpin, setAutoSpin] = useState(false);
  const [ready, setReady] = useState(false);
  const [displayDeg, setDisplayDeg] = useState<number>(INITIAL_DEG);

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
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const loadedImgs: (HTMLImageElement | null)[] = Array(FRAME_COUNT).fill(null);
    imgsRef.current = loadedImgs;

    const loadIndex = (idx: number, highPriority = false) => {
      const img = new Image();
      img.decoding = 'async';
      if (highPriority) img.fetchPriority = 'high';
      img.onload = () => {
        if (!active) return;
        loadedImgs[idx] = img;
        if (idx === HERO_INDEX && !stateRef.current.ready) {
          stateRef.current.ready = true;
          setReady(true);
        }
      };
      img.src = FRAME_URLS[idx];
    };

    loadIndex(HERO_INDEX, true);
    for (let i = 0; i < FRAME_COUNT; i += 2) {
      if (i !== HERO_INDEX) loadIndex(i);
    }
    const midTimer = window.setTimeout(() => {
      if (!active) return;
      for (let i = 1; i < FRAME_COUNT; i += 2) {
        if (i !== HERO_INDEX) loadIndex(i);
      }
    }, 90);

    let rafId = 0;
    let lastTime = performance.now();
    let lastShownDeg: number = INITIAL_DEG;

    const draw = (now: number) => {
      if (!active) return;
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const s = stateRef.current;
      if (s.targetAngle !== null) {
        const diff = ((s.targetAngle - s.angle + 540) % 360) - 180;
        if (Math.abs(diff) < 0.25) {
          s.angle = normDeg(s.targetAngle);
          s.targetAngle = null;
        } else {
          s.angle = normDeg(s.angle + diff * Math.min(1, dt * 13));
        }
      } else if (s.autoSpin && !s.dragging && !s.lineDrag) {
        s.angle = normDeg(s.angle + 46 * dt);
      } else if (!s.dragging && !s.lineDrag && Math.abs(s.vel) > 0.05) {
        s.angle = normDeg(s.angle + s.vel * dt);
        s.vel *= Math.pow(0.06, dt);
        if (Math.abs(s.vel) < 1.0) {
          s.vel = 0;
          s.targetAngle = FRAME_DEGREES[nearestIndex(s.angle)];
        }
      }

      if (!reducedMotion && tiltRef.current) {
        const dragTiltY = Math.max(-2.2, Math.min(2.2, s.vel * 0.008));
        const goalX = s.targetTiltX;
        const goalY = s.dragging ? dragTiltY : s.targetTiltY + dragTiltY * 0.4;
        const k = Math.min(1, dt * 10);
        s.tiltX += (goalX - s.tiltX) * k;
        s.tiltY += (goalY - s.tiltY) * k;
        tiltRef.current.style.transform = `perspective(1200px) rotateX(${s.tiltX.toFixed(2)}deg) rotateY(${s.tiltY.toFixed(2)}deg)`;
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
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          const a = normDeg(s.angle);
          const { i0, i1, frac, span } = findSpan(a);
          const im0 = nearestLoaded(imgsRef.current, i0);
          const im1 = nearestLoaded(imgsRef.current, i1);

          const drawImg = (im: HTMLImageElement | null, alpha: number) => {
            if (!im || !im.naturalWidth) return;
            const scale = Math.min(w / im.naturalWidth, h / im.naturalHeight);
            const dw = im.naturalWidth * scale;
            const dh = im.naturalHeight * scale;
            ctx.globalAlpha = alpha;
            ctx.drawImage(im, (w - dw) * 0.5, (h - dh) * 0.5, dw, dh);
          };

          if (span <= 20 || im0 === im1) {
            drawImg(frac < 0.5 ? im0 : im1, 1);
          } else {
            const blend = smoothstep(0.4, 0.6, frac);
            if (blend <= 0.001) {
              drawImg(im0, 1);
            } else if (blend >= 0.999) {
              drawImg(im1, 1);
            } else {
              drawImg(im0, 1 - blend * 0.4);
              drawImg(im1, blend);
            }
          }
          ctx.globalAlpha = 1;
        }
      }

      if (dotRef.current) {
        const t = normDeg(s.angle) / 360;
        const omt = 1 - t;
        const dx = omt * omt * 16 + 2 * omt * t * 120 + t * t * 224;
        const dy = omt * omt * 6 + 2 * omt * t * 18 + t * t * 6;
        const centerDist = Math.abs(dx - 120);
        dotRef.current.setAttribute('cx', dx.toFixed(1));
        dotRef.current.setAttribute('cy', dy.toFixed(1));
        dotRef.current.setAttribute('opacity', centerDist < 22 ? '0' : '0.92');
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
      window.clearTimeout(midTimer);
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
    const stage = stageRef.current;
    if (stage && e.pointerType === 'mouse' && !s.dragging) {
      const rect = stage.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
      const ny = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
      s.targetTiltY = nx * 2.0;
      s.targetTiltX = -ny * 1.4;
    }
    if (!s.dragging) return;
    e.stopPropagation();
    const dx = e.clientX - s.lastX;
    s.lastX = e.clientX;
    const width = Math.max(200, stage?.clientWidth ?? 420);
    const delta = (dx / width) * 360 * 1.05;
    s.angle = normDeg(s.angle + delta);
    s.vel = delta * 42;
  }, []);

  const onPointerLeave = useCallback(() => {
    stateRef.current.targetTiltX = 0;
    stateRef.current.targetTiltY = 0;
  }, []);

  const endDrag = useCallback((e: PointerEvent<HTMLDivElement>) => {
    const s = stateRef.current;
    if (!s.dragging) return;
    e.stopPropagation();
    s.dragging = false;
    if (Math.abs(s.vel) < 12) {
      s.vel = 0;
      s.targetAngle = FRAME_DEGREES[nearestIndex(s.angle)];
    }
  }, []);

  const onLineDown = useCallback((e: PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const s = stateRef.current;
    s.lineDrag = true;
    s.lineMoved = false;
    s.lineStartX = e.clientX;
    s.lastX = e.clientX;
    s.vel = 0;
    s.targetAngle = null;
    e.currentTarget.setPointerCapture(e.pointerId);
  }, []);

  const onLineMove = useCallback((e: PointerEvent<HTMLButtonElement>) => {
    const s = stateRef.current;
    if (!s.lineDrag) return;
    e.stopPropagation();
    const dx = e.clientX - s.lastX;
    if (Math.abs(e.clientX - s.lineStartX) > 4) {
      s.lineMoved = true;
      if (s.autoSpin) {
        s.autoSpin = false;
        setAutoSpin(false);
      }
    }
    s.lastX = e.clientX;
    if (s.lineMoved) {
      const width = Math.max(160, e.currentTarget.clientWidth || 220);
      s.angle = normDeg(s.angle + (dx / width) * 360);
    }
  }, []);

  const onLineUp = useCallback((e: PointerEvent<HTMLButtonElement>) => {
    const s = stateRef.current;
    if (!s.lineDrag) return;
    e.stopPropagation();
    s.lineDrag = false;
    if (s.lineMoved) {
      s.targetAngle = FRAME_DEGREES[nearestIndex(s.angle)];
    }
  }, []);

  const onLineClick = useCallback(() => {
    if (stateRef.current.lineMoved) {
      stateRef.current.lineMoved = false;
      return;
    }
    toggleSpin();
  }, [toggleSpin]);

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
      const nextIdx = (nearestIndex(s.angle) + dir + FRAME_COUNT) % FRAME_COUNT;
      s.targetAngle = FRAME_DEGREES[nextIdx];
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
        onPointerLeave={onPointerLeave}
        onKeyDown={onKeyDown}
      >
        <div ref={tiltRef} className="unit-turntable-tilt">
          {!ready && (
            <img
              className="unit-turntable-fallback"
              src={FRAME_URLS[HERO_INDEX]}
              alt=""
              draggable={false}
              width={1040}
              height={576}
            />
          )}
          <canvas ref={canvasRef} className="unit-turntable-canvas" aria-hidden="true" />
        </div>
      </div>
      <button
        type="button"
        className={autoSpin ? 'unit-turntable-line is-spinning' : 'unit-turntable-line'}
        onPointerDown={onLineDown}
        onPointerMove={onLineMove}
        onPointerUp={onLineUp}
        onPointerCancel={onLineUp}
        onClick={onLineClick}
        aria-pressed={autoSpin}
        aria-label={autoSpin ? 'Hentikan putaran 360 derajat' : 'Putar 360 derajat otomatis atau geser garis'}
      >
        <svg viewBox="0 0 240 20" fill="none" aria-hidden="true">
          <path d="M 16 6 Q 58 13.5 96 14.8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M 144 14.8 Q 182 13.5 224 6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M 21 3.6 L 15.2 6 L 20.2 9.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M 219 3.6 L 224.8 6 L 219.8 9.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
          <circle ref={dotRef} cx="50" cy="10.2" r="2.2" fill="var(--accent-main)" opacity="0.92" />
        </svg>
        <span className="unit-turntable-deg">360°</span>
      </button>
    </div>
  );
}
