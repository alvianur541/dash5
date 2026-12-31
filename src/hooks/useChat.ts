import { useCallback, useEffect, useRef, useState } from 'react';
import { UnitModel, Message, SessionMeta, AgentEvent } from '../types';
import { generateResponse, generateResponseStream, siapkanUnit } from '../services/ai';
import { saveOrUpdateChatSession, deleteChatSession, deleteAllChatSessions, fetchUserSessionList, fetchSessionData } from '../services/supabase';
import {
  loadSessionList, loadSessionData, saveSession, deleteSessionData, deleteAllSessionData, replaceSessionList,
  loadSessionTombstones, addSessionTombstones, pendingClearAt, setPendingClear, clearPendingClear,
  loadUnsyncedSession, loadLastUnit, saveLastUnit,
} from '../services/storage';
import { onForeground } from '../lib/onForeground';
import { makeThumbnails } from '../lib/thumbnail';
import { fotoLalu } from '../lib/fotoLalu';
import { errorNotice, DELETED_ELSEWHERE, LOAD_FAILED, NOT_SENT_OFFLINE, STILL_LOADING, type Notice } from '../lib/notice';
import { createPacer } from '../lib/streamPacer';
import { DEFAULT_MODEL } from '../lib/normalizeSession';

const UNSAVED_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_REUPLOAD = 5;
const SAVE_GRACE_MS = 30_000;

type User = { uid: string; displayName?: string | null } | null;

