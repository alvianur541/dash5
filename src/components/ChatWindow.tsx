import { readChoices } from '@/cloudrun/src/choices';

import { createContext, isValidElement, useContext, useEffect, useMemo, useRef, useState, useCallback, Suspense, lazy, memo } from 'react';
import type { Components } from 'react-markdown';
import { Message, UnitModel, ManualFigureRef } from '../types';
import { m, AnimatePresence, useReducedMotion } from 'motion/react';
import { Copy, ThumbsUp, ThumbsDown, ArrowDown, X, ImageDown, Download, ArrowLeft, ArrowRight, MoveHorizontal, Bookmark, BookmarkCheck, RotateCcw, BookOpen, Tag, ArrowUpRight } from 'lucide-react';
import { useToast } from './Toast';
import type { ReactNode } from 'react';
import { fieldUI } from '../lib/fieldUI';
import { AnswerStatus } from './AnswerStatus';
import { StepJump } from './StepJump';
import { UserBubble } from './UserBubble';
import { PartBoundary } from './ErrorBoundary';
import { cn } from '../lib/utils';
import { useBackClose } from '../hooks/useBackClose';
import { saveFeedback } from '../services/supabase';
import { useAuth } from './AuthProvider';
import type { AgentEvent } from '../types';
import { tidyStreamingTail } from '../lib/streamPacer';
import { citedFigure, placeFigures, uniqueFigures } from '../lib/figurePlacement';
import { messageTime } from '../lib/messageTime';
import { hasilCek, judulLangkah, rapikanHasilCek } from '../lib/langkahCek';

const Markdown = lazy(() => import('./Markdown'));
const FigureStrip = lazy(() => import('./FigureStrip'));
const FigureLightbox = lazy(() => import('./FigureStrip').then(mod => ({ default: mod.FigureLightbox })));

export function stripLatex(text: string): string {
  const clean = (s: string) =>
    s.replace(/_\{([^}]+)\}/g, '_$1')
     .replace(/\^\{([^}]+)\}/g, '^$1')
     .replace(/\\[a-zA-Z]+\s?/g, '')
     .trim();
  return rapikanHasilCek(text)
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, inner) => clean(inner))
    .replace(/\$([^$\n]+?)\$/g,     (_, inner) => '`' + clean(inner) + '`')
    .replace(/\{?(mm|cm|m)\}?\^([23])\b/g, (_, u: string, d: string) => u + (d === '2' ? '²' : '³'));
}

const CUT_NOTE_RE = /\n\n> ⚠️ Jawaban ter(?:putus|henti)[^\n]*/;
const PN_CODE_RE = /^[A-Z0-9][A-Z0-9./-]{4,}$/i;

function partNoColumn(children: ReactNode): number {
  const cells: string[] = [];
  const text = (n: unknown, d = 0): string => {
    if (d > 8) return '';
    if (typeof n === 'string') return n;
    if (Array.isArray(n)) return n.map(c => text(c, d + 1)).join('');
    if (n && typeof n === 'object' && 'props' in n) return text((n as { props: { children?: unknown } }).props.children, d + 1);
    return '';
  };
  const walk = (n: unknown, d = 0): void => {
    if (cells.length >= 12 || d > 8) return;
    if (Array.isArray(n)) { n.forEach(c => walk(c, d + 1)); return; }
    if (!n || typeof n !== 'object' || !('props' in n)) return;
    const el = n as { type?: unknown; props: { children?: unknown; node?: { tagName?: string } } };
    const tag = el.props.node?.tagName ?? el.type;
    if (tag === 'th') { cells.push(text(el.props.children).trim()); return; }
    if (tag === 'tbody') return;
    walk(el.props.children, d + 1);
  };
  walk(children);
  if (cells.length < 3) return 0;
  const idx = cells.findIndex(c => /\b(part\s*(no|number)|pn|nomor\s*part)\b/i.test(c));
  return idx < 0 ? 0 : idx + 1;
}

function stickyClass(children: ReactNode): string | undefined {
  const c = partNoColumn(children);
  return c ? `sticky-pn sticky-col-${c}` : undefined;
}

const NOTE_RE = /^[\s*>|-]*((?:periode|masa berlaku|berlaku|promo period|valid)[^\n|]{0,110}|[^\n|]{0,60}(?:belum termasuk|exclude|excl\.?)\s*(?:ppn|vat)[^\n|]{0,40}|[^\n|]{0,60}hexindoparts\.com[^\n|]{0,110}|[^\n|]{0,60}belum tersedia di[^\n|]{0,110})$/gim;

