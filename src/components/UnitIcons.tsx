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

const modelPhotos: Record<UnitModel, string | null> = {
  'ZX48U-5A': 'zx48u',
  'ZX65USB-5A': 'zx65usb',
  'ZX138MF-5G': 'zx138mf',
  'ZX200-5G': 'zx200-2',
  'KCM 60ZV': null,
  'ZW140': 'zw140-7',
};

export function usesFamilyPhoto(model: UnitModel) {
  return !modelPhotos[model];
}

type PhotoProps = ({ model: UnitModel } | { family: MachineKind }) & { width?: number };

export function UnitIcon(props: PhotoProps) {
  const { width = 64 } = props;
  const modelPhoto = 'model' in props ? modelPhotos[props.model] : null;
  const family = 'family' in props ? props.family : unitFamily(props.model)?.kind;
  if (!family) return null;
  const src = modelPhoto ? '/unit-models/' + modelPhoto + '.webp' : '/unit-families/' + family + '.webp';
  return (
    <img className="unit-icon" src={src} alt="" draggable={false}
      width={width} height={Math.round(width * 3 / 4)} />
  );
}
