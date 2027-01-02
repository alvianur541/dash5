const { repairTargets, findRepairSections, answerGuard, scrubLeaks, runWithDeps, mockDeps, suite } = require('../helpers.cjs');

const S1_ANSWER = `Gejala ini mengacu ke **Troubleshooting S-1: Swing is slow or unmoving** (Troubleshooting Manual — Swing System).
Penyebab upperstructure tidak bisa swing:
- Faulty pilot valve atau faulty pilot circuit line
- Stuck pump 2 flow rate control valve in signal control valve
- Faulty swing parking brake release spool in signal control valve
- Faulty swing parking brake release valve / faulty swing parking brake
- Faulty swing relief valve
- Faulty swing motor (broken swing motor)
- Faulty swing reduction gear`;

const row = (id, title, kategori = 'WORKSHOP MANUAL') => ({
  id, metadata: { Model: 'ZX200-5G', Kategori: kategori },
  content: `Section: ${title}\nModel: ZX200-5G\nKategori: ${kategori}\nDocument: WDCD-EN-00\n\nIsi ${title} `.padEnd(900, '.'),
});
const ROWS = [
  row(7143, 'TROUBLESHOOTING S-1 - Swing is slow or unmoving.', 'TROUBLESHOOTING'),
  row(7530, 'MAINTENANCE STANDARD - SWING MOTOR (Plunger, Shoe, Friction Plate)'),
  row(7546, 'CONTROL VALVE - DISASSEMBLY'),
  row(7582, 'SWING DEVICE - REMOVAL & INSTALLATION'),
  row(7583, 'SWING DEVICE - GEARBOX DISASSEMBLY'),
  row(7584, 'SWING DEVICE - GEARBOX ASSEMBLY (Part 1)'),
  row(7586, 'SWING MOTOR - DISASSEMBLY'),
  row(7587, 'SWING MOTOR - ASSEMBLY'),
  row(7589, 'PILOT VALVE RIGHT & BOOM-SWING - REMOVAL & INSTALLATION'),
  row(7591, 'PILOT VALVE (LEFT & RIGHT) - DISASSEMBLY'),
  row(7593, 'TRAVEL PILOT VALVE - DISASSEMBLY'),
  row(7600, 'SIGNAL CONTROL VALVE - REMOVAL & INSTALLATION'),
  row(7601, 'SIGNAL CONTROL VALVE - STRUCTURE'),
  row(7612, 'TRAVEL MOTOR - DISASSEMBLY'),
];

function fakeDb(calls) {
  let pattern = null;
  const q = {
    select() { return q; },
    contains() { return q; },
    filter(col, op, value) { calls.push(value); pattern = new RegExp(value.replace(/\[\^\\n\]/g, '[^\\n]'), 'i'); return q; },
    limit() { return q; },
    then(resolve) { return Promise.resolve({ data: ROWS.filter(r => pattern.test(r.content)), error: null }).then(resolve); },
  };
  return { from: () => q, rpc: async () => ({ data: [], error: null }) };
}

