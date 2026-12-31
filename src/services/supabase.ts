import { markSessionSynced } from './storage';
import { createClient } from '@supabase/supabase-js';
import { Message, UnitModel } from '../types';
import { buatAuthFetch } from '../lib/authFetch';
import { normalizeMessages, normalizeModel } from '../lib/normalizeSession';

export const supabaseUrl = resolveSupabaseUrl(alamatData(import.meta.env.VITE_SUPABASE_URL));
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export function alamatData(raw: string | undefined): string | undefined {
  return raw && /^\/supabase\/?$/.test(raw) ? '/api/google' : raw;
}

export function resolveSupabaseUrl(raw: string | undefined, origin = typeof window !== 'undefined' ? window.location.origin : ''): string | undefined {
  if (!raw || !raw.startsWith('/') || !origin) return raw;
  return new URL(raw, origin).toString().replace(/\/$/, '');
}

const milikGoogle = (key: string) => key.endsWith('-google-auth-token');

export function kunciSesi(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const { hostname, pathname } = new URL(url);
  const google = /\/google$/.test(pathname) ? '-google' : '';
  return `sb-${hostname.split('.')[0]}${google}-auth-token`;
}

function adoptAuthToken(storageKey: string, store: Storage | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined): void {
  try {
    if (!store || store.getItem(storageKey) !== null) return;
    const other = Object.keys(store).find(k => k !== storageKey && /^sb-.+-auth-token$/.test(k) && milikGoogle(k) === milikGoogle(storageKey));
    if (!other) return;
    const value = store.getItem(other);
    if (value !== null) store.setItem(storageKey, value);
    store.removeItem(other);
  } catch {}
}

const storageKey = kunciSesi(supabaseUrl);
if (storageKey) adoptAuthToken(storageKey);

export const supabase = (supabaseUrl && supabaseAnonKey)
  ? createClient(supabaseUrl, supabaseAnonKey, { auth: { detectSessionInUrl: false, storageKey }, global: { fetch: buatAuthFetch() } })
  : null;

export async function getAuthToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function refreshAuth(): Promise<boolean> {
  if (!supabase) return false;
  const { data } = await supabase.auth.refreshSession();
  return !!data.session;
}

export async function saveOrUpdateChatSession(
  id: string,
  userId: string,
  userName: string,
  model: UnitModel,
  title: string,
  messages: Message[]
): Promise<void> {
  if (!supabase) return;

  const { error } = await supabase
    .from('chat_sessions')
    .upsert({
      id,
      user_id: userId,
      user_name: userName,
      model,
      title,
      messages,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'id' });

  if (error) {
    console.error('Failed to save chat session to Supabase:', error.message);
  } else markSessionSynced(userId, id, messages);
}

export async function fetchUserSessionList(userId: string): Promise<import('../types').SessionMeta[] | null> {
  if (!supabase) return null;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  let result;
  try {
    result = await supabase
      .from('chat_sessions')
      .select('id, title, model, updated_at, user_id')
      .eq('user_id', userId)
      .is('deleted_at', null)
      .order('updated_at', { ascending: false })
      .limit(100)
      .abortSignal(ctrl.signal);
  } catch (err) {
    console.error('Failed to fetch session list:', err instanceof Error ? err.message : String(err));
    return null;
  } finally {
    clearTimeout(timer);
  }
  const { data, error } = result;

  if (error) {
    console.error('Failed to fetch session list:', error.message);
    return null;
  }

  return (data || []).map(row => ({
    id: row.id,
    title: row.title || '(tanpa judul)',
    model: row.model as UnitModel,
    updatedAt: new Date(row.updated_at).getTime(),
  }));
}

const SESSION_TIMEOUT_MS = 15_000;

