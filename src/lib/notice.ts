export type NoticeTone = 'error' | 'warn' | 'ok' | 'info';

export interface Notice {
  key: string;
  tone: NoticeTone;
  title: string;
  retry?: boolean;
  scope?: 'network' | 'offline';
}

const notice = (key: string, tone: NoticeTone, title: string, extra: Partial<Notice> = {}): Notice => ({ key, tone, title, ...extra });

export const DELETED_ELSEWHERE = notice('dihapus', 'info', 'Chat ini sudah dihapus');
export const LOAD_FAILED = notice('gagal-muat', 'error', 'Chat gagal dimuat');
export const STILL_LOADING = notice('masih-muat', 'info', 'Chat masih dimuat');
export const NOT_SENT_OFFLINE = notice('belum-terkirim', 'warn', 'Tidak ada sinyal', { scope: 'offline' });
export const NEW_SIGNUP = notice('pendaftar', 'info', 'Ada pendaftar baru');
export const SESSION_ENDED = notice('sesi', 'warn', 'Sesi berakhir, silakan masuk lagi');

export const textNotice = (text: string): Notice => notice(text, 'error', text.trim().replace(/\.$/, ''));

export function errorNotice(err: unknown): Notice {
  const msg = (err as Error)?.message ?? '';
  const status = Number(/^Ask error (\d{3})(?::|$)/.exec(msg)?.[1] ?? 0);
  const retry = { retry: true };
  const network = { retry: true, scope: 'network' } as const;
  if (status === 401) return notice('sesi', 'warn', 'Sesi login bermasalah', retry);
  if (status === 413) return notice('terlalu-besar', 'error', 'Foto atau teks terlalu besar', retry);
  if (status === 415) return notice('format', 'error', 'Format foto tidak didukung');
  if (status === 429) return notice('batas', 'warn', 'Terlalu banyak permintaan', retry);
  if (msg.includes('KUOTA_PENUH')) return notice('penuh', 'warn', 'Server sedang penuh', retry);
  if (msg.includes('Waktu proses habis')) return notice('lama', 'error', 'Jawaban terlalu lama', retry);
  if (status >= 400 || msg.includes('Gagal memproses')) return notice('server', 'error', 'Server sedang gangguan', retry);
  if (msg.includes('Stream terputus')) return notice('terputus', 'error', 'Jawaban terputus', network);
  if (msg.includes('SERVER_DIAM')) return notice('diam', 'error', 'Server tidak merespons', network);
  return notice('koneksi', 'error', 'Gagal terhubung', network);
}

export function pickNotice({ online, drops, back, error }: { online: boolean; drops: number; back: boolean; error: Notice | null }): Notice | null {
  if (error && error.scope !== (online ? 'offline' : 'network')) return error;
  if (!online) return notice(`offline-${drops}`, 'warn', 'Tidak ada sinyal');
  return back ? notice(`online-${drops}`, 'ok', 'Sinyal kembali') : null;
}
