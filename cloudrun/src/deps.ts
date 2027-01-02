import { AsyncLocalStorage } from 'node:async_hooks';
import type { ThinkingLevel } from './vertex';
import type { ResolvedQuestion } from './question';
import type { StageEvent } from './telemetry';
import type { ManualFigureRef } from './figures';
import type { InlineImage } from './types';
import type { Need } from './intent';
import type { BarisManual } from './rag/petikan';
import type { UnitVariant } from './variant';

export type RerankSource = 'google';

interface RerankOut { results: { index: number; score: number }[]; error?: string; source?: RerankSource }

export interface Deps {
  requestId?: string;
  supabase: any;
  manual?(model: string): readonly BarisManual[] | null;
  antreGambarMs?(): number;
  ramai?(): boolean;
  embed(text: string): Promise<number[]>;
  rerank(query: string, docs: string[], topN: number): Promise<RerankOut>;
  generate(body: any, model: string, enableGoogleSearch?: boolean): Promise<any>;
  stream(body: any, model: string, onChunk: (c: StreamChunk) => void, opts?: StreamOpts): Promise<void>;
  webPrice?(pn: string): Promise<Array<{ pn: string; nama: string; harga: string }>>;
  thinkOverride?: Exclude<ThinkingLevel, 'minimal'> | null;
  modelUji?: string | null;
  usage: Usage;
  meta: {
    stages?: StageEvent[];
    hedgesStarted?: number; modelUsed?: string; cacheable?: boolean; route?: string; variant?: string; niat?: string; baca?: string; confidence?: string; degraded?: boolean;
    groundingUnknown?: number; webSources?: Array<{ title?: string; uri?: string }>; msRag?: number; msRerank?: number; fallbackTo?: string; fallbackSebab?: string;
    figures?: ManualFigureRef[]; figureSuggestions?: ManualFigureRef[]; figureTrigger?: string;
    partPhotos?: Array<{ pn: string; nama: string; foto: string; link?: string }>;
  };
  resolvedQuestion?: ResolvedQuestion;
  deadlineAt?: number;
  aborted?: () => boolean;
  langHint?: 'id' | 'en';
  fotoLalu?: InlineImage | null;
  niat?: { need: Need; photo: boolean };
  variant?: UnitVariant | null;
  gejalaAwal?: Promise<string[]>;
  figures?: { enabled: boolean; photoFault?: boolean; unavailable?: boolean; autoOnPn?: boolean; auto?: boolean };
  audience?: 'customer' | 'technician';
}

interface StreamChunk {
  text?: string; usageMetadata?: any; error?: string; code?: number; live?: boolean; finishReason?: string;
  sources?: Array<{ title?: string; uri?: string }>;
}
interface StreamOpts { enableGoogleSearch?: boolean; signal?: AbortSignal }

export interface Usage { input: number; output: number; calls: number; thinking: number; cached: number; cost?: number }
export function newUsage(): Usage { return { input: 0, output: 0, calls: 0, thinking: 0, cached: 0 }; }

const store = new AsyncLocalStorage<Deps>();

export function runWithDeps<T>(d: Deps, fn: () => Promise<T>): Promise<T> {
  return store.run(d, fn);
}

export function deps(): Deps {
  const d = store.getStore();
  if (!d) throw new Error('Deps tidak tersedia — orkestrasi harus jalan di dalam runWithDeps().');
  return d;
}

export function unitVariant(): UnitVariant | null {
  return store.getStore()?.variant ?? null;
}

export function isCustomer(): boolean {
  return store.getStore()?.audience === 'customer';
}
