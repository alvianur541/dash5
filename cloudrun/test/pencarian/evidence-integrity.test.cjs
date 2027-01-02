const assert = require('node:assert/strict');

module.exports = async function () {
  const { auditMeasurements, tanpaUlangan, SYSTEM_PROMPT, EXTERNAL_DIRECTIVE, HYBRID_DIRECTIVE } = require('../helpers.cjs');
  const model = 'ZX200-5G';
  const doc = { model, source: 'WORKSHOP MANUAL', content: 'Boom cylinder bore: 90 mm' };
  const audit = (answer, docs = [doc], input = '') => auditMeasurements(answer, docs, model, input);
  for (const source of ['PARTS CATALOG', 'PROMO', 'OH PACKAGE', 'HEXINDOPARTS', 'SUMBER EKSTERNAL']) {
    assert.equal(audit(doc.content, [{ ...doc, source }]).unknown, 1, source);
  }
  assert.equal(audit(doc.content).supported, 1);
  assert.equal(audit('Boom cylinder stroke: 90 mm').unknown, 1);
  assert.equal(audit('Pump 2 neutral: 3 MPa', [{ ...doc, content: 'Pump 2 full stroke: 3 MPa' }]).unknown, 1);
  assert.equal(audit('Hasil ukur 90 MPa', [], '90 mm').unknown, 1);
  assert.equal(audit('Hasil ukur 90 mm', [], '90 mm').checked, 0);
  assert.equal(audit('Torque: 90 N·m', [], '90 N·m?').unknown, 1);
  assert.equal(audit('PN 4365826, torque: 22 N·m').unknown, 1);
  assert.equal(audit('| 65A | 4365826 | O-RING | 1 |').checked, 0);
  const pair = (a, b) => tanpaUlangan([a, b].map(content => ({ content: 'Section: A\n' + content })));
  assert.equal(pair('Pressure 3.5 MPa', 'Pressure 35 MPa').length, 2);
  assert.equal(pair('Temperature -20 °C', 'Temperature 20 °C').length, 2);
  assert.equal(pair('Berlaku: S/N 001-100\nFilter 1234567', 'Berlaku: S/N 101-200\nFilter 1234567\nMore details').length, 2);
  assert.equal(pair('Pressure 3.5 MPa', 'Pressure  3.5 MPa\nMore details').length, 1);
  assert.equal(pair('Step A\nStep B', 'Step B\nStep A').length, 2);
  assert.equal(tanpaUlangan([doc, { ...doc, source: 'PARTS CATALOG' }]).length, 2);
  const pump = { content: 'Section: Pump\nPressure 3 MPa' };
  const pump2 = { content: 'Section: Pump 2\nPressure 3 MPa' };
  for (const docs of [[pump, pump2], [pump2, pump]]) {
    assert.deepEqual(tanpaUlangan(docs), docs);
  }
  const sections = ['Pump', 'Pump 2'].map(section => ({ ...pump, section }));
  assert.deepEqual(tanpaUlangan(sections), sections);

  const prompt = SYSTEM_PROMPT(model);
  for (const text of [prompt, EXTERNAL_DIRECTIVE(model), HYBRID_DIRECTIVE(model, true)]) {
    assert.ok(!/beri metode pembanding komponen kembaran|cek aman yang tidak tertulis/.test(text));
  }
  assert.ok(prompt.includes('digit yang tidak terbaca'));
  assert.ok(prompt.includes('bukan bukti semua komponen sehat'));
  const voice = require('../../server/live-voice').makeSetup('test', 'test', model).setup.systemInstruction.parts[0].text;
  assert.ok(!voice.includes('penyebab mana yang sudah bisa dicoret'));
  assert.ok(voice.includes('bukan hasil cek'));
  const mixed = [{ ...doc, content: 'Oil pressure: 3 MPa\nBoom cylinder bore: 90 mm' }];
  assert.equal(audit('Oil pressure: 90 MPa', mixed).unknown, 1);
  assert.equal(audit('Temperature: 20 °C', [{ ...doc, content: 'Temperature: -20 °C' }]).unknown, 1);
  return true;
};

if (require.main === module) module.exports().then(() => console.log('Evidence integrity OK'));
