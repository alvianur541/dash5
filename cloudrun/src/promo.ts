export const PROMO_KATEGORI = 'PROMO Q3 FY2026';
export const PROMO_BERAKHIR = '2026-12-31';

const tanggalJakarta = (now: Date): string =>
  new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10);

export const promoAktif = (now?: Date): boolean => {
  const uji = process.env.PROMO_UJI;
  if (!now && (uji === 'on' || uji === 'off')) return uji === 'on';
  return tanggalJakarta(now ?? new Date()) <= PROMO_BERAKHIR;
};

export function qualifyDiscount(text: string): string {
  return text.replace(/\b(?:(?:tidak|belum|nggak|gak) (?:ada|tersedia) (?:program )?(diskon|promo)(?: (?:atau|dan) (?:diskon|promo))?(?: (?:yang )?(?:berlaku|aktif))?|(diskon|promo)( untuk [\w -]{1,48}?)?(?: (?:yang )?(?:berlaku|aktif))? (?:tidak|belum) (?:ada|tersedia|berlaku|aktif))\b/gi,
    (claim, before, after, scope = '') => {
      const noun = before ?? after;
      return `${/^[A-Z]/.test(claim) ? noun[0].toUpperCase() + noun.slice(1) : noun}${scope} belum terverifikasi`;
    });
}

const SEL_HARGA_RE = /\|\s*(?:(?:Normal|Promo|Disc):\s*)?(?:Rp\s?[\d.]+|\d{1,3}\s*%)\s*(?=\||$)/g;
const BLOK_WEB = '[HARGA HEXINDOPARTS.COM';

export function tanpaHargaDb(text: string): string {
  let diBlokWeb = false;
  return text.split('\n').flatMap(line => {
    if (line.startsWith(BLOK_WEB)) diBlokWeb = true;
    else if (!line.trim()) diBlokWeb = false;
    if (diBlokWeb) return [line];
    if (/^\s*(Periode Promo|Document:\s*PROMO|Syarat\s*:|Ketentuan\s*:|Pemesanan harus diinvoice)/i.test(line)) return [];
    if (/Harga Normal\s*\|\s*Disc\s*\|\s*Harga Promo/i.test(line)) return [line.replace(/\s*\|\s*Harga Normal\s*\|\s*Disc\s*\|\s*Harga Promo(?:\s*\[Keterangan unit\])?\s*$/i, '')];
    if (/Rp\s?[\d.]+/.test(line) && line.includes('|')) {
      const tag = line.match(/\s*(\[[^\]]{2,40}\])\s*$/)?.[1];
      const tanpaTag = tag ? line.replace(/\s*\[[^\]]{2,40}\]\s*$/, '') : line;
      const bersih = tanpaTag.replace(SEL_HARGA_RE, '').replace(/\s+$/, '').replace(/\s*\|\s*Rp\s?[\d.]+\s*/g, ' ');
      return [tag && !/new item/i.test(tag) ? `${bersih}  ${tag}` : bersih];
    }
    return [line
      .replace(/\bPROMO Q\d FY\d{4}\b/g, 'DAFTAR PARTS')
      .replace(/--- HARGA PROMO \(khusus PN di atas\) ---/g, '--- PARTS TERDAFTAR (khusus PN di atas) ---')
      .replace(/PARTS CATALOG & PROMO/g, 'PARTS CATALOG')];
  }).join('\n');
}

const angkaRp = (s: string): string => s.replace(/\D/g, '');

