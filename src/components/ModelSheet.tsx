import { useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from 'react';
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

export function ModelSheet({ open, selected, trigger, onSelect, onClose }: ModelSheetProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialog = ref.current;
    const button = trigger.current;
    if (!open || !dialog || !button) return;
    const position = () => {
      const anchor = button.getBoundingClientRect();
      const left = Math.min(anchor.left, window.innerWidth - dialog.offsetWidth - 8);
      const top = Math.min(anchor.bottom + 6, window.innerHeight - dialog.offsetHeight - 8);
      dialog.style.setProperty('--picker-left', Math.max(8, left) + 'px');
      dialog.style.setProperty('--picker-top', Math.max(8, top) + 'px');
    };
    dialog.showModal();
    position();
    dialog.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus({ preventScroll: true });
    window.addEventListener('resize', position);
    return () => {
      window.removeEventListener('resize', position);
      dialog.close();
      if (button.isConnected) button.focus({ preventScroll: true });
    };
  }, [open, trigger]);

  return (
    <dialog ref={ref} className="model-sheet" data-unit-list={fieldUI || undefined} aria-labelledby="unit-picker-title"
      onCancel={event => { event.preventDefault(); onClose(); }}
      onKeyDown={navigateUnits}
      onClick={event => {
        if (event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) onClose();
      }}>
      <header className="unit-picker-header">
        <h2 id="unit-picker-title" className="text-[17px] font-heading font-semibold">Pilih unit</h2>
        <button type="button" className="unit-picker-close" onClick={onClose} aria-label="Tutup pilihan unit"><X size={17} /></button>
      </header>
      {MODEL_GROUPS.map(({ type, kind, models }) => (
        <section className="unit-picker-group" key={kind} aria-labelledby={'unit-family-' + kind}>
          {!fieldUI && <UnitIcon family={kind} width={104} />}
          <div>
            <h3 id={'unit-family-' + kind}>{type}</h3>
            {models.map(model => (
              <button key={model} type="button" data-unit={model} className="unit-option"
                aria-current={model === selected ? 'true' : undefined} onClick={() => onSelect(model)}>
                {fieldUI && <UnitIcon model={model} width={56} />}
                <span>{model}</span>
                {fieldUI && model === selected && <Check size={19} strokeWidth={2.4} aria-hidden="true" />}
              </button>
            ))}
          </div>
        </section>
      ))}
    </dialog>
  );
}
