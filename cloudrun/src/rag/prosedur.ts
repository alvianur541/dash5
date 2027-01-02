import { type SearchResult, sb } from './retrieve';
import { unitVariant } from '../deps';

const KATA_KERJA = '(?:Removal and Installation|Removal|Installation|Disassembly and Assembly|Disassembly|Assembly)';
const PROSEDUR_HEAD = new RegExp(`^#{2,5}\\s+(${KATA_KERJA})\\s+of\\s+(.+?)\\s*$`, 'i');
const BATAS_HEAD = /^#{2,5}\s+(?:Structure|Maintenance Standard|Special Tools?|Precautions?|Specifications?)\b/i;
const BATAS_HURUF = 18000;
const KERJA_UTUH = /\b(?:(?:meng|me)?(?:ganti|lepas|copot|pasang)|memasang|mencopot)/i;
const KERJA_DALAM = /\b(?:seal\w*|o-?ring\w*|plunger|piston|spool|rotor|valve\s*plate|friction\s*plate|bongkar|overhaul|rakit)\b/i;

const MODEL_BERJUDUL_GRUP: ReadonlySet<string> = new Set(['ZX138MF-5G', 'ZX65USB-5A']);

const ALIAS: Array<{ re: RegExp; target: string[] }> = [
  { re: /\b(?:main\s*pump|hydraulic\s*pump|hyd\s*pump|pump\s*device|(?:pompa|pump)\s+(?:utama|hidro\w*|hydro\w*))\b/, target: ['pump device', 'hst pump', 'gear pump', 'hydraulic pump'] },
  { re: /\bparking\s*brake|\brem\s+(?:parkir|tangan)\b/, target: ['parking brake'] },
  { re: /\b(?:service\s*brake|brake\s*(?:dis[ck]|lining|pad|piston)|(?:kampas|cakram|piringan|disc|disk)\s+(?:rem|brake))\b/, target: ['service brake', 'axle disassembly', 'axle assembly'] },
  { re: /\b(?:axle|gardan)\b/, target: ['axle'] },
  { re: /\bdifferential\b/, target: ['differential'] },
  { re: /\b(?:transmission|transmisi)\b(?!\s+(?:oil|filter|oli))/, target: ['transmission'] },
  { re: /\btorque\s*converter\b/, target: ['torque converter'] },
  { re: /\bpropeller\s*shaft|\bkopel\b/, target: ['propeller shaft'] },
  { re: /\b(?:track\s*adjuster|front\s*idler|upper\s*roller|lower\s*roller|counterweight|center\s*(?:hinge|pin)|charging\s*block|orbitrol|radiator)\b/, target: [] },
];

export const tanpaKomponenDalam = (teks: string): string => teks.replace(new RegExp(KERJA_DALAM.source, 'gi'), ' ');

export const mintaUnitUtuh = (question: string): boolean => KERJA_UTUH.test(question) && !KERJA_DALAM.test(question);

export function aliasTargets(text: string): string[] {
  const t = text.toLowerCase();
  for (const a of ALIAS) {
    const hit = a.re.exec(t);
    if (hit) return a.target.length ? a.target : [hit[0].replace(/\s+/g, ' ')];
  }
  return [];
}

export function targetCadangan(targets: string[]): string[] {
  const out = new Set<string>();
  for (const t of targets) {
    const m = /^(swing|travel)\s+(?:motor|gearbox|gear|device)$/.exec(t);
    if (m) out.add(`${m[1]} device`);
    if (t === 'travel gearbox') out.add('travel reduction gear');
  }
  return [...out].filter(t => !targets.includes(t));
}

type Prosedur = { jenis: string; nama: string; bagian: string; row: SearchResult; isi: string };

export const rapatkanSpasi = (isi: string): string => isi.replace(/[ \t]{2,}/g, ' ').replace(/(?:\n ?){3,}/g, '\n\n').trim();

export const ringkasTabel = (isi: string): string => isi
  .replace(/ソ+/g, '')
  .replace(/<\/t[dh]>\s*<t[dh][^>]*>/gi, ' | ')
  .replace(/<\/?(?:table|thead|tbody|tr|td|th|br|b)\b[^>]*>/gi, ' ')
  .replace(/[ \t]{2,}/g, ' ')
  .replace(/\n(?:\s*\n)+/g, '\n');

const varianLain = (teks: string, inti: string): boolean => /\bZX\d/i.test(teks) && !teks.toUpperCase().includes(inti);

