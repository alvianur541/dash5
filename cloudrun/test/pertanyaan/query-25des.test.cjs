const fs = require('fs');
const h = require('../helpers.cjs');
const { suite, mockDeps, runWithDeps, lanjutanDiagnosa, adalahLaporan, liveAmbiguous, detectLang, rapikanFormat, isMultiAspectQuery, findRepairSections, findCheckAdjustment, generateResponseStream } = h;

const JAWABAN = `Engine berputar tapi tidak hidup biasanya karena bahan bakar tidak sampai.

### Kemungkinan penyebab
- Fuel filter tersumbat
- Engine shut off motor tidak bergerak
- Udara masuk ke saluran bahan bakar

### Langkah 1. Cek fuel filter
1. Buka filter.

Kabari hasil cek filter dan shut off motor.`;
const LANJUTAN = `Shut off motor yang diam membuat bahan bakar tertutup.

### Berikutnya
1. Gerakkan linkage dengan tangan.`;

const DATA = process.env.DATA_NYATA ? JSON.parse(fs.readFileSync(process.env.DATA_NYATA, 'utf8')) : [
  [9025, 'D&R HYDRAULIC - Hydraulic Pump Assembly / Hydraulic Cylinder'],
  [9026, 'D&R HYDRAULIC - Hydraulic Cylinder (Part 1/5)'],
  [9027, 'D&R HYDRAULIC - Hydraulic Cylinder (Part 2/5)'],
  [9028, 'D&R HYDRAULIC - Hydraulic Cylinder (Part 3/5)'],
  [9039, 'D&R HYDRAULIC SERVICE STANDARD - Hydraulic Cylinder'],
  [12609, 'ELECTRICAL F&S - Fuse'],
  [12614, 'ELECTRICAL F&S - Engine Stop Circuit'],
].map(([id, judul]) => ({ id, metadata: { Model: 'KCM 60ZV', Kategori: 'WORKSHOP MANUAL' }, content: `Section: ${judul}\nIsi     bagian ${id}.\n\n\n\nSelesai` }));

function db() {
  const table = () => {
    let cocok = () => true;
    const q = {
      select: () => q, contains: () => q, limit: () => q,
      filter: (_c, _o, v) => { const re = new RegExp(v, 'i'); cocok = r => re.test(r.content); return q; },
      or: v => { const awal = v.split(',').map(p => p.replace('content.ilike.', '').replace(/%$/, '').toLowerCase()); cocok = r => awal.some(a => r.content.toLowerCase().startsWith(a)); return q; },
      then: ok => Promise.resolve({ data: DATA.filter(cocok), error: null }).then(ok),
    };
    return q;
  };
  return { from: table, rpc: async () => ({ data: [], error: null }) };
}

