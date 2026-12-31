import type { SessionMeta } from '../types';

export interface KelompokRiwayat { label: string; items: SessionMeta[] }

const HARI = 86_400_000;
const BATAS: [number, string][] = [[0, 'Hari ini'], [1, 'Kemarin'], [7, '7 hari terakhir'], [30, '30 hari terakhir']];
const TERLAMA = 'Lebih lama';

const awalHari = (t: Date) => new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
const rapat = (s: string) => s.replace(/[\s-]+/g, '');

export function cariRiwayat(sessions: SessionMeta[], query: string): SessionMeta[] {
  const kata = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!kata.length) return sessions;
  return sessions.filter(s => {
    const teks = `${s.title} ${s.model}`.toLowerCase();
    const padat = rapat(teks);
    return kata.every(k => teks.includes(k) || (/\d/.test(k) && padat.includes(rapat(k))));
  });
}

export function kelompokRiwayat(sessions: SessionMeta[], now = new Date()): KelompokRiwayat[] {
  const hariIni = awalHari(now);
  const isi = new Map<string, SessionMeta[]>();
  for (const s of sessions) {
    const selisih = Math.round((hariIni - awalHari(new Date(s.updatedAt))) / HARI);
    const label = BATAS.find(([maks]) => selisih <= maks)?.[1] ?? TERLAMA;
    isi.set(label, [...(isi.get(label) ?? []), s]);
  }
  return [...BATAS.map(([, label]) => label), TERLAMA]
    .flatMap(label => (isi.has(label) ? [{ label, items: isi.get(label)! }] : []));
}
