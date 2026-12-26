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

const modelPhotos: Record<UnitModel, string> = {
  'ZX48U-5A': 'zx48u-2',
  'ZX65USB-5A': 'zx65usb-2',
  'ZX138MF-5G': 'zx138mf-4',
  'ZX200-5G': 'zx200-4',
  'KCM 60ZV': 'kcm-60zv-2',
  'ZW140': 'zw140-9',
};

export function UnitIcon({ model, width = 64, priority = false }: { model: UnitModel; width?: number; priority?: boolean }) {
  return (
    <img className="unit-icon" src={`/unit-models/${modelPhotos[model]}.webp`} alt="" draggable={false}
      width={width} height={Math.round(width * 3 / 4)}
      loading={priority ? 'eager' : 'lazy'} decoding="async" fetchPriority={priority ? 'high' : 'auto'} />
  );
}
