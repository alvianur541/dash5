import type { Ref } from 'react';
import { X } from 'lucide-react';
import type { LivePhase } from '../hooks/useLiveVoice';

const LABEL: Record<LivePhase, string> = {
  idle: '', connecting: 'Menghubungkan…', listening: 'Silakan bicara', searching: 'Mencari data…', speaking: 'Menjawab…',
};

export function LiveBar({ phase, onStop, meterRef }: { meterRef: Ref<HTMLDivElement>; phase: LivePhase; onStop: () => void }) {
  return (
    <div className="message-input-bar">
      <div ref={meterRef} className="live-bar" data-phase={phase}>
        <p className="live-hint">{phase === 'speaking' && <span>Bicara saja untuk menyela</span>}</p>
        <div className="live-dock">
          <span className="live-glow" aria-hidden="true"><i /><i /></span>
          <div className="live-pill" role="status" aria-live="polite">
            <span className="live-eq" aria-hidden="true"><i /><i /><i /><i /></span>
            <span key={phase} className="live-status">{LABEL[phase]}</span>
          </div>
          <button type="button" onClick={onStop} className="live-end" aria-label="Akhiri Live" title="Akhiri Live">
            <X size={22} aria-hidden="true" />
          </button>
        </div>
        <div className="live-note hidden md:block mt-2 text-[13px] leading-5 text-center">
          Hexindo Technical Assistant bisa keliru. Periksa kembali informasi penting.
        </div>
      </div>
    </div>
  );
}
