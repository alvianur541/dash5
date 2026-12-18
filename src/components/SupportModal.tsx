
import { useState } from 'react';
import { isStandalone } from '../lib/standalone';
import { m, AnimatePresence } from 'motion/react';
import { X, Mail, MessageCircleQuestion, Download, Wrench, ExternalLink, Database, Loader2, CheckCircle2 } from 'lucide-react';
import { fetchDocumentCatalog, CatalogEntry } from '../services/supabase';
import { cn } from '../lib/utils';

interface SupportModalProps {
  open: boolean;
  onClose: () => void;
}

type Platform = 'ios' | 'android' | 'desktop';

const INSTALL_STEPS: Record<Platform, { label: string; steps: string[]; note: string }> = {
  ios: {
    label: 'iPhone / iPad',
    steps: [
      'Buka Dash5 di Safari.',
      'Pilih Bagikan → Tambah ke Layar Utama → Tambah.',
    ],
    note: 'Anda mungkin perlu masuk lagi saat pertama membuka aplikasi.',
  },
  android: {
    label: 'Android',
    steps: [
      'Buka Dash5 di Chrome.',
      'Ketuk ⋮ → Instal aplikasi atau Tambahkan ke layar utama.',
    ],
    note: 'Jika opsi instal tidak muncul, muat ulang halaman.',
  },
  desktop: {
    label: 'Laptop / PC',
    steps: [
      'Buka Dash5 di Chrome atau Edge.',
      'Klik ikon Instal di kolom alamat. Jika tidak ada, cari opsi instal di menu browser.',
    ],
    note: '',
  },
};

function detectPlatform(): Platform {
  const ua = navigator.userAgent;
  const iPadOS = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  if (/iPhone|iPad|iPod/.test(ua) || iPadOS) return 'ios';
  if (/Android/.test(ua)) return 'android';
  return 'desktop';
}

const isInstalled = isStandalone;

const FAQS = [
  {
    q: 'Apa yang bisa saya tanyakan?',
    a: 'Tanyakan kode gangguan, gejala, prosedur servis, spesifikasi, nomor part, atau harga. Harga mengacu ke Hexindoparts.com.',
  },
  {
    q: 'Bagaimana cara bertanya?',
    a: 'Pilih model unit, lalu sebutkan gejala dan kapan muncul. Contoh: “Boom turun sendiri saat mesin mati.”',
  },
  {
    q: 'Bisa kirim foto?',
    a: 'Bisa. Kirim satu foto yang jelas per pesan, misalnya foto kode di monitor atau label part.',
  },
  {
    q: 'Kapan jawaban perlu dicek lagi?',
    a: 'Jawaban AI bisa keliru. Sebelum bekerja, cocokkan torsi, tekanan, dan prosedur dengan manual unit.',
  },
  {
    q: 'Di mana riwayat chat saya?',
    a: 'Buka Riwayat dari menu. Gunakan akun yang sama untuk melihat riwayat di perangkat lain.',
  },
  {
    q: 'Tidak bisa masuk?',
    a: 'Jika lupa kata sandi atau akun belum terdaftar, hubungi admin lewat email di bawah.',
  },
];

function InstallGuide() {
  const [platform, setPlatform] = useState<Platform>(detectPlatform);
  const installed = isInstalled();
  const { steps, note } = INSTALL_STEPS[platform];

  return (
    <div className="space-y-2.5">
      {installed && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
          <CheckCircle2 size={14} className="text-emerald-500 shrink-0" />
          <span className="text-[12px] text-[var(--text-secondary)]">Aplikasi sudah terpasang.</span>
        </div>
      )}

      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)]">
        {(Object.keys(INSTALL_STEPS) as Platform[]).map(p => (
          <button
            key={p}
            onClick={() => setPlatform(p)}
            className={cn(
              'py-1.5 rounded-lg text-[11.5px] font-medium transition-colors',
              p === platform
                ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-sm'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            )}
          >
            {INSTALL_STEPS[p].label}
          </button>
        ))}
      </div>

      <ol className="space-y-1.5">
        {steps.map((text, i) => (
          <li key={i} className="flex items-start gap-3 px-3 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)]">
            <span className="w-5 h-5 rounded-full bg-[var(--accent-main)]/12 text-[var(--accent-ink)] text-[11px] font-bold flex items-center justify-center shrink-0">{i + 1}</span>
            <span className="text-[12.5px] text-[var(--text-secondary)] leading-snug">{text}</span>
          </li>
        ))}
      </ol>

      {note && <p className="text-[11.5px] text-[var(--text-muted)] leading-relaxed px-1">{note}</p>}
    </div>
  );
}

