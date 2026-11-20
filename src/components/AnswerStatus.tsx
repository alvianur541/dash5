import { memo, useEffect, useRef, useState } from 'react';
import { m, useReducedMotion } from 'motion/react';
import type { AgentEvent } from '../types';

type Phase = 'read' | 'lookup' | 'scan' | 'write';
type Activity = { phase: Phase; text: string };
const SOURCES: Record<string, string> = {
  search_technical_manual: 'Technical Manual',
  search_parts_catalog: 'Parts Catalog',
  search_engine_manual: 'Engine Manual',
};

const sourceList = new Intl.ListFormat('id', { type: 'conjunction' });

function activity(events: AgentEvent[], photo: boolean): Activity {
  const reading: Activity = photo
    ? { phase: 'scan', text: 'Membaca foto' }
    : { phase: 'read', text: 'Membaca pertanyaan' };
  let view = reading;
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
  return view;
}

function ActivityMark({ phase, still }: { phase: Phase; still: boolean }) {
  const loop = { duration: 1.6, repeat: Infinity, repeatDelay: 0.25, ease: 'easeInOut' as const };
  return (
    <svg viewBox="0 0 28 22" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      {phase === 'read' && [5, 11, 17, 23].map((x, i) => (
        <m.circle key={x} cx={x} cy={12} r={1.7} fill="currentColor" stroke="none"
          animate={still ? undefined : { y: [0, -5, 0, 0], opacity: [0.6, 1, 0.6, 0.6] }}
          transition={{ ...loop, duration: 1.1, delay: i * 0.12, times: [0, 0.28, 0.58, 1] }} />
      ))}
      {phase === 'lookup' && <>
        <path d="M14 6Q10 3 3 4v13q7-1 11 2 4-3 11-2V4q-7-1-11 2v13" opacity=".7" />
        <m.path d="M14 6Q19 2 24 4V16Q19 15 14 19Z" fill="currentColor" fillOpacity=".22"
          animate={still ? undefined : { d: [
            'M14 6Q19 2 24 4V16Q19 15 14 19Z',
            'M14 6Q15 1 16 1V14Q15 15 14 19Z',
            'M14 6Q9 2 4 4V16Q9 15 14 19Z',
          ], opacity: [0.95, 1, 0] }} transition={loop} />
      </>}
      {phase === 'scan' && <>
        <path d="M4 8V4h5m10 0h5v4M4 14v4h5m10 0h5v-4" opacity=".7" />
        <m.path d="M6 11h16" animate={still ? undefined : { y: [-6, 6, -6] }} transition={loop} />
      </>}
      {phase === 'write' && <>
        <path d="M3 7h12M3 11h8" opacity=".55" />
        <m.path d="M3 16h16" animate={still ? undefined : { pathLength: [0.08, 1, 1], opacity: [1, 1, 0] }}
          transition={{ ...loop, times: [0, 0.75, 1] }} />
        <m.path d="m4 16 1-4 7-7 3 3-7 7-4 1Z" fill="var(--bg-app)"
          transform={still ? 'translate(10 0)' : undefined}
          animate={still ? undefined : { x: [0, 15, 14], y: [0, 0, -3], opacity: [1, 1, 0] }}
          transition={{ ...loop, times: [0, 0.75, 1] }} />
      </>}
    </svg>
  );
}

export const AnswerStatus = memo(function AnswerStatus({ events, photo }: { events: AgentEvent[]; photo: boolean }) {
  const still = !!useReducedMotion();
  const { phase, text } = activity(events, photo);
  const [shown, setShown] = useState({ phase, text });
  const shownAt = useRef(0);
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
      <m.span key={shown.text} className="activity-label"
        initial={still ? false : { opacity: 0.7 }}
        animate={still ? undefined : { opacity: 1, backgroundPositionX: ['100%', '0%'] }}
        transition={{ opacity: { duration: 0.18 }, backgroundPositionX: { duration: 1.65, repeat: Infinity, repeatDelay: 1.4, ease: 'linear' } }}>
        {shown.text}
      </m.span>{'\u2060'}
      <span className={`activity-mark activity-${shown.phase}`} aria-hidden="true">
        <ActivityMark key={shown.phase} phase={shown.phase} still={still} />
      </span>
    </div>
  );
});
