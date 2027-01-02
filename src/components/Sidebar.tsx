
import { memo, useCallback, useState, useEffect, useMemo, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { UnitModel, SessionMeta } from '../types';
import { cn } from '../lib/utils';
import { PanelLeft, SquarePen, RotateCw, LogOut, ChevronsUpDown, ChevronRight, Trash2, X, KeyRound, HelpCircle, UserCheck, Sun, Moon, Bookmark, History, Layers, Search, WifiOff } from 'lucide-react';
import { setRevealOrigin } from '../lib/revealOrigin';
import { unitFamily, UnitIcon } from './UnitIcons';
import { isStandalone } from '../lib/standalone';
import { cariRiwayat, kelompokRiwayat } from '../lib/riwayat';
import { PocketItem } from '../services/storage';
import { SupportModal } from './SupportModal';
import { ChangePasswordDialog } from './ChangePasswordDialog';
import { AccountsDialog } from './AccountsDialog';
import { useAkunGmail } from '../hooks/useAkunGmail';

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
  onPendaftar?: (jumlah: number) => void;
}

export const Sidebar = memo(function Sidebar({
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
  onPendaftar,
}: SidebarProps) {
  const { user: authUser, logout } = useAuth();
  const lastUser = useRef(authUser);
  if (authUser) lastUser.current = authUser;
  const user = authUser ?? lastUser.current;
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showChangePw, setShowChangePw] = useState(false);
  const pengelola = !!user?.pengelola;
  const [showAccounts, setShowAccounts] = useState(() => pengelola && new URLSearchParams(window.location.search).has('akun'));
  const akunGmail = useAkunGmail(pengelola);
  const muatAkun = akunGmail.muat;
  const closeAccounts = useCallback(() => setShowAccounts(false), []);
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < 768);
  const [showHistory, setShowHistory] = useState(true);
  const [query, setQuery] = useState('');
  const groups = useMemo(() => kelompokRiwayat(cariRiwayat(sessions, query)), [sessions, query]);
  const [showBookmarks, setShowBookmarks] = useState(false);
  const [revealed, setRevealed] = useState<string | null>(null);
  const press = useRef<{ x: number; y: number; timer: number; fired: boolean } | null>(null);
  const [showSupport, setShowSupport] = useState(false);
  const [installed] = useState(isStandalone);
  const userMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (showUserMenu) void muatAkun(); }, [showUserMenu, muatAkun]);
  useEffect(() => { onPendaftar?.(akunGmail.menunggu); }, [onPendaftar, akunGmail.menunggu]);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('akun')) window.history.replaceState(window.history.state, '', window.location.pathname);
  }, []);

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
    if (isCollapsed) { setRevealed(null); setQuery(''); }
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
        <ChevronRight size={18} aria-hidden="true" className={cn("sb-chevron", expanded && "rotate-90")} />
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
            role="button"
            aria-label="Tutup sidebar"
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

          <div className="sidebar-header shrink-0">
            <img
              src="/landcros-logo-v1.svg"
              alt="LANDCROS"
              width={1167}
              height={259}
              className="sidebar-wordmark"
            />
            <div className="sb-header-actions">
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
                  {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
                </button>
              )}
              {!isMobile && (
                <button onClick={onToggle} aria-label="Tutup sidebar">
                  <PanelLeft size={18} />
                </button>
              )}
            </div>
          </div>

          <div className="sb-content flex-1 min-h-0">
            <div className="sb-group shrink-0">
              <button type="button" onClick={() => { setRevealed(null); onNewChat(); if (isMobile) onToggle(); }} className="sb-row sb-new-chat" aria-label="Chat baru">
                <SquarePen className="sb-new-icon" size={18} aria-hidden="true" />
                <span>Chat baru</span>
              </button>
            </div>
            <div className="sb-group sb-unit-selector shrink-0">
              <p className="sb-head"><Layers size={18} aria-hidden="true" /><span>Model unit</span></p>
              <button type="button" className="sb-row unit-selector-trigger" onClick={e => onOpenModels(e.currentTarget)}
                aria-haspopup="dialog" aria-expanded={modelsOpen}>
                <UnitIcon model={selectedModel} width={40} />
                <span className="unit-selector-name">
                  <strong className="sb-unit truncate">{selectedModel}</strong>{' '}
                  <span>{family?.type}</span>
                  <span className="sr-only">, ganti unit</span>
                </span>
                <ChevronsUpDown size={18} aria-hidden="true" />
              </button>
            </div>

            {pocketItems.length > 0 && (
              <div className="sb-group sb-saved shrink-0">
                {listHeading('Bookmark')}
                <AnimatePresence initial={false}>
                  {showBookmarks && (
                    <m.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0, transition: { duration: 0.15, ease: [0.32, 0.72, 0, 1] } }}
                      transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="sb-bookmarks overflow-y-auto overscroll-contain scrollbar-hide">
                        {pocketItems.map(item => (
                          <div key={item.id} className={cn("sb-list-row", revealed === 'b:' + item.id && "is-revealed")}>
                            <button
                              {...longPress('b:' + item.id)}
                              onClick={() => { if (pressed()) return; setRevealed(null); onOpenPocketItem?.(item); if (isMobile) onToggle(); }}
                              className="sb-bookmark-row"
                            >
                              <span className="history-title">
                                {pocketPreview(item.answer) || '(kosong)'}
                              </span>
                            </button>
                            {onDeletePocketItem && (
                              <button type="button" className="history-delete"
                                onClick={() => { setRevealed(null); onDeletePocketItem(item.id); }}
                                aria-label={'Hapus dari Bookmark ' + pocketPreview(item.answer)}
                                title="Hapus"
                              >
                                <Trash2 size={18} />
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

            <div className="sb-group sb-history flex-1 min-h-0">
              {listHeading('Riwayat')}
              <div className="flex-1 min-h-0">
                <AnimatePresence initial={false}>
                  {showHistory && (
                    <m.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0, transition: { duration: 0.15 } }}
                      transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
                      className="flex h-full flex-col"
                    >
                      {sessions.length === 0 ? (
                        <p className="sb-empty">Belum ada percakapan</p>
                      ) : (
                        <>
                        <div className="sb-search" role="search">
                          <Search size={18} aria-hidden="true" />
                          <input type="text" inputMode="search" enterKeyHint="search" autoComplete="off" spellCheck={false}
                            value={query} onChange={e => { setRevealed(null); setQuery(e.target.value); }}
                            onKeyDown={e => {
                              if (e.key === 'Enter') e.currentTarget.blur();
                              if (e.key === 'Escape' && query) { e.stopPropagation(); setQuery(''); }
                            }}
                            placeholder="Cari riwayat" aria-label="Cari riwayat" />
                          {query && (
                            <button type="button" onClick={() => setQuery('')} aria-label="Hapus pencarian"><X size={16} /></button>
                          )}
                        </div>
                        <div className="sb-history-list flex-1 min-h-0 overflow-y-auto overscroll-contain scrollbar-hide" role="region" aria-label="Daftar riwayat">
                          {groups.length === 0 && <p className="sb-empty" role="status">Tidak ada riwayat yang cocok. Coba kata lain atau nama unit.</p>}
                          {groups.map(group => (
                          <section key={group.label} aria-label={group.label}>
                          <h3 className="sb-day">{group.label}</h3>
                          {group.items.map(session => {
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
                                    <span className="history-unit">{session.model}</span>
                                  </span>
                                </button>
                                <button type="button" className="history-delete"
                                  onClick={() => { setRevealed(null); onDeleteSession(session.id); }}
                                  aria-label={"Hapus percakapan " + session.title}
                                  title="Hapus"
                                >
                                  <Trash2 size={18} />
                                </button>
                              </div>
                            );
                          })}
                          </section>
                          ))}
                        </div>
                        </>
                      )}
                    </m.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>

          <div className="sidebar-footer shrink-0 sidebar-footer-safe">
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
                {pengelola && akunGmail.menunggu > 0 && <span className="sb-count" aria-label={`${akunGmail.menunggu} pendaftaran menunggu`}>{akunGmail.menunggu}</span>}
                <ChevronsUpDown size={18} className="sb-chevron" />
              </button>

              <AnimatePresence>
                {showUserMenu && (
                  <m.div
                    initial={{ opacity: 0, y: 8, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.98 }}
                    transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
                    role="menu"
                    className="sb-menu"
                  >
                    {pengelola && (
                      <button role="menuitem" onClick={() => { setShowUserMenu(false); setShowAccounts(true); }} className="sb-row">
                        <UserCheck size={18} />
                        <span>Daftar Account</span>
                        {akunGmail.menunggu > 0 && <span className="sb-count" aria-label={`${akunGmail.menunggu} menunggu`}>{akunGmail.menunggu}</span>}
                      </button>
                    )}
                    <button
                      role="menuitem"
                      onClick={() => { setShowUserMenu(false); setShowChangePw(true); }}
                      disabled={user?.isDemoAccount}
                      title={user?.isDemoAccount ? 'Akun demo tidak bisa ubah password.' : undefined}
                      className="sb-row"
                    >
                      <KeyRound size={18} />
                      <span>Ganti Password</span>
                    </button>
                    {user?.isDemoAccount && (
                      <p className="sb-menu-note">Akun demo tidak bisa ubah password.</p>
                    )}
                    <button
                      role="menuitem"
                      onClick={() => { setShowUserMenu(false); setShowSupport(true); }}
                      className="sb-row"
                    >
                      <HelpCircle size={18} />
                      <span>Pusat Bantuan</span>
                    </button>
                    <button
                      role="menuitem"
                      onClick={() => { setShowUserMenu(false); onDeleteAllSessions(); }}
                      className="sb-row sb-danger"
                    >
                      <Trash2 size={18} />
                      <span>Hapus Semua Riwayat</span>
                    </button>
                    <button
                      role="menuitem"
                      onClick={e => { setRevealOrigin(e.currentTarget); setShowUserMenu(false); logout(); }}
                      className="sb-row"
                    >
                      <LogOut size={18} />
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
      {pengelola && <AccountsDialog open={showAccounts} onClose={closeAccounts} data={akunGmail} />}
      <ChangePasswordDialog open={showChangePw} onClose={() => setShowChangePw(false)} />
    </>
  );
});