function tableNotes(content: string): string[] {
  const seen = new Set<string>();
  for (const m of content.matchAll(NOTE_RE)) {
    const line = m[1].replace(/[*`]/g, '').replace(/\s+/g, ' ').trim().replace(/[.;,]$/, '');
    if (line.length > 8) seen.add(line);
    if (seen.size >= 3) break;
  }
  return [...seen];
}

const TableSaveCtx = createContext<((table: HTMLTableElement) => void) | undefined>(undefined);

function TableBlock({ children, sticky }: { children?: ReactNode; sticky?: string }) {
  const onSave = useContext(TableSaveCtx);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<'fit' | 'start' | 'middle' | 'end'>('fit');
  const overflow = position !== 'fit';
  const Direction = position === 'end' ? ArrowLeft : position === 'middle' ? MoveHorizontal : ArrowRight;
  const hint = position === 'end' ? 'Geser kembali' : position === 'middle' ? 'Geser dua arah' : 'Geser tabel ke samping';
  useEffect(() => {
    const el = wrapRef.current;
    const table = el?.querySelector('table');
    if (!el || !table) return;
    const sync = () => {
      const max = el.scrollWidth - el.clientWidth;
      const left = el.scrollLeft;
      el.classList.toggle('scrolled', left > 2);
      setPosition(max <= 2 ? 'fit' : left <= 2 ? 'start' : left >= max - 2 ? 'end' : 'middle');
    };
    sync();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(sync) : null;
    observer?.observe(el);
    observer?.observe(table);
    el.addEventListener('scroll', sync, { passive: true });
    return () => {
      observer?.disconnect();
      el.removeEventListener('scroll', sync);
    };
  }, []);
  return (
    <div className="table-wrap-outer">
      <div
        ref={wrapRef}
        className="markdown-table-wrap"
        tabIndex={overflow ? 0 : undefined}
        aria-label={fieldUI && overflow ? 'Tabel, geser untuk melihat kolom lainnya' : undefined}
      >
        <table className={sticky}>{children}</table>
      </div>
      {onSave && (
        <div className="table-tools">
          {overflow && (
            <span className="table-hint">
              {fieldUI ? <><Direction size={16} aria-hidden="true" />{hint}</> : 'Geser tabel ke samping ↔'}
            </span>
          )}
          <button
            className="table-expand-btn"
            onClick={() => {
              const el = wrapRef.current?.querySelector('table');
              if (el) onSave(el as HTMLTableElement);
            }}
            aria-label={fieldUI ? 'Unduh PNG tabel' : 'Simpan tabel jadi gambar'}
            title={fieldUI ? 'Unduh tabel sebagai gambar PNG' : 'Simpan gambar'}
          >
            {fieldUI ? <Download size={18} aria-hidden="true" /> : <ImageDown size={18} />}
          </button>
        </div>
      )}
    </div>
  );
}

const CITE_RE = /\b(manual|catalog|katalog|bulletin|brosur|diagram|principle)\b[^()`]*[—–-]/i;
const LONG_CODE = 28;
const VALUE_RE = /^(?:approx\.?\s?)?[±~≈<>≤≥]?\s?[\d∞][\d.,]*\s?(?:[±~–-]\s?[\d.,]+\s?)?(?:[a-zµ°·/³²⁻¹Ω%]{1,12}(?:\s\([^()]{1,24}\))?)?$/i;
const TERM_RE = /^[A-Z][A-Za-z]+(?: [A-Za-z0-9&/().-]+){1,7}$/;
const PN_SUFFIX_RE = /^\d{5,}[A-Z]{1,4}$/;
const isValue = (t: string) => t.length <= LONG_CODE && !PN_SUFFIX_RE.test(t) && /\s|[a-zµ°Ω%]/i.test(t) && VALUE_RE.test(t);
const stripParens = (t: string) => t.replace(/^\(\s*/, '').replace(/\s*\)\.?$/, '');

const FigureSourceCtx = createContext<{ gallery: ManualFigureRef[]; openFig: (f: ManualFigureRef) => void } | null>(null);

function Cite({ text, standalone }: { text: string; standalone?: boolean }) {
  const source = useContext(FigureSourceCtx);
  const label = stripParens(text);
  const figure = source && citedFigure(label, source.gallery);
  const cut = label.search(/\s/);
  const head = cut < 0 ? label : label.slice(0, cut);
  const rest = cut < 0 ? '' : label.slice(cut);
  const content = fieldUI && standalone
    ? <><BookOpen size={17} aria-hidden="true" /><span>{label}</span></>
    : <><span className="md-cite-head"><BookOpen size={11.5} strokeWidth={2.2} aria-hidden="true" />{head}</span>{rest}</>;
  if (!source || !figure) return <span className="md-cite">{content}</span>;
  return (
    <button type="button" className="md-cite" aria-haspopup="dialog" onClick={() => source.openFig(figure)}>
      {content} <ArrowUpRight size={13} aria-hidden="true" />
    </button>
  );
}

const INLINE_CITE_RE = /(\([^()]{0,40}\b(?:Manual|Catalog|Katalog|Bulletin|News|Brosur|Promo|Diagram|Principle|MANUAL|CATALOG|KATALOG|BULLETIN|NEWS|BROSUR|PROMO|DIAGRAM|PRINCIPLE|OH Package|OH PACKAGE|Periodic Maintenance)\b[^()]{0,140}\))/;

const UNIT_RE = /(?<![A-Za-z0-9-])((?:ZX|ZW)\d{2,3}[A-Z]{0,4}(?:-\d[A-Z])?|(?:KCM[\s-]?)?60ZV)(?![A-Za-z0-9])/;

function withUnits(s: string, k: string): ReactNode {
  if (!UNIT_RE.test(s)) return s;
  return s.split(UNIT_RE).map((part, i) => (i % 2 ? <strong key={`${k}-u${i}`} className="md-unit">{part}</strong> : part));
}

function withCites(children: ReactNode): ReactNode {
  const split = (s: string, k: string) => s.split(INLINE_CITE_RE).map((part, i) => (i % 2 ? <Cite key={`${k}-${i}`} text={part} /> : withUnits(part, `${k}-${i}`)));
  if (typeof children === 'string') return split(children, 'c');
  if (Array.isArray(children)) return children.map((c, i) => (typeof c === 'string' ? split(c, `c${i}`) : c));
  return children;
}

function useCopyText() {
  const toast = useToast();
  return async (text: string, confirmation: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(confirmation);
    } catch {
      toast('Gagal menyalin. Pilih teks untuk menyalin secara manual.', 'error');
    }
  };
}

function CodeSpan({ children }: { children?: ReactNode }) {
  const copyText = useCopyText();
  const text = typeof children === 'string' ? children : Array.isArray(children) ? children.join('') : String(children ?? '');
  const t = text.trim();
  if (SOURCE_RE.test(t) || (t.length > LONG_CODE && CITE_RE.test(t))) return <Cite text={t} />;
  if (isValue(t)) return <span className="md-val">{t}</span>;
  if (TERM_RE.test(t)) return <span className="md-term">{t}</span>;
  const copyable = PN_CODE_RE.test(t) && /\d/.test(text);
  if (!copyable) return <code className={t.length > LONG_CODE ? 'code-long' : undefined}>{children}</code>;
  const copy = () => copyText(t, 'Disalin: ' + t);
  return (
    <code className="code-copy" onClick={copy} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); copy(); } }}
      role="button" tabIndex={0} title="Ketuk untuk salin">{children}</code>
  );
}

