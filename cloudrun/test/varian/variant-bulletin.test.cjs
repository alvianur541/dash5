const assert = require('node:assert/strict');
const path = require('node:path');
const { buildSync } = require('esbuild');

const news = (id, content) => ({ id, category: 'TECHNICAL NEWS', content });
const breaks = news(11266, `SERIAL NUMBER BREAK — PERUBAHAN HYDRAULIC CYLINDER KYB → HENGLI
(unit dengan S/N di bawah memakai cylinder HENGLI pada cylinder yang dicentang)

Model       | SN Break         | Boom | Arm   | Bucket
ZX210LC-5G  | 21545            | Ya   | Tidak | Tidak
ZX210F-5G   | 69647 ~ 69661    | Ya   | Ya    | Ya
ZX210F-5G   | 69680 ~ 69690    | Ya   | Ya    | Ya
ZX210F-5G   | 69695 ~ 69699    | Ya   | Ya    | Ya
ZX210F-5G   | 69787 ~ 69814    | Ya   | Ya    | Ya
ZX210MF-5G  | 70721 ~ 70722    | Ya   | Ya    | Ya

Penjelasan:
- ZX210LC-5G S/N 21545: hanya Cylinder Boom yang berubah ke HENGLI; Cylinder Arm dan Bucket tetap KYB.
- ZX210F-5G S/N 69647–69661, 69680–69690, 69695–69699 dan 69787–69814: Cylinder Boom, Arm dan Bucket HENGLI.
- ZX210MF-5G S/N 70721–70722: Cylinder Boom, Arm dan Bucket HENGLI.

SERIAL NUMBER BREAK — PERUBAHAN HYDRAULIC CYLINDER HENGLI → KYB
Model       | SN Break          | Boom | Arm | Bucket
ZX200-5G    | 009658 ~ 009670   | Ya   | Ya  | Ya

Penjelasan: ZX200-5G S/N 009658–009670 kembali memakai cylinder KYB untuk Boom, Arm dan Bucket (perubahan
HENGLI → KYB). Informasi awal perubahan cylinder ZX200-5G ada di TN 01/TSD-CE/TN/IV/2025.`);

