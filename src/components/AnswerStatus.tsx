import { memo, useEffect, useRef, useState } from 'react';
import { m, AnimatePresence, useReducedMotion } from 'motion/react';
import { Check } from 'lucide-react';
import type { AgentEvent } from '../types';

type Phase = 'read' | 'lookup' | 'scan' | 'write';
type Activity = { phase: Phase; text: string; found: string[] };
const SOURCES: Record<string, string> = {
  search_technical_manual: 'Technical Manual',
  search_parts_catalog: 'Parts Catalog',
  search_engine_manual: 'Engine Manual',
};
const SHOW_TIME_AFTER_S = 5;

const sourceList = new Intl.ListFormat('id', { type: 'conjunction' });

function activity(events: AgentEvent[], photo: boolean): Activity {
  const reading = photo
    ? { phase: 'scan' as const, text: 'Membaca foto' }
    : { phase: 'read' as const, text: 'Membaca pertanyaan' };
  let view: { phase: Phase; text: string } = reading;
  const pending = new Map<string, number>();
  const matched = new Set<string>();

  for (const event of events) {
    if (event.type === 'thinking') {
      const text = event.message?.trim().replace(/(?:…|\.{3})$/, '');
      if (!text || text === 'Menganalisa query') view = reading;
      else if (/aspek/i.test(text)) view = { phase: 'read', text: 'Mengurai pertanyaan' };
      else if (/hexindoparts/i.test(text)) view = { phase: 'lookup', text: 'Memeriksa harga di Hexindo Parts' };
      else if (/diagnosis/i.test(text)) view = { phase: 'write', text };
      else view = { phase: /foto|gambar|monitor|terbaca|terlihat/i.test(text) ? 'scan' : 'read', text };
      continue;
    }
    if (!event.tool || (event.type !== 'tool_call' && event.type !== 'tool_result')) continue;
    const tool = event.tool;
    const count = (pending.get(tool) ?? 0) + (event.type === 'tool_call' ? 1 : -1);
    if (count > 0) pending.set(tool, count);
    else pending.delete(tool);
    if (event.type === 'tool_result' && event.found) matched.add(SOURCES[tool] || 'Referensi');

    if (pending.size) {
      const names = [...pending.keys()].map(k => SOURCES[k] || 'Referensi');
      view = { phase: 'lookup', text: `Membaca ${sourceList.format(names)}` };
    } else {
      view = { phase: 'write', text: matched.size
        ? `Menyusun jawaban dari ${sourceList.format(matched)}` : 'Menyusun jawaban' };
    }
  }
  return { ...view, found: [...matched] };
}

function ActivityMark({ phase, still }: { phase: Phase; still: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="12" cy="12" r="9" opacity="0.18" />
      <m.path d="M12 3a9 9 0 0 1 9 9"
        style={{ originX: '50%', originY: '50%' }}
        animate={still ? undefined : { rotate: 360 }}
        transition={{ duration: phase === 'write' ? 0.9 : 1.4, repeat: Infinity, ease: 'linear' }} />
      <m.circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none"
        animate={still ? undefined : { scale: [0.75, 1.1, 0.75], opacity: [0.55, 1, 0.55] }}
        transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }} />
    </svg>
  );
}

function useElapsed(): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = performance.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((performance.now() - start) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return seconds;
}

export const AnswerStatus = memo(function AnswerStatus({ events, photo }: { events: AgentEvent[]; photo: boolean }) {
  const still = !!useReducedMotion();
  const { phase, text, found } = activity(events, photo);
  const [shown, setShown] = useState({ phase, text });
  const shownAt = useRef(0);
  const seconds = useElapsed();
  useEffect(() => {
    if (phase === shown.phase && text === shown.text) {
      if (!shownAt.current) shownAt.current = performance.now();
      return;
    }
    const timer = window.setTimeout(() => {
      shownAt.current = performance.now();
      setShown({ phase, text });
    }, Math.max(130, 780 - (performance.now() - shownAt.current)));
    return () => window.clearTimeout(timer);
  }, [phase, text, shown]);

  return (
    <div className="markdown-body answer-status" role="status" aria-atomic="true">
      <div className="answer-status-row">
        <span className={`activity-mark activity-${shown.phase}`} aria-hidden="true">
          <ActivityMark phase={shown.phase} still={still} />
        </span>
        <m.span key={shown.text} className="activity-label"
          initial={still ? false : { opacity: 0, y: 3 }}
          animate={still ? undefined : { opacity: 1, y: 0, backgroundPositionX: ['100%', '0%'] }}
          transition={{ opacity: { duration: 0.22 }, y: { duration: 0.22 }, backgroundPositionX: { duration: 2, repeat: Infinity, repeatDelay: 0.35, ease: 'linear' } }}>
          {shown.text}
        </m.span>
        {seconds >= SHOW_TIME_AFTER_S && <span className="activity-time" aria-hidden="true">{seconds} dtk</span>}
      </div>
      {found.length > 0 && (
        <ul className="activity-trail" aria-hidden="true">
          <AnimatePresence initial={false}>
            {found.map(name => (
              <m.li key={name} initial={still ? false : { opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}>
                <Check size={12} strokeWidth={2.6} />{name}
              </m.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
    </div>
  );
});
