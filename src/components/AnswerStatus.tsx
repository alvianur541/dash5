import { memo, useEffect, useRef, useState } from 'react';
import { BookOpen, ScanLine } from 'lucide-react';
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

function ActivityMark({ phase }: { phase: Phase }) {
  if (phase === 'lookup') return <BookOpen />;
  if (phase === 'scan') return <ScanLine />;
  return <i />;
}

export const AnswerStatus = memo(function AnswerStatus({ events, photo }: { events: AgentEvent[]; photo: boolean }) {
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
      <span>{shown.text}</span>{'\u2060'}
      <span className={`activity-mark activity-${shown.phase}`} aria-hidden="true"><ActivityMark phase={shown.phase} /></span>
    </div>
  );
});
