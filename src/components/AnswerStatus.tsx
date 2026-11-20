import { memo, useEffect, useRef, useState } from 'react';
import type { AgentEvent } from '../types';

const INITIAL = 'Membaca pertanyaan';
const sources: Record<string, string> = {
  search_technical_manual: 'Technical Manual',
  search_parts_catalog: 'Parts Catalog',
  search_engine_manual: 'Engine Manual',
};

function progressLabel(events: AgentEvent[]): string {
  const pending = new Map<string, number>();
  let label = INITIAL;
  for (const e of events) {
    if (e.type === 'thinking') {
      const message = e.message?.trim().replace(/(?:…|\.{3})$/, '');
      if (!message || message === 'Menganalisa query') label = INITIAL;
      else if (message.includes('aspek')) label = 'Menelusuri bagian pertanyaan';
      else label = message;
    } else if (e.tool && (e.type === 'tool_call' || e.type === 'tool_result')) {
      const count = (pending.get(e.tool) ?? 0) + (e.type === 'tool_call' ? 1 : -1);
      if (count > 0) pending.set(e.tool, count);
      else pending.delete(e.tool);
      const [tool] = pending.keys();
      if (!tool) label = 'Menyiapkan jawaban';
      else if (pending.size === 1 && sources[tool]) label = `Mencari di ${sources[tool]}`;
      else label = 'Menelusuri referensi';
    }
  }
  return label;
}

export const AnswerStatus = memo(function AnswerStatus({ events }: { events: AgentEvent[] }) {
  const next = progressLabel(events);
  const [label, setLabel] = useState(next);
  const shownAt = useRef(0);
  useEffect(() => {
    if (next === label) {
      if (!shownAt.current) shownAt.current = performance.now();
      return;
    }
    const delay = Math.max(140, 750 - (performance.now() - shownAt.current));
    const timer = window.setTimeout(() => {
      shownAt.current = performance.now();
      setLabel(next);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [next, label]);

  return (
    <div className="answer-status" role="status" aria-atomic="true">
      <span className="answer-status-dot" aria-hidden="true" />
      <span className="answer-status-text" key={label}>{label}</span>
    </div>
  );
});
