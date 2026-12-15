
import { useState, useEffect, useRef } from 'react';
import { UnitModel, SessionMeta } from '../types';
import { cn } from '../lib/utils';
import { PanelLeft, Plus, RotateCw, LogOut, ChevronsUpDown, ChevronRight, Trash2, X, KeyRound, HelpCircle, Layers3, Sun, Moon, Bookmark, History as HistoryIcon, Search, WifiOff } from 'lucide-react';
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
  const filteredSessions = historyQuery.trim()
    ? sessions.filter(s => (s.title + ' ' + s.model).toLowerCase().includes(historyQuery.trim().toLowerCase()))
    : sessions;
  const { user, logout } = useAuth();
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showChangePw, setShowChangePw] = useState(false);
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < 768);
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
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  const SIDEBAR_W = isMobile ? 300 : 276;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const period = (time: number) => time >= today.getTime() ? 'Hari ini'
    : time >= today.getTime() - 86400000 ? 'Kemarin'
    : time >= today.getTime() - 6 * 86400000 ? '7 hari terakhir' : 'Sebelumnya';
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
            : { width: isCollapsed ? 0 : SIDEBAR_W }
        }
        transition={{ duration: 0.25, ease: [0.4, 0, 0.2, 1] }}
        className={cn(
          "sidebar-font bg-[var(--bg-sidebar)] flex flex-col z-20 overflow-hidden border-r border-[var(--border-main)]",
          isMobile ? cn("absolute top-0 left-0 h-full", !isCollapsed && "sidebar-drawer") : "relative shrink-0 h-full"
        )}
      >
        <div style={{ width: SIDEBAR_W }} className="flex flex-col h-full">

          <div className="sidebar-header flex items-center justify-between pl-[18px] pr-3 pb-3 shrink-0">
            <img
              src={theme === 'dark' ? '/hexindo-wordmark-3d-dark-v2.webp' : '/hexindo-wordmark-3d-light-v2.webp'}
              alt="Hexindo"
              width={458}
              height={88}
              className="sidebar-wordmark"
            />
            <div className="flex items-center gap-1">
              <button type="button" onClick={onRefresh} aria-label="Muat ulang aplikasi" title="Muat ulang aplikasi" disabled={refreshing}>
                <RotateCw size={16} className={refreshing ? 'animate-spin' : ''} />
              </button>
              {onThemeToggle && (
                <button
                  onClick={onThemeToggle}
                  className="p-1.5 hover:bg-white/8 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                  aria-label={theme === 'dark' ? 'Tema terang' : 'Tema gelap'}
                >
                  {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
                </button>
              )}
              <button
                onClick={onToggle}
                className="p-1.5 hover:bg-white/8 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                aria-label="Tutup sidebar"
              >
                {isMobile ? <X size={19} /> : <PanelLeft size={17} />}
              </button>
            </div>
          </div>

          <div className="sb-content flex flex-col flex-1 min-h-0">
            <div className="sb-actions shrink-0">
              <div className="px-2 pt-1 shrink-0">
                <button onClick={() => { onNewChat(); if (isMobile) onToggle(); }} className="sb-row sb-new-chat" aria-label="Chat baru">
                  <span className="sb-new-icon"><Plus size={15} strokeWidth={2.25} /></span>
                  <span>Chat baru</span>
                </button>
              </div>

              <div className="sb-unit-selector">
                <p className="sb-head"><Layers3 size={17} aria-hidden="true" /><span>Model unit</span></p>
                <button type="button" className="sb-row unit-selector-trigger" onClick={e => onOpenModels(e.currentTarget)}
                  aria-haspopup="dialog" aria-expanded={modelsOpen}>
                  {family && <UnitIcon family={family.kind} width={48} />}
                  <span className="unit-selector-name">
                    <strong className="sb-unit truncate">{selectedModel}</strong>{' '}
                    <span>{family?.type}</span>
                    <span className="sr-only">, ganti unit</span>
                  </span>
                  <ChevronsUpDown size={15} aria-hidden="true" />
                </button>
              </div>
            </div>

            {pocketItems.length > 0 && (
              <div className="sb-saved shrink-0 px-2">
                <div className="sb-divider border-t border-[var(--border-main)] mx-2 mt-3 mb-1" />
                <button
                  type="button"
                  onClick={() => setShowBookmarks(v => !v)}
                  aria-expanded={showBookmarks}
                  className="sb-head is-button"
                >
                  <Bookmark size={17} />
                  <span>Bookmark</span>
                  {isOffline && <span className="offline-pill"><WifiOff size={9} /> tersimpan offline</span>}
                  <ChevronRight size={14} className={cn("sb-chevron ml-auto transition-transform duration-200", showBookmarks && "rotate-90")} />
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
                              className="w-full text-left pl-[37px] py-2 rounded-[9px] transition-colors duration-100 pr-10 hover:bg-white/5 active:bg-white/8 group/pbtn"
                            >
                              <span className="block truncate text-[13.5px] text-[var(--text-secondary)] group-hover/pbtn:text-[var(--text-primary)] transition-colors">
                                {pocketPreview(item.answer) || '(kosong)'}
                              </span>
                            </button>
                            <button
                              onClick={(e) => { e.stopPropagation(); onDeletePocketItem?.(item.id); }}
                              className={cn(
                                "absolute right-0.5 top-1/2 -translate-y-1/2 rounded-lg hover:bg-red-500/10 text-[var(--text-muted)] hover:text-red-400 transition-all flex items-center justify-center",
                                isMobile ? "w-9 h-9 opacity-100" : "w-7 h-7 opacity-0 group-hover/pocket:opacity-100 focus-visible:opacity-100"
                              )}
                              title="Hapus dari Bookmark"
                              aria-label="Hapus dari Bookmark"
                            >
                              <Trash2 size={isMobile ? 14 : 12} />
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
              <div className="sb-divider border-t border-[var(--border-main)] mx-2 mt-3 mb-1" />
              <button
                type="button"
                onClick={() => setShowHistory(v => !v)}
                aria-expanded={showHistory}
                className="sb-head is-button"
              >
                <HistoryIcon size={17} />
                <span>Riwayat</span>
                <ChevronRight size={14} className={cn("sb-chevron ml-auto transition-transform duration-200", showHistory && "rotate-90")} />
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
                    {(sessions.length > 1 || historyQuery) && (
                      <div className="history-search shrink-0">
                        <Search size={12} className="shrink-0 text-[var(--text-muted)]" />
                        <input
                          style={{ fontSize: '16px' }}
                          value={historyQuery}
                          onChange={e => {
                            setHistoryQuery(e.target.value);
                            historyList.current?.scrollTo(0, 0);
                          }}
                          placeholder="Cari riwayat…"
                          aria-label="Cari riwayat"
                        />
                        {historyQuery && (
                          <button onClick={() => setHistoryQuery('')} aria-label="Hapus pencarian" className="text-[var(--text-muted)]"><X size={12} /></button>
                        )}
                      </div>
                    )}
                    {sessions.length === 0 ? (
                      <div className="px-2 py-3 text-center">
                        <p className="text-[12.5px] text-[var(--text-muted)]">Belum ada percakapan</p>
                      </div>
                    ) : filteredSessions.length === 0 ? (
                      <div className="px-2 py-3 text-center">
                        <p className="text-[12.5px] text-[var(--text-muted)]">Tidak ada yang cocok</p>
                      </div>
                    ) : (
                      <div ref={historyList} className="space-y-0.5 flex-1 min-h-0 overflow-y-auto overscroll-contain scrollbar-hide" role="region" aria-label="Daftar riwayat">
                        {filteredSessions.map((session, index) => {
                          const group = period(session.updatedAt);
                          const first = index === 0 || group !== period(filteredSessions[index - 1].updatedAt);
                          const isActive = session.id === currentSessionId;
                          return (
                            <div key={session.id}>
                              {first && !historyQuery.trim() && <h3 className="history-group">{group}</h3>}
                              <div className="relative">
                                <button
                                  aria-current={isActive ? "page" : undefined}
                                  onClick={() => { onSelectSession(session.id); if (isMobile) onToggle(); }}
                                  className={cn(
                                    "w-full flex items-start gap-[10px] text-left pl-[10px] py-2 rounded-[9px] text-[14px] transition-colors duration-100 pr-11 active:bg-white/8",
                                    isActive
                                      ? "bg-[var(--accent-active)]/10 text-[var(--text-primary)] font-medium"
                                      : "text-[var(--text-secondary)] hover:bg-white/5 hover:text-[var(--text-primary)]"
                                  )}
                                >
                                  <span className="w-[17px] h-[20px] shrink-0 flex items-center justify-center">
                                    <span className={cn("sb-dot", isActive && "is-on")} />
                                  </span>
                                  <span className="flex flex-col min-w-0 gap-[3px]">
                                    <span className="block truncate">{session.title}</span>
                                    <span className="history-meta">
                                      <span className="history-model">{session.model}</span>
                                      <span>·</span>
                                      <span>{relativeTime(session.updatedAt)}</span>
                                    </span>
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteSession(session.id)}
                                  className="history-delete absolute right-0.5 top-1/2 -translate-y-1/2 rounded-lg hover:bg-red-500/10 text-[var(--text-muted)] hover:text-red-400 flex items-center justify-center"
                                  title="Hapus sesi"
                                  aria-label={"Hapus percakapan " + session.title}
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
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

          <div className="shrink-0 px-2 pt-2 pb-3 border-t border-[var(--border-main)] sidebar-footer-safe">
            <div className="relative" ref={userMenuRef}>
              <button
                onClick={() => setShowUserMenu(v => !v)}
                aria-expanded={showUserMenu}
                aria-haspopup="menu"
                className="sb-row sb-user"
              >
                <div className="sb-avatar">
                  {(user?.displayName || 'U')[0]}
                </div>
                <span className="flex-1 min-w-0 truncate text-left">
                  {user?.displayName || 'Operator'}
                  <span className="text-[var(--text-muted)]"> · {user?.role || 'Field Technician'}</span>
                </span>
                <ChevronsUpDown size={14} className="sb-chevron" />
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
                      onClick={() => { setShowUserMenu(false); setShowSupport(true); }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-[13px] text-[var(--text-primary)] hover:bg-white/5 transition-colors border-b border-[var(--border-main)]"
                    >
                      <HelpCircle size={14} className="text-[var(--text-muted)]" />
                      <span>Bantuan & Support</span>
                    </button>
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
          </div>

        </div>
      </m.div>

      <SupportModal open={showSupport} onClose={() => setShowSupport(false)} />
      <ChangePasswordDialog open={showChangePw} onClose={() => setShowChangePw(false)} />
    </>
  );
}
