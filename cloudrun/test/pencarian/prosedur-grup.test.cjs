const { potongProsedur, pilihProsedur, susunJadwal, repairTargets, findRepairSections, findIntervalJobs, runWithDeps, mockDeps, suite } = require('../helpers.cjs');

const isi = n => `${n}. Remove bolts (${n}) from the housing.\n`.repeat(4);
const wm = (id, model, judul, badan) => ({ id, metadata: { Model: model, Kategori: 'WORKSHOP MANUAL' }, content: `Section: ${judul}\nModel: ${model}\nKategori: WORKSHOP MANUAL\n\n${badan}` });
const G2 = 'SECTION 4 UNDERCARRIAGE - Group 2 Travel Device (ZX130-5G)';
const G3 = 'SECTION 4 UNDERCARRIAGE - Group 3 Travel Device (ZX110MF-5G/138MF-5G)';
const M = 'ZX138MF-5G';
const TRAVEL = [
  wm(1761, M, G2, `### Disassembly of Travel Motor\nSALAH VARIAN\n${isi(1)}`),
  wm(1767, M, `${G2} → Group 3 Travel Device (ZX110MF-5G/138MF-5G)`, `## Group 2 Travel Device (ZX130-5G)\n${isi(2)}## Group 3 Travel Device (ZX110MF-5G/138MF-5G)\n### Removal and Installation of Travel Device\n### Removal\nLEPAS\n${isi(3)}`),
  wm(1768, M, G3, `### Installation\nPASANG\n${isi(4)}### Disassembly of Travel Device\nBONGKAR-A\n${isi(5)}`),
  wm(1769, M, G3, `# SECTION 4 UNDERCARRIAGE\n## Group 3 Travel Device (ZX110MF-5G/138MF-5G)\n### Disassembly of Travel Device\nBONGKAR-B\n${isi(6)}`),
  wm(1770, M, G3, `BONGKAR-C <td>8-</td> <td>Plug</td>\n### Assembly of Travel Device\nRAKIT\n${isi(7)}`),
];
const om = (id, model, judul, badan = 'x') => ({ id, metadata: { Model: model, Kategori: 'OPERATOR MANUAL' }, content: `Section: MAINTENANCE - ${judul}\nModel: ${model}\nKategori: OPERATOR MANUAL\n\n${badan}` });
const JADWAL_ZW = [
  om(12361, 'ZW140', 'Check Engine Oil Level --- every 10 hours (before starting the engine) / Change Engine Oil --- every 500 hours'),
  om(12366, 'ZW140', 'Change Axle Oil --- every 2000 hours (250 hours at'),
  om(12374, 'ZW140', 'Check Hoses and Lines --- every 10 hours (daily) --- every 250 hours'),
  om(12381, 'ZW140', 'Adjust Fan Belt Tension --- every 500 hours (or when\u00AD / Change Coolant --- every 2000 hours or one year'),
  om(12399, 'ZW140', 'Retighten Front Axle and Rear Axle Support Mounting Bolts --- every 2000 hours Maintenance required only during first time 50 operating hours. (bagian 1/3)'),
];
const JADWAL_KCM = [
  om(12506, 'KCM 60ZV', 'Every 500 Hours or 3 Months - Every 500 Hours or 3 Months / Replace Transmission Oil Filter Cartridge'),
  om(12516, 'KCM 60ZV', 'Every 2000 Hours or 1 Year - Replace Filter in the Hydraulic Tank Cap / Overhaul Brake Master Cylinder …', 'Check and Adjust Valve Lash Clearance'),
];
const LAIN = [
  wm(9476, 'ZW140', 'TRAVEL SYSTEM - HST PUMP (Removal)', isi(1)),
  wm(9477, 'ZW140', 'TRAVEL SYSTEM - HST PUMP (Disassembly Of Hst Pump)', isi(2)),
  wm(9041, 'KCM 60ZV', 'D&R BRAKE - Service Brake / Parking Brake', isi(3)),
  wm(7582, 'ZX200-5G', 'SWING DEVICE - REMOVAL & INSTALLATION', isi(4)),
  wm(7586, 'ZX200-5G', 'SWING MOTOR - DISASSEMBLY', isi(5)),
];