function CatalogPanel() {
  const [catalog, setCatalog] = useState<CatalogEntry[] | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    if (catalog !== null) return;
    setLoading(true);
    try {
      const data = await fetchDocumentCatalog();
      setCatalog(data);
    } finally {
      setLoading(false);
    }
  };

  const grouped = catalog
    ? catalog.reduce<Record<string, CatalogEntry[]>>((acc, entry) => {
        if (!acc[entry.model]) acc[entry.model] = [];
        acc[entry.model].push(entry);
        return acc;
      }, {})
    : null;

  return (
    <details
      className="group rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] overflow-hidden"
      onToggle={(e) => { if ((e.target as HTMLDetailsElement).open) load(); }}
    >
      <summary className="flex items-center justify-between px-3 py-2.5 cursor-pointer list-none select-none">
        <span className="text-[12.5px] font-medium text-[var(--text-primary)] pr-2 leading-snug">
          Dokumen per model unit
        </span>
        <span className="text-[var(--text-muted)] text-[11px] shrink-0 group-open:rotate-180 transition-transform duration-200">▾</span>
      </summary>
      <div className="px-3 pb-3 border-t border-[var(--border-main)] pt-2.5">
        <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed mb-2.5">
          Pilih model untuk melihat dokumen yang tersedia.
        </p>

        {loading && (
          <div className="flex items-center gap-2 py-2">
            <Loader2 size={13} className="animate-spin text-[var(--accent-ink)]" />
            <span className="text-[12px] text-[var(--text-muted)]">Memuat daftar dokumen...</span>
          </div>
        )}

        {grouped && (
          <div className="space-y-1.5 mt-1">
            {Object.entries(grouped)
              .sort(([a], [b]) => {
                const num = (s: string) => parseInt(s.match(/\d+/)?.[0] ?? '0', 10);
                return num(a) - num(b);
              })
              .map(([model, entries]) => (
              <details key={model} className="group/model rounded-lg border border-[var(--border-main)] overflow-hidden">
                <summary className="flex items-center justify-between px-3 py-1.5 bg-[var(--accent-main)]/6 cursor-pointer list-none select-none">
                  <div className="flex items-center gap-2">
                    <Database size={10} className="text-[var(--accent-ink)] shrink-0" />
                    <span className="text-[11.5px] font-bold text-[var(--accent-ink)] tracking-wide">{model}</span>
                  </div>
                  <span className="text-[var(--accent-ink)]/60 text-[10px] group-open/model:rotate-180 transition-transform duration-200">▾</span>
                </summary>
                <div className="divide-y divide-[var(--border-main)]">
                  {entries.sort((a, b) => a.kategori.localeCompare(b.kategori)).map(({ kategori }) => (
                    <div key={kategori} className="px-3 py-1.5 flex items-center gap-2">
                      <span className="w-1 h-1 rounded-full bg-[var(--text-muted)] shrink-0" />
                      <span className="text-[11.5px] text-[var(--text-secondary)] flex-1 min-w-0 truncate">
                        {kategori === 'CPM' ? 'Periodic Maintenance' : kategori.toLowerCase().replace(/\b\w/g, c => c.toUpperCase())}
                      </span>
                    </div>
                  ))}
                </div>
              </details>
            ))}
          </div>
        )}
      </div>
    </details>
  );
}

