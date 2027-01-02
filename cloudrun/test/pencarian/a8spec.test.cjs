const assert = require('node:assert/strict');
const { auditMeasurements, guardMeasurements } = require('../helpers.cjs');

module.exports = async () => {
  const model = 'ZX200-5G';
  const query = 'Data spec undercarroage';
  const audit = (answer, docs = []) => auditMeasurements(answer, docs, model, query);
  assert.deepEqual(audit('4 460 mm | 3 370 mm').asing, ['4 460 mm', '3 370 mm']);
  assert.equal(audit('3 370 mm', [{ model, content: '370 mm' }]).unknown, 1);
  assert.equal(audit('370 mm', [{ model, content: '3 370 mm' }]).unknown, 1);
  const brochure = { model, document_id: 7675, source: 'BROSUR MANUAL', content: `All dimensions in mm (standard 600 mm triple grouser shoes).
Dimension Reference:
  A = Distance between tumblers
  B = Undercarriage length
  L = Track height with triple grouser shoes
Dimensions Table:
               ZX200-5G  ZX200LC-5G  ZX210H-5G  ZX210LCH-5G  ZX210K-5G  ZX210LCK-5G
A              3 370     3 660       3 370      3 660        3 370      3 660
B              4 170     4 470       4 170      4 470        4 170      4 470
L              920       920         920        920          920        920` };
  const operator = { model, document_id: 7504, source: 'OPERATOR MANUAL', content: `Model
ZX200-5G
ZX200LC-5G
ZX210H-5G
ZX210LCH-5G
H: Undercarriage Length
mm
4170
4460
4170
4460
J:
Sprocket Center to Idle Center
mm
3370
3660
3370
3660` };
  const table = `| Dimension | ZX200-5G | ZX200LC-5G |
|---|---|---|
| Undercarriage length | 4 170 mm | 4 460 mm |
| Distance between tumblers | 3 370 mm | 3 660 mm |
| Track height | 920 mm | 920 mm |`;
  const docs = [brochure, operator];
  const grouped = table.replace('ZX200-5G | ZX200LC-5G', 'ZX200-5G / ZX210H-5G / ZX210K-5G | ZX200LC-5G / ZX210LCH-5G / ZX210LCK-5G');
  assert.deepEqual(audit(grouped, docs).asing, ['4 460 mm']);
  assert.equal(audit(grouped.replace('4 460', '4 470'), docs).unknown, 0);
  assert.deepEqual(audit(table, docs), { checked: 6, supported: 6, unknown: 0, asing: [] });
  const guard = guardMeasurements(docs, model, query, 'id');
  for (const line of table.split('\n')) assert.deepEqual(guard(line), { text: line, withheld: 0 });
  assert.equal(audit(table, [brochure]).unknown, 1);
  assert.equal(audit(table.replace('4 460', '4 470'), [brochure]).unknown, 0);
  assert.equal(audit('Undercarriage length 4460 mm', docs).unknown, 1);
  assert.equal(audit('ZX200LC-5G Undercarriage length 4470 mm', [operator]).unknown, 1);
  assert.equal(audit('Track height 3370 mm', docs).unknown, 1);
  const unrelated = 'Undercarriage length 4170 mm. Boom cylinder bore 4170 mm.';
  const masked = guardMeasurements([operator], model, query, 'id')(unrelated);
  assert.deepEqual([audit(unrelated, [operator]).asing, masked.withheld], [['4170 mm'], 1]);
  assert.ok(masked.text.startsWith('Undercarriage length 4170 mm.') && !masked.text.includes('Boom cylinder'));
  const mixed = 'Undercarriage length 4170 mm. Track height 4170 mm.';
  assert.deepEqual(audit(mixed, docs).asing, ['4170 mm']);
  assert.equal(guard(mixed).withheld, 1);
  assert.equal(audit('Undercarriage length 4170 mm. Track height 920 mm.', docs).supported, 2);
  assert.ok(audit('Undercarriage length dan track height 4170 mm', docs).unknown > 0);
  assert.equal(audit('Track height 920 mm', [{ ...brochure, model: 'ZX350-5G' }]).unknown, 1);
  assert.equal(audit(table.replace('4 170 mm | 4 460', '4 460 mm | 4 170'), docs).unknown, 2);
  assert.equal(audit('Boom cylinder bore 920 mm', docs).unknown, 1);
  assert.equal(audit('Track height 920 mm', [{ ...brochure, content: brochure.content.replace('in mm', 'in cm') }]).unknown, 1);
  assert.equal(audit('Undercarriage length 4170 mm', [{ ...operator, content: operator.content.replace('4460\nJ:', 'J:') }]).unknown, 1);
  assert.equal(audit('ZX200LC-5G Track height 920 mm', [{ ...brochure, content: brochure.content.replace('920       920', '920') }]).unknown, 1);
  assert.equal(guard('| Track height | 920 mm | 3370 mm |').withheld, 1);
  assert.equal(guard('Undercarriage length 4460 mm').withheld, 1);
  assert.equal(audit('ZX200LC Undercarriage length 4170 mm', docs).unknown, 1);
  assert.equal(audit(table.replace('4 460 mm', 'ZX200-5G 4 460 mm'), docs).unknown, 1);
  assert.equal(audit('Track height 920 mm', [{ ...brochure, content: brochure.content.replace('ZX200LC-5G', 'ZX200-5G') }]).unknown, 1);
  assert.equal(audit('Track height 920 mm', [{ ...brochure, source: 'catalog' }]).unknown, 1);
  return true;
};