function StrongText({ children }: { children?: ReactNode }) {
  const text = typeof children === 'string'
    ? children
    : Array.isArray(children)
      ? children.map(c => (typeof c === 'string' ? c : '')).join('')
      : String(children ?? '');
  const words = text.split(/\s+/);
  const isPartLike = (
    words.length <= 2
    && /\d/.test(words[0])
    && /^[A-Z0-9][A-Za-z0-9.,:;/-]*$/.test(words[0])
    && (words.length === 1
        || (/^[A-Za-z°]+$/.test(words[1]) && words[1].length <= 5))
    && text.length <= 30
  );
  if (isPartLike && isValue(text.trim())) return <span className="md-val">{text}</span>;
  return isPartLike ? <CodeSpan>{text}</CodeSpan> : <strong>{children}</strong>;
}

type HNode = { type: string; tagName?: string; value?: string; children?: HNode[] };
const nodeText = (n?: HNode): string => (n ? (n.type === 'text' ? n.value ?? '' : (n.children ?? []).map(nodeText).join('')) : '');
const NUM_CELL_RE = /^(rp\s?)?[\d.,±~–-]+\s?(%|[a-zµ°·/³²⁻¹]{1,8})?$/i;
const SOURCE_RE = /^\([^()]*(manual|catalog|katalog|bulletin|news|brosur|promo|diagram|principle)[^()]*\)\.?$/i;
const PRICE_SRC_RE = /^\s*(sumber harga|price source)\s*:\s*hexindoparts\.com\.?(?:\s*·\s*(.+))?\s*$/i;
const TOTAL_ROW_RE = /^(?:sub-?total|total)\b/i;

