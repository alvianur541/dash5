export function createEchoGate(tailMs: number) {
  let until = 0;
  return {
    speakingUntil(t: number) { until = Math.max(until, t); },
    cut(t: number) { until = t - tailMs; },
    open: (t: number) => t > until + tailMs,
  };
}
export const BARGE_IN = { threshold: 0.05, holdMs: 300, gapMs: 150 };
export function rms(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return samples.length ? Math.sqrt(sum / samples.length) : 0;
}
export function createBargeIn({ threshold, holdMs, gapMs } = BARGE_IN) {
  let since = 0, last = 0;
  return {
    feed(level: number, t: number): boolean {
      if (level >= threshold) {
        if (!since || t - last > gapMs) since = t;
        last = t;
        return t - since >= holdMs;
      }
      if (since && t - last > gapMs) since = 0;
      return false;
    },
    reset() { since = 0; last = 0; },
  };
}
export function louderOutput(ctx: BaseAudioContext, gain = 2.2): AudioNode {
  const boost = ctx.createGain();
  const limit = ctx.createDynamicsCompressor();
  boost.gain.value = gain;
  limit.threshold.value = -10; limit.knee.value = 4; limit.ratio.value = 20; limit.attack.value = 0.002; limit.release.value = 0.15;
  boost.connect(limit).connect(ctx.destination);
  return boost;
}
export function liveSocketUrl(page: string, backend?: string): string {
  const url = new URL(backend ? '/v1/live' : '/api/v1/live', backend || page);
  if (backend) {
    const base = new URL(backend);
    if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) throw new Error('Invalid live backend');
  }
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.href;
}
export function createMonoResampler(rate: number) {
  const pending: number[] = []; let offset = 0, produced = 0;
  return (channels: Float32Array[]): Float32Array => {
    for (let i = 0; i < channels[0].length; i++) pending.push(channels.reduce((n, c) => n + c[i], 0) / channels.length);
    const target = Math.floor((offset + pending.length) * 16000 / rate);
    const out = new Float32Array(target - produced); let start = 0;
    for (let i = 0; i < out.length; i++) {
      const end = Math.floor((++produced) * rate / 16000) - offset;
      let value = 0;
      for (let j = start; j < end; j++) value += pending[j];
      out[i] = value / (end - start); start = end;
    }
    pending.splice(0, start); offset += start;
    return out;
  };
}
export function pcm16(samples: Float32Array): Uint8Array {
  const bytes = new Uint8Array(samples.length * 2); const view = new DataView(bytes.buffer);
  samples.forEach((sample, i) => { const n = Math.min(1, Math.max(-1, sample)); view.setInt16(i * 2, n < 0 ? n * 32768 : n * 32767, true); });
  return bytes;
}
