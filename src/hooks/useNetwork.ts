import { useEffect, useState } from 'react';

const BACK_MS = 3500;

export function useNetwork() {
  const [state, setState] = useState(() => ({ isOnline: navigator.onLine, drops: navigator.onLine ? 0 : 1, back: false }));

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const handleOffline = () => {
      clearTimeout(timer);
      setState(s => (s.isOnline ? { isOnline: false, drops: s.drops + 1, back: false } : s));
    };
    const handleOnline = () => {
      clearTimeout(timer);
      setState(s => (s.isOnline ? s : { ...s, isOnline: true, back: true }));
      timer = setTimeout(() => setState(s => (s.back ? { ...s, back: false } : s)), BACK_MS);
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      clearTimeout(timer);
    };
  }, []);

  return state;
}
