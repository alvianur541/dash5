import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import type { Message, UnitModel } from '../types';
import { fetchBookmarksRemote, upsertBookmarkRemote, deleteBookmarkRemote } from '../services/supabase';
import {
  loadPocket, savePocketItem, removePocketItem, replacePocket, markPocketSynced,
  loadPocketTombstones, addPocketTombstone, clearPocketTombstone, type PocketItem,
} from '../services/storage';
import { onForeground } from '../lib/onForeground';
import { pinFiguresOffline, unpinFigures } from '../lib/figures';

const MAX_ITEMS = 30;

export function usePocket(uid: string | null, mountedRef: MutableRefObject<boolean>) {
  const [pocket, setPocket] = useState<PocketItem[]>([]);
  const [pocketView, setPocketView] = useState<PocketItem | null>(null);
  const userIdRef = useRef(uid);
  const syncGeneration = useRef(0);
  if (userIdRef.current !== uid) {
    userIdRef.current = uid;
    syncGeneration.current++;
  }
  const pocketIds = useMemo(() => new Set(pocket.map(p => p.id)), [pocket]);

  const push = useCallback((item: PocketItem) => {
    if (!uid) return;
    upsertBookmarkRemote(uid, item)
      .then(ok => { if (ok && !loadPocketTombstones(uid)[item.id]) markPocketSynced(uid, item.id); })
      .catch(() => {});
  }, [uid]);

  const sync = useCallback(async () => {
    if (!uid || userIdRef.current !== uid || globalThis.navigator?.onLine === false) return;
    const generation = ++syncGeneration.current;
    const startedAt = Date.now();
    const remote = await fetchBookmarksRemote(uid).catch(() => null);
    if (!remote || !mountedRef.current || userIdRef.current !== uid || syncGeneration.current !== generation) return;
    const tomb = loadPocketTombstones(uid);
    const localFigures = new Map(loadPocket(uid).filter(i => i.figures?.length).map(i => [i.id, i.figures]));
    remote.filter(r => tomb[r.message_id])
      .forEach(r => { deleteBookmarkRemote(uid, r.message_id).catch(() => {}); });
    const remoteItems: PocketItem[] = remote
      .filter(r => !tomb[r.message_id])
      .map(r => ({
        id: r.message_id, model: r.model, question: r.question ?? '',
        answer: r.answer, savedAt: new Date(r.saved_at).getTime() || Date.now(), synced: true,
        ...(localFigures.get(r.message_id) ? { figures: localFigures.get(r.message_id) } : {}),
      }));
    const remoteIds = new Set(remoteItems.map(i => i.id));
    const keep = loadPocket(uid).filter(i => !tomb[i.id] && !remoteIds.has(i.id)
      && (i.synced === false || i.savedAt >= startedAt));
    keep.filter(i => !i.synced).forEach(push);
    const merged = [...keep, ...remoteItems]
      .sort((a, b) => b.savedAt - a.savedAt)
      .slice(0, MAX_ITEMS);
    setPocket(merged);
    replacePocket(uid, merged);
    for (const i of merged) void pinFiguresOffline(i.figures);
  }, [uid, mountedRef, push]);

  useEffect(() => {
    setPocketView(null);
    if (!uid) { setPocket([]); return; }
    const tomb = loadPocketTombstones(uid);
    setPocket(loadPocket(uid).filter(i => !tomb[i.id]));
    sync();
    return onForeground(sync, 5 * 60_000, 0);
  }, [uid, sync]);

  const remove = useCallback((id: string) => {
    if (!uid) return;
    addPocketTombstone(uid, id);
    const gone = loadPocket(uid).find(p => p.id === id);
    const rest = removePocketItem(uid, id);
    void unpinFigures(gone?.figures, new Set(rest.flatMap(p => p.figures?.map(f => f.storagePath) ?? [])));
    setPocket(rest);
    setPocketView(v => (v?.id === id ? null : v));
    deleteBookmarkRemote(uid, id).catch(() => {});
  }, [uid]);

  const toggle = useCallback((messageId: string, msgs: Message[], model: UnitModel) => {
    if (!uid) return;
    const idx = msgs.findIndex(m => m.id === messageId);
    if (idx < 0) return;
    const asst = msgs[idx];
    if (asst.role !== 'assistant' || !asst.content?.trim()) return;
    if (loadPocket(uid).some(p => p.id === messageId)) { remove(messageId); return 'removed' as const; }
    clearPocketTombstone(uid, messageId);
    let question = '';
    for (let i = idx - 1; i >= 0; i--) {
      if (msgs[i].role === 'user') { question = msgs[i].content; break; }
    }
    const item: PocketItem = {
      id: messageId, model, question: question.slice(0, 300),
      answer: asst.content.slice(0, 20000), savedAt: Date.now(), synced: false,
      ...(asst.figures?.length ? { figures: asst.figures } : {}),
    };
    setPocket(savePocketItem(uid, item));
    void pinFiguresOffline(item.figures);
    push(item);
    return 'added' as const;
  }, [uid, remove, push]);

  return { pocket, pocketIds, pocketView, setPocketView, toggle, remove };
}
