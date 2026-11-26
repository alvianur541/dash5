import { Suspense, lazy } from 'react';

const UnitTurntable3D = lazy(() => import('./UnitTurntable3D'));

function TurntableFallback() {
  return (
    <div className="unit-turntable">
      <div className="unit-turntable-stage">
        <img
          className="unit-turntable-fallback"
          src="/unit-models/zx200-2.webp"
          alt=""
          draggable={false}
          width={920}
          height={510}
        />
      </div>
    </div>
  );
}

export function UnitTurntable() {
  return (
    <Suspense fallback={<TurntableFallback />}>
      <UnitTurntable3D />
    </Suspense>
  );
}