module.exports = async function () {
  const { t, done } = suite('perbaikan: prosedur Workshop per penyebab troubleshooting');

  const targets = repairTargets('Jelaskan detail perbaikannya', S1_ANSWER);
  t(targets.includes('swing motor') && targets.includes('swing gearbox') && targets.includes('signal control valve') && targets.includes('pilot valve'),
    'penyebab S-1 dipetakan ke komponen yang punya section Workshop: ' + targets.join(', '));
  t(!targets.includes('control valve'), 'flow rate control valve di dalam signal control valve tidak melebar ke main control valve');
  t(JSON.stringify(repairTargets('cara perbaiki swing motor', S1_ANSWER)) === JSON.stringify(['swing motor']),
    'komponen yang disebut teknisi mengalahkan daftar penyebab');
  t(repairTargets('Jelaskan detail perbaikannya', 'Tidak ada penyebab di sini.').length === 0, 'tanpa penyebab dan tanpa komponen → tidak mencari');

  const history = [{ role: 'user', content: 'Unit tidak bisa swing' }, { role: 'assistant', content: S1_ANSWER }];
  const calls = [];
  const { d } = mockDeps([], { supabase: fakeDb(calls) });
  const repair = await runWithDeps(d, () => findRepairSections('ZX200-5G', 'Jelaskan detail perbaikannya', history, ''));
  const titles = repair?.titles ?? [];
  t(calls.length === 1 && calls[0].startsWith('^Section:'), 'satu kueri regex judul section');
  t(titles.includes('SWING MOTOR - DISASSEMBLY') && titles.includes('MAINTENANCE STANDARD - SWING MOTOR (Plunger, Shoe, Friction Plate)')
    && titles.includes('SWING DEVICE - GEARBOX DISASSEMBLY') && titles.includes('SIGNAL CONTROL VALVE - STRUCTURE') && titles.includes('PILOT VALVE (LEFT & RIGHT) - DISASSEMBLY'),
    'section perbaikan swing motor, gearbox, signal control valve, pilot valve ditemukan');
  t(!titles.some(x => /TRAVEL|CONTROL VALVE - DISASSEMBLY|TROUBLESHOOTING/.test(x)), 'travel, main control valve, dan troubleshooting tidak ikut: ' + titles.join(' | '));
  t(repair.content.length <= 18000 && repair.content.includes('Section: PILOT VALVE (LEFT & RIGHT) - DISASSEMBLY'), 'isi dibatasi 18 rb huruf');

  const none = await runWithDeps(d, () => findRepairSections('ZX200-5G', 'Unit tidak bisa swing', [], ''));
  t(none === null, 'tanpa kata perbaikan → tidak mencari');

  const guard = answerGuard(null, 'ZX200-5G', 'Berat swing motor dn hargany', 'id',
    'Section: SWING DEVICE\nKategori: PARTS CATALOG\n01 | 4610138 | MOTOR;OIL | 1\n[HARGA HEXINDOPARTS.COM]\n4610138PI MOTOR;OIL Rp 56.742.611', false);
  guard('| Part Number | Nama Part | Harga |');
  t(guard('| `4610138PI` | MOTOR;OIL | Rp 56.742.611 |').text.includes('4610138PI'), 'PN bersufiks dari blok harga web tidak ditandai belum terverifikasi');
  t(guard('| `4610199` | MOTOR;OIL | Rp 1 |').text.includes('belum terverifikasi'), 'PN karangan tetap ditandai');

  t(guard('| 4610138XX | MOTOR;OIL | Rp 1 |').text.includes('belum terverifikasi'), 'akar PN sama tidak mengesahkan varian yang tidak ada');
  guard('| PN asli | P/N pengganti | Harga |');
  const replacement = guard('| 4610138 | 4610199 | 1234567 |');
  t(replacement.withheld === 1 && replacement.text === '| 4610138 | [PN belum terverifikasi] | 1234567 |', 'periksa juga kolom pengganti tanpa mengubah harga');
  const nomorItem = answerGuard(null, 'ZX200-5G', 'PN filter', 'id',
    'Section: OIL FILTER\nKategori: ENGINE PARTS CATALOG\n002(E) | 8983758600 | ELEMENT; OIL FILTER | qty:1\n  - | 4668462 | PUMP;PISTON | qty 1\n11-17 | 4509180 | O-RING | qty 2\nS/N 1234567\n\nSection: PERIODIC MAINTENANCE\nKategori: CPM\n  1    Engine Oil Filter        YA00058283      1   1\n\nSection: TORQUE\nKategori: WORKSHOP MANUAL\nNilai 7654321 uji', false);
  for (const pn of ['8983758600', '4668462', '4509180', 'YA00058283']) t(nomorItem(`PN ${pn}`).withheld === 0, `PN asli ${pn} tidak disensor apa pun bentuk nomor itemnya`);
  for (const pn of ['1234567', '7654321', '8983758601']) t(nomorItem(`PN ${pn}`).withheld === 1, `bukan PN dari data part: ${pn}`);

  const proposed = answerGuard(null, 'ZX200-5G', 'Apakah PN 4610138XX benar?', 'id', 'PN 4610138PI', false);
  t(proposed('PN 4610138XX').withheld === 1 && proposed('PN 4610138XX tidak ditemukan').withheld === 0, 'PN dari teknisi bukan bukti, boleh diulang saat tidak ditemukan');
  t(scrubLeaks('[BAGIAN PERBAIKAN DI MANUAL ZX138MF-5G: instruksi]\n[PROSEDUR UKUR DI MANUAL ZX138MF-5G: instruksi]\nHasil') === 'Hasil', 'petunjuk internal perbaikan dan prosedur ukur tidak masuk jawaban');

  delete process.env.GROUNDING_MASK;
  const measure = answerGuard([{ model: 'ZX200-5G', source: 'TROUBLESHOOTING', section: 'TROUBLESHOOTING S-1',
    content: '1 Monitor Swing Pilot Fully swing (Normal Value: 3.4-4.0\nMPa)' }], 'ZX200-5G', 'Unit tidak bisa swing', 'id', '', true);
  const line = '   - **Hasil dan tindakan:** Normal Value `3.4–4.0 MPa`, di luar itu → Faulty pilot valve.';
  t(measure(line).text === line, 'bawaan: nilai manual yang terpotong baris PDF tidak diganti "nilai belum terverifikasi"');

  return done();
};