const RP_CELL_RE = /^rp\.?\s?[\d.,]+$/i;
const PRICE_STATUS_RE = /^(belum tersedia|belum dicek|not checked|gagal dicek(, kirim ulang)?|situs harga gangguan|ketik pn untuk cek|not available|check failed(, please resend)?|price site unavailable|type the pn to check)\.?$/i;
const PRICE_HEAD_RE = /^(harga(?:\s+(?:satuan|total|normal|promo))?|sub-?total|total|(?:(?:unit|normal|promo)\s+)?price)(?:\s*\(?(?:rp|idr)\)?)?$/i;
const tanpaRp = (c: React.ReactNode): React.ReactNode =>
  typeof c === 'string' ? c.replace(/^\s*rp\.?\s?/i, '')
    : Array.isArray(c) ? c.map((x, i) => (i === 0 ? tanpaRp(x) : x))
    : isValidElement<{ children?: React.ReactNode }>(c) ? <strong>{tanpaRp(c.props.children)}</strong>
    : c;

function PriceSource() {
  return (
    <a className="md-price-src" href="https://hexindoparts.com" target="_blank" rel="noopener noreferrer">
      <Tag size={12} strokeWidth={2.2} aria-hidden="true" />
      <b>Hexindoparts.com</b>
    </a>
  );
}

export const MD_COMPONENTS: Components = {
  p: ({ node, children }) => {
    const t = nodeText(node as HNode).trim();
    const source = t.match(PRICE_SRC_RE);
    if (source) return <p className="md-source md-price-source"><PriceSource />{source[2] && <span>{source[2]}</span>}</p>;
    if (SOURCE_RE.test(t)) return <p className="md-source"><Cite standalone text={t} /></p>;
    const hasil = (node as HNode | undefined)?.children?.[0]?.tagName === 'strong' ? hasilCek(t) : null;
    return <p className={hasil ? `md-result md-result-${hasil}` : undefined}>{withCites(children)}</p>;
  },
  h3: ({ node, children }) => {
    const langkah = judulLangkah(nodeText(node as HNode));
    return langkah
      ? <h3 className="md-step"><span className="md-step-no">{langkah.nomor}</span> <span className="md-step-title">{langkah.judul}</span></h3>
      : <h3>{children}</h3>;
  },
  li: ({ node, children, ...rest }) => {
    const berisi = (node as HNode | undefined)?.children?.some(c => c.tagName === 'p' || c.tagName === 'ul' || c.tagName === 'ol');
    return <li {...rest} className={berisi ? rest.className : cn(rest.className, 'li-plain')}>{withCites(children)}</li>;
  },
  tr: ({ node, children, ...rest }) => {
    const first = (node as HNode | undefined)?.children?.find(c => c.tagName === 'td');
    const isTotal = !!first && TOTAL_ROW_RE.test(nodeText(first).trim());
    return <tr {...rest} className={isTotal ? 'md-row-total' : rest.className}>{children}</tr>;
  },
  td: ({ node, children, ...rest }) => {
    const t = nodeText(node as HNode).trim();
    if (RP_CELL_RE.test(t)) return <td {...rest} className="md-num md-price" style={{ ...rest.style, textAlign: 'right' }}>{tanpaRp(children)}</td>;
    if (PRICE_STATUS_RE.test(t)) return <td {...rest} className="md-price-note" style={{ ...rest.style, textAlign: 'right' }}>{children}</td>;
    const cls = NUM_CELL_RE.test(t) ? 'md-num' : t.length > 34 ? 'md-long' : t.length > 16 && /\s/.test(t) ? 'md-text' : undefined;
    return <td {...rest} className={cls}>{children}</td>;
  },
  th: ({ node, children, ...rest }) => {
    const m = nodeText(node as HNode).trim().match(PRICE_HEAD_RE);
    if (!m) return <th {...rest}>{children}</th>;
    return <th {...rest} className="md-price-col" style={{ ...rest.style, textAlign: 'right' }}>{`${m[1]} IDR`}</th>;
  },
  table: ({ children }) => <TableBlock sticky={stickyClass(children)}>{children}</TableBlock>,
  code: ({ children }) => <CodeSpan>{children}</CodeSpan>,
  strong: ({ children }) => <StrongText>{children}</StrongText>,
};

