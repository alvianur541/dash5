import { memo, useEffect, useRef, useState } from 'react';
import { m, useReducedMotion } from 'motion/react';
import { BookOpen, ScanLine, TextSearch, PencilLine } from 'lucide-react';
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

const phaseIcon = { read: TextSearch, scan: ScanLine, lookup: BookOpen, write: PencilLine };

export const AnswerStatus = memo(function AnswerStatus({ events, photo }: { events: AgentEvent[]; photo: boolean }) {
  const still = !!useReducedMotion();
  const { phase, text } = activity(events, photo);
  const [shown, setShown] = useState({ phase, text });
  const shownAt = useRef(0);
  const Icon = phaseIcon[shown.phase];
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setWaiting(true), 12000);
    return () => window.clearTimeout(timer);
  }, []);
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
      <span className={`activity-mark activity-${shown.phase}`} aria-hidden="true">
        <m.span key={shown.phase}
          initial={still ? false : { opacity: 0, y: 3 }}
          animate={{ opacity: 1, y: 0 }} transition={{ duration: .18 }}>
          <Icon size={17} strokeWidth={1.8} />
        </m.span>
      </span>
      <m.span key={shown.text} className="activity-label"
        initial={still ? false : { opacity: 0.6 }}
        animate={still ? undefined : { opacity: 1, backgroundPositionX: ['100%', '0%'] }}
        transition={{ opacity: { duration: 0.2 }, backgroundPositionX: { duration: 2, repeat: Infinity, repeatDelay: 0.35, ease: 'linear' } }}>
        {shown.text}
      </m.span>
      {waiting && <span className="activity-wait">Masih diproses. Anda bisa menghentikan jawaban kapan saja.</span>}
    </div>
  );
});