export function hargaPromo(data: string): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  let diPromo = false;
  for (const line of data.split('\n')) {
    if (/^Section:|^---/.test(line.trim())) diPromo = /^Section:\s*PROMO Q\d FY\d{4}\b|^--- HARGA PROMO/i.test(line.trim());
    const bentukPromo = /\|\s*\d{1,2}\s*%\s*\|/.test(line) && (line.match(/Rp\s?[\d.]+/g) ?? []).length >= 2;
    if (!(diPromo || bentukPromo) || !line.includes('|')) continue;
    const pn = line.split('|')[0].replace(/[*`]/g, '').trim().toUpperCase();
    const harga = [...line.matchAll(/Rp\s?([\d.]+)/g)].map(m => angkaRp(m[1]));
    if (!pn || !harga.length) continue;
    const set = out.get(pn) ?? new Set<string>();
    harga.forEach(h => set.add(h));
    out.set(pn, set);
  }
  return out;
}

export const LABEL_PROMO = 'Promo ' + (/Q\d/.exec(PROMO_KATEGORI)?.[0] ?? '');

export function hargaPromoSaja(data: string): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const line of data.split('\n')) {
    const promo = line.match(/\|\s*(?:Disc:\s*)?\d{1,2}\s*%\s*\|\s*(?:Promo:\s*)?Rp\s?([\d.]+)/i)?.[1];
    const pn = line.split('|')[0].replace(/[*`]/g, '').trim().toUpperCase();
    if (!promo || !pn) continue;
    out.set(pn, (out.get(pn) ?? new Set<string>()).add(angkaRp(promo)));
  }
  return out;
}

const polos = (c = ''): string => c.replace(/[*`]/g, '').trim();
const RP_SEL_RE = /^(?:Rp|IDR)\.?\s*\d[\d.,]*$/i;

export function tandaiPromo(text: string, promo: Map<string, Set<string>> = new Map()): string {
  const baris = text.split('\n');
  const tabel = (i: number) => /^\s*\|/.test(baris[i] ?? '');
  for (let i = 0; i < baris.length; i++) {
    if (!tabel(i)) continue;
    let akhir = i;
    while (tabel(akhir + 1)) akhir++;
    const sel = baris.slice(i, akhir + 1).map(l => l.trim().replace(/^\||\|$/g, '').split('|'));
    const kepala = sel[0].map(polos);
    const kolPn = kepala.findIndex(c => /^(?:PN|P\/N|part\s*(?:number|no\.?)|nomor part)$/i.test(c));
    const kolPromo = kepala.findIndex(c => /^(?:harga promo|promo price)\b/i.test(c));
    const kolHarga = kepala.findIndex(c => /^(?:harga|(?:(?:unit|normal|promo)\s+)?price)\b/i.test(c));
    const kena = kolPn < 0 || kolHarga < 0 ? [] : sel.flatMap((c, n) => {
      if (n < 2 || !/\d{3}/.test(polos(c[kolPn]))) return [];
      const harga = polos(c[kolPromo >= 0 ? kolPromo : kolHarga]);
      if (!RP_SEL_RE.test(harga)) return [];
      return kolPromo >= 0 || promo.get(polos(c[kolPn]).toUpperCase())?.has(angkaRp(harga)) ? [n] : [];
    });
    if (kena.length) {
      const en = /price/i.test(kepala[kolHarga]);
      let kolKet = kepala.findIndex(c => /^(?:keterangan|ket\.?|catatan|remarks?|notes?)$/i.test(c));
      if (kolKet < 0) {
        kolKet = kepala.length;
        sel.forEach((c, n) => { while (c.length < kolKet) c.push(' '); c[kolKet] = n === 0 ? (en ? ' Remarks ' : ' Keterangan ') : n === 1 ? ' :--- ' : ' '; });
      }
      for (const n of kena) {
        const isi = (sel[n][kolKet] ?? '').replace(/\bPROMO (Q\d)(?: FY\d{4})?\b/gi, 'Promo $1').trim();
        sel[n][kolKet] = /\bPromo Q\d/.test(isi) ? ` ${isi} ` : ` ${LABEL_PROMO}${/^[-–—]?$/.test(isi) ? '' : ' · ' + isi} `;
      }
      sel.forEach((c, n) => { baris[i + n] = (/^\s*/.exec(baris[i + n])?.[0] ?? '') + `|${c.join('|')}|`; });
    }
    i = akhir;
  }
  return baris.join('\n');
}
