
import { useState, useRef, useLayoutEffect, useEffect } from 'react';
import { fieldUI } from '../lib/fieldUI';
import { TriangleAlert, PackageSearch, BookOpen, ArrowUpRight, ArrowUp, AudioLines, Camera, Loader2, Mic, Square, WifiOff, X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { cn } from '../lib/utils';
import { Message, UnitModel } from '../types';
import { authHeaders, PROXY_URL } from '../services/ai';

const starters = [
  { Icon: TriangleAlert, label: 'Diagnosis gangguan', draft: 'Gejala pada unit: ' },
  { Icon: PackageSearch, label: 'Nomor dan harga suku cadang', draft: 'Berapa part number dan harga ' },
  { Icon: BookOpen, label: 'Spesifikasi teknis', draft: 'Berapa spesifikasi standar untuk ' },
];

interface MessageInputProps {
  welcome?: boolean;
  onSendMessage: (content: string, attachments?: File[], source?: Message['source']) => boolean;
  disabled?: boolean;
  selectedModel: UnitModel;
  isOffline?: boolean;
  isStreaming?: boolean;
  onStop?: () => void;
  onLive?: () => void;
}

type RecordingState = 'idle' | 'recording' | 'transcribing';

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const base64 = (reader.result as string)?.split(',')[1];
      if (base64) resolve(base64);
      else reject(new Error('Invalid audio data URL'));
    };
    reader.onerror = () => reject(new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

const TRANSCRIBE_TIMEOUT_MS = 15_000;
const RECORD_MAX_SEC = 60;

async function transcribeWithProxy(base64Audio: string, mimeType: string): Promise<string> {
  const ctrl  = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TRANSCRIBE_TIMEOUT_MS);
  try {
    const res = await fetch(`${PROXY_URL}/v1/transcribe`, {
      method: 'POST', headers: await authHeaders(),
      body: JSON.stringify({ audio: base64Audio, mimeType }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`Transcribe error ${res.status}`);
    const data = await res.json();
    return data.text ?? '';
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw new Error(`Transcribe timeout ${TRANSCRIBE_TIMEOUT_MS}ms`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

type CompressResult = { file: File; compressed: boolean };

async function compressImage(file: File): Promise<CompressResult> {
  const MAX_PX = 1024;
  const QUALITY = 0.82;
  return new Promise(resolve => {
    const timeout = setTimeout(() => resolve({ file, compressed: false }), 8000);
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      clearTimeout(timeout);
      URL.revokeObjectURL(url);
      const { naturalWidth: w, naturalHeight: h } = img;
      const scale = Math.min(1, MAX_PX / Math.max(w, h));
      const cw = Math.round(w * scale);
      const ch = Math.round(h * scale);
      const canvas = document.createElement('canvas');
      canvas.width = cw; canvas.height = ch;
      const ctx = canvas.getContext('2d');
      if (!ctx) { resolve({ file, compressed: false }); return; }
      ctx.drawImage(img, 0, 0, cw, ch);
      canvas.toBlob(
        blob => resolve(blob
          ? { file: new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), { type: 'image/jpeg' }), compressed: true }
          : { file, compressed: false }),
        'image/jpeg', QUALITY
      );
    };
    img.onerror = () => { clearTimeout(timeout); URL.revokeObjectURL(url); resolve({ file, compressed: false }); };
    img.src = url;
  });
}

export function MessageInput({
  onSendMessage, disabled, selectedModel, welcome = false, isOffline = false, isStreaming = false, onStop, onLive,
}: MessageInputProps) {
  const [input, setInput] = useState('');
  const [inputSource, setInputSource] = useState<Message['source']>();
  const [recordingState, setRecordingState] = useState<RecordingState>('idle');
  const [transcribeError, setTranscribeError] = useState<string | null>(null);
  const [recordSec, setRecordSec] = useState(0);
  const [pendingImage, setPendingImage] = useState<{ file: File; url: string } | null>(null);
  const pendingRef = useRef<{ file: File; url: string } | null>(null);
  pendingRef.current = pendingImage;
  const streamingRef = useRef(isStreaming);
  streamingRef.current = isStreaming;
  const fileInputRef     = useRef<HTMLInputElement>(null);
  const textareaRef      = useRef<HTMLTextAreaElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef   = useRef<MediaStream | null>(null);
  const chunksRef        = useRef<Blob[]>([]);
  const mountedRef       = useRef(true);
  const flashTimerRef    = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      const rec = mediaRecorderRef.current;
      if (rec) {
        rec.ondataavailable = null;
        rec.onstop = null;
        if (rec.state !== 'inactive') { try { rec.stop(); } catch {} }
        mediaRecorderRef.current = null;
      }
      mediaStreamRef.current?.getTracks().forEach(t => t.stop());
      mediaStreamRef.current = null;
    };
  }, []);

  useEffect(() => () => { if (pendingImage) URL.revokeObjectURL(pendingImage.url); }, [pendingImage]);

  useEffect(() => {
    if (recordingState !== 'recording') { setRecordSec(0); return; }
    const t = setInterval(() => setRecordSec(s => s + 1), 1000);
    return () => clearInterval(t);
  }, [recordingState]);

  useEffect(() => {
    if (recordingState === 'recording' && recordSec >= RECORD_MAX_SEC) mediaRecorderRef.current?.stop();
  }, [recordSec, recordingState]);

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    if (!input) {
      el.style.height = '24px';
      return;
    }
    el.style.height = '24px';
    const maxH = window.innerWidth < 768 ? 80 : 120;
    el.style.height = `${Math.min(el.scrollHeight, maxH)}px`;
  }, [input]);

  const buzz = () => { try { navigator.vibrate?.(8); } catch {} };

  const resetBox = () => {
    setInput('');
    setInputSource(undefined);
    if (textareaRef.current) textareaRef.current.style.height = '24px';
  };

  const handleSend = () => {
    if (isOffline || isStreaming || disabled) return;
    const text = input.trim();
    if (!text && !pendingImage) return;
    buzz();
    const accepted = onSendMessage(text, pendingImage ? [pendingImage.file] : undefined, inputSource);
    if (!accepted) return;
    setPendingImage(null);
    resetBox();
  };

  const flash = (msg: string) => {
    if (!mountedRef.current) return;
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    setTranscribeError(msg);
    flashTimerRef.current = setTimeout(() => {
      flashTimerRef.current = null;
      if (mountedRef.current) setTranscribeError(null);
    }, 3000);
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || disabled) return;
    const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
    const MAX_SIZE_BYTES = 5 * 1024 * 1024;

    e.target.value = '';
    if (!ALLOWED_TYPES.includes(file.type)) { flash('Hanya file gambar (JPG, PNG, WebP) yang diizinkan.'); return; }
    if (file.size > MAX_SIZE_BYTES) { flash(`Gambar terlalu besar (maks 5MB). Ukuran file: ${(file.size / 1024 / 1024).toFixed(1)}MB.`); return; }

    const { file: ready, compressed } = await compressImage(file);
    if (!mountedRef.current) return;
    if (!compressed) flash('Foto tidak bisa dikecilkan — dikirim dengan ukuran asli.');
    setPendingImage({ file: ready, url: URL.createObjectURL(ready) });
    textareaRef.current?.focus();
  };

  const startRecording = async () => {
    setTranscribeError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) { stream.getTracks().forEach(t => t.stop()); return; }
      mediaStreamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      recorder.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        if (mediaStreamRef.current === stream) mediaStreamRef.current = null;
        if (mediaRecorderRef.current === recorder) mediaRecorderRef.current = null;
        if (!mountedRef.current) return;
        setRecordingState('transcribing');
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mimeType });
        try {
          const base64 = await blobToBase64(blob);
          const text = await transcribeWithProxy(base64, mimeType);
          if (!mountedRef.current) return;
          if (text) {
            const currentInput = textareaRef.current?.value?.trim() || '';
            const combined = currentInput ? `${currentInput} ${text}` : text;
            if (streamingRef.current) {
              setInput(combined);
              setInputSource('voice');
              flash('Jawaban masih berjalan — pesan suaramu disimpan di kotak ketik.');
              return;
            }
            const accepted = onSendMessage(combined, pendingRef.current ? [pendingRef.current.file] : undefined, 'voice');
            if (!accepted) {
              setInput(combined);
              setInputSource('voice');
              flash('Pesan belum terkirim — tersimpan di kotak ketik. Kirim lagi saat siap.');
              return;
            }
            resetBox();
            buzz();
            setPendingImage(null);
          } else {
            flash('Suara tidak tertangkap — coba bicara lebih dekat ke mikrofon.');
          }
        } catch {
          flash('Suara gagal diproses. Coba ulangi.');
        } finally {
          if (mountedRef.current) setRecordingState('idle');
        }
      };
      recorder.start();
      setRecordingState('recording');
    } catch {
      flash('Akses mikrofon ditolak.');
    }
  };

  const stopRecording = () => { mediaRecorderRef.current?.stop(); };
  const toggleRecording = () => {
    if (recordingState === 'idle') startRecording();
    else if (recordingState === 'recording') stopRecording();
  };

  const showLive = !!onLive && !isOffline && !isStreaming && !input.trim() && !pendingImage;
  const canSend      = (input.trim().length > 0 || !!pendingImage) && !disabled && !isOffline;
  const isRecording  = recordingState === 'recording';
  const isTranscribing = recordingState === 'transcribing';

  return (
    <div className="message-input-bar">
      <div>
        {fieldUI && welcome && !input && !pendingImage && recordingState === 'idle' && !disabled && !isOffline && (
          <div className="field-starters" role="group" aria-label="Mulai pertanyaan">
            {starters.map(({ Icon, label, draft }) => (
              <button type="button" key={label} onClick={() => {
                setInput(draft);
                textareaRef.current?.focus();
              }}>
                <Icon size={18} aria-hidden="true" />{label}<ArrowUpRight size={16} aria-hidden="true" />
              </button>
            ))}
          </div>
        )}

        <div className={cn(
          "composer-surface relative",
          isRecording && "is-recording",
          disabled && "opacity-60"
        )}>

          <AnimatePresence>
            {(isRecording || isTranscribing) && (
              <m.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute top-0 left-0 right-0 flex items-center gap-2 px-4 pt-2.5 pointer-events-none"
              >
                {isRecording ? (
                  <>
                    <m.div
                      animate={{ scale: [1, 1.3, 1], opacity: [1, 0.5, 1] }}
                      transition={{ duration: 1, repeat: Infinity }}
                      className="w-2 h-2 rounded-full bg-red-500 shrink-0"
                    />
                    <span className="text-[12px] text-red-400 font-medium tabular-nums">Mendengarkan · {recordSec}s / {RECORD_MAX_SEC}s · ketuk untuk selesai</span>
                  </>
                ) : (
                  <>
                    <Loader2 className="w-3 h-3 text-[var(--accent-ink)] animate-spin shrink-0" />
                    <span className="text-[12px] text-[var(--accent-ink)] font-medium">Menyusun pertanyaan…</span>
                  </>
                )}
              </m.div>
            )}
          </AnimatePresence>

          {pendingImage && (
            <div className="px-4 pt-3 flex items-center gap-2.5">
              <div className="relative shrink-0">
                <img src={pendingImage.url} alt="Foto terlampir" className="w-14 h-14 rounded-xl object-cover border border-[var(--border-main)]" />
                <button
                  onClick={() => setPendingImage(null)}
                  className="absolute -top-1.5 -right-1.5 w-6 h-6 after:absolute after:-inset-2.5 rounded-full bg-[var(--text-primary)] text-[var(--bg-app)] flex items-center justify-center"
                  title="Hapus foto"
                  aria-label="Hapus foto"
                >
                  <X size={12} />
                </button>
              </div>
              <span className="text-[12px] text-[var(--text-muted)] leading-snug">Tulis apa yang perlu dicek dari foto ini, lalu kirim.</span>
            </div>
          )}

          <div className={cn("px-4 md:px-5 pb-1 flex flex-col justify-center", pendingImage ? "pt-2" : "pt-3.5 md:pt-4")}>
            <textarea
              ref={textareaRef}
              value={input}
              onChange={e => { setInput(e.target.value); if (!e.target.value) setInputSource(undefined); }}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
              }}
              aria-label="Pertanyaan untuk asisten"
              enterKeyHint="send"
              placeholder={
                isRecording || isTranscribing ? '' :
                isOffline ? 'Menunggu koneksi…' :
                pendingImage ? 'Keterangan foto (opsional)…' :
                welcome && !fieldUI ? `Tanyakan tentang unit ${selectedModel}…` :
                `Tanya tentang ${selectedModel}…`
              }
              rows={1}
              disabled={disabled || isTranscribing}
              style={{ height: '24px', resize: 'none' }}
              className="w-full bg-transparent border-none outline-none resize-none text-[var(--text-primary)] font-ui text-[16px] placeholder:text-[var(--text-muted)] py-0 leading-[24px] max-h-[80px] md:max-h-[120px] overflow-y-auto scrollbar-hide block"
            />
          </div>

          <div className="flex items-center gap-0.5 px-2.5 pb-2.5 md:px-3 md:pb-3">

            {isOffline ? (
              <WifiOff size={15} className="text-[var(--banner-warn)] mx-1.5 shrink-0" />
            ) : (
              <>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={disabled}
                  className="input-tool-btn"
                  title="Lampirkan gambar"
                  aria-label="Lampirkan gambar"
                >
                  <Camera size={20} aria-hidden="true" />
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  onChange={handleFileSelect}
                  accept="image/*"
                  className="hidden"
                />
                <button
                  onClick={toggleRecording}
                  disabled={disabled || isTranscribing}
                  className={cn("input-tool-btn", isRecording && "input-tool-btn-rec")}
                  title={isRecording ? 'Selesai bicara' : 'Bicara'}
                  aria-label={isRecording ? 'Selesai bicara' : 'Bicara'}
                >
                  {isTranscribing
                    ? <Loader2 size={18} className="animate-spin" />
                    : isRecording ? <Square size={14} fill="currentColor" /> : <Mic size={20} aria-hidden="true" />
                  }
                </button>
              </>
            )}

            <div className="flex-1" />

            {showLive && (
              <button
                onClick={onLive}
                disabled={disabled || isRecording || isTranscribing}
                className="live-start"
                title="Mulai percakapan Live"
                aria-label="Mulai percakapan Live"
              >
                <AudioLines size={16} aria-hidden="true" /><span>Live</span>
              </button>
            )}

            {isStreaming && onStop ? (
              <button
                onClick={onStop}
                className="composer-send composer-stop"
                title="Hentikan jawaban"
                aria-label="Hentikan jawaban"
              >
                <Square size={12} fill="currentColor" />
              </button>
            ) : fieldUI && showLive ? null : (
              <button
                onClick={handleSend}
                disabled={!canSend}
                className="composer-send"
                title="Kirim"
                aria-label="Kirim"
              >
                <ArrowUp size={19} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <AnimatePresence>
          {transcribeError && (
            <m.p
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              role="alert"
              className="text-center text-[14px] text-[var(--status-danger)] font-medium pt-1"
            >
              {transcribeError}
            </m.p>
          )}
        </AnimatePresence>

        <div className="hidden md:flex items-center justify-center mt-2 text-[13px] leading-5 text-center text-[var(--text-muted)]">
          <span>Hexindo Technical Assistant dapat keliru — verifikasi info penting.</span>
        </div>

      </div>
    </div>
  );
}