function db(rows) {
  return { from: () => {
    const saring = [];
    const q = {
      select: () => q, order: () => q, limit: () => q,
      contains: (_c, m) => { saring.push(r => Object.entries(m).every(([k, v]) => r.metadata[k] === v)); return q; },
      filter: (_c, _o, v) => { const re = new RegExp(v, 'i'); saring.push(r => re.test(r.content)); return q; },
      in: (_c, ids) => { saring.push(r => ids.includes(r.id)); return q; },
      then: (ok, gagal) => Promise.resolve({ data: rows.filter(r => saring.every(f => f(r))), error: null }).then(ok, gagal),
    };
    return q;
  }, rpc: async () => ({ data: [], error: null }) };
}

module.exports = async () => {
  const { t, done } = suite('prosedur per judul grup, D&R KCM, jadwal Operator Manual');
  const cari = async (model, tanya) => {
    const { d } = mockDeps([], { supabase: db([...TRAVEL, ...LAIN]) });
    return runWithDeps(d, () => findRepairSections(model, tanya, [], ''));
  };

  const semua = potongProsedur(TRAVEL, M);
  t(!semua.some(p => p.isi.includes('SALAH VARIAN')), 'grup khusus ZX130 dibuang untuk ZX138MF');
  t(semua.find(p => p.jenis === 'disassembly').isi.includes('BONGKAR-C'), 'potongan bersambung digabung lintas chunk');
  t(semua.find(p => p.jenis === 'disassembly').isi.includes('8- | Plug'), 'tabel HTML diringkas');
  t(pilihProsedur(semua, ['travel motor'], false).map(p => p.jenis).join() === 'disassembly,assembly', 'travel motor memakai Travel Device bila tidak ada bab sendiri');

  const bongkar = await cari(M, 'cara bongkar travel motor');
  t(/BONGKAR-A[\s\S]*BONGKAR-B[\s\S]*BONGKAR-C[\s\S]*RAKIT/.test(bongkar.content) && !bongkar.content.includes('LEPAS'), 'bongkar: urut, lengkap, tanpa lepas unit');
  const ganti = await cari(M, 'cara ganti travel motor');
  t(/LEPAS[\s\S]*PASANG/.test(ganti.content) && !ganti.content.includes('BONGKAR'), 'ganti: hanya lepas dan pasang unit');

  t(repairTargets('cara melepas main pump', '').includes('pump device'), 'main pump = pump device');
  t((await cari('KCM 60ZV', 'cara ganti brake disc'))?.content.includes('Service Brake'), 'KCM D&R rem ditemukan');
  t((await cari('ZW140', 'cara pasang hydraulic pump')).titles.join() === 'TRAVEL SYSTEM - HST PUMP (Removal)', 'ZW140: TRAVEL SYSTEM di judul bukan penyaring sistem');
  t((await cari('ZX200-5G', 'cara ganti swing motor')).titles.join() === 'SWING DEVICE - REMOVAL & INSTALLATION', 'ZX200 ganti swing motor = lepas pasang swing device');
  t((await cari('ZX200-5G', 'cara ganti seal swing motor')).titles.includes('SWING MOTOR - DISASSEMBLY'), 'ganti seal = bongkar dalam');

  const zw = susunJadwal(JADWAL_ZW, 2000);
  t(zw.utama.join('|') === 'Change Axle Oil|Change Coolant|Retighten Front Axle and Rear Axle Support Mounting Bolts', 'ZW140 2000 jam: ' + zw.utama.join('|'));
  t(zw.ikut.map(i => i.jam).join() === '500,250' && !JSON.stringify(zw).includes('Oil Level'), 'interval kecil ikut, harian tidak');
  t(!susunJadwal(JADWAL_ZW, 750).utama.length, 'interval yang tidak ada → kosong');
  const { d } = mockDeps([], { supabase: db(JADWAL_KCM) });
  const kcm = await runWithDeps(d, () => findIntervalJobs('KCM 60ZV', 2000));
  t(kcm.content.includes('Overhaul Brake Master Cylinder') && kcm.content.includes('Valve Lash') && kcm.content.includes('Replace Transmission Oil Filter Cartridge'), 'KCM: judul terpotong dilengkapi isi chunk');
  return done();
};
