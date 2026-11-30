// Gambar manual resmi: ambil byte WebP dari bucket privat `manual-figures` memakai sesi Supabase user
// (RLS storage), simpan di Cache Storage. Yang disimpan di chat/bookmark hanya storagePath — tidak pernah
// signed URL (kedaluwarsa) atau base64 (membengkakkan chat_sessions).
import type { ManualFigureRef } from '../types';
import { supabase } from '../services/supabase';

export const FIGURE_BUCKET = 'manual-figures';
const RECENT_CACHE = 'dash5-figures-v1';
const POCKET_CACHE = 'dash5-pocket-figures';
const RECENT_MAX = 60;
const PATH_RE = /^[a-z0-9-]+\/[a-z0-9-]+\/[a-z0-9_.-]+\.webp$/;
const KINDS = new Set(['sheet', 'component', 'connector', 'tile', 'exploded', 'photo']);
// Kunci cache sintetis (bukan URL yang bisa di-fetch): satu nama per storagePath.
const keyOf = (path: string) => `https://figures.dash5.invalid/${path}`;

const objectUrls = new Map<string, string>();
const inflight = new Map<string, Promise<string>>();

export function isFigurePath(p: unknown): p is string {
  return typeof p === 'string' && p.length <= 200 && PATH_RE.test(p) && !p.includes('..');
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const int = (v: unknown, lo: number, hi: number) => (Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi ? (v as number) : null);

/** Validasi frame SSE / data riwayat: buang yang tidak sesuai bentuk, maksimal 4. */
export function sanitizeFigures(raw: unknown): ManualFigureRef[] {
  if (!Array.isArray(raw)) return [];
  const out: ManualFigureRef[] = [];
  for (const f of raw.slice(0, 4)) {
    if (!f || typeof f !== 'object') continue;
    const o = f as Record<string, unknown>;
    const width = int(o.width, 16, 6000), height = int(o.height, 16, 6000), pageNum = int(o.pageNum, 1, 100000);
    if (!isFigurePath(o.storagePath) || !str(o.id, 64) || !str(o.title, 200) || !width || !height || !pageNum) continue;
    const focus = Array.isArray(o.focus)
      ? o.focus.slice(0, 8).filter((b): b is number[] => Array.isArray(b) && b.length === 4 && b.every(n => typeof n === 'number' && n >= 0 && n <= 1))
      : [];
    out.push({
      id: str(o.id, 64),
      title: str(o.title, 200),
      kind: (KINDS.has(o.kind as string) ? o.kind : 'component') as ManualFigureRef['kind'],
      ...(str(o.figCode, 40) ? { figCode: str(o.figCode, 40) } : {}),
      docName: str(o.docName, 200),
      kategori: str(o.kategori, 60),
      pageNum,
      storagePath: o.storagePath,
      ...(Array.isArray(o.partNumbers) ? { partNumbers: o.partNumbers.filter(p => typeof p === 'string').slice(0, 12).map(p => p.slice(0, 24)) } : {}),
      width,
      height,
      ...(focus.length ? { focus } : {}),
      ...(str(o.legend, 2000) ? { legend: str(o.legend, 2000) } : {}),
    });
  }
  return out;
}

async function openCache(name: string): Promise<Cache | null> {
  try { return typeof caches === 'undefined' ? null : await caches.open(name); } catch { return null; }
}

async function fromCaches(path: string): Promise<Blob | null> {
  for (const name of [POCKET_CACHE, RECENT_CACHE]) {
    const c = await openCache(name);
    const hit = await c?.match(keyOf(path)).catch(() => undefined);
    if (hit) return hit.blob();
  }
  return null;
}

async function download(path: string): Promise<Blob> {
  if (!supabase) throw new Error('Supabase belum dikonfigurasi');
  const { data, error } = await supabase.storage.from(FIGURE_BUCKET).download(path);
  if (error || !data) throw new Error(error?.message || 'Gambar tidak bisa diunduh');
  if (data.type && data.type !== 'image/webp' && data.type !== 'application/octet-stream') throw new Error('Format gambar tidak dikenal');
  return data.type === 'image/webp' ? data : new Blob([data], { type: 'image/webp' });
}

async function remember(cacheName: string, path: string, blob: Blob): Promise<void> {
  const c = await openCache(cacheName);
  if (!c) return;
  try {
    await c.put(keyOf(path), new Response(blob, { headers: { 'Content-Type': 'image/webp', 'X-Saved-At': String(Date.now()) } }));
    if (cacheName === RECENT_CACHE) {
      const keys = await c.keys();
      // Cache.keys() mengikuti urutan sisip → buang yang paling lama
      for (const k of keys.slice(0, Math.max(0, keys.length - RECENT_MAX))) await c.delete(k);
    }
  } catch { /* kuota penuh / mode privat: abaikan, gambar tetap tampil dari memori */ }
}

/** Object URL untuk gambar; dari memori (LRU) → Cache Storage → unduh (sesi user). */
export function figureObjectUrl(path: string): Promise<string> {
  if (!isFigurePath(path)) return Promise.reject(new Error('Path gambar tidak valid'));
  const known = objectUrls.get(path);
  if (known) {
    objectUrls.delete(path);
    objectUrls.set(path, known);
    return Promise.resolve(known);
  }
  const running = inflight.get(path);
  if (running) return running;
  const p = (async () => {
    let blob = await fromCaches(path);
    if (!blob) {
      blob = await download(path);
      void remember(RECENT_CACHE, path, blob);
    }
    const url = URL.createObjectURL(blob);
    if (objectUrls.size >= RECENT_MAX) {
      const oldest = objectUrls.keys().next().value;
      if (oldest !== undefined) {
        const oldUrl = objectUrls.get(oldest);
        objectUrls.delete(oldest);
        if (oldUrl) URL.revokeObjectURL(oldUrl);
      }
    }
    objectUrls.set(path, url);
    return url;
  })().finally(() => inflight.delete(path));
  inflight.set(path, p);
  return p;
}

/** Simpan permanen untuk Bookmark supaya bisa dibuka offline di site. */
export async function pinFiguresOffline(figures: ManualFigureRef[] | undefined): Promise<void> {
  if (!figures?.length) return;
  const c = await openCache(POCKET_CACHE);
  if (!c) return;
  for (const f of figures) {
    if (!isFigurePath(f.storagePath)) continue;
    try {
      if (await c.match(keyOf(f.storagePath))) continue;
      const blob = (await fromCaches(f.storagePath)) ?? (await download(f.storagePath));
      await remember(POCKET_CACHE, f.storagePath, blob);
    } catch { /* offline saat bookmark: akan dicoba lagi saat sinkron berikutnya */ }
  }
}

export async function unpinFigures(figures: ManualFigureRef[] | undefined, stillPinned: Set<string> = new Set()): Promise<void> {
  if (!figures?.length) return;
  const c = await openCache(POCKET_CACHE);
  for (const f of figures) if (!stillPinned.has(f.storagePath)) await c?.delete(keyOf(f.storagePath)).catch(() => false);
}

/** Dipanggil saat logout: gambar manual Hitachi tidak boleh tertinggal di HP yang dipakai bergantian. */
export async function clearFigureCaches(): Promise<void> {
  for (const url of objectUrls.values()) URL.revokeObjectURL(url);
  objectUrls.clear();
  try {
    if (typeof caches !== 'undefined') await Promise.all([caches.delete(RECENT_CACHE), caches.delete(POCKET_CACHE)]);
  } catch { /* abaikan */ }
}

function cleanPhotoLabel(title: string): string {
  const part = /^Foto part:\s*(.+?)\s*[—–-]\s*P\/N\s*([A-Z0-9-]+)/i.exec(title);
  if (part) return `${part[1]} · ${part[2]}`;
  const cleaned = title
    .replace(/^(?:Foto|Halaman brosur):\s*/i, '')
    .replace(/\s*[—–]\s*.*$/, '')
    .replace(/\s*\(foto studio\)/gi, '')
    .replace(/^ZAXIS\s*\d+[A-Z]*\s*\(((?:ZX|ZW)\d+[\w-]*)\)/i, '$1')
    .replace(/^((?:ZX|ZW)\d+[\w-]*) dengan opsi:/i, 'Opsi perlengkapan $1:')
    .replace(/:\s+.*$/, '')
    .trim();
  const s = cleaned || title.replace(/^Foto:\s*/i, '').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function figureCardLabel({ title, kind }: ManualFigureRef): string {
  const base = title.split(/\s+·\s+/)[0].replace(/^Halaman brosur:\s*/i, '').trim();
  const models = base.match(/^((?:ZX|ZW)\w[\w-]*)(?:,\s*[\w-]+)*\s+\(Specifications\)$/i);
  if (models) return `Spesifikasi ${models[1]}`;
  const topic = base
    .replace(/^SPECIFICATIONS\s+[—–]\s+/i, '')
    .replace(/^Mesin [\w-]+:\s*Major parts? fixing nuts and bolts\s+[—–]\s+/i, '')
    .replace(/^Mesin [\w-]+ troubleshooting:\s*/i, 'Troubleshooting: ')
    .replace(/^Mesin [\w-]+(?: special tool)?:\s*/i, '')
    .replace(/\s+[—–]\s+Important Operations(?=\s|$)/i, '')
    .replace(/^Working Ranges(?:\s*\([^)]*shoe[^)]*\))?(?=\s|$)/i, 'Jangkauan kerja')
    .replace(/^Bucket And Arm Digging Forces$/i, 'Gaya gali bucket dan arm')
    .replace(/\s+[—–]\s+gambar urai(?:\s+(\d+\/\d+))?(?:\s+\(hal\.[^)]*\))?/i, (_, sheet?: string) => sheet ? ` ${sheet}` : '')
    .replace(/\s+[—–]\s+langkah (\d+):.*$/i, ' · langkah $1')
    .trim();
  return (kind === 'photo' ? cleanPhotoLabel(topic) : topic) || title;
}