export function PlainAnswer({ text }: { text: string }) {
  return <div className="markdown-body whitespace-pre-wrap">{text}</div>;
}

function SessionSkeleton() {
  return (
    <div className="chat-messages-list" aria-busy="true">
      <div className="msg-user"><div className="skeleton skeleton-user" /></div>
      <div className="skeleton-ai">
        <div className="skeleton" style={{ width: '92%' }} />
        <div className="skeleton" style={{ width: '78%' }} />
        <div className="skeleton" style={{ width: '85%' }} />
        <div className="skeleton" style={{ width: '40%' }} />
      </div>
      <div className="msg-user"><div className="skeleton skeleton-user" style={{ width: 120 }} /></div>
      <div className="skeleton-ai">
        <div className="skeleton" style={{ width: '88%' }} />
        <div className="skeleton" style={{ width: '60%' }} />
      </div>
    </div>
  );
}

interface ChatWindowProps {
  messages: Message[];
  isTyping: boolean;
  isStreaming: boolean;
  selectedModel: UnitModel;
  agentEvents?: AgentEvent[];
  pocketIds?: Set<string>;
  onTogglePocket?: (messageId: string) => 'added' | 'removed' | undefined;
  onResend?: (text: string) => void;
  loadingSession?: boolean;
  showSteps?: boolean;
}