export async function fetchSessionData(sessionId: string, userId: string): Promise<import('../types').ChatSession | 'gone' | null> {
  if (!supabase) return null;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), SESSION_TIMEOUT_MS);
  let result;
  try {
    result = await supabase
      .from('chat_sessions')
      .select('id, model, messages')
      .eq('id', sessionId)
      .eq('user_id', userId)
      .is('deleted_at', null)
      .abortSignal(ctrl.signal)
      .maybeSingle();
  } catch (err) {
    console.error('Failed to fetch session data:', err instanceof Error ? err.message : String(err));
    return null;
  } finally {
    clearTimeout(timer);
  }
  const { data, error } = result;

  if (!error && !data) return 'gone';
  if (error || !data) {
    console.error('Failed to fetch session data:', error?.message);
    return null;
  }

  return {
    id: data.id,
    model: normalizeModel(data.model),
    messages: normalizeMessages(data.messages),
  };
}

export async function deleteChatSession(id: string, userId: string): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase.from('chat_sessions')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id).eq('user_id', userId);
  if (error) console.error('Failed to delete chat session from Supabase:', error.message);
  return !error;
}

export async function deleteAllChatSessions(userId: string, before: number): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase.from('chat_sessions')
    .update({ deleted_at: new Date().toISOString() })
    .eq('user_id', userId).is('deleted_at', null)
    .lte('updated_at', new Date(before).toISOString());
  if (error) console.error('Failed to delete all chat sessions from Supabase:', error.message);
  return !error;
}

interface RemoteBookmark { message_id: string; model: string; question: string; answer: string; saved_at: string }

export async function fetchBookmarksRemote(userId: string): Promise<RemoteBookmark[] | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.from('bookmarks')
    .select('message_id, model, question, answer, saved_at')
    .eq('user_id', userId)
    .order('saved_at', { ascending: false })
    .limit(30);
  if (error) { console.warn('[bookmark] fetch remote gagal (offline?):', error.message); return null; }
  return data ?? [];
}

export async function upsertBookmarkRemote(
  userId: string,
  b: { id: string; model: string; question: string; answer: string; savedAt: number },
): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase.from('bookmarks').upsert({
    user_id: userId, message_id: b.id, model: b.model, question: b.question,
    answer: b.answer, saved_at: new Date(b.savedAt).toISOString(),
  }, { onConflict: 'user_id,message_id' });
  if (error) console.warn('[bookmark] simpan remote gagal (offline?):', error.message);
  return !error;
}

export async function deleteBookmarkRemote(userId: string, messageId: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from('bookmarks').delete()
    .eq('user_id', userId).eq('message_id', messageId);
  if (error) console.warn('[bookmark] hapus remote gagal (offline?):', error.message);
}

export async function saveFeedback(payload: {
  userId: string;
  messageId: string;
  rating: 'up' | 'down';
  question: string;
  answer: string;
  model: string;
}): Promise<void> {
  if (!supabase) return;
  try {
    const { error } = await supabase.from('message_feedback').upsert({
      user_id: payload.userId,
      message_id: payload.messageId,
      rating: payload.rating,
      question: payload.question.slice(0, 2000),
      answer: payload.answer.slice(0, 8000),
      model: payload.model,
      created_at: new Date().toISOString(),
    }, { onConflict: 'message_id' });
    if (error) console.warn('[feedback] tidak tersimpan (tabel message_feedback ada?):', error.message);
  } catch (e) {
    console.warn('[feedback] gagal simpan:', (e as Error)?.message);
  }
}

export interface CatalogEntry { model: string; kategori: string; count: number }

let _catalogCache: { token: string; data: CatalogEntry[]; expiresAt: number } | null = null;
const CATALOG_CACHE_TTL_MS = 10 * 60 * 1000;

export async function fetchDocumentCatalog(): Promise<CatalogEntry[]> {
  if (!supabase) return [];
  const token = await getAuthToken();
  if (!token) { _catalogCache = null; return []; }
  if (_catalogCache?.token === token && Date.now() < _catalogCache.expiresAt && _catalogCache.data.length > 0) {
    return _catalogCache.data;
  }
  const { data, error } = await supabase.rpc('document_catalog');
  if (await getAuthToken() !== token) return [];
  if (error || !Array.isArray(data)) {
    console.error('Catalog fetch error:', error?.message);
    return [];
  }
  const result = (data as CatalogEntry[]).filter(r => r.model && r.kategori);
  _catalogCache = { token, data: result, expiresAt: Date.now() + CATALOG_CACHE_TTL_MS };
  return result;
}
