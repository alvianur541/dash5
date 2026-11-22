import type { UnitModel } from '../types';

type MachineKind = 'mini' | 'medium' | 'loader';

export const MODEL_GROUPS: { type: string; kind: MachineKind; models: UnitModel[] }[] = [
  { type: 'Mini Excavator', kind: 'mini', models: ['ZX48U-5A', 'ZX65USB-5A'] },
  { type: 'Medium Excavator', kind: 'medium', models: ['ZX138MF-5G', 'ZX200-5G'] },
  { type: 'Wheel Loader', kind: 'loader', models: ['KCM 60ZV', 'ZW140'] },
];

export function unitFamily(model: UnitModel) {
  return MODEL_GROUPS.find(group => group.models.includes(model));
}

export function UnitIcon({ model, width = 64 }: { model: UnitModel; width?: number }) {
  const family = unitFamily(model);
  if (!family) return null;
  return (
    <img className="unit-icon" src={`/unit-families/${family.kind}.webp`} alt="" draggable={false}
      width={width} height={Math.round(width * 2 / 3)} />
  );
}
