import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Sidebar } from './components/Sidebar';
import { ChatWindow } from './components/ChatWindow';
import { MessageInput } from './components/MessageInput';
import { LiveBar } from './components/LiveVoice';
import { LoginPage } from './components/LoginPage';
import { PocketModal } from './components/PocketModal';
import { ConfirmDialog } from './components/ConfirmDialog';
import { ModelSheet } from './components/ModelSheet';
import { StatusBanner } from './components/StatusBanner';
import { UnitModel } from './types';
import { AlertCircle, Loader2, Menu, SquarePen, Sun, Moon, WifiOff, Wifi, RotateCw, ChevronDown } from 'lucide-react';
import { m, AnimatePresence, useReducedMotion, type Variants, type TargetAndTransition } from 'motion/react';
import { getGreeting } from './lib/greeting';
import { UnitIcon, UnitPhotoFilter, unitFamily, usesFamilyPhoto } from './components/UnitIcons';
import { revealOrigin, clearRevealOrigin, lingkaran, type RevealOrigin } from './lib/revealOrigin';
import { useAuth } from './components/AuthProvider';
import { useNetwork } from './hooks/useNetwork';
import { useTheme } from './hooks/useTheme';
import { usePocket } from './hooks/usePocket';
import { useInputBarHeight } from './hooks/useInputBarHeight';
import { useSwipeSidebar } from './hooks/useSwipeSidebar';
import { useAppRefresh } from './hooks/useAppRefresh';
import { useChat } from './hooks/useChat';
import { useModelSwitch } from './hooks/useModelSwitch';
import { useLiveVoice } from './hooks/useLiveVoice';

const SCREEN_EASE = [0.22, 1, 0.36, 1] as const;
const REVEAL_EASE = [0.65, 0, 0.35, 1] as const;
type Arah = RevealOrigin | null;

const appLayer: Variants = {
  hidden: (o: Arah): TargetAndTransition => o ? { clipPath: lingkaran(o, 0) } : { opacity: 0, scale: 0.985, filter: 'blur(6px)' },
  show: (o: Arah): TargetAndTransition => o
    ? { clipPath: lingkaran(o, o.r), transition: { duration: 0.72, ease: REVEAL_EASE }, transitionEnd: { clipPath: 'none' } }
    : { opacity: 1, scale: 1, filter: 'blur(0px)', transition: { duration: 0.5, ease: SCREEN_EASE }, transitionEnd: { filter: 'none' } },
  exit: (o: Arah): TargetAndTransition => o
    ? { clipPath: [lingkaran(o, o.r), lingkaran(o, 0)], transition: { duration: 0.62, ease: REVEAL_EASE } }
    : { opacity: 0, scale: 0.97, filter: 'blur(8px)', transition: { duration: 0.34, ease: SCREEN_EASE } },
};

const loginLayer: Variants = {
  exit: (o: Arah): TargetAndTransition => o
    ? { opacity: 0, transition: { delay: 0.62, duration: 0.12 } }
    : { opacity: 0, scale: 1.04, filter: 'blur(10px)', transition: { duration: 0.36, ease: SCREEN_EASE } },
};

const UNIT_FLASH_MS = 1500;

const LIVE_ENABLED = import.meta.env?.VITE_LIVE_VOICE_ENABLED === 'true';

