import type { UnitModel } from '../types';

type MachineKind = 'mini' | 'medium' | 'loader';

export const MODEL_GROUPS: { type: string; kind: MachineKind; models: UnitModel[] }[] = [
  { type: 'Mini Excavator', kind: 'mini', models: ['ZX48U-5A', 'ZX65USB-5A'] },
  { type: 'Medium Excavator', kind: 'medium', models: ['ZX138MF-5G', 'ZX200-5G'] },
  { type: 'Wheel Loader', kind: 'loader', models: ['KCM 60ZV', 'ZW140'] },
];

export function UnitIcon({ model, width = 40 }: { model: UnitModel; width?: number }) {
  const kind = MODEL_GROUPS.find(group => group.models.includes(model))?.kind;
  if (!kind) return null;
  return (
    <svg width={width} height={width * 30 / 44} viewBox="0 0 44 30" fill="currentColor"
      className={`unit-icon unit-icon--${kind}`} aria-hidden="true" focusable="false">
      {kind === 'loader' ? (
        <>
          <g className="unit-icon-arm" fill="var(--unit-paint)">
            <path d="m22 18 4-3.5 9 5 2-1.5 1.5 2.5-4 3-9-5.1-2 1.6Z" />
            <path d="M33 15.5 35.5 15l2.5 5.8 5.6.8-1.8 3.3-6.6-.5-2.8-3.3Z" />
          </g>
          <path d="M2 14.3 5.2 12H12l1.8-7h7.5l2.2 9.4 4.7 1.6 1.1 3.6H2Z" fill="var(--unit-paint)" />
          <path d="m15 7-1.1 5.3h6.8L19.5 7Z" fill="var(--unit-glass)" />
          <path d="M3 18h24v3H3z" />
          {[8, 25].map(x => <g key={x}><circle cx={x} cy="22" r="5" stroke="var(--unit-glass)" strokeWidth="1.2" /><circle cx={x} cy="22" r="1.8" fill="var(--unit-glass)" /></g>)}
        </>
      ) : (
        <>
          {kind === 'mini' ? (
            <>
              <g className="unit-icon-arm" fill="var(--unit-paint)">
                <path d="m17.8 17.3 9.6-12.5 4.5-.7 1.7 2.3-3.4 12.1-2.4-.5 2-10.2-1 .2-8.2 11Z" />
                <path d="m28.3 16.5 2.3.2 2.5 3.5-1.8 3.8-5.1.3-1.3-1.5 3.6-1.7Z" />
              </g>
              <path d="M5 15h2.8l1.3-8h8.1l1.6 8.4 2.7 1.5-.6 3.7H5.3L3.8 19Z" fill="var(--unit-paint)" />
              <path d="m18 22.4 5.4.8 1.3-2.2 1.3 5.6-3 .2-.7-1.6-4.4-.6Z" />
              <path d="m10.6 8.8-.8 5.7h6.4l-1-5.7Z" fill="var(--unit-glass)" />
            </>
          ) : (
            <>
              <g className="unit-icon-arm" fill="var(--unit-paint)">
                <path d="m18.7 16.9 9.2-13 3.2-1.5 4 .9 5.2 15.2-2.1 1-5.7-13.1-2.1-.2-9.6 13.6Z" />
                <path d="m38.2 17.3 2-.3 2.3 3.2-.9 4.2-6.4 1.1-2.2-1.8 5.3-2.4Z" />
              </g>
              <path d="M2.2 13.6H11l2-6.1h7.1l1.7 8 3.4 1.6-.8 3H4l-2.6-2.6Z" fill="var(--unit-paint)" />
              <path d="m14.2 9-1.4 4.7h6.4l-1-4.7Z" fill="var(--unit-glass)" />
            </>
          )}
          <rect x={kind === 'mini' ? 4 : 2} y="21.4" width={kind === 'mini' ? 17 : 23} height="5.6" rx="2.8" />
          <path d={kind === 'mini' ? 'M7.5 24.2h10' : 'M5.5 24.2h16'} fill="none" stroke="var(--unit-glass)" strokeWidth="1.3" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}
