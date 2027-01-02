
import { memo, useState, useRef, useLayoutEffect, useEffect } from 'react';
import { fieldUI } from '../lib/fieldUI';
import { ArrowUp, AudioLines, Camera, CircleAlert, Loader2, Mic, Square, WifiOff, X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { cn } from '../lib/utils';
import { Message, UnitModel } from '../types';
import { authHeaders, PROXY_URL } from '../services/ai';
import { compressImage, MAX_RAW_BYTES, MAX_SEND_BYTES, SENDABLE_TYPES } from '../lib/compressImage';
import { useBusy } from '../lib/appUpdate';

interface MessageInputProps {
  welcome?: boolean;
  onSendMessage: (content: string, attachments?: File[], source?: Message['source']) => boolean;
  disabled?: boolean;
  selectedModel: UnitModel;
  isOffline?: boolean;
  isStreaming?: boolean;
  onStop?: () => void;
  onLive?: () => void;
  restore?: { content: string; attachments?: File[]; source?: Message['source'] } | null;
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

export const MessageInput = memo(function MessageInput({
  onSendMessage, disabled, selectedModel, welcome = false, isOffline = false, isStreaming = false, onStop, onLive, restore,
}: MessageInputProps) {
  const [input, setInput] = useState('');
  const [tall, setTall] = useState(false);
  const [inputSource, setInputSource] = useState<Message['source']>();
  const [recordingState, setRecordingState] = useState<RecordingState>('idle');
  const [transcribeError, setTranscribeError] = useState<string | null>(null);
  const [recordSec, setRecordSec] = useState(0);
  const [pendingImage, setPendingImage] = useState<{ file: File; url: string } | null>(null);
  const pendingRef = useRef<{ file: File; url: string } | null>(null);
  pendingRef.current = pendingImage;
  const [readingPhoto, setReadingPhoto] = useState(false);
  const streamingRef = useRef(isStreaming);
  streamingRef.current = isStreaming;
  const sendRef = useRef(onSendMessage);
  sendRef.current = onSendMessage;
  const startingRef = useRef(false);
  useBusy('composer', !!input || !!pendingImage || readingPhoto || recordingState !== 'idle');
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
    if (recordingState === 'recording' && recordSec >= RECORD_MAX_SEC) stopRecording();
  }, [recordSec, recordingState]);

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    if (!input) {
      el.style.height = '24px';
      setTall(false);
      return;
    }
    el.style.height = '24px';
    if (el.scrollHeight > 36) setTall(true);
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [input, tall]);

  useEffect(() => {
    if (!restore) return;
    setInput(prev => prev || restore.content);
    setInputSource(prev => prev ?? restore.source);
    const file = restore.attachments?.[0];
    if (file && !pendingRef.current) setPendingImage({ file, url: URL.createObjectURL(file) });
  }, [restore]);

  const buzz = () => { try { navigator.vibrate?.(8); } catch {} };

  const resetBox = () => {
    setInput('');
    setInputSource(undefined);
    if (textareaRef.current) textareaRef.current.style.height = '24px';
  };

  const handleSend = () => {
    if (isOffline || isStreaming || disabled || readingPhoto) return;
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
    e.target.value = '';
    if (!file || disabled) return;
    if (file.type && !file.type.startsWith('image/')) { flash('File ini bukan foto. Pilih JPG, PNG, atau WebP.'); return; }
    if (file.size > MAX_RAW_BYTES) { flash(`Foto terlalu besar (${(file.size / 1024 / 1024).toFixed(0)} MB, maks ${MAX_RAW_BYTES / 1024 / 1024} MB).`); return; }

    setReadingPhoto(true);
    const small = await compressImage(file);
    if (!mountedRef.current) return;
    setReadingPhoto(false);
    if (!small && (!SENDABLE_TYPES.includes(file.type) || file.size > MAX_SEND_BYTES)) {
      flash('Foto ini tidak bisa dibuka. Ambil ulang fotonya, atau pakai JPG/PNG.');
      return;
    }
    if (!small) flash('Foto dikirim dengan ukuran asli.');
    const ready = small ?? file;
    setPendingImage({ file: ready, url: URL.createObjectURL(ready) });
    textareaRef.current?.focus();
  };

  const startRecording = async () => {
    if (startingRef.current) return;
    startingRef.current = true;
    setTranscribeError(null);
    let stream: MediaStream | null = null;
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream = mic;
      if (!mountedRef.current) { mic.getTracks().forEach(t => t.stop()); return; }
      mediaStreamRef.current = mic;
      const recorder = new MediaRecorder(mic);
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      recorder.onstop = async () => {
        mic.getTracks().forEach(t => t.stop());
        if (mediaStreamRef.current === mic) mediaStreamRef.current = null;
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
              flash('Jawaban belum selesai. Pesan suaramu tersimpan di kotak ketik.');
              return;
            }
            const onSendMessage = sendRef.current;
            const accepted = onSendMessage(combined, pendingRef.current ? [pendingRef.current.file] : undefined, 'voice');
            if (!accepted) {
              setInput(combined);
              setInputSource('voice');
              flash('Pesan belum terkirim. Kamu bisa mengirimnya lagi dari kotak ketik.');
              return;
            }
            resetBox();
            buzz();
            setPendingImage(null);
          } else {
            flash('Suara tidak tertangkap. Coba bicara lebih dekat ke mikrofon.');
          }
        } catch {
          flash(navigator.onLine ? 'Suara gagal diproses. Coba ulangi.' : 'Sinyal hilang, suara belum bisa diproses. Ulangi saat sinyal kembali.');
        } finally {
          if (mountedRef.current) setRecordingState('idle');
        }
      };
      recorder.start();
      setRecordingState('recording');
    } catch (err) {
      stream?.getTracks().forEach(t => t.stop());
      mediaStreamRef.current = null;
      mediaRecorderRef.current = null;
      flash((err as Error)?.name === 'NotAllowedError' ? 'Akses mikrofon ditolak. Izinkan mikrofon di setelan HP.' : 'Mikrofon tidak bisa dipakai. Tutup aplikasi lain yang memakainya, lalu coba lagi.');
    } finally {
      startingRef.current = false;
    }
  };

  function stopRecording() {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;
    try { recorder.stop(); } catch {}
  }
  const toggleRecording = () => {
    if (recordingState === 'idle') startRecording();
    else if (recordingState === 'recording') stopRecording();
  };

  const showLive = !!onLive && !isOffline && !isStreaming && !input.trim() && !pendingImage && !readingPhoto;
  const canSend      = (input.trim().length > 0 || !!pendingImage) && !disabled && !isOffline && !readingPhoto;
  const isRecording  = recordingState === 'recording';
  const isTranscribing = recordingState === 'transcribing';

  return (
    <div className="message-input-bar">
      <div>
        <div className={cn(
          "composer-surface relative",
          isRecording && "is-recording"
        )}>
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

          <div className={cn("composer-row", tall && "is-tall")}>
            {isOffline ? (
              <span className="composer-offline"><WifiOff size={18} aria-hidden="true" /></span>
            ) : (
              <>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={disabled || readingPhoto}
                  className="input-tool-btn"
                  title="Lampirkan gambar"
                  aria-label={readingPhoto ? 'Menyiapkan foto' : 'Lampirkan gambar'}
                >
                  {readingPhoto ? <Loader2 size={18} className="animate-spin" /> : <Camera size={21} aria-hidden="true" />}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  onChange={handleFileSelect}
                  accept="image/*"
                  className="hidden"
                />
              </>
            )}

            <div className="composer-text">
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
                  isOffline ? 'Menunggu sinyal…' :
                  pendingImage ? 'Keterangan foto (opsional)…' :
                  welcome && !fieldUI ? `Tanyakan tentang unit ${selectedModel}…` :
                  window.innerWidth < 768 ? `Tanya ${selectedModel}…` :
                  `Tanya tentang ${selectedModel}…`
                }
                rows={1}
                disabled={disabled || isTranscribing}
                style={{ height: '24px', resize: 'none' }}
                className={cn("w-full bg-transparent border-none outline-none resize-none text-[var(--text-primary)] font-ui text-[16px] placeholder:text-[var(--text-muted)] placeholder:whitespace-nowrap py-0 leading-[24px] max-h-[120px] overflow-y-auto scrollbar-hide block disabled:opacity-60", (isRecording || isTranscribing) && "opacity-0")}
              />
              <AnimatePresence>
                {(isRecording || isTranscribing) && (
                  <m.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className={cn("composer-voice", isRecording && "is-live")}
                  >
                    {isRecording ? (
                      <>
                        <span className="status-pulse w-2 h-2 rounded-full bg-current shrink-0" />
                        <span>Mendengarkan {recordSec} dtk<span className="hidden md:inline"> dari {RECORD_MAX_SEC}, ketuk kotak merah untuk selesai</span></span>
                      </>
                    ) : (
                      <>
                        <Loader2 size={14} className="animate-spin shrink-0" />
                        <span>Menyusun pertanyaan…</span>
                      </>
                    )}
                  </m.div>
                )}
              </AnimatePresence>
            </div>

            {(!isOffline || recordingState !== 'idle') && (
              <button
                onClick={toggleRecording}
                disabled={disabled || isTranscribing}
                className={cn("input-tool-btn", isRecording && "input-tool-btn-rec")}
                title={isRecording ? 'Selesai bicara' : 'Bicara'}
                aria-label={isRecording ? 'Selesai bicara' : 'Bicara'}
              >
                {isTranscribing
                  ? <Loader2 size={18} className="animate-spin" />
                  : isRecording ? <Square size={14} fill="currentColor" /> : <Mic size={21} aria-hidden="true" />
                }
              </button>
            )}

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
              className="composer-note"
            >
              <CircleAlert size={16} aria-hidden="true" />
              <span>{transcribeError}</span>
            </m.p>
          )}
        </AnimatePresence>

        <div className="hidden md:flex items-center justify-center mt-2 text-[13px] leading-5 text-center text-[var(--text-muted)]">
          <span>Hexindo Technical Assistant bisa keliru. Periksa kembali informasi penting.</span>
        </div>

      </div>
    </div>
  );
});
