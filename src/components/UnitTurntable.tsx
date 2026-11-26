import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent, type TouchEvent } from 'react';

const VIEWS = [
  { key: 'kanan', label: 'Kanan', src: '/unit-models/zx200-views/kanan.webp' },
  { key: 'belakang', label: 'Belakang', src: '/unit-models/zx200-views/belakang.webp' },
  { key: 'kiri', label: 'Kiri', src: '/unit-models/zx200-views/kiri.webp' },
  { key: 'depan', label: 'Depan', src: '/unit-models/zx200-views/depan.webp' },
] as const;

const VIEW_COUNT = VIEWS.length;

export function UnitTurntable() {
  const [index, setIndex] = useState(0);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const swipedRef = useRef(false);

  const step = useCallback((delta: number) => {
    setIndex(prev => (prev + delta + VIEW_COUNT) % VIEW_COUNT);
  }, []);

  const onPointerDown = useCallback((e: PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    swipedRef.current = false;
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
  }, []);

  const onPointerUp = useCallback((e: PointerEvent<HTMLButtonElement>) => {
    const start = pointerStartRef.current;
    pointerStartRef.current = null;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy)) {
      swipedRef.current = true;
      step(dx < 0 ? 1 : -1);
    }
  }, [step]);

  const onStageClick = useCallback(() => {
    if (swipedRef.current) {
      swipedRef.current = false;
      return;
    }
    step(1);
  }, [step]);

  const onKeyDown = useCallback((e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      step(1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      step(-1);
    }
  }, [step]);

  const stopTouch = useCallback((e: TouchEvent<HTMLElement>) => {
    e.stopPropagation();
  }, []);

  const activeView = VIEWS[index];

  return (
    <div className="unit-turntable" onTouchStart={stopTouch} onTouchEnd={stopTouch}>
      <button
        type="button"
        className="unit-turntable-stage"
        aria-label={`Tampilan ${activeView.label} ZX200-5G, ketuk untuk ganti sudut`}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onClick={onStageClick}
        onKeyDown={onKeyDown}
      >
        {VIEWS.map((view, i) => (
          <img
            key={view.key}
            className={i === index ? 'unit-turntable-img is-active' : 'unit-turntable-img'}
            src={view.src}
            alt=""
            draggable={false}
            width={1280}
            height={720}
            decoding="async"
            fetchPriority={i === 0 ? 'high' : 'low'}
          />
        ))}
      </button>
      <div className="unit-turntable-nav" role="tablist" aria-label="Pilih sudut tampilan ZX200-5G">
        {VIEWS.map((view, i) => (
          <button
            key={view.key}
            type="button"
            role="tab"
            aria-selected={i === index}
            className={i === index ? 'unit-turntable-tab is-active' : 'unit-turntable-tab'}
            onClick={() => setIndex(i)}
          >
            {view.label}
          </button>
        ))}
      </div>
    </div>
  );
}