export function useChat(user: User, isOnline: boolean) {
  const [selectedModel, setSelectedModel] = useState<UnitModel>(() => loadLastUnit() ?? DEFAULT_MODEL);
  const [messages, setMessages] = useState<Message[]>([]);
  const [isTyping, setIsTyping] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<Notice | null>(null);
  const [sessionList, setSessionList] = useState<SessionMeta[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [deleteAllConfirm, setDeleteAllConfirm] = useState(false);
  const [agentEvents, setAgentEvents] = useState<AgentEvent[]>([]);
  const [loadingSession, setLoadingSession] = useState(false);


  const lastSentRef = useRef<{ content: string; attachments?: File[]; source?: Message['source']; messageId?: string } | null>(null);
  const loadingRef = useRef(false);
  const turnRef = useRef(0);
  const reuploadRef = useRef<Record<string, number>>({});
  const sessionIdRef = useRef<string | null>(null);
  const messagesRef = useRef<Message[]>([]);
  const sessionListRef = useRef<SessionMeta[]>([]);
  const mountedRef = useRef(true);
  const abortStreamRef = useRef<AbortController | null>(null);
  const sendingRef = useRef(false);
  const selectionVersionRef = useRef(0);
  const userIdRef = useRef(user?.uid);
  userIdRef.current = user?.uid;
  const userNameRef = useRef(user?.displayName);
  userNameRef.current = user?.displayName;

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; abortStreamRef.current?.abort(); };
  }, []);

  useEffect(() => { saveLastUnit(selectedModel); }, [selectedModel]);
  useEffect(() => {
    if (!user?.uid) return;
    const siapkan = () => { void siapkanUnit(selectedModel); };
    const timer = setTimeout(siapkan, 600);
    const lepas = onForeground(siapkan, 15_000, 0);
    return () => { clearTimeout(timer); lepas(); };
  }, [user?.uid, selectedModel]);
  useEffect(() => { sessionIdRef.current = currentSessionId; }, [currentSessionId]);
  useEffect(() => { messagesRef.current = messages; }, [messages]);
  useEffect(() => { sessionListRef.current = sessionList; }, [sessionList]);

  const markLoading = useCallback((on: boolean) => {
    loadingRef.current = on;
    setLoadingSession(on);
  }, []);

  const reupload = useCallback((uid: string, name: string | null | undefined, meta: SessionMeta) => {
    const session = loadUnsyncedSession(uid, meta.id);
    const tries = reuploadRef.current[meta.id] ?? 0;
    if (!session || tries >= MAX_REUPLOAD) return;
    reuploadRef.current[meta.id] = tries + 1;
    void saveOrUpdateChatSession(meta.id, uid, name || 'Operator', session.model, meta.title, session.messages);
  }, []);

  const stopStreaming = useCallback(() => {
    abortStreamRef.current?.abort();
    setIsTyping(false);
    setIsStreaming(false);
    setAgentEvents([]);
  }, []);

  const startNewSession = useCallback(() => {
    selectionVersionRef.current++;
    abortStreamRef.current?.abort();
    abortStreamRef.current = null;
    setMessages([]);
    messagesRef.current = [];
    lastSentRef.current = null;
    setIsTyping(false);
    setIsStreaming(false);
    setAgentEvents([]);
    markLoading(false);
    setError(null);
    setCurrentSessionId(null);
    sessionIdRef.current = null;
  }, [markLoading]);

  const syncSessions = useCallback(async (uid: string) => {
    if (!navigator.onLine) return;
    const startedAt = Date.now();
    const clearAt = pendingClearAt(uid);
    if (clearAt) {
      deleteAllChatSessions(uid, clearAt).then(ok => { if (ok && pendingClearAt(uid) === clearAt) clearPendingClear(uid); });
    }
    const list = await fetchUserSessionList(uid).catch(() => null);
    if (list === null || !mountedRef.current || userIdRef.current !== uid) return;
    if (pendingClearAt(uid) > startedAt) return;
    const tomb = loadSessionTombstones(uid);
    const gone = (s: SessionMeta) => !!tomb[s.id] || (!!clearAt && s.updatedAt <= clearAt);
    list.filter(s => tomb[s.id]).forEach(s => { deleteChatSession(s.id, uid); });
    const remote = list.filter(s => !gone(s));
    const liveIds = new Set(remote.map(s => s.id));
    const freshFrom = startedAt - SAVE_GRACE_MS;
    const recent = (s: SessionMeta) => s.updatedAt > startedAt - UNSAVED_KEEP_MS;
    const local = new Map(sessionListRef.current.filter(s => !gone(s)).map(s => [s.id, s]));
    const ahead = (s: SessionMeta) => {
      const mine = local.get(s.id);
      return mine && recent(mine) && mine.updatedAt > s.updatedAt && loadUnsyncedSession(uid, s.id) ? mine : null;
    };
    const unsaved = [...local.values()].filter(s => !liveIds.has(s.id) && recent(s) && loadUnsyncedSession(uid, s.id));
    const live = [...unsaved, ...remote.map(s => ahead(s) ?? s)].sort((a, b) => b.updatedAt - a.updatedAt);
    unsaved.forEach(s => liveIds.add(s.id));
    [...unsaved, ...remote.flatMap(s => ahead(s) ?? [])].filter(s => s.updatedAt < freshFrom).forEach(s => reupload(uid, userNameRef.current, s));
    const open = sessionIdRef.current;
    const closeOpen = !!open && !liveIds.has(open) && sessionListRef.current.some(s => s.id === open && s.updatedAt < freshFrom);
    const fresh = sessionListRef.current.filter(s => s.updatedAt >= freshFrom && !liveIds.has(s.id) && !tomb[s.id]);
    setSessionList(prev => [
      ...prev.filter(s => s.updatedAt >= freshFrom && !liveIds.has(s.id) && !tomb[s.id]),
      ...live,
    ]);
    if (closeOpen) {
      startNewSession();
      setError(DELETED_ELSEWHERE);
    }
    try {
      replaceSessionList(uid, live, [...fresh.map(s => s.id), ...(open && !closeOpen ? [open] : [])]);
    } catch (err) {
      console.warn('[riwayat] simpanan lokal gagal diperbarui:', err);
    }
  }, [startNewSession, reupload]);

  const uid = user?.uid;
  const lastSyncRef = useRef(0);
  const refreshSessions = useCallback(() => {
    if (!uid || Date.now() - lastSyncRef.current < 5_000) return;
    lastSyncRef.current = Date.now();
    void syncSessions(uid);
  }, [uid, syncSessions]);

  useEffect(() => {
    startNewSession();
    if (!uid) { setSessionList([]); return; }
    const tomb = loadSessionTombstones(uid);
    sessionListRef.current = loadSessionList(uid).filter(s => !tomb[s.id]);
    setSessionList(sessionListRef.current);
    lastSyncRef.current = Date.now();
    void syncSessions(uid);
    return onForeground(() => syncSessions(uid), 15_000, 180_000);
  }, [uid, startNewSession, syncSessions]);

  const handleSelectSession = useCallback(async (id: string) => {
    if (!user) return;
    const selectionVersion = ++selectionVersionRef.current;
    abortStreamRef.current?.abort();
    abortStreamRef.current = null;
    setIsTyping(false);
    setIsStreaming(false);
    setAgentEvents([]);
    const local = loadSessionData(user.uid, id);
    const turn = turnRef.current;
    lastSentRef.current = null;
    setError(null);
    setCurrentSessionId(id);
    sessionIdRef.current = id;
    messagesRef.current = local?.messages ?? [];
    setMessages(messagesRef.current);
    if (local) setSelectedModel(local.model);
    markLoading(!local);
    const remote = await fetchSessionData(id, user.uid).catch(() => null);
    if (!mountedRef.current || selectionVersionRef.current !== selectionVersion || sessionIdRef.current !== id || userIdRef.current !== user.uid) return;
    markLoading(false);
    if (turnRef.current !== turn) return;
    const unsynced = loadUnsyncedSession(user.uid, id);
    const meta = sessionListRef.current.find(s => s.id === id);
    if (unsynced && meta && (remote === 'gone' ? meta.updatedAt > Date.now() - UNSAVED_KEEP_MS : remote && unsynced.messages.length > remote.messages.length)) {
      reupload(user.uid, user.displayName, meta);
      return;
    }
    if (remote === 'gone') {
      deleteSessionData(user.uid, id);
      setSessionList(prev => prev.filter(s => s.id !== id));
      startNewSession();
      setError(DELETED_ELSEWHERE);
    } else if (remote) {
      messagesRef.current = remote.messages;
      setMessages(remote.messages);
      setSelectedModel(remote.model);
    } else if (!local) {
      startNewSession();
      setError(LOAD_FAILED);
    }
  }, [user, startNewSession, markLoading, reupload]);

  const confirmDelete = useCallback(() => {
    const id = deleteConfirmId;
    if (!id || !user) return;
    setDeleteConfirmId(null);
    addSessionTombstones(user.uid, [id]);
    deleteSessionData(user.uid, id);
    setSessionList(prev => prev.filter(s => s.id !== id));
    deleteChatSession(id, user.uid);
    if (sessionIdRef.current === id) startNewSession();
  }, [deleteConfirmId, user, startNewSession]);

  const confirmDeleteAll = useCallback(async () => {
    if (!user) return;
    setDeleteAllConfirm(false);
    const uid = user.uid;
    const at = Date.now();
    addSessionTombstones(uid, sessionListRef.current.map(s => s.id));
    setPendingClear(uid, at);
    deleteAllSessionData(uid);
    setSessionList([]);
    startNewSession();
    if (await deleteAllChatSessions(uid, at) && pendingClearAt(uid) === at) clearPendingClear(uid);
  }, [user, startNewSession]);

  const sendMessage = useCallback(async (content: string, attachments?: File[], source?: Message['source'], replaceId?: string) => {
    if (!user) return;
    turnRef.current++;
    const messageId = crypto.randomUUID();
    lastSentRef.current = { content, attachments, source, messageId };

    let sessionId = sessionIdRef.current;
    if (!sessionId) {
      sessionId = crypto.randomUUID();
      setCurrentSessionId(sessionId);
      sessionIdRef.current = sessionId;
    }

    const attachmentUrls = attachments?.length ? await makeThumbnails(attachments) : [];
    if (!mountedRef.current || userIdRef.current !== user.uid || sessionIdRef.current !== sessionId) return;
    const userMessage: Message = {
      id: messageId, role: 'user', content: content.trim(), timestamp: Date.now(), attachments: attachmentUrls, source,
    };

    const currentMessages = messagesRef.current.filter(m => m.id !== replaceId);
    const historyForAi = currentMessages.map(({ id, role, content, timestamp }) => ({ id, role, content, timestamp }));
    setMessages(prev => [...prev.filter(m => m.id !== replaceId), userMessage]);
    setIsTyping(true);
    setIsStreaming(true);
    setError(null);
    setAgentEvents([]);

    const userName = (user.displayName || 'Operator').split(' ')[0];
    const firstUserText = currentMessages.find(m => m.role === 'user' && m.content.trim())?.content.trim() || content.trim();
    const rawTitle = firstUserText || (attachmentUrls.length > 0 ? '[Gambar]' : 'New chat');
    const sessionTitle = rawTitle.length > 60 ? rawTitle.slice(0, 57) + '...' : rawTitle;

    const persist = (fullText: string, figures?: Message['figures'], usul?: Message['figureSuggestions']) => {
      if (loadSessionTombstones(user.uid)[sessionId]) return;
      const assistantMessage: Message = { id: assistantId, role: 'assistant', content: fullText, timestamp: assistantTs, ...(figures?.length ? { figures } : {}), ...(usul?.length ? { figureSuggestions: usul } : {}) };
      const messagesForStorage = [...currentMessages, userMessage, assistantMessage];
      saveSession(user.uid, sessionId, selectedModel, messagesForStorage, rawTitle);
      const newMeta: SessionMeta = { id: sessionId, title: sessionTitle, model: selectedModel, updatedAt: Date.now() };
      setSessionList(prev => [newMeta, ...prev.filter(s => s.id !== sessionId)]);
      saveOrUpdateChatSession(sessionId, user.uid, user.displayName || 'Operator', selectedModel, sessionTitle, messagesForStorage);
    };

    const assistantId = crypto.randomUUID();
    const assistantTs = Date.now();
    const sessionSnapshot = sessionId;
    const streamCtrl = new AbortController();
    abortStreamRef.current = streamCtrl;
    const ownsSession = () => mountedRef.current && userIdRef.current === user.uid && sessionIdRef.current === sessionSnapshot;
    const stillActive = () => ownsSession() && !streamCtrl.signal.aborted;
    const upsertAssistant = (text: string, figures?: Message['figures'], usul?: Message['figureSuggestions']) => setMessages(prev => {
      const extra = { ...(figures?.length ? { figures } : {}), ...(usul?.length ? { figureSuggestions: usul } : {}) };
      const exists = prev.some(m => m.id === assistantId);
      if (!exists) return [...prev, { id: assistantId, role: 'assistant', content: text, timestamp: assistantTs, ...extra }];
      return prev.map(m => m.id === assistantId ? { ...m, content: text, ...extra } : m);
    });
    let waitingForText = true;
    const pacer = createPacer(text => {
      if (waitingForText) {
        if (!text.trim()) return;
        waitingForText = false;
        setIsTyping(false);
      }
      upsertAssistant(text);
    }, stillActive);
    const onChunk = (chunk: string) => {
      if (!stillActive()) return;
      pacer.push(chunk);
    };
    const onAgentEvent = (event: AgentEvent) => {
      if (!stillActive() || !waitingForText) return;
      setAgentEvents(prev => [...prev, event]);
    };

    const opts = { sessionId: sessionSnapshot, signal: streamCtrl.signal, previousPhoto: attachments?.length ? undefined : fotoLalu(currentMessages) };
    let fullText: string;
    let figures: Message['figures'];
    let usul: Message['figureSuggestions'];
    try {
      const response = attachments?.length
        ? await generateResponse(selectedModel, userName, historyForAi, content, attachments, onChunk, onAgentEvent, opts)
        : await generateResponseStream(selectedModel, userName, historyForAi, content, onChunk, onAgentEvent, opts);
      fullText = response.text;
      figures = response.figures;
      usul = response.figureSuggestions;
    } catch (err) {
      pacer.cancel();
      if (!ownsSession()) return;
      setIsTyping(false);
      setIsStreaming(false);
      setAgentEvents([]);
      if (!streamCtrl.signal.aborted) {
        console.error('AI Error:', (err as Error)?.message);
        setMessages(prev => prev.filter(m => m.id !== assistantId));
        messagesRef.current = messagesRef.current.filter(m => m.id !== assistantId);
        setError(errorNotice(err));
        return;
      }
      fullText = pacer.text().trim() ? `${pacer.text()}\n\n_Jawaban dihentikan oleh pengguna; belum selesai._` : '';
    }

    if (lastSentRef.current?.messageId === messageId) lastSentRef.current = null;
    const release = () => { if (!abortStreamRef.current || abortStreamRef.current === streamCtrl) setIsStreaming(false); };
    if (!ownsSession() || !fullText.trim()) {
      if (stillActive()) setIsTyping(false);
      pacer.cancel();
      release();
      return;
    }
    persist(fullText, figures, usul);
    if (streamCtrl.signal.aborted) {
      upsertAssistant(fullText);
    } else {
      await pacer.finish(fullText);
      if (!ownsSession()) { release(); return; }
      upsertAssistant(fullText, figures, usul);
      try { navigator.vibrate?.([12, 40, 12]); } catch {}
    }
    release();
  }, [user, selectedModel]);

  const handleSendMessage = useCallback((content: string, attachments?: File[], source?: Message['source']): boolean => {
    if (!user || !mountedRef.current || userIdRef.current !== user.uid || sendingRef.current || (!content.trim() && !attachments?.length)) return false;
    if (!isOnline || !navigator.onLine) {
      setError(NOT_SENT_OFFLINE);
      return false;
    }
    if (loadingRef.current) {
      setError(STILL_LOADING);
      return false;
    }
    sendingRef.current = true;
    const failed = lastSentRef.current;
    const replaceId = failed?.content.trim() === content.trim() ? failed.messageId : undefined;
    void sendMessage(content, attachments, source, replaceId).catch(err => {
      if (userIdRef.current === user.uid) setError(errorNotice(err));
    }).finally(() => { sendingRef.current = false; });
    return true;
  }, [user, isOnline, sendMessage]);

  const liveUpsert = useCallback((msg: Message) => {
    if (!sessionIdRef.current) {
      const id = crypto.randomUUID();
      setCurrentSessionId(id);
      sessionIdRef.current = id;
    }
    const prev = messagesRef.current;
    const next = prev.some(m => m.id === msg.id) ? prev.map(m => m.id === msg.id ? { ...m, content: msg.content } : m) : [...prev, msg];
    messagesRef.current = next;
    setMessages(next);
  }, []);

  const livePersist = useCallback(() => {
    const sid = sessionIdRef.current;
    const msgs = messagesRef.current.filter(m => m.content.trim());
    if (!user || !sid || !msgs.length || loadSessionTombstones(user.uid)[sid]) return;
    const rawTitle = msgs.find(m => m.role === 'user')?.content.trim() || 'Percakapan Live';
    const title = rawTitle.length > 60 ? rawTitle.slice(0, 57) + '...' : rawTitle;
    saveSession(user.uid, sid, selectedModel, msgs, rawTitle);
    setSessionList(prev => [{ id: sid, title, model: selectedModel, updatedAt: Date.now() }, ...prev.filter(s => s.id !== sid)]);
    saveOrUpdateChatSession(sid, user.uid, user.displayName || 'Operator', selectedModel, title, msgs);
  }, [user, selectedModel]);

  return {
    selectedModel, setSelectedModel,
    messages, isTyping, isStreaming, error, setError, agentEvents,
    sessionList, currentSessionId, loadingSession,
    deleteConfirmId, setDeleteConfirmId, deleteAllConfirm, setDeleteAllConfirm,
    mountedRef, messagesRef, lastSentRef,
    stopStreaming, startNewSession, handleSelectSession,
    confirmDelete, confirmDeleteAll, handleSendMessage,
    liveUpsert, livePersist, refreshSessions,
  };
}
