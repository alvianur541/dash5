import { useEffect, useRef } from 'react';

type Watcher = { onclose: (() => void) | null; destroy: () => void };
type WatcherCtor = new () => Watcher;

export function useBackClose(open: boolean, onClose: () => void): void {
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });
  useEffect(() => {
    const Ctor = (window as unknown as { CloseWatcher?: WatcherCtor }).CloseWatcher;
    if (!open || !Ctor || !/Android/i.test(navigator.userAgent)) return;
    let watcher: Watcher;
    try { watcher = new Ctor(); } catch { return; }
    watcher.onclose = () => closeRef.current();
    return () => { watcher.onclose = null; watcher.destroy(); };
  }, [open]);
}