export function potongProsedur(rows: SearchResult[], model: string): Prosedur[] {
  const inti = model.replace(/^ZX/, '').replace(/-.*$/, '').toUpperCase();
  const hasil: Prosedur[] = [];
  let kini: Prosedur | null = null;
  let lain = false;
  let idLalu = Number.NaN;
  for (const row of rows) {
    const id = Number(row.id);
    const judul = row.content.split('\n')[0].replace(/^Section:\s*/i, '').trim();
    if (id !== idLalu + 1) kini = null;
    idLalu = id;
    if (!judul.includes('→')) lain = varianLain(judul, inti);
    const isi = row.content.replace(/^(?:(?:Section|Model|Kategori|Document):[^\n]*\n)+/i, '');
    for (const baris of isi.split('\n')) {
      const grup = /^#{1,3}\s+Group\s+\d+\s+(.+)$/i.exec(baris);
      if (grup) { lain = varianLain(grup[1], inti); continue; }
      if (/^#{1,3}\s+SECTION\s+\d/i.test(baris)) continue;
      const head = PROSEDUR_HEAD.exec(baris);
      if (head) {
        const jenis = head[1].toLowerCase();
        const nama = head[2].trim();
        if (lain || varianLain(nama, inti)) { kini = null; continue; }
        if (kini && kini.jenis === jenis && kini.nama.toLowerCase() === nama.toLowerCase()) continue;
        kini = { jenis, nama, bagian: judul.split(/\s+-\s+Group|\s+→/)[0], row, isi: '' };
        hasil.push(kini);
        continue;
      }
      if (BATAS_HEAD.test(baris)) { kini = null; continue; }
      if (kini && !lain) kini.isi += `${baris}\n`;
    }
  }
  const khusus = new Set(hasil.filter(p => /\bZX\d/i.test(p.nama)).map(p => `${p.jenis}|${p.nama.replace(/\s*\(.*$/, '').toLowerCase()}`));
  return hasil
    .map(p => ({ ...p, isi: ringkasTabel(p.isi) }))
    .filter(p => p.isi.trim().length > 80 && (/\bZX\d/i.test(p.nama) || !khusus.has(`${p.jenis}|${p.nama.toLowerCase()}`)));
}

export function pilihProsedur(semua: Prosedur[], targets: string[], unitUtuh: boolean): Prosedur[] {
  const cocok = (p: Prosedur, daftar: string[]) => daftar.some(t => {
    const nama = p.nama.toLowerCase();
    return t.split(' ').every(k => nama.includes(k)) && !(/\bpilot valve\b/.test(nama) && !/pilot/.test(t));
  });
  const utuh = (p: Prosedur) => /^(?:removal|installation)/.test(p.jenis);
  const cadangan = targetCadangan(targets);
  for (const [mauUtuh, daftar] of [[unitUtuh, targets], [unitUtuh, cadangan], [!unitUtuh, targets], [!unitUtuh, cadangan]] as const) {
    const dapat = semua.filter(p => utuh(p) === mauUtuh && cocok(p, daftar));
    const urutan = (p: Prosedur) => /^assembly/.test(p.jenis) ? 1 : 0;
    if (dapat.length) return dapat.map((p, i) => ({ p, i })).sort((a, b) => urutan(a.p) - urutan(b.p) || a.i - b.i).map(x => x.p);
  }
  return [];
}

export async function findGroupProcedures(model: string, targets: string[], unitUtuh: boolean): Promise<SearchResult[]> {
  if (!MODEL_BERJUDUL_GRUP.has(model) || !targets.length || !sb()) return [];
  const pola = [...targets, ...targetCadangan(targets)].map(t => t.split(' ').join('[^\\n]*')).join('|');
  const { data: hits } = await sb().from('documents').select('id')
    .contains('metadata', { Model: model, Kategori: 'WORKSHOP MANUAL' })
    .filter('content', 'imatch', `\\n#+ +(Removal|Installation|Disassembly|Assembly)[^\\n]* of [^\\n]*(${pola})`)
    .order('id').limit(40);
  const ids = new Set<number>();
  for (const h of hits ?? []) for (let i = 0; i <= 2; i++) ids.add(Number(h.id) + i);
  if (!ids.size) return [];
  const { data: rows } = await sb().from('documents').select('id, content, metadata')
    .contains('metadata', { Model: model, Kategori: 'WORKSHOP MANUAL' })
    .in('id', [...ids]).order('id').limit(60);
  const untuk = (unit: string) => pilihProsedur(potongProsedur(rows ?? [], unit), targets, unitUtuh);
  const khusus = unitVariant()?.targets.flatMap(untuk) ?? [];
  const dipilih = khusus.length ? khusus : untuk(model);
  const keluar: SearchResult[] = [];
  let total = 0;
  const belum: string[] = [];
  for (const p of dipilih) {
    const judul = `${p.jenis.replace(/\b\w/g, c => c.toUpperCase())} of ${p.nama}`;
    if (belum.length || total + p.isi.length > BATAS_HURUF) { belum.push(judul); continue; }
    total += p.isi.length;
    keluar.push({ ...p.row, content: `Section: ${p.bagian} - ${judul}\nModel: ${model}\nKategori: WORKSHOP MANUAL\n\n${p.isi.trim()}` });
  }
  if (keluar.length && belum.length) keluar.at(-1)!.content += `\n\n[Bagian lain yang ada di manual tetapi belum dimuat di sini: ${belum.join('; ')}. Tawarkan bila relevan, jangan mengarang isinya.]`;
  return keluar;
}

type JadwalServis = { utama: string[]; ikut: Array<{ jam: number; kerja: string[] }>; lengkapnya: SearchResult[] };

export function susunJadwal(rows: SearchResult[], jam: number): JadwalServis {
  const peta = new Map<number, Set<string>>();
  const lengkapnya: SearchResult[] = [];
  const tambah = (n: number, kerja: string) => {
    const bersih = kerja.replace(/\s*\(bagian[^)]*\)\s*/gi, ' ').replace(/^(?:[A-Z]\.\s+)/, '').replace(/\u00AD/g, '').replace(/\s+/g, ' ').trim();
    if (n < 250 || jam % n !== 0 || bersih.length < 5) return;
    if (!peta.has(n)) peta.set(n, new Set());
    peta.get(n)!.add(bersih);
  };
  for (const row of rows) {
    const judul = row.content.split('\n')[0].replace(/^Section:\s*MAINTENANCE\s*-\s*/i, '').trim();
    const depan = /^Every\s+([\d,]+)\s+Hours[^-]*-\s*(.+)$/i.exec(judul);
    if (depan) {
      const n = Number(depan[1].replace(/,/g, ''));
      const bagian = depan[2].split(' / ').filter(k => !/^Every\s+[\d,]+\s+Hours/i.test(k));
      for (const k of bagian) tambah(n, k.replace(/\s*…\s*$/, ''));
      if (n === jam && /…\s*$/.test(judul)) lengkapnya.push(row);
      continue;
    }
    for (const potong of judul.split(/\s+\/\s+|(?<=hours)\s+(?=[A-Z][a-z]+ [A-Z])/)) {
      const angka = [...potong.matchAll(/every\s+([\d,]+)\s+hours/gi)].map(m => Number(m[1].replace(/,/g, ''))).filter(n => n >= 250 && jam % n === 0);
      if (angka.length) tambah(Math.max(...angka), potong.split(/\s*---/)[0]);
    }
  }
  const urut = [...peta.keys()].sort((a, b) => b - a);
  return {
    utama: [...(peta.get(jam) ?? [])],
    ikut: urut.filter(n => n !== jam).map(n => ({ jam: n, kerja: [...peta.get(n)!] })),
    lengkapnya,
  };
}

