type HasilCek = 'standar' | 'normal' | 'luar';

const LUAR = '(?:di luar|di bawah|di atas|kurang|lebih|tidak normal|tidak sesuai|ada yang tidak|abnormal|out(?:side)?|not|below|above)';
const LABEL_RE = new RegExp(`^(?:(Standar|Standard)|((?:Kalau|If) normal)|(?:Kalau|If) ${LUAR})\\b[^:\\n]{0,60}:`, 'i');
const BARIS_LABEL_RE = new RegExp(`^\\s*(?:[-*•]\\s+)?(\\*\\*(?:Standar|Standard|(?:Kalau|If) (?:normal|${LUAR}))\\b[^*\\n]{0,60}\\*\\*.*)$`, 'i');
const ADA_CEK_RE = /\*\*(?:Kalau|If) normal\b/i;
const CABANG_RE = /:\s*\*\*\s*:?\s*$|\*\*\s*:\s*$/;
const KODE = '(?:[A-Z]{1,3}:\\s*)?(?=[A-Z0-9-]*\\d)[A-Z0-9]+(?:-[A-Z0-9]+)*(?:/\\d+)?';
const KODE_RE = new RegExp(`^((?:[Ff]ault )?(?:[Kk]ode|[Cc]ode) ${KODE}(?:\\s*/\\s*${KODE}|\\s*\\(${KODE}\\))*)(?:\\s*[:–—-]\\s+(\\S.*))?$`);
const DUGAAN_RE = /^\s*((?:Dugaan|Cause)\s+\d+)\s*[.:–—-]\s*(\S.*)$/i;
const DATA_RE = /\b(?:spec(?:s|ifications?)?|spesifikasi|data|standards?|standar|settings?|setelan|prices?|pricing|harga|dimensions?|dimensi|capacity|capacities|kapasitas|weights?|berat|part numbers?|tightening torques?)\b/i;
const BUKAN_DATA_RE = /\b(?:procedures?|prosedur|steps?|langkah|cara|how|inspection|pemeriksaan|pengecekan|check(?:s|ing)?|cek|preparation|persiapan|causes?|penyebab|analysis|analisa)\b/i;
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

export function judulKode(text: string): { nomor: string; judul: string } | null {
  const cocok = KODE_RE.exec(text.trim()) ?? DUGAAN_RE.exec(text);
  return cocok ? { nomor: cocok[1], judul: (cocok[2] ?? '').trim() } : null;
}

export function judulData(text: string): boolean {
  return DATA_RE.test(text) && !BUKAN_DATA_RE.test(text);
}

interface Induk { geser: number; cabang: boolean; anak: number | null }

const menjorok = (baris: string): number => baris.length - baris.trimStart().length;

export function rapikanHasilCek(md: string): string {
  if (!ADA_CEK_RE.test(md)) return md;
  let kode = false;
  let induk = null as Induk | null;
  const out: string[] = [];
  for (const mentah of md.split('\n')) {
    const baris = mentah.replace(/^[ \t]+/, awal => awal.replace(/\t/g, '    '));
    if (/^\s*(?:```|~~~)/.test(baris)) { kode = !kode; induk = null; }
    if (kode || !baris.trim()) { out.push(baris); continue; }
    const jarak = menjorok(baris);
    if (induk && jarak < induk.geser) induk = null;
    const dalamCabang = !!induk?.cabang && jarak > induk.geser;
    const label: RegExpExecArray | null = dalamCabang ? null : BARIS_LABEL_RE.exec(baris);
    if (label) {
      if (out.length && out[out.length - 1].trim()) out.push('');
      out.push(label[1], '');
      induk = { geser: jarak, cabang: CABANG_RE.test(label[1]), anak: null };
      continue;
    }
    if (!induk) { out.push(baris); continue; }
    if (jarak === induk.geser) induk = { geser: jarak, cabang: false, anak: jarak };
    else induk.anak ??= jarak;
    out.push(baris.slice(Math.min(jarak, induk.anak ?? jarak)));
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd();
}