export default function App() {
  const { user, loading: authLoading } = useAuth();
  const { isOnline, showOffline, showBackOnline } = useNetwork();
  const { theme, toggle: toggleTheme } = useTheme();
  const {
    selectedModel, setSelectedModel,
    messages, isTyping, isStreaming, error, setError, agentEvents,
    sessionList, currentSessionId, loadingSession,
    deleteConfirmId, setDeleteConfirmId, deleteAllConfirm, setDeleteAllConfirm,
    mountedRef, messagesRef, lastSentRef,
    stopStreaming, startNewSession, handleSelectSession,
    confirmDelete, confirmDeleteAll, handleSendMessage, retryLast,
    liveUpsert, livePersist,
  } = useChat(user, isOnline);

  const onLiveEnd = useCallback((err?: string) => { livePersist(); if (err) setError(err); }, [livePersist, setError]);
  const { phase: livePhase, active: liveActive, allowed: liveAllowed, start: liveStart, stop: liveStop, interrupt: liveInterrupt } = useLiveVoice(user?.uid, selectedModel, liveUpsert, livePersist, onLiveEnd, () => messagesRef.current);
  const startLive = useCallback(() => { setError(null); void liveStart(); }, [liveStart, setError]);
  const newChat = useCallback(() => { liveStop(); startNewSession(); }, [liveStop, startNewSession]);
  const selectSession = useCallback((id: string) => { liveStop(); return handleSelectSession(id); }, [liveStop, handleSelectSession]);
  useEffect(() => () => liveStop(), [user?.uid, liveStop]);

  const unitTrigger = useRef<HTMLButtonElement>(null);
  const [unitFlash, setUnitFlash] = useState<{ model: UnitModel; n: number } | null>(null);
  useEffect(() => {
    if (!unitFlash) return;
    const t = setTimeout(() => setUnitFlash(null), UNIT_FLASH_MS);
    return () => clearTimeout(t);
  }, [unitFlash]);

  const onSwitchUnit = useCallback((model: UnitModel) => {
    liveStop();
    setSelectedModel(model);
    startNewSession();
    setUnitFlash({ model, n: Date.now() });
  }, [liveStop, setSelectedModel, startNewSession]);

  const { modelSheet, setModelSheet, switchConfirm, setSwitchConfirm, handleSelectModel, confirmSwitch } =
    useModelSwitch({ selected: selectedModel, hasMessages: messages.length > 0, onSwitch: onSwitchUnit });

  function openModels(button: HTMLButtonElement) {
    unitTrigger.current = button;
    setModelSheet(true);
  }

  const { isCollapsed: isSidebarCollapsed, setIsCollapsed: setIsSidebarCollapsed, onTouchStart, onTouchEnd } = useSwipeSidebar();
  const { isRefreshing, refresh: handleRefresh } = useAppRefresh();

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
            <Loader2 className="w-10 h-10 text-[var(--accent-main)] animate-spin" />
          </m.div>
        ) : !user ? (
          <m.div key="login" className="screen-layer is-login bg-[var(--bg-app)]" variants={loginLayer} exit="exit">
            <LoginPage theme={theme} onThemeToggle={toggleTheme} />
          </m.div>
        ) : (
          <m.div key={`app-${user.uid}`} className="screen-layer is-app screen-app"
            custom={arah} variants={appLayer} initial="hidden" animate="show" exit="exit">
            {renderApp(user.uid, (user.displayName || 'Operator').split(' ')[0])}
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );

  function renderApp(userUid: string, userName: string) {
  const welcome = !messages.length && !isTyping && !loadingSession;
  return (
    <>
    <div className="relative flex h-full overflow-hidden transition-colors duration-400 bg-[var(--bg-app)] text-[var(--text-primary)]">
      <UnitPhotoFilter />
      <Sidebar
        selectedModel={selectedModel}
        modelsOpen={modelSheet}
        onOpenModels={openModels}
        onNewChat={newChat}
        sessions={sessionList}
        currentSessionId={currentSessionId}
        onSelectSession={selectSession}
        onDeleteSession={setDeleteConfirmId}
        onDeleteAllSessions={() => setDeleteAllConfirm(true)}
        isCollapsed={isSidebarCollapsed}
        onToggle={() => setIsSidebarCollapsed(v => !v)}
        theme={theme}
        onThemeToggle={toggleTheme}
        pocketItems={pocket.pocket}
        onOpenPocketItem={pocket.setPocketView}
        onDeletePocketItem={pocket.remove}
        isOffline={!isOnline}
      />

      <main ref={mainRef} className="flex-1 flex flex-col overflow-hidden min-w-0 relative" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <AnimatePresence>
          {isSidebarCollapsed && (
            <m.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transitionEnd: { willChange: 'auto' } }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="shrink-0 topbar-native"
            >
              <div className="flex items-center gap-1">
                <button onClick={() => setIsSidebarCollapsed(false)} className="topbar-hamburger" aria-label="Buka sidebar">
                  <Menu size={18} />
                </button>
                <button onClick={handleRefresh} className="topbar-hamburger" aria-label="Refresh aplikasi (ambil versi terbaru)" disabled={isRefreshing}>
                  <RotateCw size={16} className={isRefreshing ? 'animate-spin' : ''} />
                </button>
              </div>
              <button className="topbar-center" onClick={e => openModels(e.currentTarget)} aria-label={`Ganti unit, ${selectedModel}`} aria-haspopup="dialog" aria-expanded={modelSheet}>
                <UnitIcon model={selectedModel} width={26} />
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
              <div className="flex items-center gap-2">
                <button onClick={toggleTheme} className="topbar-hamburger" aria-label={theme === 'dark' ? 'Tema terang' : 'Tema gelap'}>
                  {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
                </button>
                <button onClick={newChat} className="topbar-newchat" aria-label="Chat baru">
                  <SquarePen size={16} />
                </button>
              </div>
            </m.div>
          )}
        </AnimatePresence>
        {isSidebarCollapsed && <div className="topbar-spacer" aria-hidden="true" />}

        <AnimatePresence>
          {unitFlash && (
            <m.div key={unitFlash.n} role="status" aria-live="polite"
              className={`unit-flash${isSidebarCollapsed ? ' has-topbar' : ''}`}
              initial={{ opacity: 0, y: -14, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.97, transition: { duration: 0.22, ease: SCREEN_EASE } }}
              transition={{ type: 'spring', stiffness: 460, damping: 30 }}>
              <m.span className="unit-flash-icon"
                initial={{ rotate: -12, scale: 0.6 }} animate={{ rotate: 0, scale: 1 }}
                transition={{ type: 'spring', stiffness: 380, damping: 14, delay: 0.06 }}>
                <UnitIcon model={unitFlash.model} width={26} />
              </m.span>
              <span className="unit-flash-text">
                <span className="unit-flash-label">Unit aktif</span>
                <strong className="unit-flash-model">{unitFlash.model}</strong>
              </span>
            </m.div>
          )}
        </AnimatePresence>

        <StatusBanner id="offline" show={showOffline} tone="warn" icon={<WifiOff size={13} />}
          action={<span className="status-pulse w-2 h-2 rounded-full bg-amber-400 shrink-0" />}>
          <strong className="font-semibold">Sinyal hilang</strong> — Riwayat tersedia. Chat aktif kembali saat sinyal pulih.
        </StatusBanner>
        <StatusBanner id="online" show={showBackOnline} tone="ok" icon={<Wifi size={13} />}>
          <strong className="font-semibold">Sinyal kembali</strong> — Koneksi aktif, siap bertanya lagi.
        </StatusBanner>

        <StatusBanner id="error" show={!!error} tone="error" icon={<AlertCircle size={15} />}
          action={<div className="flex items-center gap-3">
            {lastSentRef.current && !isTyping && !isStreaming && (
              <button onClick={() => { setError(null); retryLast(); }} className="font-semibold">Kirim ulang</button>
            )}
            <button onClick={() => setError(null)} className="opacity-70 hover:opacity-100">Tutup</button>
          </div>}>
          {error}
        </StatusBanner>

        {!welcome && <ChatWindow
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
        />}

        {welcome && (
          <section className="welcome-stage" aria-labelledby="welcome-title">
            <header className="welcome-header">
              <UnitIcon model={selectedModel} width={224} />
              {usesFamilyPhoto(selectedModel) && <span className="unit-photo-caption">Foto kategori {unitFamily(selectedModel)?.type}</span>}
              <h1 id="welcome-title">{getGreeting({ name: userName })}</h1>
              <p className="welcome-unit"><strong>{selectedModel}</strong><span>{unitFamily(selectedModel)?.type}</span></p>
            </header>
          </section>
        )}

        <div ref={inputBarRef} className="input-bar-float">
          {liveActive ? (
            <LiveBar phase={livePhase} unit={selectedModel} onStop={liveStop} onInterrupt={liveInterrupt} />
          ) : (
            <MessageInput
              key={userUid}
              welcome={welcome}
              onSendMessage={handleSendMessage}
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

      <PocketModal item={pocket.pocketView} onClose={() => pocket.setPocketView(null)} onDelete={pocket.remove} />

      <ModelSheet open={modelSheet} trigger={unitTrigger} selected={selectedModel} onClose={() => setModelSheet(false)}
        onSelect={model => {
          handleSelectModel(model);
          if (window.innerWidth < 768) setIsSidebarCollapsed(true);
        }} />

      <ConfirmDialog
        open={!!switchConfirm}
        title={`Ganti ke ${switchConfirm}?`}
        body={`Chat ini tetap tersimpan di riwayat. Percakapan baru dimulai untuk unit ${switchConfirm}.`}
        confirmLabel="Ganti unit"
        onConfirm={confirmSwitch}
        onCancel={() => setSwitchConfirm(null)}
      />
      <ConfirmDialog
        open={deleteAllConfirm}
        title="Hapus semua riwayat?"
        body="Seluruh riwayat hilang dari akunmu dan tidak bisa dikembalikan. Data percakapan tetap disimpan Hexindo untuk peningkatan layanan."
        confirmLabel="Hapus Semua"
        danger
        onConfirm={confirmDeleteAll}
        onCancel={() => setDeleteAllConfirm(false)}
      />
      <ConfirmDialog
        open={!!deleteConfirmId}
        title="Hapus percakapan?"
        body="Percakapan hilang dari riwayatmu dan tidak bisa dikembalikan. Datanya tetap disimpan Hexindo untuk peningkatan layanan."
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
