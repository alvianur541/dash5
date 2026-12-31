import { useEffect, useState } from 'react';
import { m, AnimatePresence } from 'motion/react';
import { CircleAlert, Info, LogIn, Wifi, WifiOff } from 'lucide-react';
import type { Notice } from '../lib/notice';

const TONE_ICON = { error: CircleAlert, warn: CircleAlert, ok: Wifi, info: Info };
const HIDE_MS = 4500;

const isSignal = (key: string) => /^(offline|online)-/.test(key);

export function NoticeCard({ notice }: { notice: Notice }) {
  const { key, tone, title, scope } = notice;
  const Icon = key.startsWith('offline') || scope === 'offline' ? WifiOff : key === 'sesi' ? LogIn : TONE_ICON[tone];
  return (
    <div className="notice" data-tone={tone} role={tone === 'error' ? 'alert' : 'status'}>
      <span className="notice-icon"><Icon size={15} strokeWidth={2.4} aria-hidden="true" /></span>
      <span>{title}</span>
    </div>
  );
}

export function StatusNotice({ notice, onClear }: { notice: Notice | null; onClear: () => void }) {
  const [hidden, setHidden] = useState<string | null>(null);
  const key = notice?.key;

  useEffect(() => {
    if (!key) return;
    const timer = setTimeout(() => { if (isSignal(key)) setHidden(key); else onClear(); }, HIDE_MS);
    return () => clearTimeout(timer);
  }, [key, onClear]);

  return (
    <div className="notice-layer">
      <AnimatePresence>
        {notice && notice.key !== hidden && (
          <m.div key={notice.key} className="notice-slot"
            initial={{ opacity: 0, y: -18, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.28, ease: [0.22, 1, 0.36, 1] } }}
            exit={{ opacity: 0, y: -14, scale: 0.94, transition: { duration: 0.18 } }}>
            <NoticeCard notice={notice} />
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
