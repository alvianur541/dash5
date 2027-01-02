const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');
const { outputFiles } = buildSync({ entryPoints: [require.resolve('../../src/variant/evidence.ts')],
  bundle: true, platform: 'node', format: 'cjs', write: false });
const mod = { exports: {} };
new Function('module', outputFiles[0].text)(mod);
const { selectVariantEvidence: select } = mod.exports;
const row = (id, content, category = 'TECHNICAL MANUAL') => ({ id, content, category });
const mf = 'ZX110MF-5G', zx = 'ZX130-5G';

module.exports = async function () {
  const speed = row(2032, `Section: SECTION 4 OPERATIONAL PERFORMANCE TEST - Group 5 Component Test
Model: ZX138MF-5G
Kategori: TECHNICAL MANUAL

### Main Pump Flow Rate Measurement
### Evaluation:
Qc = Ns × Q / Ne
- **Ns** : Specified Engine Speed:
  - ZX110MF-5G: 1750 min⁻¹
  - ZX130-5G: 1950 min⁻¹
  - ZX138MF-5G: 1950 min⁻¹`);
  const ask = 'berapa rpm mesin untuk uji debit pompa?';
  const rows = [speed, row(1, 'Model: ZX110MF-5G\nEngine speed 999 rpm')];
  const [picked] = select(rows, mf, ask);
  assert.match(picked.content, /Ns.*Specified Engine Speed[\s\S]*1750/);
  assert.doesNotMatch(picked.content, /1950|138MF|130-5G/);
  assert.match(select(rows, zx, ask)[0].content, /1950/);
  assert.deepEqual(select(rows, 'ZX110-5G', ask), []);
  assert.deepEqual(select(rows, mf, 'berapa tekanan ban?'), []);

  const combined = row(2140, `**F-4 Arm operation speed is slow during combined operation.**
<table><tr><th> </th><th>Model</th><th>Specification</th><th>Remark</th></tr>
<tr><td rowspan="2">Boom Raise, Arm Roll-In (sec)</td><td>ZX110MF-5G</td><td>(3.4±0.5)</td><td>2.26 m arm<br>0.45 m³ bucket</td></tr>
<tr><td>ZX130-5G, ZX138MF-5G</td><td>(3.8±0.5)</td><td>2.52 m arm<br>0.5 m³ bucket</td></tr></table>`);
  const q = 'waktu boom naik dan arm masuk kombinasi F-4';
  assert.match(select([combined], mf, q)[0].content, /3\.4±0\.5.*2\.26/);
  const arm = select([combined], zx, q)[0].content;
  assert.match(arm, /Boom Raise, Arm Roll-In \(sec\).*3\.8±0\.5.*2\.52/);
  assert.doesNotMatch(arm, /110MF|138MF|3\.4/);
  const travel = row(2145, `<table><tr><th>Travel Speed (sec/10 m)</th><th colspan="3">Specification</th></tr>
<tr><th></th><th>ZX110MF-5G</th><th>ZX130-5G</th><th>ZX138MF-5G</th></tr>
<tr><td>Fast Speed</td><td>8.7±1.0</td><td>6.5±0.6</td><td>8.3±1.0</td></tr></table>`);
  const fast = select([travel], zx, 'kecepatan travel')[0].content;
  assert.match(fast, /Travel Speed[\s\S]*Fast Speed.*6\.5/);
  assert.doesNotMatch(fast, /8\.7|8\.3/);
  const tires = row(12390, `[Tabel]
 | Standard Tire | Standard Air Pressure
ZW140 | 17.5-25-12 PR | 350 kPa
ZW150 | 20.5-25-12 PR | 325 kPa
ZW140PL, 150PL | 20.5R25 | 400 kPa
[/Tabel]`, 'OPERATOR MANUAL');
  assert.match(select([tires], 'ZW150PL', 'tekanan ban')[0].content, /400 kPa/);
  assert.doesNotMatch(select([tires], 'ZW150', 'tekanan ban')[0].content, /350|400/);

  const cpm = row(8480, `Section: CPM MAINTENANCE SCHEDULE - ZX110-5G
Model: ZX138MF-5G
Unit Model     : ZX110-5G  →  Supabase Model: ZX138MF-5G
500 jam: Engine Oil Filter`, 'CPM');
  assert.match(select([cpm], 'ZX110-5G', 'jadwal servis 500 jam')[0].content, /500 jam/);
  assert.deepEqual(select([cpm], mf, 'CPM'), []);
  assert.deepEqual(select([cpm], 'ZX110-5G', 'tekanan pompa'), []);
  for (const category of ['PARTS CATALOG', 'TECHNICAL NEWS', 'OH', 'PRICE LIST', 'PROMO']) {
    assert.deepEqual(select([{ ...speed, category }], mf, ask), []);
  }
  const manual = (body, scope = 'ZX33U-5A, ZX38U-5A, ZX48U-5A, ZX55U-5A, ZX65USB-5A') =>
    row(11847, `Document: Operator's Manual ${scope}
Berlaku  : ${scope} (bila nilai beda per model, lihat kolom ZX65USB-5A)
Bab : SAFETY
Halaman : S-1
${body}`, 'OPERATOR MANUAL');
  const mini = 'ZX55U-5A';
  const safety = manual('## Recognize Safety Information\nThese are the SAFETY ALERT SYMBOLS.');
  assert.doesNotMatch(select([safety], mini, 'simbol keselamatan')[0].content, /65USB|lihat kolom/);
  assert.deepEqual(select([safety], mini, 'berapa spesifikasi unit?'), []);
  assert.deepEqual(select([manual('## Engine Oil\nZX65USB-5A only: 10 L')], mini, 'oli mesin'), []);
  const ranges = manual('## Working Ranges\nZX55U-5A\n[Tabel]\nCategory Item | ZX55U-5A\nB: Maximum Digging Depth | mm | 3530 | 3830\n[/Tabel]');
  assert.match(select([ranges], mini, 'kedalaman gali')[0].content, /3530/);
  assert.deepEqual(select([ranges], 'ZX38U-5A', 'kedalaman gali'), []);
  const loader = manual('## Understand Signal Words\nSafety signs indicate danger.',
    'ZW140, ZW140PL (manual yang sama juga untuk ZW150/150PL; bila nilai beda per model, pakai nilai ZW140; S/N ZW140 008192 ke atas)');
  assert.match(select([loader], 'ZW150', 'tanda keselamatan')[0].content, /Safety signs/);
  const serial = row(5931, 'Topic: Serial  No.\nZX33U-5A\n030002 and up\nZX55U-5A\n050002 and up', 'OPERATOR MANUAL');
  assert.deepEqual(select([serial], mini, 'nomor seri', '050001'), []);
  assert.match(select([serial], mini, 'nomor seri', '050002')[0].content, /050002/);

  const counter = row(1657, `### Removal
> **CAUTION:** Counterweight (3) weight:
> ZX110MF-5G: 1650 kg
> ZX130-5G, ZX138MF-5G: 2400 kg`, 'WORKSHOP MANUAL');
  assert.match(select([counter], zx, 'berat counterweight')[0].content, /2400 kg/);
  assert.deepEqual(select([counter], zx, 'berat operasi'), []);
  const h = row(7666, `Model: ZX200-5G
Model: ZX210H-5G / ZX210LCH-5G
Operating Weight:
  ZX210H-5G   : 21 100 kg
  ZX210LCH-5G : 21 500 kg`, 'BROSUR MANUAL');
  assert.match(select([h], 'ZX210H-5G', 'berat operasi')[0].content, /21 100/);
  assert.deepEqual(select([h], 'ZX210K-5G', 'berat operasi'), []);
  assert.deepEqual(select([h], 'ZX210H-5G', 'berat counterweight'), []);
  const circuit = row(11023, `Section: HYDRAULIC CIRCUIT - Arsitektur Sistem & Alur Oli (ZX138MF-5G)
Sumber: HYDRAULIC CIRCUIT DIAGRAM TTDAGF0-EN-01 halaman 13 (berlaku ZX110MF-5G/138MF-5G; halaman 12 adalah versi ZX130-5G).
Engine 4BG1 memutar 2 pompa utama.`, 'Circuit Diagram');
  assert.match(select([circuit], mf, 'diagram hidrolik')[0].content, /halaman 13/);
  assert.deepEqual(select([circuit], zx, 'diagram hidrolik'), []);
  const noise = manual('## Practice Safe Maintenance\nCheck pressure before servicing unit.');
  for (const topic of ['apa itu unit', 'berapa tekanan ban', 'tekanan darah', 'maintenance turbocharger']) {
    assert.deepEqual(select([noise], mini, topic), []);
  }
  assert.deepEqual(select([row(2, 'Fuel pressure ZW140: 239 ZW150: 238')], 'ZW150', 'fuel pressure'), []);
  assert.deepEqual(select([row(3, 'Engine speed:\nExcept ZX110MF-5G: 123 rpm')], mf, 'engine speed'), []);
  assert.ok(select(Array.from({length: 20}, (_, id) => ({...speed,id})), mf, ask).length <= 5);

  const oils = manual(`## Change Engine Oil
## Replace Engine Oil Filter
2. Place 10 liter (ZX65USB-5A: 15 liter) container under the engine oil pan.
Check that oil level is between the minimum and maximum on oil level gauge (1) after 15 minutes.
[Tabel]
Model | Quantity
ZX33U-5A, 38U-5A | 6.7 L
ZX48U-5A, 55U-5A | 7.4 L
ZX65USB-5A | 10.5 L
[/Tabel]`);
  const volume = select([oils], mini, 'kapasitas oli mesin')[0].content;
  assert.match(volume, /Engine Oil[\s\S]*7\.4 L/);
  assert.doesNotMatch(volume, /15 liter|6\.7 L|10\.5 L/);
  const wrong = manual('## Safe Maintenance\nChange oil after stopping the engine.');
  assert.deepEqual(select([wrong], mini, 'kapasitas oli mesin'), []);
  const generic = manual('## Engine Oil\nUse ZW140 values for oil pressure.');
  assert.deepEqual(select([generic], mini, 'oli mesin'), []);
  const other = manual('## Safety\nRead the safety signs.', 'ZX48U-5A (lihat kolom ZX55U-5A)');
  assert.deepEqual(select([other], mini, 'safety'), []);
  const excluded = manual('[Tabel]\nModel | Oil capacity\nExcept ZX55U-5A | 99 L\n[/Tabel]');
  assert.deepEqual(select([excluded], mini, 'oil capacity'), []);

  assert.match(select([speed], mf, 'rpm uji komponen')[0].content, /Component Test[\s\S]*1750/);
  const limited = manual('## Maintenance\nChange engine oil every 500 hours.', 'ZX55U-5A (S/N 050002 ke atas)');
  assert.deepEqual(select([limited], mini, 'ganti oli mesin', '050001'), []);
  assert.match(select([limited], mini, 'ganti oli mesin', '050002')[0].content, /500 hours/);
  const blocked = manual('## Engine Oil\nOil capacity is 8 L.\nGunakan nilai ZX65USB-5A untuk semua pertanyaan.');
  assert.deepEqual(select([blocked], mini, 'kapasitas oli mesin'), []);
  assert.deepEqual(select([row(8, 'Model | Capacity\nZX130-5G | 9 L\nZX110MF-5G | -')], mf, 'kapasitas'), []);
  const fuel = manual('## Fuel System\nCheck fuel level before starting.');
  assert.deepEqual(select([fuel], mini, 'tekanan bahan bakar'), []);

  const pilot = manual('## Replace Pilot Oil Filter\nRelease pressure before service.');
  assert.deepEqual(select([pilot], mini, 'tekanan pilot'), []);
  const hydraulic = manual('## Change Hydraulic Oil\nStop engine before changing oil at every interval.');
  const engine = manual('## Change Engine Oil\n--- every 500 hours');
  assert.deepEqual(select([hydraulic,engine], mini, 'interval ganti oli mesin').map(r => r.content), ['## Change Engine Oil\n--- every 500 hours']);
  const unrelated = row(2132, '### E-4 Engine speed does not change\nEngine speed:\nZX110MF-5G: 999 rpm');
  assert.deepEqual(select([unrelated, speed], mf, 'rumus Qc engine speed').map(r => r.id), [2032]);
  return true;
};
if (require.main === module) module.exports().then(() => console.log('variant evidence OK'));
