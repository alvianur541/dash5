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

// The catalogue WebPs have a white studio backdrop. Fade that tonal range
// to alpha at display time so the same originals work on both themes.
export function UnitPhotoFilter() {
  return (
    <svg width="0" height="0" className="absolute" aria-hidden="true" focusable="false">
      <defs>
        <filter id="unit-photo-matte" colorInterpolationFilters="sRGB" x="0" y="0" width="100%" height="100%">
          <feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  1.5 3 1.5 0 -4.8" result="whiteBackdrop" />
          <feComposite in="SourceGraphic" in2="whiteBackdrop" operator="arithmetic" k2="1" k3="-1" />
        </filter>
      </defs>
    </svg>
  );
}

export function UnitIcon(props: PhotoProps) {
  const { width = 64 } = props;
  const modelPhoto = 'model' in props ? modelPhotos[props.model] : null;
  const family = 'family' in props ? props.family : unitFamily(props.model)?.kind;
  if (!family) return null;
  const src = modelPhoto ? '/unit-models/' + modelPhoto + '.webp' : '/unit-families/' + family + '.webp';
  return (
    <img className="unit-icon" src={src} alt="" draggable={false} style={{ filter: 'url(#unit-photo-matte)' }}
      width={width} height={Math.round(width * 3 / 4)} />
  );
}