const MessageItem = memo(function MessageItem({
  message, feedback, onFeedback, isStreaming = false, onSaveTable, inPocket = false, onTogglePocket, resendText, onResend, onOpenFigure,
}: {
  message: Message;
  feedback: 'up' | 'down' | null;
  onFeedback: (id: string, type: 'up' | 'down') => void;
  isStreaming?: boolean;
  onSaveTable?: (table: HTMLTableElement, notes: string[]) => void;
  inPocket?: boolean;
  onTogglePocket?: (messageId: string) => void;
  resendText?: string;
  onResend?: (text: string) => void;
  onOpenFigure?: (figure: ManualFigureRef, gallery?: ManualFigureRef[]) => void;
}) {
  const reduceMotion = useReducedMotion();
  const copyText = useCopyText();
  const isCut = message.role === 'assistant' && CUT_NOTE_RE.test(message.content);
  const choices = fieldUI && message.role === 'assistant' && !isStreaming ? readChoices(message.content) : null;
  const activeChoice = choices && resendText !== undefined && onResend;
  const commonPrefix = choices?.options[0].match(/^(?:PN dan harga |Part number and price for |Part number for |Part number )/)?.[0];
  const trimPrefix = commonPrefix && choices?.options.every(option => option.startsWith(commonPrefix) && option.length > commonPrefix.length);
  const contentRef = useRef(message.content);
  useEffect(() => { contentRef.current = message.content; });
  const saveTable = useCallback(
    (el: HTMLTableElement) => onSaveTable?.(el, tableNotes(contentRef.current)),
    [onSaveTable],
  );
  const gallery = useMemo(
    () => uniqueFigures(message.figures, message.figureSuggestions),
    [message.figures, message.figureSuggestions],
  );
  const segments = useMemo(
    () => !isStreaming && gallery.length && onOpenFigure ? placeFigures(stripLatex(message.content), gallery) : null,
    [isStreaming, gallery, onOpenFigure, message.content],
  );
  const openFig = useCallback(
    (f: ManualFigureRef) => onOpenFigure?.(f, gallery),
    [onOpenFigure, gallery],
  );


  if (message.role === 'user') {
    return (
      <m.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>
        <div className="msg-user">
          <div className="msg-user-group">
            {message.attachments && message.attachments.length > 0 && (
              <div className="flex flex-wrap gap-2 justify-end">
                {message.attachments.map((url, i) => (
                  <img key={i} src={url} alt="Foto terlampir" decoding="async"
                    className="max-w-[220px] max-h-[280px] object-contain rounded-xl" />
                ))}
              </div>
            )}
            {message.content && <UserBubble text={message.content} voice={message.source === 'voice'} />}
          </div>
        </div>
      </m.div>
    );
  }

  return (
    <m.div initial={reduceMotion ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduceMotion ? 0 : 0.18, ease: 'easeOut' }}>
      <div className="msg-ai">
        <div className="ai-msg-wrap">
          {choices && !activeChoice ? (
            <details className="clarify-history">
              <summary>{choices.question}</summary>
              <ol>{choices.options.map(option => <li key={option}>{option}</li>)}</ol>
            </details>
          ) : choices ? (
            <div className="clarify-options" role="group" aria-label={choices.question}>
              <p>{choices.question}</p>
              {choices.options.map((option, index) => (
                <button type="button" key={option} title={option} onClick={() => onResend?.(option)}>
                  <span aria-hidden="true">{index + 1}</span>
                  <span>{trimPrefix ? option.slice(commonPrefix.length) : option}</span>
                  <ArrowUpRight size={16} aria-hidden="true" />
                </button>
              ))}
            </div>
          ) : segments ? (
            <Suspense fallback={<span style={{ color: 'var(--text-muted)', fontSize: '13px' }}>…</span>}>
              <TableSaveCtx.Provider value={onSaveTable ? saveTable : undefined}>
                <FigureSourceCtx.Provider value={{ gallery, openFig }}>
                  {segments.map((seg, i) => seg.kind === 'md'
                    ? <div key={i} className="markdown-body"><Markdown components={MD_COMPONENTS}>{seg.text}</Markdown></div>
                    : <PartBoundary key={i} fallback={null}><Suspense fallback={null}><FigureStrip figures={seg.figures} onOpen={openFig} /></Suspense></PartBoundary>)}
                </FigureSourceCtx.Provider>
              </TableSaveCtx.Provider>
            </Suspense>
          ) : (
            <div className={isStreaming ? 'markdown-body answer-stream' : 'markdown-body'}>
              <Suspense fallback={<span style={{ color: 'var(--text-muted)', fontSize: '13px' }}>…</span>}>
                <TableSaveCtx.Provider value={!isStreaming && onSaveTable ? saveTable : undefined}>
                  <Markdown components={MD_COMPONENTS}>
                    {stripLatex(isStreaming ? tidyStreamingTail(message.content) : message.content)}
                  </Markdown>
                </TableSaveCtx.Provider>
              </Suspense>
            </div>
          )}

          {isCut && !isStreaming && onResend && resendText && (
            <button className="resend-btn" onClick={() => onResend(resendText)}>
              <RotateCcw size={14} />
              <span>Kirim ulang pertanyaan</span>
            </button>
          )}

          {!isStreaming && !choices && <div className="ai-actions" role="group" aria-label="Tindakan jawaban">
            {message.content && (
              <button type="button" className="action-btn" title="Salin jawaban" aria-label="Salin jawaban"
                onClick={() => copyText(stripLatex(message.content), 'Jawaban disalin')}>
                <Copy size={16} />
              </button>
            )}
            <button className="action-btn" title="Respons bagus" aria-label="Respons bagus" aria-pressed={feedback === 'up'}
              onClick={() => onFeedback(message.id, 'up')}>
              <ThumbsUp size={16}
                style={feedback === 'up' ? { fill: 'currentColor', color: 'var(--status-success)' } : {}} />
            </button>
            <button className="action-btn" title="Respons kurang tepat" aria-label="Respons kurang tepat" aria-pressed={feedback === 'down'}
              onClick={() => onFeedback(message.id, 'down')}>
              <ThumbsDown size={16}
                style={feedback === 'down' ? { fill: 'currentColor', color: 'var(--status-danger)' } : {}} />
            </button>
            {onTogglePocket && (
              <button className="action-btn" title={inPocket ? 'Hapus dari Bookmark' : 'Simpan ke Bookmark (bisa dibaca offline)'}
                aria-label={inPocket ? 'Hapus dari Bookmark' : 'Simpan ke Bookmark'} aria-pressed={inPocket}
                onClick={() => onTogglePocket(message.id)}>
                {inPocket
                  ? <BookmarkCheck size={16} style={{ color: 'var(--accent-main)' }} />
                  : <Bookmark size={16} />}

              </button>
            )}
            {messageTime(message.timestamp) && <time className="ai-time">{messageTime(message.timestamp)}</time>}
          </div>}
        </div>
      </div>
    </m.div>
  );
});

