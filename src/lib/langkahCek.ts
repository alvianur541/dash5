export type HasilCek = 'standar' | 'normal' | 'luar';

const LUAR = '(?:di luar|di bawah|di atas|kurang|lebih|tidak normal|tidak sesuai|ada yang tidak|abnormal|out(?:side)?|not|below|above)';
const LABEL_RE = new RegExp(`^(?:(Standar|Standard)|((?:Kalau|If) normal)|(?:Kalau|If) ${LUAR})\\b[^:\\n]{0,60}:`, 'i');
const BARIS_LABEL_RE = new RegExp(`^\\s*(?:[-*•]\\s+)?(\\*\\*(?:Standar|Standard|(?:Kalau|If) (?:normal|${LUAR}))\\b[^*\\n]{0,60}\\*\\*.*)$`, 'i');
const ADA_CEK_RE = /\*\*(?:Kalau|If) normal\b/i;
const LANGKAH_RE = /^\s*((?:Langkah|Step)\s+\d+)\s*[.:–—-]\s*(\S.*)$/i;

export function hasilCek(text: string): HasilCek | null {
  const cocok = LABEL_RE.exec(text.trim());
  if (!cocok) return null;
  return cocok[1] ? 'standar' : cocok[2] ? 'normal' : 'luar';
}

export function judulLangkah(text: string): { nomor: string; judul: string } | null {
  const cocok = LANGKAH_RE.exec(text);
  return cocok ? { nomor: cocok[1], judul: cocok[2].trim() } : null;
}

export function rapikanHasilCek(md: string): string {
  if (!ADA_CEK_RE.test(md)) return md;
  let kode = false;
  const out: string[] = [];
  for (const baris of md.split('\n')) {
    if (/^\s*(?:```|~~~)/.test(baris)) kode = !kode;
    const label = kode ? null : BARIS_LABEL_RE.exec(baris);
    if (!label) { out.push(baris); continue; }
    if (out.length && out[out.length - 1].trim()) out.push('');
    out.push(label[1], '');
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd();
}