export function SupportModal({ open, onClose }: SupportModalProps) {
  return (
    <AnimatePresence>
      {open && (
        <m.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="vv-fill z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={onClose}
        >
          <m.div
            initial={{ opacity: 0, y: 32, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.32, 0.72, 0, 1] }}
            className="w-full sm:max-w-md bg-[var(--bg-card)] border border-[var(--border-main)]
                       rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden
                       sm:mx-4"
            style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
            onClick={e => e.stopPropagation()}
          >
            <div className="flex justify-center pt-3 pb-1 sm:hidden">
              <div className="w-9 h-1 rounded-full bg-[var(--border-main)]" />
            </div>

            <div className="flex items-center justify-between px-5 pt-3 sm:pt-5 pb-4 border-b border-[var(--border-main)]">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-[var(--accent-main)]/12 flex items-center justify-center shrink-0">
                  <MessageCircleQuestion size={16} className="text-[var(--accent-ink)]" />
                </div>
                <p className="text-[17px] font-heading font-semibold text-[var(--text-primary)]">Pusat Bantuan</p>
              </div>
              <button
                onClick={onClose}
                aria-label="Tutup Pusat Bantuan"
                className="p-1.5 rounded-lg hover:bg-white/8 text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
              >
                <X size={15} />
              </button>
            </div>

            <div className="px-4 sm:px-5 py-4 space-y-4 max-h-[72dvh] sm:max-h-[65vh] overflow-y-auto scrollbar-hide">

              <div>
                <div className="flex items-center gap-2 mb-2.5">
                  <Download size={12} className="text-[var(--text-muted)]" />
                  <p className="text-[10.5px] font-bold uppercase tracking-widest text-[var(--text-muted)]">Pasang aplikasi</p>
                </div>
                <InstallGuide />
              </div>

              <div>
                <div className="flex items-center gap-2 mb-2.5">
                  <Wrench size={12} className="text-[var(--text-muted)]" />
                  <p className="text-[10.5px] font-bold uppercase tracking-widest text-[var(--text-muted)]">Pertanyaan umum</p>
                </div>
                <div className="space-y-1.5">
                  {FAQS.map(({ q, a }) => (
                    <details
                      key={q}
                      className="group rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] overflow-hidden"
                    >
                      <summary className="flex items-center justify-between px-3 py-2.5 cursor-pointer list-none select-none">
                        <span className="text-[12.5px] font-medium text-[var(--text-primary)] pr-2 leading-snug">{q}</span>
                        <span className="text-[var(--text-muted)] text-[11px] shrink-0 group-open:rotate-180 transition-transform duration-200">▾</span>
                      </summary>
                      <div className="px-3 pb-3">
                        <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed border-t border-[var(--border-main)] pt-2.5">{a}</p>
                      </div>
                    </details>
                  ))}
                  <CatalogPanel />
                </div>
              </div>
            </div>

            <div className="px-4 sm:px-5 py-3.5 border-t border-[var(--border-main)] bg-[var(--bg-app)]">
              <p className="text-[11.5px] text-[var(--text-muted)] mb-2">Hubungi admin</p>
              <a
                href="mailto:alvianur@dash5.id"
                className="flex items-center justify-between w-full px-4 py-2.5 rounded-xl bg-[var(--accent-main)]/8 border border-[var(--accent-main)]/20 hover:bg-[var(--accent-main)]/14 active:scale-[0.98] transition-all group"
              >
                <div className="flex items-center gap-3">
                  <Mail size={14} className="text-[var(--accent-ink)]" />
                  <span className="text-[12.5px] font-medium text-[var(--accent-ink)]">alvianur@dash5.id</span>
                </div>
                <ExternalLink size={12} className="text-[var(--accent-ink)]/60 group-hover:text-[var(--accent-ink)] transition-colors" />
              </a>
            </div>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
