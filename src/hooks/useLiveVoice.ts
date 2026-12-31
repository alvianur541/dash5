import { useCallback, useEffect, useRef, useState } from 'react';
import { getAuthToken, supabase } from '../services/supabase';
import { authHeaders, PROXY_URL } from '../services/ai';
import { pcm16, createMonoResampler, createEchoGate, createBargeIn, rms, liveSocketUrl, louderOutput } from '../lib/liveAudio';
import { sanitizeFigures } from '../lib/figures';
import { createLiveTranscript } from '../lib/liveTranscript';
import { boundLiveHistory } from '../../cloudrun/src/liveContext';
import type { Message } from '../types';

type LiveContent = {
  interrupted?: boolean; turnComplete?: boolean;
  inputTranscription?: { text?: string }; outputTranscription?: { text?: string };
  modelTurn?: { parts?: { inlineData?: { data?: string; mimeType?: string } }[] };
};
const MAX_AUDIO_QUEUE_SEC = 180;
const MAX_UPLOAD_BYTES = 256 * 1024;
export type LivePhase = 'idle' | 'connecting' | 'listening' | 'searching' | 'speaking';

export function useLiveVoice(uid: string | undefined, unit: string, onMessage: (m: Message) => void, onTurnEnd: () => void, onEnd: (error?: string) => void, getHistory: () => Message[]) {
  const [phase, setPhase] = useState<LivePhase>('idle');
  const meterRef = useRef<HTMLDivElement>(null);
  const [allowed, setAllowed] = useState<{ uid?: string; ok: boolean }>({ ok: false });
  useEffect(() => {
    if (!uid) return;
    let live = true;
    authHeaders()
      .then(headers => fetch(`${PROXY_URL}/v1/live/access`, { headers }))
      .then(r => r.ok ? r.json() : { allowed: false })
      .then(d => { if (live) setAllowed({ uid, ok: d.allowed === true }); })
      .catch(() => { if (live) setAllowed({ uid, ok: false }); });
    return () => { live = false; };
  }, [uid]);
  const stopRef = useRef<() => void>(() => {});
  const interruptRef = useRef<() => void>(() => {});
  const busyRef = useRef(false);
  const cb = useRef({ onMessage, onTurnEnd, onEnd, getHistory });
  useEffect(() => { cb.current = { onMessage, onTurnEnd, onEnd, getHistory }; });
  useEffect(() => () => stopRef.current(), [unit]);

  const start = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setPhase('connecting');
    const history = boundLiveHistory(cb.current.getHistory());
    const transcript = createLiveTranscript();
    const gate = createEchoGate(400);
    let skipTurn = false;
    let stopped = false, stream: MediaStream | undefined, ws: WebSocket | undefined, processor: ScriptProcessorNode | undefined;
    let audio: AudioContext | undefined, connectTimeout: ReturnType<typeof setTimeout> | undefined;
    let authSub: { unsubscribe(): void } | undefined;
    const playing = new Set<AudioBufferSourceNode>(); let next = 0;
    const clear = () => { for (const source of playing) { try { source.stop(); } catch {} } playing.clear(); next = audio?.currentTime ?? 0; };
    const hidden = () => { if (document.hidden) stop(undefined, 'hidden'); };
    const stop = (error?: string, reason?: string) => {
      if (stopped) return; stopped = true; busyRef.current = false;
      clearTimeout(connectTimeout);
      authSub?.unsubscribe(); authSub = undefined;
      document.removeEventListener('visibilitychange', hidden);
      clear(); if (processor) { processor.onaudioprocess = null; processor.disconnect(); }
      stream?.getTracks().forEach(track => track.stop());
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'stop', reason }));
      ws?.close(); void audio?.close(); setPhase('idle'); cb.current.onEnd(error);
    };
    stopRef.current = () => stop();
    interruptRef.current = () => { if (stopped) return; skipTurn = true; clear(); gate.cut(Date.now()); setPhase('listening'); };
    document.addEventListener('visibilitychange', hidden);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Mikrofon tidak tersedia.');
      const mic = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true }, video: false });
      stream = mic;
      if (stopped) { mic.getTracks().forEach(t => t.stop()); return; }
      const ctx = new AudioContext(); audio = ctx; const speaker = louderOutput(ctx);
      const meter = ctx.createAnalyser();
      meter.fftSize = 512;
      const waveform = new Float32Array(meter.fftSize);
      await ctx.resume();
      const token = await getAuthToken(); if (stopped) return;
      if (!token) throw new Error('Login tidak tersedia.');
      ws = new WebSocket(liveSocketUrl(location.href, import.meta.env.VITE_LIVE_BACKEND_URL));
      connectTimeout = setTimeout(() => stop('Live belum tersedia. Gunakan chat teks.'), 35000);
      if (supabase) {
        authSub = supabase.auth.onAuthStateChange((event, session) => {
          if (!stopped && event === 'TOKEN_REFRESHED' && session?.access_token && ws?.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'auth_refresh', token: session.access_token }));
          }
        }).data.subscription;
      }
      ws.onopen = () => { if (!stopped) ws?.send(JSON.stringify({ type: 'auth', token, unit, history })); };
      ws.onerror = () => { clearTimeout(connectTimeout); stop('Koneksi Live gagal. Gunakan chat teks.'); };
      ws.onclose = () => { clearTimeout(connectTimeout); if (!stopped) stop('Live terputus. Gunakan chat teks.'); };
      ws.onmessage = async event => {
        try {
          const m = JSON.parse(event.data);
          if (m.type === 'error') { stop(m.message); return; }
          if (m.type === 'searching') { transcript.searching(); setPhase('searching'); return; }
          if (m.type === 'answer' && typeof m.text === 'string') {
            const figures = sanitizeFigures(m.figures);
            const suggestions = sanitizeFigures(m.figureSuggestions);
            for (const msg of transcript.answer(m.text)) {
              cb.current.onMessage({ ...msg, ...(figures.length ? { figures } : {}),
                ...(suggestions.length ? { figureSuggestions: suggestions } : {}) });
            }
            setPhase(playing.size ? 'speaking' : 'listening');
            return;
          }
          if (m.type === 'ready') {
            clearTimeout(connectTimeout);
            if (stopped) return;
            const input = ctx.createMediaStreamSource(mic);
            processor = ctx.createScriptProcessor(2048, 1, 1);
            const pending: number[] = []; const preroll: number[] = []; const resample = createMonoResampler(ctx.sampleRate); const barge = createBargeIn();
            processor.onaudioprocess = e => {
              if (stopped || ws?.readyState !== WebSocket.OPEN) return;
              const channels = Array.from({ length: e.inputBuffer.numberOfChannels }, (_, i) => e.inputBuffer.getChannelData(i));
              const chunk = resample(channels); const now = Date.now();
              if (meterRef.current) {
                if (playing.size) meter.getFloatTimeDomainData(waveform);
                const amplitude = rms(playing.size ? waveform : chunk);
                meterRef.current.style.setProperty('--signal', String(Math.min(1, amplitude * 9)));
              }
              if (!gate.open(now)) {
                pending.length = 0;
                preroll.push(...chunk);
                if (preroll.length > 9600) preroll.splice(0, preroll.length - 9600);
                if (!barge.feed(rms(chunk), now)) return;
                barge.reset();
                if (playing.size) interruptRef.current(); else gate.cut(now);
                pending.push(...preroll.splice(0));
              } else {
                preroll.length = 0;
                pending.push(...chunk);
              }
              while (pending.length >= 640) {
                if (ws.bufferedAmount > MAX_UPLOAD_BYTES) { stop('Jaringan lambat. Gunakan chat teks.', 'slow-network'); return; }
                const bytes = pcm16(new Float32Array(pending.splice(0, 640)));
                ws.send(JSON.stringify({ type: 'audio', data: btoa(String.fromCharCode(...bytes)) }));
              }
            };
            input.connect(processor); const mute = ctx.createGain(); mute.gain.value = 0; processor.connect(mute); mute.connect(ctx.destination);
            setPhase('listening');
          }
          const c: LiveContent | undefined = m.content;
          if (!c || stopped) return;
          if (c.interrupted) { clear(); setPhase('listening'); }
          for (const msg of transcript.apply(c)) cb.current.onMessage(msg);
          if (c.turnComplete || c.interrupted) cb.current.onTurnEnd();
          const skip = skipTurn;
          if (c.turnComplete || c.interrupted) skipTurn = false;
          if (skip) return;
          for (const part of c.modelTurn?.parts || []) {
            if (!part.inlineData?.data || !part.inlineData.mimeType?.startsWith('audio/pcm')) continue;
            if (next - ctx.currentTime > MAX_AUDIO_QUEUE_SEC) throw new Error('Audio queue full');
            const raw = atob(part.inlineData.data); const bytes = Uint8Array.from(raw, x => x.charCodeAt(0)); const view = new DataView(bytes.buffer);
            const buffer = ctx.createBuffer(1, bytes.length / 2, 24000); const samples = buffer.getChannelData(0);
            for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(i * 2, true) / 32768;
            const source = ctx.createBufferSource(); source.buffer = buffer; source.connect(speaker); source.connect(meter); playing.add(source);
            source.onended = () => { playing.delete(source); if (!playing.size && !stopped) setPhase('listening'); };
            next = Math.max(next, ctx.currentTime); source.start(next); next += buffer.duration;
            gate.speakingUntil(Date.now() + (next - ctx.currentTime) * 1000);
            setPhase('speaking');
          }
        } catch { stop('Gangguan audio Live. Gunakan chat teks.', 'audio-error'); }
      };
    } catch { stop('Mikrofon tidak tersedia atau izin ditolak. Gunakan chat teks.'); }
  }, [unit]);

  const stop = useCallback(() => stopRef.current(), []);
  const interrupt = useCallback(() => interruptRef.current(), []);
  return { phase, meterRef, active: phase !== 'idle', allowed: !!uid && allowed.uid === uid && allowed.ok, start, stop, interrupt };
}

