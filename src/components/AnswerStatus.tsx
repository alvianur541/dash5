import { memo, useEffect, useRef, useState } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { BookOpen, Check, ScanLine, TextSearch, PencilLine } from 'lucide-react';
import type { AgentEvent } from '../types';

type Phase = 'read' | 'lookup' | 'scan' | 'write';
type Activity = { phase: Phase; text: string };
const SOURCES: Record<string, string> = {
  search_technical_manual: 'Technical Manual',
  search_parts_catalog: 'Parts Catalog',
  search_engine_manual: 'Engine Manual',
};

const sourceList = new Intl.ListFormat('id', { type: 'conjunction' });

function activity(events: AgentEvent[], photo: boolean) {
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
  return { ...view, matched };
}

const phaseIcon = { read: TextSearch, scan: ScanLine, lookup: BookOpen, write: PencilLine };
const transition = { duration: 0.2, ease: [0.22, 1, 0.36, 1] as const };
const enter = { opacity: 0, y: 3 };
const visible = { opacity: 1, y: 0 };
const exit = { opacity: 0, y: -3 };

export const AnswerStatus = memo(function AnswerStatus({ events, photo, timeline }: { events: AgentEvent[]; photo: boolean; timeline?: boolean }) {
  const still = !!useReducedMotion();
  const { phase, text, matched } = activity(events, photo);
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
    }, timeline ? 0 : Math.max(130, 780 - (performance.now() - shownAt.current)));
    return () => window.clearTimeout(timer);
  }, [phase, text, shown, timeline]);

  return (
    <div className="markdown-body answer-status" role="status" aria-atomic="true">
      {timeline && [...matched].map(name => (
        <span key={name} className="field-match"><Check size={15} aria-hidden="true" />{name} ditemukan</span>
      ))}
      <span className={"activity-mark activity-" + shown.phase} aria-hidden="true">
        <AnimatePresence initial={false}>
          <m.span key={shown.phase}
            initial={still ? false : enter} animate={visible} exit={still ? undefined : exit}
            transition={still ? { duration: 0 } : transition}>
            <Icon size={16} strokeWidth={1.8} />
          </m.span>
        </AnimatePresence>
      </span>
      <span className="sr-only">{shown.text}</span>
      <span className="activity-caption" aria-hidden="true">
        <AnimatePresence initial={false}>
          <m.span key={shown.text} className="activity-label"
            initial={still ? false : enter} animate={visible} exit={still ? undefined : exit}
            transition={still ? { duration: 0 } : transition}>
            {shown.text}
          </m.span>
        </AnimatePresence>
      </span>
      {waiting && <span className="activity-wait">Masih diproses. Anda bisa menghentikan jawaban kapan saja.</span>}
    </div>
  );
});
