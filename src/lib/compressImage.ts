const MAX_PX = 1024;
const QUALITY = 0.82;
const TIMEOUT_MS = 12_000;

export const MAX_RAW_BYTES = 30 * 1024 * 1024;
export const MAX_SEND_BYTES = 5 * 1024 * 1024;
export const SENDABLE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export function compressImage(file: File): Promise<File | null> {
  return new Promise(resolve => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    let settled = false;
    const done = (result: File | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(result);
    };
    const timer = setTimeout(() => done(null), TIMEOUT_MS);
    img.onload = () => {
      try {
        const { naturalWidth: w, naturalHeight: h } = img;
        const scale = Math.min(1, MAX_PX / Math.max(w, h));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) { done(null); return; }
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(blob => {
          const name = `${file.name.replace(/\.[^.]+$/, '') || 'foto'}.jpg`;
          done(blob ? new File([blob], name, { type: 'image/jpeg' }) : null);
        }, 'image/jpeg', QUALITY);
      } catch {
        done(null);
      }
    };
    img.onerror = () => done(null);
    img.src = url;
  });
}
