import { useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { Check, X } from 'lucide-react';
import { fieldUI } from '../lib/fieldUI';
import type { UnitModel } from '../types';
import { MODEL_GROUPS, UnitIcon } from './UnitIcons';

interface ModelSheetProps {
  open: boolean;
  selected: UnitModel;
  trigger: RefObject<HTMLButtonElement | null>;
  onSelect: (model: UnitModel) => void;
  onClose: () => void;
}

function navigateUnits(event: KeyboardEvent<HTMLDialogElement>) {
  const units = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-unit]'));
  const index = units.indexOf(event.target as HTMLButtonElement);
  const last = units.length - 1;
  let next: number;
  switch (event.key) {
    case 'ArrowDown': next = index === last ? 0 : index + 1; break;
    case 'ArrowUp': next = index <= 0 ? last : index - 1; break;
    case 'Home': next = 0; break;
    case 'End': next = last; break;
    default: return;
  }
  event.preventDefault();
  units[next]?.focus();
}

const AMBANG_TUTUP = 90;

export function ModelSheet({ open, selected, trigger, onSelect, onClose }: ModelSheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const tarik = useRef<{ id: number; y: number; t: number; aktif: boolean } | null>(null);

  useLayoutEffect(() => {
    const dialog = ref.current;
    const button = trigger.current;
    if (!open || !dialog || !button) return;
    const position = () => {
      dialog.toggleAttribute('data-fit', dialog.scrollHeight <= dialog.clientHeight + 1);
      const anchor = button.getBoundingClientRect();
      const left = Math.min(anchor.left, window.innerWidth - dialog.offsetWidth - 8);
      const top = Math.min(anchor.bottom + 6, window.innerHeight - dialog.offsetHeight - 8);
      dialog.style.setProperty('--picker-left', Math.max(8, left) + 'px');
      dialog.style.setProperty('--picker-top', Math.max(8, top) + 'px');
    };
    dialog.style.translate = '';
    dialog.style.transition = '';
    dialog.showModal();
    position();
    dialog.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus({ preventScroll: true });
    window.addEventListener('resize', position);
    return () => {
      window.removeEventListener('resize', position);
      dialog.close();
      if (button.matches('.welcome-swap')) button.blur();
      else if (button.isConnected) button.focus({ preventScroll: true });
    };
  }, [open, trigger]);

  function mulaiTarik(event: PointerEvent<HTMLDialogElement>) {
    const dialog = event.currentTarget;
    if (event.pointerType === 'mouse' || !window.matchMedia('(max-width: 767px)').matches) return;
    if (!dialog.hasAttribute('data-fit') && !(event.target as Element).closest('.unit-picker-header')) return;
    tarik.current = { id: event.pointerId, y: event.clientY, t: event.timeStamp, aktif: false };
  }

  function gerakTarik(event: PointerEvent<HTMLDialogElement>) {
    const awal = tarik.current;
    if (!awal || awal.id !== event.pointerId) return;
    const jarak = event.clientY - awal.y;
    if (!awal.aktif) {
      if (jarak < 8) return;
      awal.aktif = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.style.transition = 'none';
    }
    event.currentTarget.style.translate = `0 ${Math.max(0, jarak)}px`;
  }

  function akhirTarik(event: PointerEvent<HTMLDialogElement>) {
    const awal = tarik.current;
    if (!awal || awal.id !== event.pointerId) return;
    tarik.current = null;
    if (!awal.aktif) return;
    const dialog = event.currentTarget;
    const jarak = event.clientY - awal.y;
    const cepat = jarak > 30 && jarak / Math.max(1, event.timeStamp - awal.t) > 0.5;
    const tutup = event.type === 'pointerup' && (jarak > AMBANG_TUTUP || cepat);
    const halus = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    dialog.style.transition = halus ? 'translate 180ms cubic-bezier(.2,.75,.3,1)' : '';
    dialog.style.translate = tutup ? '0 100%' : '';
    if (tutup) window.setTimeout(onClose, halus ? 170 : 0);
  }

  return (
    <dialog ref={ref} className="model-sheet" data-unit-list={fieldUI || undefined} aria-labelledby="unit-picker-title"
      onCancel={event => { event.preventDefault(); onClose(); }}
      onKeyDown={navigateUnits}
      onPointerDown={mulaiTarik}
      onPointerMove={gerakTarik}
      onPointerUp={akhirTarik}
      onPointerCancel={akhirTarik}
      onClick={event => {
        if (event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) onClose();
      }}>
      <header className="unit-picker-header">
        <span className="unit-picker-grab" aria-hidden="true" />
        <h2 id="unit-picker-title" className="text-[17px] font-heading font-semibold">Pilih unit</h2>
        <button type="button" className="unit-picker-close" onClick={onClose} aria-label="Tutup pilihan unit"><X size={17} /></button>
      </header>
      {MODEL_GROUPS.map(({ type, kind, models }) => (
        <section className="unit-picker-group" key={kind} aria-labelledby={'unit-family-' + kind}>
          {!fieldUI && <UnitIcon model={models[0]} width={104} />}
          <div>
            <h3 id={'unit-family-' + kind}>{type}</h3>
            <div className="unit-picker-box">
            {models.map(model => (
              <button key={model} type="button" data-unit={model} className="unit-option"
                aria-current={model === selected ? 'true' : undefined} onClick={() => onSelect(model)}>
                {fieldUI && <UnitIcon model={model} width={56} />}
                <span>{model}</span>
                {fieldUI && model === selected && <Check size={19} strokeWidth={2.4} aria-hidden="true" />}
              </button>
            ))}
            </div>
          </div>
        </section>
      ))}
    </dialog>
  );
}