export async function findIntervalJobs(model: string, jam: number): Promise<{ content: string; rows: SearchResult[] } | null> {
  if (!sb() || !(jam >= 250)) return null;
  try {
    const { data } = await sb().from('documents').select('id, content, metadata')
      .contains('metadata', { Model: model, Kategori: 'OPERATOR MANUAL' })
      .filter('content', 'imatch', '^Section: MAINTENANCE[^\\n]*every [0-9,]+ hours')
      .order('id').limit(80);
    const rows: SearchResult[] = data ?? [];
    const jadwal = susunJadwal(rows, jam);
    if (!jadwal.utama.length) return null;
    const daftar = (kerja: string[]) => kerja.map(k => `- ${k}`).join('\n');
    const content = [
      `[JADWAL SERVIS OPERATOR MANUAL ${model}, ${jam} JAM. Sebut SEMUA pekerjaan khusus ${jam} jam, lalu pekerjaan interval lebih kecil yang ikut jatuh tempo. Nama pekerjaan ditulis persis. PN dan harga hanya untuk item yang namanya cocok di data promo; item lain tanpa PN.]`,
      `Pekerjaan setiap ${jam} jam:\n${daftar(jadwal.utama)}`,
      ...jadwal.ikut.map(i => `Ikut jatuh tempo (setiap ${i.jam} jam):\n${daftar(i.kerja)}`),
      ...jadwal.lengkapnya.map(r => r.content),
    ].join('\n\n');
    console.info('[jadwal] %d jam utama=%d', jam, jadwal.utama.length);
    return { content, rows };
  } catch {
    return null;
  }
}
