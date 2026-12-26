import { UnitModel, Message, SessionMeta, ChatSession, ManualFigureRef } from '../types';
import { isUnitModel, normalizeMessages, normalizeModel } from '../lib/normalizeSession';

const MAX_SESSIONS = 25;

export const listKey    = (uid: string) => `dash-session-list-${uid}`;
const dataKey           = (uid: string, id: string) => `dash-session-${uid}-${id}`;
const clearedKey        = (uid: string) => `dash-cleared-${uid}`;

export function markSessionSynced(uid: string, id: string, messages: Message[]): void {
  try {
    const session = loadSessionData(uid, id);
    if (session && JSON.stringify(session.messages) === JSON.stringify(normalizeMessages(messages))) {
      localStorage.setItem(dataKey(uid, id), JSON.stringify({ ...session, synced: true }));
    }
  } catch {}
}

export function clearSyncedHistory(uid: string): void {
  try {
    const prefix = 'dash-session-' + uid + '-';
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      const session = loadSessionData(uid, key.slice(prefix.length));
      if (session?.synced) localStorage.removeItem(key);
    }
    const pending = loadSessionList(uid).filter(s => localStorage.getItem(dataKey(uid, s.id)));
    if (pending.length) localStorage.setItem(listKey(uid), JSON.stringify(pending));
    else localStorage.removeItem(listKey(uid));
    const bookmarks = loadPocket(uid).filter(p => !p.synced);
    if (bookmarks.length) localStorage.setItem(pocketKey(uid), JSON.stringify(bookmarks));
    else localStorage.removeItem(pocketKey(uid));
  } catch {}
}

const MAX_EVICTION_ATTEMPTS = 5;

function safeSetItem(key: string, value: string): void {
  for (let attempt = 0; attempt <= MAX_EVICTION_ATTEMPTS; attempt++) {
    try {
      localStorage.setItem(key, value);
      return;
    } catch (e) {
      const isQuotaError = e instanceof DOMException &&
        (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED');

      if (!isQuotaError || attempt === MAX_EVICTION_ATTEMPTS) {
        console.warn('[storage] safeSetItem gagal setelah eviction, data tidak tersimpan:', key);
        return;
      }

      let evicted = false;
      for (const lk of Object.keys(localStorage).filter(k => k.startsWith('dash-session-list-'))) {
        try {
          const list: { id: string; updatedAt?: number }[] = JSON.parse(localStorage.getItem(lk) || '[]');
          if (!Array.isArray(list) || list.length === 0) continue;
          const uid = lk.replace('dash-session-list-', '');
          const stored = [...list].reverse().filter(s => s?.id && localStorage.getItem(dataKey(uid, s.id)) !== null);
          const oldest = stored.find(s => loadSessionData(uid, s.id)?.synced) ?? stored[0];
          if (!oldest) continue;
          localStorage.removeItem(`dash-session-${uid}-${oldest.id}`);
          evicted = true;
          break;
        } catch { continue; }
      }
      if (!evicted) {
        const fallback = Object.keys(localStorage)
          .find(k => k.startsWith('dash-session-') && !k.startsWith('dash-session-list-') && !k.startsWith('dash-session-del-'));
        if (fallback) localStorage.removeItem(fallback);
      }
    }
  }
}

export function loadSessionList(uid: string): SessionMeta[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(listKey(uid)) || '[]');
    return Array.isArray(parsed) ? parsed.filter(s => s && typeof s.id === 'string' && typeof s.title === 'string') : [];
  } catch {
    return [];
  }
}

export function loadUnsyncedSession(uid: string, id: string): ChatSession | null {
  const session = loadSessionData(uid, id);
  return session && !session.synced && session.messages.length ? session : null;
}

export function loadSessionData(uid: string, id: string): ChatSession | null {
  try {
    const raw = localStorage.getItem(dataKey(uid, id));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.id !== 'string' || typeof parsed.model !== 'string') return null;
    if (!Array.isArray(parsed.messages)) return null;
    return { id: parsed.id, model: normalizeModel(parsed.model), messages: normalizeMessages(parsed.messages), ...(parsed.synced === true ? { synced: true } : {}) };
  } catch {
    return null;
  }
}

export function saveSession(uid: string, id: string, model: UnitModel, messages: Message[], firstMessage: string): SessionMeta[] {
  const sessionData: ChatSession = { id, model, messages };
  safeSetItem(dataKey(uid, id), JSON.stringify(sessionData));

  const title = firstMessage.length > 60
    ? firstMessage.slice(0, 57) + '...'
    : firstMessage;

  const list = loadSessionList(uid);
  const filtered = list.filter(s => s.id !== id);
  const updated: SessionMeta[] = [
    { id, title, model, updatedAt: Date.now() },
    ...filtered,
  ].slice(0, MAX_SESSIONS);
  safeSetItem(listKey(uid), JSON.stringify(updated));
  return updated;
}

