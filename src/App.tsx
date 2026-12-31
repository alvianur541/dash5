import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fieldUI } from './lib/fieldUI';
import { Sidebar } from './components/Sidebar';
import { PartBoundary } from './components/ErrorBoundary';
import { MessageInput } from './components/MessageInput';
import { LiveBar } from './components/LiveVoice';
import { LoginPage } from './components/LoginPage';
import { ConfirmDialog } from './components/ConfirmDialog';
import { ModelSheet } from './components/ModelSheet';
import { StatusNotice } from './components/StatusNotice';
import { UnitModel } from './types';
import { Loader2, Menu, SquarePen, ChevronDown } from 'lucide-react';
import { m, AnimatePresence, useReducedMotion, type Variants, type TargetAndTransition } from 'motion/react';
import { UnitIcon } from './components/UnitIcons';
import { revealOrigin, clearRevealOrigin, lingkaran, type RevealOrigin } from './lib/revealOrigin';
import { useAuth } from './components/AuthProvider';
import { useNetwork } from './hooks/useNetwork';
import { useTheme } from './hooks/useTheme';
import { usePocket } from './hooks/usePocket';
import { useInputBarHeight } from './hooks/useInputBarHeight';
import { useSwipeSidebar } from './hooks/useSwipeSidebar';
import { useAppRefresh } from './hooks/useAppRefresh';
import { useBackClose } from './hooks/useBackClose';
import { useBusy } from './lib/appUpdate';
import { NEW_SIGNUP, pickNotice, textNotice } from './lib/notice';
import { useChat } from './hooks/useChat';
import { useModelSwitch } from './hooks/useModelSwitch';
import { useLiveVoice } from './hooks/useLiveVoice';

const ChatWindow = lazy(() => import('./components/ChatWindow').then(m => ({ default: m.ChatWindow })));
const PocketModal = lazy(() => import('./components/PocketModal').then(m => ({ default: m.PocketModal })));
const pending = <div role="status" className="flex-1 p-4 text-center">Memuat percakapan…</div>;

const SCREEN_EASE = [0.22, 1, 0.36, 1] as const;
const REVEAL_EASE = [0.65, 0, 0.35, 1] as const;
type Arah = RevealOrigin | null;

const appLayer: Variants = {
  hidden: (o: Arah): TargetAndTransition => o ? { clipPath: lingkaran(o, 0) } : { opacity: 0, scale: 0.985 },
  show: (o: Arah): TargetAndTransition => o
    ? { clipPath: lingkaran(o, o.r), transition: { duration: 0.72, ease: REVEAL_EASE }, transitionEnd: { clipPath: 'none' } }
    : { opacity: 1, scale: 1, transition: { duration: 0.5, ease: SCREEN_EASE } },
  exit: (o: Arah): TargetAndTransition => o
    ? { clipPath: [lingkaran(o, o.r), lingkaran(o, 0)], transition: { duration: 0.62, ease: REVEAL_EASE } }
    : { opacity: 0, scale: 0.97, filter: 'blur(8px)', transition: { duration: 0.34, ease: SCREEN_EASE } },
};

const loginLayer: Variants = {
  exit: (o: Arah): TargetAndTransition => o
    ? { opacity: 0, transition: { delay: 0.62, duration: 0.12 } }
    : { opacity: 0, scale: 1.04, filter: 'blur(10px)', transition: { duration: 0.36, ease: SCREEN_EASE } },
};

const LIVE_ENABLED = import.meta.env?.VITE_LIVE_VOICE_ENABLED === 'true';

