import { memo } from 'react';
import type { AgentEvent } from '../types';

type Phase = 'read' | 'lookup' | 'scan' | 'write';
type Activity = { phase: Phase; text: string; source?: string };
const SOURCES: Record<string, string> = {
  search_technical_manual: 'Technical Manual',
  search_parts_catalog: 'Parts Catalog',
  search_engine_manual: 'Engine Manual',
};

function lookup(tools: string[]) {
  if (tools.length > 1) return tools.includes('search_parts_catalog')
    ? 'Menelusuri manual dan katalog komponen' : 'Menelusuri beberapa manual';
  if (tools[0] === 'search_parts_catalog') return 'Mencari komponen di katalog';
  if (tools[0] === 'search_engine_manual') return 'Menelusuri informasi mesin';
  return 'Mencari referensi teknis';
}

function photoLookup(text: string) {
  const code = /^Terbaca kode ([A-Z0-9.-]{1,16}) — mencocokkan ke manual$/i.exec(text);
  if (code) return { tool: 'search_technical_manual', text: `Menelusuri arti kode ${code[1]}` };
  const part = /^Terbaca part number ([A-Z0-9.-]{1,18}) — mencari di katalog$/i.exec(text);
  if (part) return { tool: 'search_parts_catalog', text: `Mencari komponen dengan PN ${part[1]}` };
  return null;
}

function activity(events: AgentEvent[], photo: boolean) {
  const reading: Activity = photo
    ? { phase: 'scan', text: 'Memeriksa foto' }
    : { phase: 'read', text: 'Membaca pertanyaan' };
  let view = reading;
  let focus: ReturnType<typeof photoLookup> = null;
  let queued = false;
  const pending = new Map<string, number>();

  for (const event of events) {
    if (event.type === 'thinking') {
      const text = event.message?.trim().replace(/(?:…|\.{3})$/, '');
      if (text && /\bantre(?:an)?\b/i.test(text)) { queued = !/selesai/i.test(text); continue; }
      focus = photoLookup(text || '');
      const topics = text?.match(/^Mencari (\d+) aspek paralel/);
      if (!text || text === 'Menganalisa query') view = reading;
      else if (focus) view = { phase: 'lookup', text: focus.text };
      else if (topics) view = { phase: 'lookup', text: `Menelusuri ${topics[1]} topik` };
      else if (/aspek/i.test(text)) view = { phase: 'read', text: 'Mengidentifikasi pokok pertanyaan' };
      else if (/hexindoparts/i.test(text)) view = { phase: 'lookup', text: 'Memeriksa harga suku cadang', source: 'Hexindo Parts' };
      else if (/diagnosis/i.test(text)) view = { phase: 'write', text: 'Menyusun diagnosis awal' };
      else if (/cari ulang/i.test(text)) view = { phase: 'lookup', text: 'Mengulangi pencarian di manual' };
      else if (/mencari di katalog/i.test(text)) view = { phase: 'scan', text: 'Mencari komponen di katalog' };
      else if (/kode part/i.test(text)) view = { phase: 'lookup', text: 'Memeriksa setiap nomor komponen' };
      else if (/mencocokkan ke manual/i.test(text)) view = { phase: 'lookup', text: 'Mencocokkan kode kode dengan manual' };
      else if (/label komponen/i.test(text)) view = { phase: 'scan', text: 'Membaca label komponen' };
      else if (/monitor/i.test(text)) view = { phase: 'scan', text: 'Membaca kode gangguan di monitor' };
      else if (/foto|gambar|visual/i.test(text)) view = { phase: 'scan', text: 'Memeriksa detail foto' };
      continue;
    }
    if (!event.tool || (event.type !== 'tool_call' && event.type !== 'tool_result')) continue;
    const tool = event.tool;
    const count = (pending.get(tool) ?? 0) + (event.type === 'tool_call' ? 1 : -1);
    if (count > 0) pending.set(tool, count);
    else pending.delete(tool);

    if (focus && !pending.has(focus.tool)) focus = null;
    if (pending.size) {
      view = { phase: 'lookup', text: pending.size === 1 && focus ? focus.text : lookup([...pending.keys()]) };
    } else {
      view = { phase: 'write', text: 'Menyusun jawaban' };
    }
  }
  if (queued) view = { phase: 'read', text: 'Menunggu giliran pencarian' };
  const sources = [...pending.keys()].map(tool => SOURCES[tool]).filter(Boolean);
  return { ...view, source: queued ? undefined : view.source || sources.join(' · ') };
}

export const AnswerStatus = memo(function AnswerStatus({ events, photo }: { events: AgentEvent[]; photo: boolean }) {
  const { phase, text, source } = activity(events, photo);
  return (
    <div className="markdown-body answer-status" role="status" aria-atomic="true">
      <span className={'activity-mark activity-' + phase} aria-hidden="true">
        {[0, 1, 2, 3].map(i => <span key={i} className="activity-dot" />)}
      </span>
      <span className="sr-only">{text}</span>
      <span className="activity-caption" aria-hidden="true">
        <span key={text} className="activity-label">{text}…</span>
      </span>
      {source && <span className="activity-source">{source}</span>}
    </div>
  );
});