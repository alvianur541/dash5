const {suite, rapikanFormat, langDirective, SYSTEM_PROMPT, sejenisGejala} = require('../helpers.cjs');
module.exports = async function () {
  const {t, done} = suite('Engineering terms and symptom fit');
  t(rapikanFormat('### Cek motor ayun dan rem parkir swing\nUkur tekanan pilot saat pompa utama bekerja.') === '### Cek swing motor dan swing parking brake\nUkur pilot pressure saat main pump bekerja.', 'headings and steps');
  t(rapikanFormat('Periksa roda ayun (swing bearing) dan roda gila.') === 'Periksa swing bearing dan flywheel.', 'keep explicit English vs guessing');
  t(rapikanFormat('Roda ayun perlu diidentifikasi.') === 'Swing component perlu diidentifikasi.', 'ambiguous term must not invent a specific part');
  const guarded = 'Ukur `tekanan pilot` (Workshop Manual — Pompa Utama).\n```\nmotor ayun\n```\n[roda gila](https://example.org)';
  t(rapikanFormat(guarded) === guarded, 'preserve verbatim references, code, links');
  t(rapikanFormat('Cek jalur (*case drain*) yang bocor.') === 'Cek jalur (case drain) yang bocor.', 'do not strip technical parentheticals');
  t(langDirective('id').includes('swing motor') && /setiap langkah/i.test(SYSTEM_PROMPT('ZX200-5G',true,{parts:false, fault:false, web:false, image:false})), 'language and reasoning across steps');
  const s1='Section: TROUBLESHOOTING S-1 - Swing is slow or unmoving.';
  const s2='Section: TROUBLESHOOTING S-2 - Swing is slow (power is weak) during\nSymptom: Swing is slow during combined operation of swing and arm roll-in.';
  t(!sejenisGejala('swing lambat saat single operation',s2) && sejenisGejala('swing lambat saat single operation',s1),'single vs combined');
  t(sejenisGejala('swing lemah saat kombinasi arm roll-in',s2),'combined retained');
  t(!sejenisGejala('arm roll-out lambat', 'Section: TROUBLESHOOTING F-5 - Arm roll-in speed is slow during digging'), 'direction conflict');
  t(!sejenisGejala('travel kiri lambat', 'Section: TROUBLESHOOTING T-1 - Both right and left tracks do not rotate or rotate slowly.'), 'one vs both');
  t(!sejenisGejala('swing lambat', 'Section: TROUBLESHOOTING T-2 - One side track does not rotate or rotates slowly.'), 'wrong function');
  t(!sejenisGejala('boom turun sendiri perlahan', 'Section: TROUBLESHOOTING F-3 - Some cylinders are not operated or speeds are slow.'), 'drift is not slow');
  t(!sejenisGejala('boom melorot pelan saat netral', 'Section: TROUBLESHOOTING F-3 - Some cylinders are not operated or speeds are slow.'), 'rate of drift, not slow operation');
  t(sejenisGejala('swing lambat tanpa kombinasi', s1) && !sejenisGejala('swing lambat tanpa kombinasi', s2), 'explicitly no combined operation');
  t(sejenisGejala('arm roll-in lambat', 'Section: TROUBLESHOOTING F-3 - Some cylinders are not operated or speeds are slow.'), 'keep broader table');
  t(!sejenisGejala('arm roll-in lambat', 'Section: TROUBLESHOOTING F-6 - Bucket roll-in single operation speed is slightly slow.'), 'arm vs bucket');
  t(rapikanFormat('Cek pompa utama (main pump), tekanan pilot `3 MPa`.') === 'Cek main pump, pilot pressure `3 MPa`.', 'no duplicate English, preserve value');
  t(rapikanFormat('Cek spool pembebas rem parkir swing dan katup mekanis. Pompa 2 tidak mengalami kebocoran internal.') === 'Cek swing parking brake release spool dan mechanical valve. Pump 2 tidak mengalami internal leakage.', 'real generation mixed terms');
  t(rapikanFormat('Tekanan pilot rendah, bukan tekanan pilot utama.') === 'Pilot pressure rendah, bukan primary pilot pressure.', 'long phrase before short phrase');
  for (const s of ['Jangan pompa tuas berulang.', 'Pompa grease ke fitting sampai keluar.', 'Pompa 10 kali, lalu cek kebocorannya.', 'Periksa katup pengatur aliran.', 'Cek pompa transfer solarnya.'])
    t(rapikanFormat(s) === s, `tidak diganti setengah: ${s}`);
  t(rapikanFormat('Setel katup buang, lalu periksa pompa injeksi dan roda gigi swing.') === 'Setel exhaust valve, lalu periksa injection pump dan swing gear.', 'nama gabungan diterjemahkan utuh');
  t(rapikanFormat('Pompa oli bocor dan katup perlu diganti. Roda gigi aus.') === 'Oil pump bocor dan valve perlu diganti. Gear aus.', 'huruf besar awal kalimat dipertahankan');
  t(rapikanFormat('Roda ayun (swing bearing) rusak.') === 'Swing bearing rusak.', 'huruf besar ikut saat memakai nama dalam kurung');
  t(rapikanFormat('Ukur tekanan kompresi dan celah katup saat putaran mesin stabil, torsi pengencangan `50 N·m`.') === 'Ukur compression pressure dan valve clearance saat engine speed stabil, tightening torque `50 N·m`.', 'parameter memakai nama manual');
  t(rapikanFormat('Cek level oli hidrolik dan suhu oli, lalu ganti filter oli mesin yang kotor.') === 'Cek hydraulic oil level dan oil temperature, lalu ganti engine oil filter yang kotor.', 'parameter fluida disusun dalam urutan English');
  for (const s of ['Ukur tekanan oli pilot yang masuk.', 'Cek tekanan olinya dulu.', 'Periksa kapasitas bucket dan oli yang bocor.'])
    t(rapikanFormat(s) === s, `urutan kata yang belum pasti dibiarkan: ${s}`);
  t(rapikanFormat('### Persiapan dan Keselamatan\nCek dan ukur.\n### **Kemungkinan penyebab:**\n- rusak\n### Langkah Pemeriksaan\n### Kalau semua langkah normal') === '### Preparation & Safety\nCek dan ukur.\n### Possible Causes\n- rusak\n### Inspection Procedure\n### If All Checks Are Normal', 'judul kerangka jawaban memakai English');
  t(rapikanFormat('### Langkah 1. Cek Tekanan Kompresi\nUkur dan catat.') === '### Langkah 1. Cek Compression Pressure\nUkur dan catat.', 'judul langkah tetap, nama item English');
  t(rapikanFormat('### Possible causes\nCheck the valve.', 'en') === '### Possible causes\nCheck the valve.', 'jawaban English tidak disentuh');
  for (const need of [undefined, { parts: false, fault: false, web: false, image: false }])
    t(/Heading SELALU judul teknis English/.test(SYSTEM_PROMPT('ZX200-5G', false, need)), 'aturan heading English ada di prompt');
  t(rapikanFormat('### Opsi 2: Removal Swing Motor Saja (dari Gearbox)\nPeriksa dua opsi yang ada dari manual.') === '### Option 2: Removal Swing Motor Only (from Gearbox)\nPeriksa dua opsi yang ada dari manual.', 'judul opsi English, kalimat tetap Indonesia');
  t(/SEMUA heading ditulis sebagai judul teknis English/.test(langDirective('id')) && !/judul teknis/.test(langDirective('en')), 'pengingat heading hanya di sesi Indonesia');
  t(rapikanFormat('Periksa pompa (pump) dan katup (valve).') === 'Periksa pump dan valve.', 'dedupe mixed terms');
  return done();
};
