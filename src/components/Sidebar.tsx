
import { useState, useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { UnitModel, SessionMeta } from '../types';
import { cn } from '../lib/utils';
import { PanelLeft, SquarePen, RotateCw, LogOut, ChevronsUpDown, ChevronRight, Trash2, X, KeyRound, HelpCircle, Sun, Moon, Bookmark, History, Layers, WifiOff } from 'lucide-react';
import { setRevealOrigin } from '../lib/revealOrigin';
import { unitFamily, UnitIcon } from './UnitIcons';
import { isStandalone } from '../lib/standalone';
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
  const { user, logout } = useAuth();
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showChangePw, setShowChangePw] = useState(false);
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < 768);
  const [showHistory, setShowHistory] = useState(true);
  const [showBookmarks, setShowBookmarks] = useState(false);
  const [revealed, setRevealed] = useState<string | null>(null);
  const press = useRef<{ x: number; y: number; timer: number; fired: boolean } | null>(null);
  const [showSupport, setShowSupport] = useState(false);
  const [installed] = useState(isStandalone);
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

  useEffect(() => {
    if (isCollapsed) setRevealed(null);
  }, [isCollapsed]);

  function endPress() {
    if (press.current && !press.current.fired) {
      clearTimeout(press.current.timer);
      press.current = null;
    }
  }

  function longPress(key: string) {
    return {
      onPointerDown: (e: ReactPointerEvent) => {
        if (e.pointerType === 'mouse') return;
        endPress();
        const timer = window.setTimeout(() => {
          if (press.current) press.current.fired = true;
          setRevealed(key);
          navigator.vibrate?.(10);
        }, 450);
        press.current = { x: e.clientX, y: e.clientY, timer, fired: false };
      },
      onPointerMove: (e: ReactPointerEvent) => {
        const p = press.current;
        if (p && !p.fired && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 8) endPress();
      },
      onPointerUp: endPress,
      onPointerCancel: endPress,
      onContextMenu: (e: { preventDefault: () => void }) => { if (press.current) e.preventDefault(); },
    };
  }

  function pressed() {
    if (!press.current?.fired) return false;
    press.current = null;
    return true;
  }

  function listHeading(label: 'Riwayat' | 'Bookmark') {
    const saved = label === 'Bookmark';
    const Icon = saved ? Bookmark : History;
    const expanded = saved ? showBookmarks : showHistory;
    const toggle = saved ? setShowBookmarks : setShowHistory;
    return (
      <button
          type="button"
          onClick={() => { setRevealed(null); toggle(v => !v); }}
          aria-expanded={expanded}
          className="sb-head is-button"
        >
          <Icon size={18} aria-hidden="true" />
          <span>{label}</span>
          {saved && isOffline && <span className="offline-pill"><WifiOff size={12} /> offline</span>}
          <ChevronRight size={16} aria-hidden="true" className={cn("sb-chevron transition-transform duration-200", expanded && "rotate-90")} />
      </button>
    );
  }

  const SIDEBAR_W = isMobile ? 300 : 276;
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
        onKeyDown={e => {
          if (e.key === 'Escape' && revealed) {
            e.stopPropagation();
            setRevealed(null);
          }
        }}
        initial={false}
        animate={
          isMobile
            ? { x: isCollapsed ? -SIDEBAR_W : 0, width: SIDEBAR_W }
            : { x: 0, width: isCollapsed ? 0 : SIDEBAR_W }
        }
        transition={{ duration: 0.25, ease: [0.4, 0, 0.2, 1] }}
        className={cn(
          "sidebar-font bg-[var(--bg-sidebar)] flex flex-col z-20 overflow-hidden border-r border-[var(--border-main)]",
          isMobile ? cn("absolute top-0 left-0 h-full", !isCollapsed && "sidebar-drawer") : "relative shrink-0 h-full"
        )}
      >
        <div style={{ width: SIDEBAR_W }} className="flex flex-col h-full">

          <div className="sidebar-header flex items-center justify-between pl-5 pr-2 pb-2 shrink-0">
            <img
              src={theme === 'dark' ? '/hexindo-wordmark-3d-dark-v2.webp' : '/hexindo-wordmark-3d-light-v2.webp'}
              alt="Hexindo"
              width={458}
              height={88}
              className="sidebar-wordmark"
            />
            <div className="flex items-center gap-1">
              {installed && (
                <button type="button" onClick={onRefresh} aria-label="Muat ulang aplikasi" title="Muat ulang aplikasi" disabled={refreshing}>
                  <RotateCw size={18} className={refreshing ? 'animate-spin' : ''} />
                </button>
              )}
              {onThemeToggle && (
                <button
                  onClick={onThemeToggle}
                  aria-label={theme === 'dark' ? 'Tema terang' : 'Tema gelap'}
                >
                  {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
                </button>
              )}
              <button
                onClick={onToggle}
                aria-label="Tutup sidebar"
              >
                {isMobile ? <X size={20} /> : <PanelLeft size={18} />}
              </button>
            </div>
          </div>

          <div className="sb-content flex flex-col flex-1 min-h-0">
            <div className="sb-actions shrink-0">
              <button type="button" onClick={() => { setRevealed(null); onNewChat(); if (isMobile) onToggle(); }} className="sb-row sb-new-chat" aria-label="Chat baru">
                <SquarePen className="sb-new-icon" size={18} aria-hidden="true" />
                <span>Chat baru</span>
              </button>
              <div className="sb-unit-selector">
                <p className="sb-head"><Layers size={18} aria-hidden="true" /><span>Model unit</span></p>
                <button type="button" className="sb-row unit-selector-trigger" onClick={e => onOpenModels(e.currentTarget)}
                  aria-haspopup="dialog" aria-expanded={modelsOpen}>
                  {family && <UnitIcon family={family.kind} width={40} />}
                  <span className="unit-selector-name">
                    <strong className="sb-unit truncate">{selectedModel}</strong>{' '}
                    <span>{family?.type}</span>
                    <span className="sr-only">, ganti unit</span>
                  </span>
                  <ChevronsUpDown size={16} aria-hidden="true" />
                </button>
              </div>
            </div>

            {pocketItems.length > 0 && (
              <div className="sb-saved shrink-0 px-2">
                {listHeading('Bookmark')}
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
                          <div key={item.id} className={cn("sb-list-row", revealed === 'b:' + item.id && "is-revealed")}>
                            <button
                              {...longPress('b:' + item.id)}
                              onClick={() => { if (pressed()) return; setRevealed(null); onOpenPocketItem?.(item); if (isMobile) onToggle(); }}
                              className="sb-bookmark-row w-full text-left rounded-[9px] transition-colors group/pbtn"
                            >
                              <span className="block truncate text-[13.5px] text-[var(--text-secondary)] group-hover/pbtn:text-[var(--text-primary)] transition-colors">
                                {pocketPreview(item.answer) || '(kosong)'}
                              </span>
                            </button>
                            {onDeletePocketItem && (
                              <button type="button" className="history-delete"
                                onClick={() => { setRevealed(null); onDeletePocketItem(item.id); }}
                                aria-label={'Hapus dari Bookmark ' + pocketPreview(item.answer)}
                                title="Hapus"
                              >
                                <Trash2 size={16} />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </m.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            <div className="sb-history-head shrink-0 px-2">
              {listHeading('Riwayat')}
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
                    ) : (
                      <div className="sb-history-list space-y-0.5 flex-1 min-h-0 overflow-y-auto overscroll-contain scrollbar-hide" role="region" aria-label="Daftar riwayat">
                        {sessions.map(session => {
                          const isActive = session.id === currentSessionId;
                          return (
                            <div key={session.id} className={cn("sb-list-row", revealed === 's:' + session.id && "is-revealed")}>
                              <button
                                {...longPress('s:' + session.id)}
                                aria-current={isActive ? "page" : undefined}
                                onClick={() => { if (pressed()) return; setRevealed(null); onSelectSession(session.id); if (isMobile) onToggle(); }}
                                className="history-entry"
                              >
                                <span className="history-copy">
                                  <span className="history-title" title={session.title}>{session.title}</span>
                                  <span className="history-meta">{session.model}</span>
                                </span>
                              </button>
                              <button type="button" className="history-delete"
                                onClick={() => { setRevealed(null); onDeleteSession(session.id); }}
                                aria-label={"Hapus percakapan " + session.title}
                                title="Hapus"
                              >
                                <Trash2 size={16} />
                              </button>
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
                <span className="sb-account flex-1 min-w-0 truncate text-left">
                  {user?.displayName || 'Operator'}
                  <span className="block truncate text-[var(--text-muted)]">{user?.role || 'Field Technician'}</span>
                </span>
                <ChevronsUpDown size={16} className="sb-chevron" />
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
