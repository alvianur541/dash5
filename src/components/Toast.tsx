import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { m, AnimatePresence } from 'motion/react';
import { Check, CircleAlert } from 'lucide-react';

type ToastKind = 'success' | 'error';
const ToastCtx = createContext<(msg: string, kind?: ToastKind) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<{ text: string; kind: ToastKind } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((text: string, kind: ToastKind = 'success') => {
    setMsg({ text, kind });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(null), 1600);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div className="toast-layer">
      <AnimatePresence>
        {msg && (
          <m.div
            key="toast"
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ duration: 0.16 }}
            className="app-toast"
            role="status"
          >
            {msg.kind === 'error' ? <CircleAlert size={14} /> : <Check size={13} />}
            <span>{msg.text}</span>
          </m.div>
        )}
      </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);
