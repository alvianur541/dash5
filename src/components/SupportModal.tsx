
import { useEffect, useState, type ReactNode } from 'react';
import { isStandalone } from '../lib/standalone';
import { m, AnimatePresence } from 'motion/react';
import { X, Mail, ChevronDown, ExternalLink, Loader2, CheckCircle2 } from 'lucide-react';
import { fetchDocumentCatalog, CatalogEntry } from '../services/supabase';
import { useBackClose } from '../hooks/useBackClose';
import { VideoDemoLink } from './VideoDemoLink';

interface SupportModalProps {
  open: boolean;
  onClose: () => void;
}

type Platform = 'ios' | 'android' | 'desktop';

const INSTALL_STEPS: Record<Platform, { label: string; steps: string[]; note: string }> = {
  ios: {
    label: 'iPhone / iPad',
    steps: [
      'Buka aplikasi ini di Safari.',
      'Pilih “Bagikan”, lalu “Tambah ke Layar Utama”. Konfirmasi dengan memilih “Tambah”.',
    ],
    note: 'Saat pertama kali membuka aplikasi, Anda mungkin perlu masuk kembali.',
  },
  android: {
    label: 'Android',
    steps: [
      'Buka aplikasi ini di Chrome.',
      'Buka menu Chrome (⋮), lalu pilih “Instal aplikasi” atau “Tambahkan ke layar utama”.',
    ],
    note: 'Jika pilihan tersebut tidak tersedia, muat ulang halaman.',
  },
  desktop: {
    label: 'Laptop / PC',
    steps: [
      'Buka aplikasi ini di Chrome atau Edge.',
      'Pilih “Instal” di bilah alamat atau melalui menu browser.',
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

const HELP_TOPICS = [
  {
    title: 'Diagnosis dan referensi teknis',
    catalog: true,
    items: [
      {
        q: 'Bagaimana cara menelusuri gangguan pada unit?',
        a: 'Pilih model unit yang sesuai. Jelaskan gejala, kondisi saat gangguan muncul, dan fungsi lain yang masih bekerja normal.',
        detail: 'Contoh: “ZX200-5G, gerakan swing lambat setelah oli hidrolik panas. Boom dan travel normal. Pemeriksaan apa yang perlu saya lakukan lebih dulu?”',
      },
      {
        q: 'Apa yang perlu disertakan saat mengirim foto?',
        a: 'Lampirkan satu foto per pesan. Pastikan seluruh kode gangguan di monitor atau nomor pada label komponen terlihat jelas.',
        detail: 'Tambahkan keterangan singkat, misalnya kapan kode muncul. Sebelum melanjutkan, cocokkan kode yang terbaca di jawaban dengan foto asli.',
      },
      {
        q: 'Bagaimana cara melanjutkan diagnosis setelah pengukuran?',
        a: 'Kirim hasil pengukuran di percakapan yang sama. Cantumkan titik ukur, nilai, satuan, dan kondisi pengujian agar hasilnya dapat dibandingkan dengan standar yang sesuai.',
        detail: 'Jika ada koreksi, sebutkan data yang berubah. Mulai percakapan baru saat beralih ke unit lain.',
      },
      {
        q: 'Apakah jawabannya bisa dijadikan acuan perbaikan?',
        a: 'Gunakan jawaban AI sebagai referensi awal. Sebelum melakukan penyetelan atau penggantian komponen, verifikasi prosedur, nilai torsi, dan tekanan pada manual yang sesuai dengan model dan nomor seri unit.',
        detail: 'Jika informasi berbeda, ikuti manual yang berlaku dan konfirmasikan perbedaan tersebut kepada tim teknis.',
      },
    ],
  },
  {
    title: 'Suku cadang dan harga',
    items: [
      {
        q: 'Bagaimana cara mencari nomor suku cadang?',
        a: 'Sebutkan nama komponen dan posisi pemasangannya. Jika sudah memiliki nomor suku cadang (PN), masukkan nomor lengkap sesuai katalog atau label.',
        detail: 'Contoh: “Saya mencari pin sambungan arm ke bucket, bukan pin pengunci gigi bucket.” Jika ada beberapa pilihan, cocokkan nomor seri unit dengan katalog sebelum memesan.',
      },
      {
        q: 'Dari mana informasi harga diperoleh?',
        a: 'Harga katalog mengacu pada Hexindoparts.com. Jika harga tidak tercantum, periksa kembali PN. Harga yang tidak tersedia tidak berarti stok habis.',
        detail: 'Konfirmasikan harga akhir, ketentuan promo, dan ketersediaan stok kepada dealer sebelum memesan.',
      },
    ],
  },
  {
    title: 'Percakapan dan akun',
    items: [
      {
        q: 'Apa perbedaan Riwayat dan Bookmark?',
        a: 'Riwayat menampilkan percakapan yang dapat Anda lanjutkan. Bookmark menyimpan jawaban tertentu agar Anda tidak perlu menelusuri seluruh percakapan.',
        detail: 'Pilih ikon Bookmark di bawah jawaban, lalu buka menu Bookmark untuk melihatnya kembali.',
      },
      {
        q: 'Bagaimana cara melaporkan jawaban yang kurang tepat?',
        a: 'Pilih ikon jempol ke bawah pada jawaban yang bermasalah. Untuk meminta peninjauan, kirim email ke Dukungan Teknis dengan menyertakan model unit, pertanyaan, dan bagian jawaban yang perlu dikoreksi.',
      },
      {
        q: 'Bagaimana cara mengganti atau memulihkan kata sandi?',
        a: 'Jika masih dapat masuk, buka menu akun dan pilih Ganti Password. Jika lupa kata sandi atau akun belum terdaftar, hubungi Dukungan Teknis melalui email di bawah.',
        detail: 'Jangan sertakan kata sandi atau kode verifikasi dalam email.',
      },
    ],
  },
];

function Row({ q, onOpen, children }: { q: string; onOpen?: () => void; children: ReactNode }) {
  return (
    <details className="help-item" onToggle={e => { if (e.target === e.currentTarget && e.currentTarget.open) onOpen?.(); }}>
      <summary>
        <span>{q}</span>
        <ChevronDown aria-hidden="true" size={20} />
      </summary>
      <div className="help-answer">{children}</div>
    </details>
  );
}

function InstallGuide() {
  const [platform, setPlatform] = useState<Platform>(detectPlatform);
  const { steps, note } = INSTALL_STEPS[platform];

  return (
    <div className="help-box help-install">
      {isInstalled() && (
        <p className="help-ok"><CheckCircle2 size={20} aria-hidden="true" />Aplikasi sudah terpasang.</p>
      )}
      <div className="help-tabs">
        {(Object.keys(INSTALL_STEPS) as Platform[]).map(p => (
          <button key={p} type="button" aria-pressed={p === platform} onClick={() => setPlatform(p)}>
            {INSTALL_STEPS[p].label}
          </button>
        ))}
      </div>
      <ol>{steps.map(text => <li key={text}>{text}</li>)}</ol>
      {note && <p className="help-note">{note}</p>}
    </div>
  );
}

const modelNumber = (model: string) => parseInt(model.match(/\d+/)?.[0] ?? '0', 10);
const kategoriLabel = (kategori: string) => kategori === 'CPM'
  ? 'Periodic Maintenance'
  : kategori.toLowerCase().replace(/\b\w/g, ch => ch.toUpperCase());

function CatalogPanel() {
  const [catalog, setCatalog] = useState<CatalogEntry[] | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    if (loading || catalog?.length) return;
    setLoading(true);
    try {
      setCatalog(await fetchDocumentCatalog());
    } finally {
      setLoading(false);
    }
  };

  const grouped = (catalog ?? []).reduce<Record<string, string[]>>((acc, { model, kategori }) => {
    (acc[model] ??= []).push(kategori);
    return acc;
  }, {});

  return (
    <Row q="Dokumen apa saja yang tersedia untuk unit saya?" onOpen={load}>
      <p>Pilih model unit untuk melihat daftar dokumen.</p>
      {loading && (
        <p className="help-loading"><Loader2 size={18} className="animate-spin" aria-hidden="true" />Memuat daftar dokumen...</p>
      )}
      {catalog && !loading && !catalog.length && <p role="status">Daftar dokumen gagal dimuat. Tutup lalu buka lagi bagian ini.</p>}
      {!!catalog?.length && (
        <div className="help-models">
          {Object.entries(grouped).sort(([a], [b]) => modelNumber(a) - modelNumber(b)).map(([model, list]) => (
            <details key={model} className="help-model">
              <summary>
                <span>{model}</span>
                <ChevronDown aria-hidden="true" size={18} />
              </summary>
              <ul>{list.sort((a, b) => a.localeCompare(b)).map(kategori => <li key={kategori}>{kategoriLabel(kategori)}</li>)}</ul>
            </details>
          ))}
        </div>
      )}
    </Row>
  );
}

export function SupportModal({ open, onClose }: SupportModalProps) {
  useBackClose(open, onClose);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <m.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="vv-fill z-50 flex items-end sm:items-center justify-center bg-black/60"
          onClick={onClose}
        >
          <m.div
            initial={{ opacity: 0, y: 32, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.32, 0.72, 0, 1] }}
            role="dialog"
            aria-modal="true"
            aria-label="Pusat Bantuan"
            className="help-dialog"
            onClick={e => e.stopPropagation()}
          >
            <div className="help-head">
              <h2>Pusat Bantuan</h2>
              <button type="button" onClick={onClose} aria-label="Tutup Pusat Bantuan">
                <X size={22} />
              </button>
            </div>

            <div className="help-body scrollbar-hide">
              {HELP_TOPICS.map(({ title, items, catalog }) => (
                <section key={title}>
                  <h3>{title}</h3>
                  <div className="help-box">
                    {items.map(({ q, a, detail }) => (
                      <Row key={q} q={q}>
                        <p>{a}</p>
                        {detail && <p>{detail}</p>}
                      </Row>
                    ))}
                    {catalog && <CatalogPanel />}
                  </div>
                </section>
              ))}
              <section>
                <h3>Instalasi aplikasi</h3>
                <InstallGuide />
              </section>
            </div>

            <div className="help-foot">
              <a href="mailto:alvianur@dash5.id" className="help-contact">
                <Mail size={22} aria-hidden="true" />
                <span><span>Dukungan teknis</span><strong>alvianur@dash5.id</strong></span>
                <ExternalLink size={18} aria-hidden="true" />
              </a>
              <VideoDemoLink />
            </div>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