module.exports = async function () {
  const { t, done } = suite('query 24–25 Des: lanjutan diagnosa, data KCM, tabel harga, suara');

  const riwayat = [{ role: 'user', content: 'Bisa crank tapi enggak mau hidup' }, { role: 'assistant', content: JAWABAN }];
  t(lanjutanDiagnosa(riwayat, 'Filternya aman.'), 'hasil cek komponen yang dibahas → lanjutan');
  t(lanjutanDiagnosa(riwayat, 'Shut off motornya enggak gerak.'), '"enggak gerak" pada komponen yang dibahas → lanjutan');
  t(lanjutanDiagnosa([...riwayat, { role: 'user', content: 'Shut off motornya enggak gerak.' }, { role: 'assistant', content: LANJUTAN }], 'Kalau begitu bisa langsung hidup.'), '"kalau begitu …" → lanjutan');
  t(!lanjutanDiagnosa(riwayat, 'Unit tidak bisa swing'), 'keluhan sistem lain → tetap keluhan baru');
  t(!lanjutanDiagnosa(riwayat, 'boom lambat naik'), 'boom lambat → tetap keluhan baru');
  t(!lanjutanDiagnosa(riwayat, 'harga fuel filter ada?'), 'tanya harga bukan laporan');
  t(!lanjutanDiagnosa([{ role: 'assistant', content: 'Halo, ada yang bisa dibantu?' }], 'filternya aman'), 'tanpa diagnosa sebelumnya → bukan lanjutan');
  t(!adalahLaporan('Unit tidak bisa swing'), 'keluhan awal tidak dianggap laporan');

  const { d } = mockDeps([], { supabase: db() });
  for (const s of ['shut off motornya enggak gerak', 'bisa crank tapi enggak mau hidup', 'engine stop motor cara cek']) {
    const ca = await runWithDeps(d, () => findCheckAdjustment('KCM 60ZV', s, ''));
    t(!!ca && ca.includes('Engine Stop Circuit') && ca.includes('Fuse'), `KCM "${s}" → rangkaian stop motor + fuse`);
  }
  t(!(await runWithDeps(d, () => findCheckAdjustment('KCM 60ZV', 'swing motor bocor', ''))), 'motor lain tidak menarik rangkaian stop motor');

  const alat = await runWithDeps(d, () => findRepairSections('KCM 60ZV', 'Cek kunci untuk resealing streering cylinder', [], ''));
  t(!!alat && alat.titles.some(x => /Hydraulic Cylinder \(Part 3\/5\)/.test(x)), 'kunci reseal steering cylinder KCM → bab D&R Hydraulic Cylinder: ' + (alat?.titles ?? []).join(' · '));
  t(!!alat && !/ {2,}|\n{3,}/.test(alat.content), 'spasi kosong tabel dipadatkan');
  t(!(await runWithDeps(d, () => findRepairSections('KCM 60ZV', 'kunci kontak tidak bisa diputar', [], ''))), 'kunci kontak bukan prosedur bongkar');

  t(!isMultiAspectQuery('Carikan partnumber dn hargany'), '"partnumber dn hargany" satu permintaan, tidak dipecah');
  t(detectLang('Cekkan data vehicle type.') === 'id', '"Cekkan data …" → Indonesia');
  t(detectLang('Check the swing motor weight data.') === 'en', 'kalimat Inggris tetap Inggris');

  t(/\*\*paket\*\*.*\*\*bucket\*\*/.test(liveAmbiguous('Cek an harga paket.', 'harga bucket ZX200-5G', 'id')), 'terdengar paket, dicari bucket → tanya balik');
  t(liveAmbiguous('harga bucket', 'harga bucket ZX200-5G', 'id') === '' && liveAmbiguous('cek swing', 'swing lambat', 'id') === '', 'ucapan jelas → langsung dicari');
  t(/service or overhaul/.test(liveAmbiguous('package price', 'bucket price', 'en')), 'tanya balik versi Inggris');

  const tabel = rapikanFormat('| Part Number | Nama Part | Harga |\n| --- | --- | --- |\n| `4696643` | SEAL KIT | Rp 1.000 |\n| `(unknown)` | BOLT | Belum tersedia |\n| (unknown) | WASHER | 2 |');
  t(!/unknown/i.test(tabel) && !/BOLT/.test(tabel) && /tidak tercantum \| WASHER/.test(tabel) && /4696643/.test(tabel), '(unknown) tidak pernah tampil sebagai part number');
  t(rapikanFormat('Klarifikasi: berapa nomor seri unit ini?').startsWith('Berapa'), 'huruf pertama tetap kapital sesudah label dibuang');

  const jalan = async (pulihSesudahUlang) => {
    const events = [];
    let ulang = false;
    const galat = { data: null, error: { message: 'canceling statement due to statement timeout' } };
    const baris = { data: [{ id: 1, content: 'Section: TROUBLESHOOTING S-1 - Swing is slow or unmoving.\nCheck pilot pressure.', metadata: { Model: 'ZX200-5G', Kategori: 'TROUBLESHOOTING' }, similarity: 0.8 }], error: null };
    const q = new Proxy({}, { get: (_x, k) => k === 'then' ? ok => Promise.resolve(ulang && pulihSesudahUlang ? baris : galat).then(ok) : () => q });
    const { d: dep } = mockDeps([[{ text: 'Cek pilot pressure dulu.', usageMetadata: h.USAGE, live: true, finishReason: 'STOP' }]], {
      supabase: { from: () => q, rpc: () => q },
      embed: async () => { if (ulang && pulihSesudahUlang) return [[0.1]]; throw new Error('embed mati'); },
    });
    const teks = await runWithDeps(dep, () => generateResponseStream('ZX200-5G', 'Uji', [], 'Unit tidak bisa swing', () => {}, e => { events.push(e); if (/cari ulang/.test(e?.message ?? '')) ulang = true; }));
    return { teks, kali: events.filter(e => /cari ulang/.test(e?.message ?? '')).length };
  };
  const mati = await jalan(false);
  t(mati.kali === 1 && /gangguan/i.test(mati.teks), 'data tetap gagal → dicari ulang tepat sekali lalu bilang gangguan: ' + mati.teks.slice(0, 80));
  const pulih = await jalan(true);
  t(pulih.kali === 1 && /pilot pressure/.test(pulih.teks), 'pencarian kedua berhasil → teknisi dapat jawaban, bukan pesan gangguan: ' + pulih.teks.slice(0, 80));

  return done();
};
