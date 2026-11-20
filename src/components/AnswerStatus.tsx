import { memo, useEffect, useRef, useState } from 'react';
import { BookOpen, Pencil, Scan } from 'lucide-react';
import type { AgentEvent, UnitModel } from '../types';

type Phase = 'read' | 'lookup' | 'scan' | 'write';
type Activity = { phase: Phase; title: string; detail: string };
const SOURCES: Record<string, string> = {
  search_technical_manual: 'Technical Manual',
  search_parts_catalog: 'Parts Catalog',
  search_engine_manual: 'Engine Manual',
};

function activity(events: AgentEvent[], model: UnitModel, photo: boolean): Activity {
  const reading: Activity = photo
    ? { phase: 'scan', title: 'Membaca foto', detail: model }
    : { phase: 'read', title: 'Memahami pertanyaan', detail: model };
  let view = reading;
  const pending = new Map<string, number>();
  const matched = new Set<string>();

  for (const event of events) {
    if (event.type === 'thinking') {
      const text = event.message?.trim().replace(/(?:…|\.{3})$/, '');
      if (!text || text === 'Menganalisa query') view = reading;
      else if (/aspek/i.test(text)) view = { phase: 'read', title: 'Mengurai pertanyaan', detail: model };
      else if (/hexindoparts/i.test(text)) view = { phase: 'lookup', title: 'Memeriksa harga suku cadang', detail: 'Hexindo Parts' };
      else if (/diagnosis/i.test(text)) view = { phase: 'write', title: text, detail: model };
      else view = { phase: /foto|gambar|monitor|terbaca|terlihat/i.test(text) ? 'scan' : 'read', title: text, detail: model };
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
      const title = names.length > 1 ? 'Menelusuri beberapa sumber'
        : pending.has('search_parts_catalog') ? 'Membuka katalog suku cadang' : 'Menelusuri referensi';
      view = { phase: 'lookup', title, detail: names.join(' · ') };
    } else {
      view = { phase: 'write', title: 'Merangkai jawaban', detail: matched.size
        ? `Referensi ditemukan · ${[...matched].join(' · ')}` : 'Belum ada kecocokan pada pencarian ini' };
    }
  }
  return view;
}

function ActivityArt({ phase }: { phase: Phase }) {
  return (
    <span className="activity-art" aria-hidden="true">
      <span key={phase} className={`activity-scene activity-${phase}`}>
        {phase === 'read' && <span className="activity-wave"><i /><i /><i /><i /><i /><i /><i /></span>}
        {phase === 'lookup' && <><BookOpen className="activity-book" /><i className="activity-leaf" /></>}
        {phase === 'scan' && <><Scan className="activity-frame" /><i className="activity-scanlines" /></>}
        {phase === 'write' && <><span className="activity-lines"><i /><i /><i /></span><Pencil className="activity-pencil" /></>}
      </span>
    </span>
  );
}

export const AnswerStatus = memo(function AnswerStatus({ events, model, photo }: { events: AgentEvent[]; model: UnitModel; photo: boolean }) {
  const { phase, title, detail } = activity(events, model, photo);
  const [shown, setShown] = useState({ phase, title, detail });
  const shownAt = useRef(0);
  useEffect(() => {
    if (phase === shown.phase && title === shown.title && detail === shown.detail) {
      if (!shownAt.current) shownAt.current = performance.now();
      return;
    }
    const timer = window.setTimeout(() => {
      shownAt.current = performance.now();
      setShown({ phase, title, detail });
    }, Math.max(130, 780 - (performance.now() - shownAt.current)));
    return () => window.clearTimeout(timer);
  }, [phase, title, detail, shown]);

  return (
    <div className="answer-status" role="status" aria-atomic="true">
      <ActivityArt phase={shown.phase} />
      <div className="activity-copy">
        <div className="activity-title" key={shown.title}>{shown.title}</div>
        <div className="activity-detail">{shown.detail}</div>
      </div>
    </div>
  );
});