export function deleteSessionData(uid: string, id: string): SessionMeta[] {
  try { localStorage.removeItem(dataKey(uid, id)); } catch {}
  const list = loadSessionList(uid);
  const updated = list.filter(s => s.id !== id);
  safeSetItem(listKey(uid), JSON.stringify(updated));
  return updated;
}

export interface PocketItem {
  id: string;
  model: string;
  question: string;
  answer: string;
  savedAt: number;
  synced?: boolean;
  figures?: ManualFigureRef[];
}

const MAX_POCKET_ITEMS = 30;
const pocketKey = (uid: string) => `dash-pocket-${uid}`;

export function loadPocket(uid: string): PocketItem[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(pocketKey(uid)) || '[]');
    return Array.isArray(parsed) ? parsed.filter(p => p && typeof p.id === 'string' && typeof p.answer === 'string') : [];
  } catch {
    return [];
  }
}

export function savePocketItem(uid: string, item: PocketItem): PocketItem[] {
  const list = loadPocket(uid).filter(p => p.id !== item.id);
  const updated = [item, ...list].slice(0, MAX_POCKET_ITEMS);
  safeSetItem(pocketKey(uid), JSON.stringify(updated));
  return updated;
}

export function removePocketItem(uid: string, id: string): PocketItem[] {
  const updated = loadPocket(uid).filter(p => p.id !== id);
  safeSetItem(pocketKey(uid), JSON.stringify(updated));
  return updated;
}

export function replacePocket(uid: string, items: PocketItem[]): void {
  safeSetItem(pocketKey(uid), JSON.stringify(items.slice(0, MAX_POCKET_ITEMS)));
}

export function markPocketSynced(uid: string, id: string): void {
  const list = loadPocket(uid);
  const item = list.find(p => p.id === id);
  if (!item || item.synced) return;
  item.synced = true;
  safeSetItem(pocketKey(uid), JSON.stringify(list));
}

const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const pocketTombKey = (uid: string) => `dash-pocket-del-${uid}`;
const sessionTombKey = (uid: string) => `dash-session-del-${uid}`;

function loadTomb(key: string): Record<string, number> {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const cutoff = Date.now() - TOMBSTONE_TTL_MS;
    const fresh: Record<string, number> = {};
    for (const [id, ts] of Object.entries(parsed)) {
      if (typeof ts === 'number' && ts > cutoff) fresh[id] = ts;
    }
    return fresh;
  } catch {
    return {};
  }
}

function addTomb(key: string, ids: string[]): void {
  const t = loadTomb(key);
  const now = Date.now();
  ids.forEach(id => { t[id] = now; });
  safeSetItem(key, JSON.stringify(t));
}

export const loadPocketTombstones = (uid: string) => loadTomb(pocketTombKey(uid));
export const addPocketTombstone = (uid: string, id: string) => addTomb(pocketTombKey(uid), [id]);

export function clearPocketTombstone(uid: string, id: string): void {
  const t = loadTomb(pocketTombKey(uid));
  if (!(id in t)) return;
  delete t[id];
  safeSetItem(pocketTombKey(uid), JSON.stringify(t));
}

export const loadSessionTombstones = (uid: string) => loadTomb(sessionTombKey(uid));
export const addSessionTombstones = (uid: string, ids: string[]) => addTomb(sessionTombKey(uid), ids);

export function pendingClearAt(uid: string): number {
  try {
    const ts = parseInt(localStorage.getItem(clearedKey(uid)) || '', 10);
    return Number.isFinite(ts) ? ts : 0;
  } catch {
    return 0;
  }
}

export const setPendingClear = (uid: string, at: number) => safeSetItem(clearedKey(uid), String(at));
export function clearPendingClear(uid: string): void {
  try { localStorage.removeItem(clearedKey(uid)); } catch {}
}

const LAST_UNIT_KEY = 'dash-last-unit';

export function loadLastUnit(): UnitModel | null {
  try {
    const raw = localStorage.getItem(LAST_UNIT_KEY);
    return isUnitModel(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function saveLastUnit(model: UnitModel): void {
  try { localStorage.setItem(LAST_UNIT_KEY, model); } catch {}
}

function pruneSessionData(uid: string, keep: Set<string>): void {
  const prefix = `dash-session-${uid}-`;
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(prefix) && !keep.has(key.slice(prefix.length))) localStorage.removeItem(key);
    }
  } catch {}
}

export function replaceSessionList(uid: string, list: SessionMeta[], keepIds: Iterable<string> = []): void {
  pruneSessionData(uid, new Set([...list.map(s => s.id), ...keepIds]));
  if (list.length) safeSetItem(listKey(uid), JSON.stringify(list));
  else {
    try { localStorage.removeItem(listKey(uid)); } catch {}
  }
}

export function deleteAllSessionData(uid: string): void {
  pruneSessionData(uid, new Set());
  try { localStorage.removeItem(listKey(uid)); } catch {}
}
