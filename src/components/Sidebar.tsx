
import { useState, useEffect, useRef } from 'react';
import { UnitModel, SessionMeta } from '../types';
import { cn } from '../lib/utils';
import { PanelLeft, Plus, RotateCw, LogOut, ChevronDown, ChevronRight, Trash2, X, KeyRound, HelpCircle, Sun, Moon, LibraryBig, MessageCircle, Search, WifiOff, Layers, ListFilter, Ellipsis } from 'lucide-react';
import { setRevealOrigin } from '../lib/revealOrigin';
import { unitFamily, UnitIcon } from './UnitIcons';
import { relativeTime } from '../lib/relativeTime';
import { PocketItem } from '../services/storage';
import { SupportModal } from './SupportModal';
import { ChangePasswordDialog } from './ChangePasswordDialog';

import { m, AnimatePresence } from 'motion/react';
import { useAuth } from './AuthProvider';

function pocketPreview(answer: string): string {
  return answer
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^[#>\-*\s|:]+/gm, '')
    .replace(/[*_`#|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .slice(0, 2)
    .join(' ');
}

interface SidebarProps {
  selectedModel: UnitModel;
  onOpenModels: (button: HTMLButtonElement) => void;
  modelsOpen: boolean;
  onNewChat: () => void;
  sessions: SessionMeta[];
  currentSessionId: string | null;
  onSelectSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onDeleteAllSessions: () => void;
  isCollapsed: boolean;
  onToggle: () => void;
  theme?: 'dark' | 'light';
  onThemeToggle?: () => void;
  onRefresh: () => void;
  refreshing: boolean;
  pocketItems?: PocketItem[];
  onOpenPocketItem?: (item: PocketItem) => void;
  onDeletePocketItem?: (id: string) => void;
  isOffline?: boolean;
}

export function Sidebar({
  selectedModel,
  onOpenModels,
  modelsOpen,
  onNewChat,
  sessions,
  currentSessionId,
  onSelectSession,
  onDeleteSession,
  onDeleteAllSessions,
  isCollapsed,
  onToggle,
  theme,
  onThemeToggle,
  onRefresh,
  refreshing,
  pocketItems = [],
  onOpenPocketItem,
  onDeletePocketItem,
  isOffline = false,
}: SidebarProps) {
  const [historyQuery, setHistoryQuery] = useState('');
  const historyList = useRef<HTMLDivElement>(null);
  const [unitOnly, setUnitOnly] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const query = historyQuery.trim().toLowerCase();
  const filteredSessions = query || unitOnly
    ? sessions.filter(s => (!unitOnly || s.model === selectedModel) && (!query || (s.title + ' ' + s.model).toLowerCase().includes(query)))
    : sessions;
  const { user, logout } = useAuth();
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showChangePw, setShowChangePw] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  const isMobile = viewportWidth < 768;
  const [showHistory, setShowHistory] = useState(true);
  const [showBookmarks, setShowBookmarks] = useState(false);
  const [showSupport, setShowSupport] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showUserMenu) return;
    const onDown = (e: PointerEvent) => {
      if (!userMenuRef.current?.contains(e.target as Node)) setShowUserMenu(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setShowUserMenu(false); };
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); window.removeEventListener('keydown', onKey); };
  }, [showUserMenu]);

  useEffect(() => {
    const check = () => setViewportWidth(window.innerWidth);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  function updateSearch(value: string) {
    setHistoryQuery(value);
    setDetailId(null);
    setShowHistory(true);
    historyList.current?.scrollTo(0, 0);
  }

  const SIDEBAR_W = isMobile ? Math.min(viewportWidth, 420) : 292;
  const family = unitFamily(selectedModel);

  return (
    <>
      <AnimatePresence>
        {isMobile && !isCollapsed && (
          <m.div
            key="backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="absolute inset-0 sidebar-scrim z-10 md:hidden"
            onClick={onToggle}
          />
        )}
      </AnimatePresence>

      <m.div
        role="navigation"
        inert={isCollapsed}
        aria-label="Menu samping"
        initial={false}
        animate={
          isMobile
            ? { x: isCollapsed ? -SIDEBAR_W : 0, width: SIDEBAR_W }
            : { x: 0, width: isCollapsed ? 0 : SIDEBAR_W }
        }
        transition={{ duration: 0.25, ease: [0.4, 0, 0.2, 1] }}
        className={cn(
          "sidebar-font flex flex-col z-20 overflow-hidden",
          isMobile ? cn("absolute top-0 left-0 h-full", !isCollapsed && "sidebar-drawer") : "relative shrink-0 h-full"
        )}
      >
        <div style={{ width: SIDEBAR_W }} className="flex flex-col h-full">

          <div className="sidebar-header shrink-0">
            <button type="button" onClick={onToggle} aria-label="Tutup sidebar">
              {isMobile ? <X size={22} /> : <PanelLeft size={19} />}
            </button>
            <img
              src={theme === 'dark' ? '/hexindo-wordmark-3d-dark-v2.webp' : '/hexindo-wordmark-3d-light-v2.webp'}
              alt="Hexindo"
              width={458}
              height={88}
              className="sidebar-wordmark"
            />
            <div className="sb-tools">
              <button type="button" onClick={onRefresh} aria-label="Muat ulang aplikasi" title="Muat ulang aplikasi" disabled={refreshing}>
                <RotateCw size={18} className={refreshing ? 'animate-spin' : ''} />
              </button>
              {onThemeToggle && (
                <button type="button" onClick={onThemeToggle} aria-label={theme === 'dark' ? 'Tema terang' : 'Tema gelap'}>
                  {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
                </button>
              )}
            </div>
          </div>

          <div className="sb-content flex flex-col flex-1 min-h-0">
            <div className="sb-actions shrink-0">
              <div className="history-search">
                <Search size={20} aria-hidden="true" />
                <input
                  type="text"
                  autoComplete="off"
                  inputMode="search"
                  enterKeyHint="search"
                  value={historyQuery}
                  onFocus={() => setShowHistory(true)}
                  onChange={e => updateSearch(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Escape' && historyQuery) {
                      e.stopPropagation();
                      updateSearch('');
                    }
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
                  }}
                  placeholder="Cari riwayat"
                  aria-label="Cari riwayat"
                />
                {historyQuery && (
                  <button type="button" onClick={() => updateSearch('')} aria-label="Hapus pencarian"><X size={17} /></button>
                )}
              </div>
              <button type="button" onClick={() => { onNewChat(); if (isMobile) onToggle(); }} className="sb-row sb-new-chat" aria-label="Chat baru">
                <Plus size={21} aria-hidden="true" />
                <span>Chat baru</span>
              </button>
              <div className="sb-unit-selector">
                <button type="button" className="sb-row unit-selector-trigger" onClick={e => onOpenModels(e.currentTarget)}
                  aria-haspopup="dialog" aria-expanded={modelsOpen}>
                  <Layers size={20} aria-hidden="true" />
                  <span>Model unit</span>
                  <span className="sb-current-unit">
                    {family && <UnitIcon family={family.kind} width={30} />}
                    <strong className="sb-unit truncate">{selectedModel}</strong>
                    <ChevronRight size={15} aria-hidden="true" />
                  </span>
                  <span className="sr-only">{family?.type}, ganti unit</span>
                </button>
              </div>
            </div>

            {pocketItems.length > 0 && (
              <div className="sb-saved shrink-0 px-2">
                <button
                  type="button"
                  onClick={() => setShowBookmarks(v => !v)}
                  aria-expanded={showBookmarks}
                  className="sb-row sb-library"
                >
                  <LibraryBig size={20} aria-hidden="true" />
                  <span>Bookmark</span>
                  {isOffline && <span className="offline-pill"><WifiOff size={9} /> tersimpan offline</span>}
                  <ChevronRight size={16} aria-hidden="true" className={cn("sb-chevron ml-auto transition-transform duration-200", showBookmarks && "rotate-90")} />
                </button>
                <AnimatePresence initial={false}>
                  {showBookmarks && (
                    <m.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.18 }}
                      className="overflow-hidden"
                    >
                      <div className="sb-bookmarks space-y-0.5 pb-1 overflow-y-auto overscroll-contain scrollbar-hide">
                        {pocketItems.map(item => (
                          <div key={item.id} className="relative group/pocket">
                            <button
                              onClick={() => { onOpenPocketItem?.(item); if (isMobile) onToggle(); }}
                              className="sb-bookmark-row w-full text-left rounded-[9px] transition-colors group/pbtn"
                            >
                              <span className="block truncate text-[13.5px] text-[var(--text-secondary)] group-hover/pbtn:text-[var(--text-primary)] transition-colors">
                                {pocketPreview(item.answer) || '(kosong)'}
                              </span>
                            </button>
                            <button
                              onClick={(e) => { e.stopPropagation(); onDeletePocketItem?.(item.id); }}
                              className="history-delete absolute right-0.5 top-1/2 -translate-y-1/2 rounded-lg hover:bg-red-500/10 text-[var(--text-muted)] hover:text-red-400 transition-all flex items-center justify-center"
                              title="Hapus dari Bookmark"
                              aria-label="Hapus dari Bookmark"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        ))}
                      </div>
                    </m.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            <div className="sb-history-head shrink-0 px-2">
              <button
                type="button"
                onClick={() => setShowHistory(v => !v)}
                aria-expanded={showHistory}
                className="sb-head"
                aria-label="Riwayat"
              >
                Riwayat
                <ChevronRight size={16} aria-hidden="true" className={cn("transition-transform duration-200", showHistory && "rotate-90")} />
                {unitOnly && <span className="sb-filter-model">{selectedModel}</span>}
              </button>
              <button
                type="button"
                className="sb-filter"
                aria-label="Filter riwayat unit aktif"
                title={unitOnly ? 'Tampilkan semua unit' : 'Hanya ' + selectedModel}
                aria-pressed={unitOnly}
                onClick={() => { setUnitOnly(v => !v); updateSearch(historyQuery); }}
              >
                <ListFilter size={20} />
              </button>
            </div>

            <div className="flex-1 min-h-0 px-2 pb-2">
              <AnimatePresence initial={false}>
                {showHistory && (
                  <m.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.15 }}
                    className="flex h-full flex-col"
                  >
                    {sessions.length === 0 ? (
                      <div className="px-2 py-3 text-center">
                        <p className="text-[13px] text-[var(--text-muted)]">Belum ada percakapan</p>
                      </div>
                    ) : filteredSessions.length === 0 ? (
                      <div className="px-2 py-3 text-center">
                        <p className="text-[13px] text-[var(--text-muted)]">Tidak ada yang cocok</p>
                      </div>
                    ) : (
                      <div ref={historyList} className="sb-history-list space-y-0.5 flex-1 min-h-0 overflow-y-auto overscroll-contain scrollbar-hide" role="region" aria-label="Daftar riwayat">
                        {filteredSessions.map(session => {
                          const expanded = detailId === session.id;
                          const time = relativeTime(session.updatedAt);
                          return (
                            <div key={session.id} className="history-item">
                              <div className="relative">
                                <button
                                  aria-current={session.id === currentSessionId ? "page" : undefined}
                                  onClick={() => { onSelectSession(session.id); if (isMobile) onToggle(); }}
                                  className="history-entry"
                                  title={session.title + ' · ' + session.model + ' · ' + time}
                                >
                                  <MessageCircle size={20} aria-hidden="true" />
                                  <span className="history-title">{session.title}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDetailId(expanded ? null : session.id)}
                                  className="history-more"
                                  aria-label={"Detail percakapan " + session.title}
                                  aria-expanded={expanded}
                                >
                                  <Ellipsis size={18} />
                                </button>
                              </div>
                              {expanded && (
                                <div className="history-detail">
                                  <span>{session.model} · {time}</span>
                                  <button type="button" onClick={() => onDeleteSession(session.id)}
                                    aria-label={"Hapus percakapan " + session.title}>
                                    <Trash2 size={16} /> Hapus
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </m.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          <div className="shrink-0 sidebar-footer-safe">
            <div className="relative min-w-0 flex-1" ref={userMenuRef}>
              <button
                onClick={() => setShowUserMenu(v => !v)}
                aria-expanded={showUserMenu}
                aria-haspopup="menu"
                className="sb-row sb-user"
              >
                <div className="sb-avatar">
                  {(user?.displayName || 'U')[0]}
                </div>
                <span className="sb-account min-w-0 truncate text-left">
                  {user?.displayName || 'Operator'}
                  <span className="text-[var(--text-muted)]"> · {user?.role || 'Field Technician'}</span>
                </span>
                <ChevronDown size={15} aria-hidden="true" />
              </button>

              <AnimatePresence>
                {showUserMenu && (
                  <m.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 4 }}
                    role="menu"
                    className="absolute bottom-full left-0 right-0 mb-1 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl shadow-lg overflow-hidden"
                  >
                    <button
                      onClick={() => { setShowUserMenu(false); setShowChangePw(true); }}
                      disabled={user?.isDemoAccount}
                      title={user?.isDemoAccount ? 'Akun demo tidak bisa ubah password.' : undefined}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-[13px] text-[var(--text-primary)] hover:bg-white/5 transition-colors border-b border-[var(--border-main)]"
                    >
                      <KeyRound size={14} className="text-[var(--text-muted)]" />
                      <span>Ganti Password</span>
                    </button>
                    {user?.isDemoAccount && (
                      <p className="px-4 py-2 text-[12px] text-[var(--text-muted)]">Akun demo tidak bisa ubah password.</p>
                    )}
                    <button
                      onClick={() => { setShowUserMenu(false); onDeleteAllSessions(); }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-[13px] text-red-400 hover:bg-red-500/8 transition-colors border-b border-[var(--border-main)]"
                    >
                      <Trash2 size={14} />
                      <span>Hapus Semua Riwayat</span>
                    </button>
                    <button
                      onClick={e => { setRevealOrigin(e.currentTarget); setShowUserMenu(false); logout(); }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-[13px] text-[var(--text-primary)] hover:bg-white/5 transition-colors"
                    >
                      <LogOut size={14} className="text-[var(--text-muted)]" />
                      <span>Keluar</span>
                    </button>
                  </m.div>
                )}
              </AnimatePresence>
            </div>
            <button type="button" className="sb-help" aria-label="Bantuan & Support" title="Bantuan & Support" onClick={() => setShowSupport(true)}>
              <HelpCircle size={20} />
            </button>
          </div>

        </div>
      </m.div>

      <SupportModal open={showSupport} onClose={() => setShowSupport(false)} />
      <ChangePasswordDialog open={showChangePw} onClose={() => setShowChangePw(false)} />
    </>
  );
}