async function suite() {
  const { outputFiles } = buildSync({ entryPoints: [path.join(__dirname, '../../src/variant/bulletin.ts')],
    bundle: true, platform: 'node', format: 'cjs', write: false });
  const { variantBulletin } = new Function('module', outputFiles[0].text + '; return module.exports')({});
  const f = 'ZX210F-5G';
  const ask = (target, serial, q = 'pakai cylinder apa?', rows = [breaks]) => variantBulletin(rows, target, q, serial);
  assert.match(ask(f, undefined, 'ZX210F-5G SN 69650 pakai cylinder apa?'), /Boom.*Arm.*Bucket.*HENGLI/);
  for (const q of ['SN 69650 boom cylinder lambat', 'kenapa cylinder Hengli bocor?', 'harga pompa',
    'cylinder head engine PN', 'berapa pressure cylinder?', 'cara overhaul cylinder', 'SN 69650']) {
    assert.equal(ask(f, '69650', q), null, q);
  }
  assert.equal(ask('ZX210H-5G', '69650'), null);
  assert.equal(ask(f, '69650', 'merk cylinder?', []), null);
  assert.match(ask(f, undefined, 'silinder Hengli atau KYB?'), /S\/N/);
  assert.match(ask(f, '69650', 'topik: cylinder, S/N 69650'), /HENGLI/);
  for (const sn of ['69647','69661','69680','69690','69695','69699','69787','69814']) assert.match(ask(f, sn), /HENGLI/);
  for (const sn of ['69646','69662','69691','69700','69815']) {
    assert.match(ask(f, sn), /stamping/);
    assert.doesNotMatch(ask(f, sn), /KYB|HENGLI/);
  }
  for (const sn of ['70721','70722']) assert.match(ask('ZX210MF-5G', sn), /HENGLI/);
  for (const sn of ['009658','009670']) assert.match(ask('ZX200-5G', sn), /Boom.*Arm.*Bucket.*KYB/);
  const lc = 'ZX210LC-5G';
  assert.match(ask(lc, '21545'), /Boom: HENGLI.*Arm.*Bucket: KYB/);
  assert.doesNotMatch(ask(lc, '21546'), /KYB|HENGLI/);
  const docs = [breaks,
    news(11268, `Assy: ZD00002207  CYL;BOOM (R)   (Part Bulletin HPB00000032)
Seal kit (KIT;SEAL) Cylinder Boom (R): ZD00003200  (item 43)`),
    news(11269, `Assy: ZD00002208  CYL;BOOM (L)   (Part Bulletin HPB00000033)
Seal kit (KIT;SEAL) Cylinder Boom (L): ZD00003200  (item 43)`),
    news(11270, `Assy: ZD00002209  CYL;ARM   (Part Bulletin HPB00000034)
Seal kit (KIT;SEAL) Cylinder Arm: ZD00003201  (item 42)`),
    news(11271, `Assy: ZD00002210  CYL;BUCKET   (Part Bulletin HPB00000035)
Seal kit (KIT;SEAL) Cylinder Bucket: ZD00003202  (item 37)`),
  ];
  const part = q => ask(f, '69650', q, docs);
  assert.match(part('PN seal kit arm cylinder'), /ZD00003201/);
  assert.match(part('harga bucket cylinder'), /ZD00002210.*harga/is);
  assert.doesNotMatch(part('harga bucket cylinder'), /Rp|ZD00003202/);
  assert.match(part('PN boom cylinder kiri'), /ZD00002208/);
  assert.match(ask(lc, '21545', 'P/N boom cylinder RH', docs), /ZD00002207/);
  assert.match(part('part number seal kit boom cylinder'), /ZD00003200/);
  for (const answer of [part('PN boom cylinder'), part('PN piston arm cylinder'), part('harga seal dust bucket cylinder'),
    part('PN arm cylinder KYB'), part('PN arm dan bucket cylinder'), ask(f, '69650', 'harga arm cylinder'),
    ask(lc, '21545', 'PN cylinder arm', docs), ask('ZX200-5G', '009660', 'PN cylinder arm', docs)]) {
    assert.match(answer, /stamping/);
    assert.doesNotMatch(answer, /ZD\d+|Rp/);
  }
  assert.equal(ask(f, '69650', 'cylinder pakai oli apa?'), null);
  assert.equal(ask(f, '69650', 'cara ganti seal kit arm cylinder'), null);
  assert.equal(ask(f, '69650', 'ZX210MF-5G pakai cylinder apa?'), null);
  assert.match(ask(f, undefined, '69650 (topik: hydraulic cylinder)'), /HENGLI/);
  assert.match(ask(f, undefined, 'cylinder pakai merek apa?'), /S\/N/);
  assert.match(ask(f, '69650', 'PN seal kit arm', docs), /ZD00003201/);
  assert.doesNotMatch(ask(f, '69650', 'PN arm cylinder', [breaks, news(11270, docs[4].content)]), /ZD\d+/);
  assert.doesNotMatch(ask(f, '69650', 'SN 69662 pakai cylinder apa?'), /HENGLI/);
  for (const sn of ['69650-ABC', 'ABC', '69650X', '69650/ABC', '69650-69661', '69650 ~ 69661', '69650 – 69661']) {
    const question = `ZX210F-5G SN ${sn} cylinder apa?`;
    for (const old of [undefined, '69650']) assert.match(ask(f, old, question), /Berapa S\/N/, question);
  }
  assert.match(ask(f, '69650', '69650-69661\ncylinder apa?'), /Berapa S\/N/);
  assert.match(ask(f, '69650', '69662\nZX210F-5G SN 69650 cylinder apa?'), /69662 di luar tabel/);
  assert.match(ask(f, '69650', 'SN 69662\nZX210F-5G SN 69650 cylinder apa?'), /69662 di luar tabel/);
  return true;
}
module.exports = suite;
if (require.main === module) suite().then(() => console.log('variant-bulletin OK'));
