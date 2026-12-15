import type { Ref } from 'react';
import { PhoneOff } from 'lucide-react';
import type { LivePhase } from '../hooks/useLiveVoice';

const LABEL: Record<LivePhase, string> = {
  idle: '', connecting: 'Menghubungkan…', listening: 'Silakan bicara…', searching: 'Mencari data…', speaking: 'Menjawab… bicara saja untuk menyela',
};

export function LiveBar({ phase, unit, onStop, meterRef }: { meterRef: Ref<HTMLDivElement>; phase: LivePhase; unit: string; onStop: () => void }) {
  return (
    <div className="message-input-bar">
      <div>
        <div className="live-bar" data-phase={phase} role="status" aria-live="polite">
          <div ref={meterRef} className="live-eq" aria-hidden="true"><span /><span /><span /><span /><span /></div>
          <div className="flex-1 min-w-0">
            <div className="live-title">Live <span className="live-unit">· {unit}</span></div>
            <div className="live-status">{LABEL[phase]}</div>
          </div>
          <button type="button" onClick={onStop} className="live-end" aria-label="Akhiri Live" title="Akhiri Live">
            <PhoneOff size={18} />
          </button>
        </div>
        <div className="hidden md:flex items-center justify-center mt-2 text-[13px] leading-5 text-center text-[var(--text-muted)]">
          <span>Hexindo Technical Assistant dapat keliru — verifikasi info penting.</span>
        </div>
      </div>
    </div>
  );
}