export default function App() {
  const { user, loading: authLoading } = useAuth();
  const { isOnline, drops, back } = useNetwork();
  const { theme, toggle: toggleTheme } = useTheme();
  const {
    selectedModel, setSelectedModel,
    messages, isTyping, isStreaming, error, setError, agentEvents,
    sessionList, currentSessionId, loadingSession,
    deleteConfirmId, setDeleteConfirmId, deleteAllConfirm, setDeleteAllConfirm,
    mountedRef, messagesRef, lastSentRef,
    stopStreaming, startNewSession, handleSelectSession,
    confirmDelete, confirmDeleteAll, handleSendMessage,
    liveUpsert, livePersist, refreshSessions,
  } = useChat(user, isOnline);

  const onLiveEnd = useCallback((err?: string) => { livePersist(); if (err) setError(textNotice(err)); }, [livePersist, setError]);
  const { phase: livePhase, meterRef, active: liveActive, allowed: liveAllowed, start: liveStart, stop: liveStop } = useLiveVoice(user?.uid, selectedModel, liveUpsert, livePersist, onLiveEnd, () => messagesRef.current);
  const clearError = useCallback(() => setError(null), [setError]);
  const startLive = useCallback(() => { setError(null); void liveStart(); }, [liveStart, setError]);
  const newChat = useCallback(() => { liveStop(); startNewSession(); }, [liveStop, startNewSession]);
  const selectSession = useCallback((id: string) => { liveStop(); return handleSelectSession(id); }, [liveStop, handleSelectSession]);
  useEffect(() => () => liveStop(), [user?.uid, liveStop]);

  const unitTrigger = useRef<HTMLButtonElement>(null);

  const onSwitchUnit = useCallback((model: UnitModel) => {
    liveStop();
    setSelectedModel(model);
    startNewSession();
  }, [liveStop, setSelectedModel, startNewSession]);

  const { modelSheet, setModelSheet, switchConfirm, setSwitchConfirm, handleSelectModel, confirmSwitch } =
    useModelSwitch({ selected: selectedModel, hasMessages: messages.length > 0, onSwitch: onSwitchUnit });

  const openModels = useCallback((button: HTMLButtonElement) => {
    unitTrigger.current = button;
    setModelSheet(true);
  }, [setModelSheet]);

  const { isCollapsed: isSidebarCollapsed, setIsCollapsed: setIsSidebarCollapsed, onTouchStart, onTouchEnd } = useSwipeSidebar();
  useEffect(() => { if (!isSidebarCollapsed) refreshSessions(); }, [isSidebarCollapsed, refreshSessions]);
  useBackClose(!!user && !isSidebarCollapsed && window.innerWidth < 768, () => setIsSidebarCollapsed(true));
  const toggleSidebar = useCallback(() => setIsSidebarCollapsed(v => !v), [setIsSidebarCollapsed]);
  const askDeleteAll = useCallback(() => setDeleteAllConfirm(true), [setDeleteAllConfirm]);
  const { isRefreshing, refresh: handleRefresh } = useAppRefresh();
  useBusy('chat', !!user && (messages.length > 0 || isTyping || isStreaming || loadingSession || liveActive));

  const [pendaftar, setPendaftar] = useState(0);
  const pendaftarLalu = useRef(0);
  const onPendaftar = useCallback((jumlah: number) => {
    if (jumlah > pendaftarLalu.current) setError(NEW_SIGNUP);
    pendaftarLalu.current = jumlah;
    setPendaftar(jumlah);
  }, [setError]);

  const mainRef = useRef<HTMLElement | null>(null);
  const inputBarRef = useRef<HTMLDivElement | null>(null);

  const uid = user?.uid ?? null;
  const pocket = usePocket(uid, mountedRef);

  useInputBarHeight(inputBarRef, mainRef, user);

  const screen = authLoading ? 'loading' : user ? 'app' : 'login';
  const reduceMotion = useReducedMotion();
  const arah = useMemo<Arah>(
    () => (reduceMotion || screen === 'loading' ? null : revealOrigin(window.innerWidth, window.innerHeight)),
    [screen, reduceMotion],
  );
  useEffect(() => { clearRevealOrigin(); }, [screen]);

  return (
    <div className="screen-stage">
      <AnimatePresence initial={false} custom={arah}>
        {screen === 'loading' ? (
          <m.div key="loading" className="screen-layer flex items-center justify-center bg-[var(--bg-app)]"
            exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
            <Loader2 className="w-10 h-10 text-[var(--accent-ink)] animate-spin" />
          </m.div>
        ) : !user ? (
          <m.div key="login" className="screen-layer is-login bg-[var(--bg-app)]" variants={loginLayer} exit="exit">
            <LoginPage theme={theme} onThemeToggle={toggleTheme} />
          </m.div>
        ) : (
          <m.div key={`app-${user.uid}`} className="screen-layer is-app screen-app"
            custom={arah} variants={appLayer} initial="hidden" animate="show" exit="exit">
            {renderApp(user.uid, (user.displayName || '').trim().split(/\s+/)[0] || 'Operator')}
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );

  function renderApp(userUid: string, userName: string) {
  const welcome = !messages.length && !isTyping && !loadingSession;
  const notice = pickNotice({ online: isOnline, drops, back, error });
  return (
    <>
    <div className="relative flex h-full overflow-hidden transition-colors duration-400 bg-[var(--bg-app)] text-[var(--text-primary)]" data-field-ui={fieldUI || undefined}
      onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <Sidebar
        selectedModel={selectedModel}
        modelsOpen={modelSheet}
        onOpenModels={openModels}
        onNewChat={newChat}
        sessions={sessionList}
        currentSessionId={currentSessionId}
        onSelectSession={selectSession}
        onDeleteSession={setDeleteConfirmId}
        onDeleteAllSessions={askDeleteAll}
        isCollapsed={isSidebarCollapsed}
        onToggle={toggleSidebar}
        theme={theme}
        onThemeToggle={toggleTheme}
        onRefresh={handleRefresh}
        refreshing={isRefreshing}
        pocketItems={pocket.pocket}
        onOpenPocketItem={pocket.setPocketView}
        onDeletePocketItem={pocket.remove}
        isOffline={!isOnline}
        onPendaftar={onPendaftar}
      />

      <main ref={mainRef} className="flex-1 flex flex-col overflow-hidden min-w-0 relative">
        <div className="welcome-glow" data-on={(welcome && !liveActive) || undefined} aria-hidden="true" />
        <AnimatePresence>
          {isSidebarCollapsed && (
            <m.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transitionEnd: { willChange: 'auto' } }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="shrink-0 topbar-native"
            >
              <button onClick={() => setIsSidebarCollapsed(false)} className="topbar-hamburger" data-pendaftar={pendaftar > 0 || undefined} aria-label={pendaftar ? `Buka sidebar, ${pendaftar} pendaftaran menunggu` : 'Buka sidebar'}>
                <Menu size={21} />
              </button>
              <button className="topbar-center" onClick={e => openModels(e.currentTarget)} aria-label={`${selectedModel}, ganti unit`} aria-haspopup="dialog" aria-expanded={modelSheet}>
                <span className="topbar-model-slot">
                  <AnimatePresence mode="popLayout" initial={false}>
                    <m.span key={selectedModel} className="topbar-model-name"
                      initial={{ y: '90%', opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: '-90%', opacity: 0 }}
                      transition={{ type: 'spring', stiffness: 520, damping: 38 }}>
                      {selectedModel}
                    </m.span>
                  </AnimatePresence>
                </span>
                <ChevronDown size={14} className="text-[var(--text-muted)]" />
              </button>
              <button onClick={newChat} className="topbar-newchat" aria-label="Chat baru">
                <SquarePen size={19} />
              </button>
            </m.div>
          )}
        </AnimatePresence>
        {isSidebarCollapsed && <div className="topbar-spacer" aria-hidden="true" />}

        <StatusNotice notice={notice} onClear={clearError} />

        {!welcome && <PartBoundary fallback={<div role="alert" className="flex-1 p-4">Percakapan belum bisa ditampilkan. Muat ulang saat sinyal tersedia.</div>}>
          <Suspense fallback={pending}>
            <ChatWindow
              key={`${userUid}:${currentSessionId ?? "new"}`}
              messages={messages}
              isTyping={isTyping}
              isStreaming={isStreaming}
              selectedModel={selectedModel}
              pocketIds={pocket.pocketIds}
              onTogglePocket={id => pocket.toggle(id, messagesRef.current, selectedModel)}
              agentEvents={agentEvents}
              onResend={text => handleSendMessage(text)}
              loadingSession={loadingSession}
              showSteps={!liveActive}
            />
          </Suspense>
        </PartBoundary>}

        {welcome && (
          <section className="welcome-stage" aria-labelledby="welcome-title">
            <header className="welcome-header">
              <button type="button" className="welcome-swap" onClick={e => openModels(e.currentTarget)}
                aria-label={`Ganti unit, sekarang ${selectedModel}`} aria-haspopup="dialog" aria-expanded={modelSheet}>
                <UnitIcon key={selectedModel} model={selectedModel} width={224} priority />
              </button>
              <h1 id="welcome-title"><span>Hai {userName},</span> <span>apa yang perlu kita cek&nbsp;?</span></h1>
            </header>
          </section>
        )}

        <div ref={inputBarRef} className="input-bar-float">
          {liveActive ? (
            <LiveBar meterRef={meterRef} phase={livePhase} onStop={liveStop} />
          ) : (
            <MessageInput
              welcome={welcome}
              key={userUid}
              onSendMessage={handleSendMessage}
              restore={error?.retry ? lastSentRef.current : null}
              disabled={isTyping}
              selectedModel={selectedModel}
              isOffline={!isOnline}
              isStreaming={isTyping || isStreaming}
              onStop={stopStreaming}
              onLive={LIVE_ENABLED && liveAllowed ? startLive : undefined}
            />
          )}
        </div>
      </main>

      {pocket.pocketView && <PartBoundary fallback={<button className="table-modal" onClick={() => pocket.setPocketView(null)}>Bookmark belum tersedia. Tutup</button>}>
        <Suspense fallback={<div role="status" className="table-modal">Memuat bookmark…</div>}>
          <PocketModal item={pocket.pocketView} onClose={() => pocket.setPocketView(null)} onDelete={pocket.remove} />
        </Suspense>
      </PartBoundary>}

      <ModelSheet open={modelSheet} trigger={unitTrigger} selected={selectedModel} onClose={() => setModelSheet(false)}
        onSelect={model => {
          handleSelectModel(model);
          if (window.innerWidth < 768) setIsSidebarCollapsed(true);
        }} />

      <ConfirmDialog
        open={!!switchConfirm}
        title={`Ganti ke ${switchConfirm}?`}
        body="Chat ini tetap tersimpan di riwayat."
        confirmLabel="Ganti unit"
        onConfirm={confirmSwitch}
        onCancel={() => setSwitchConfirm(null)}
      />
      <ConfirmDialog
        open={deleteAllConfirm}
        title="Hapus semua riwayat?"
        body="Tidak bisa dikembalikan. Datanya tetap disimpan Hexindo."
        confirmLabel="Hapus Semua"
        danger
        onConfirm={confirmDeleteAll}
        onCancel={() => setDeleteAllConfirm(false)}
      />
      <ConfirmDialog
        open={!!deleteConfirmId}
        title="Hapus percakapan?"
        body="Tidak bisa dikembalikan. Datanya tetap disimpan Hexindo."
        confirmLabel="Hapus"
        danger
        onConfirm={confirmDelete}
        onCancel={() => setDeleteConfirmId(null)}
      />
    </div>
    </>
  );
  }
}
