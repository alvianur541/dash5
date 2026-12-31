export const PRICE_HEAD_RE = /^(harga(?:\s+(?:satuan|total|normal|promo))?|sub-?total|total|(?:(?:unit|normal|promo)\s+)?price)(?:\s*\(?(?:rp|idr)\)?)?$/i;
export const PRICE_SRC_RE = /^\s*(?:sumber harga|price source)\s*:\s*hexindoparts\.com\.?\s*$/i;

const LABEL_ID = 'Sumber harga: Hexindoparts.com';
const LABEL_EN = 'Price source: Hexindoparts.com';
const AKHIR = String.raw`(?=\s*(?:[.·•|;]|$))`;
const SUMBER_RE = new RegExp(String.raw`^(?:(?:sumber harga|price source)\s*:\s*(?:www\.)?hexindoparts\.com|reman\s*:\s*(?:daftar harga promo|promotional price list)\.\s*(?:cek harga online|online check)\s*:\s*hexindoparts\.com)` + AKHIR, 'i');
const KETERANGAN_RE = new RegExp(String.raw`^(?:(?:semua\s+)?harga(?:\s+(?:promo|normal|di atas))*\s+belum termasuk ppn(?:\s*\d+\s*%)?(?:\s*\([^)\n]*\))?|(?:all\s+)?(?:promo\s+)?prices?\s+(?:excludes?|do(?:es)? not include)\s+vat(?:\s*\([^)\n]*\))?|promo q\d fy\d{4}|(?:periode promo|promo period)\s*:\s*[^.\n]+)` + AKHIR, 'i');
const PISAH_RE = /^[\s.·•|;]+/;
const KETIKAN = [LABEL_ID, LABEL_EN, 'Harga belum termasuk PPN.', 'Prices exclude VAT.'].map(s => s.toLowerCase());

const barisTabel = (s: string) => /^\s*\|/.test(s);
const garisKepala = (s = '') => /^\s*\|[\s:|-]*-[\s:|-]*$/.test(s);
const selHarga = (s: string) => s.split('|').map(c => c.replace(/[*`]/g, '').trim())
  .find(c => /harga|price/i.test(c) && PRICE_HEAD_RE.test(c));

function urai(baris: string) {
  let sisa = baris.replace(/^[\s>]*(?:[-*]\s+)?/, '').replace(/\*/g, '').trim();
  let sumber = false;
  let cocok = false;
  for (;;) {
    const s = SUMBER_RE.exec(sisa);
    const m = s ?? KETERANGAN_RE.exec(sisa);
    if (!m) return { sumber, cocok, sisa };
    sumber ||= !!s;
    cocok = true;
    sisa = sisa.slice(m[0].length).replace(PISAH_RE, '');
  }
}

const SITUS_WEB_RE = /\n*^(?:Rujukan web|Web references): [\w-]+(?:\.[\w-]+)+(?: · [\w-]+(?:\.[\w-]+)+)*[ \t]*$/gim;

export const tanpaSitusWeb = (text: string): string => text.replace(SITUS_WEB_RE, '');

export function labelHarga(text: string, mengalir = false): string {
  if (!/harga|price/i.test(text)) return text;
  const baris = text.split('\n');
  const kepala = (i: number) => barisTabel(baris[i]) && garisKepala(baris[i + 1]) ? selHarga(baris[i]) : undefined;
  const adaTabel = baris.some((_, i) => kepala(i));
  const out: string[] = [];
  let sesudahTabel = false;
  for (let i = 0; i < baris.length; i++) {
    const harga = kepala(i);
    if (harga) {
      let j = i;
      while (j < baris.length && barisTabel(baris[j])) out.push(baris[j++]);
      if (!mengalir || j < baris.length - 1) {
        out.push('', (/^\s*/.exec(baris[i])?.[0] ?? '') + (/price/i.test(harga) ? LABEL_EN : LABEL_ID), '');
      }
      sesudahTabel = true;
      i = j - 1;
      continue;
    }
    const polos = baris[i].trim().toLowerCase();
    if (mengalir && sesudahTabel && i === baris.length - 1 && polos && KETIKAN.some(k => k.startsWith(polos))) continue;
    const { sumber, cocok, sisa } = barisTabel(baris[i]) ? { sumber: false, cocok: false, sisa: '' } : urai(baris[i]);
    if (!cocok || (!sumber && !sesudahTabel)) { out.push(baris[i]); continue; }
    if (!adaTabel) out.push(/^[\s>*-]*price/i.test(baris[i]) ? LABEL_EN : LABEL_ID, '');
    if (sisa) out.push(sisa);
  }
  const hasil = out.join('\n');
  return hasil === text ? text : hasil.replace(/\n{3,}/g, '\n\n').trimEnd();
}