export function ChatWindow({
  messages, isTyping, isStreaming, selectedModel, agentEvents = [], pocketIds, onTogglePocket, onResend, loadingSession = false, showSteps = true,
}: ChatWindowProps) {
  const { user } = useAuth();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [feedback, setFeedback] = useState<Record<string, 'up' | 'down' | null>>({});
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const toast = useToast();
  const [savedImage, setSavedImage] = useState<{ url: string; name: string; blob: Blob } | null>(null);
  const savedImageUrlRef = useRef<string | null>(null);
  savedImageUrlRef.current = savedImage?.url ?? null;
  useEffect(() => () => { if (savedImageUrlRef.current) URL.revokeObjectURL(savedImageUrlRef.current); }, []);
  const closeImage = useCallback(() => {
    setSavedImage(prev => { if (prev) URL.revokeObjectURL(prev.url); return null; });
  }, []);
  useBackClose(!!savedImage, closeImage);
  useEffect(() => {
    if (!savedImage) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeImage(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [savedImage, closeImage]);
  const saveTableImage = useCallback(async (table: HTMLTableElement, notes: string[]) => {
    try {
      const img = await import('../lib/tableImage');
      const blob = await img.renderTablePng(table, { unit: selectedModel, notes });
      const name = img.tableImageName(selectedModel);
      if (img.isIosLike()) {
        setSavedImage(prev => {
          if (prev) URL.revokeObjectURL(prev.url);
          return { url: URL.createObjectURL(blob), name, blob };
        });
      } else {
        img.downloadBlob(blob, name);
        toast('Gambar tabel tersimpan');
      }
    } catch {
      toast('Gambar tabel gagal dibuat. Coba lagi.', 'error');
    }
  }, [selectedModel, toast]);

  const shareSavedImage = useCallback(async () => {
    if (!savedImage) return;
    try {
      const img = await import('../lib/tableImage');
      const res = await img.shareImage(savedImage.blob, savedImage.name);
      if (res === 'shared') closeImage();
      else if (res === 'unsupported') {
        img.downloadBlob(savedImage.blob, savedImage.name);
        toast('Gambar diunduh ke Files');
      }
    } catch {
      toast('Gambar gagal dibagikan. Coba lagi.', 'error');
    }
  }, [savedImage, closeImage, toast]);
  const pinnedRef = useRef(true);
  const prevLenRef = useRef(0);
  const firstIdRef = useRef<string | undefined>(undefined);

  const latest = useRef({ feedback, messages, user, selectedModel, onTogglePocket, onResend });
  useEffect(() => { latest.current = { feedback, messages, user, selectedModel, onTogglePocket, onResend }; });

  const handleFeedback = useCallback((id: string, type: 'up' | 'down') => {
    const { feedback, messages, user, selectedModel } = latest.current;
    const next = feedback[id] === type ? null : type;
    setFeedback(prev => ({ ...prev, [id]: next }));
    if (!next || !user) return;
    const idx = messages.findIndex(m => m.id === id);
    const answer = idx >= 0 ? (messages[idx]?.content ?? '') : '';
    let question = '';
    for (let i = idx - 1; i >= 0; i--) {
      if (messages[i].role === 'user') { question = messages[i].content; break; }
    }
    saveFeedback({ userId: user.uid, messageId: id, rating: next, question, answer, model: selectedModel }).catch(() => {});
  }, []);
  const togglePocket = useCallback((id: string) => {
    const result = latest.current.onTogglePocket?.(id);
    if (fieldUI && result) toast(result === 'added' ? 'Ditambahkan ke Bookmark' : 'Dihapus dari Bookmark');
  }, [toast]);
  const [openFigure, setOpenFigure] = useState<{ figure: ManualFigureRef; gallery: ManualFigureRef[] } | null>(null);
  const handleOpenFigure = useCallback((figure: ManualFigureRef, gallery?: ManualFigureRef[]) => {
    setOpenFigure({ figure, gallery: gallery?.length ? gallery : [figure] });
  }, []);
  const selectGalleryFigure = useCallback((figure: ManualFigureRef) => {
    setOpenFigure(prev => prev ? { ...prev, figure } : null);
  }, []);
  const closeFigure = useCallback(() => setOpenFigure(null), []);
  const resend = useCallback((text: string) => latest.current.onResend?.(text), []);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    pinnedRef.current = dist < 120;
    setShowScrollBtn(dist > 120);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const lengthGrew = messages.length > prevLenRef.current;
    prevLenRef.current = messages.length;
    if (messages[0]?.id !== firstIdRef.current) {
      firstIdRef.current = messages[0]?.id;
      pinnedRef.current = true;
    }
    if (lengthGrew && messages[messages.length - 1]?.role === 'user') pinnedRef.current = true;

    if (pinnedRef.current) {
      el.scrollTop = el.scrollHeight;
    } else {
      setShowScrollBtn(el.scrollHeight - el.scrollTop - el.clientHeight > 120);
    }
  }, [messages, isTyping]);

  const hasMessages = messages.length > 0;
  useEffect(() => {
    const el = scrollRef.current;
    const list = el?.querySelector('.chat-messages-list');
    if (!el || !list) return;
    const ro = new ResizeObserver(() => { if (pinnedRef.current) el.scrollTop = el.scrollHeight; });
    ro.observe(list, { box: 'border-box' });
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasMessages]);

  return (
    <>
    <div
      className="chat-scroll flex-1 bg-[var(--bg-app)] overflow-y-auto overflow-x-hidden scrollbar-hide"
      ref={scrollRef}
      onScroll={handleScroll}
    >
      {loadingSession && messages.length === 0 && <SessionSkeleton />}

      {messages.length > 0 && (
        <div className="chat-messages-list">
          {messages.map((message, idx) => {
            const isLast = idx === messages.length - 1;
            const showCursor = isStreaming && isLast && message.role === 'assistant';
            let prevUser = '';
            if (isLast && message.role === 'assistant') {
              for (let i = idx - 1; i >= 0; i--) if (messages[i].role === 'user') { prevUser = messages[i].content; break; }
            }
            return (
              <PartBoundary key={message.id} resetKey={showCursor}
                fallback={<div className="msg-ai"><div className="ai-msg-wrap"><PlainAnswer text={message.content} /></div></div>}>
              <MessageItem
                message={message}
                feedback={feedback[message.id] ?? null}
                onFeedback={handleFeedback}
                isStreaming={showCursor}
                onSaveTable={saveTableImage}
                inPocket={pocketIds?.has(message.id) ?? false}
                onTogglePocket={onTogglePocket ? togglePocket : undefined}
                onOpenFigure={handleOpenFigure}
                resendText={isLast ? prevUser : undefined}
                onResend={onResend ? resend : undefined}
              />
              </PartBoundary>
            );
          })}
          {isTyping && <AnswerStatus timeline={fieldUI} events={agentEvents} photo={!!messages[messages.length - 1]?.attachments?.length} />}
        </div>
      )}

      {openFigure && (
        <PartBoundary fallback={null}>
          <Suspense fallback={null}>
            <FigureLightbox figure={openFigure.figure} figures={openFigure.gallery} onSelect={selectGalleryFigure} onClose={closeFigure} />
          </Suspense>
        </PartBoundary>
      )}

      <AnimatePresence>
        {savedImage && (
          <m.div
            key="table-image"
            className="table-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Gambar tabel"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
          >
            <div className="table-modal-bar">
              <span className="table-modal-title">Gambar tabel</span>
              <div className="table-modal-actions">
                <button className="table-modal-btn" onClick={closeImage} aria-label="Tutup">
                  <X size={17} />
                </button>
              </div>
            </div>
            <div className="table-image-body">
              <img src={savedImage.url} alt="Tabel harga" className="table-image-preview" />
              <button className="table-image-save" onClick={shareSavedImage}>
                <ImageDown size={16} />
                <span>Simpan / kirim gambar</span>
              </button>
            </div>
          </m.div>
        )}
      </AnimatePresence>

      {showScrollBtn && (
        <button
          className="scroll-fab"
          onClick={() => {
            pinnedRef.current = true;
            scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
          }}
          aria-label="Scroll ke bawah"
        >
          <ArrowDown size={20} aria-hidden="true" />
        </button>
      )}
    </div>
    {showSteps && hasMessages && !isTyping && !isStreaming && <StepJump scrollRef={scrollRef} />}
    </>
  );
}
