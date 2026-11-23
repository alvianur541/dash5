const { detectForeignModel, detectFaultCodeInQuery, extractPartNumber, serviceIntervalHours, isMultiAspectQuery, isPartsQuery, suite } = require('./helpers.cjs');

const examples = {
  'ZX48U-5A': [
    'Apa saja part yang diganti saat servis 500 jam?',
    'Berapa liter kapasitas oli mesin?',
    'Berapa max oil flow main pump?',
  ],
  'ZX65USB-5A': [
    'Berapa rated power engine menurut brosur?',
    'Berapa liter kapasitas hydraulic oil tank?',
    'Apa arti fault code 00276-02 pada ECU?',
  ],
  'ZX138MF-5G': [
    'Berapa rentang operating weight ZX138MF-5G?',
    'Berapa swing torque unit ini?',
    'Apa arti fault code 11003-3?',
  ],
  'ZX200-5G': [
    'Berapa part number element air cleaner?',
    'Unit tidak bisa swing, apa yang harus dicek?',
    'Bagaimana prosedur pengecekan fault code 20109-02?',
  ],
  'KCM 60ZV': [
    'Berapa part number element oil filter engine?',
    'Berapa travel speed tiap gigi?',
    'Apa ukuran ban standar KCM 60ZV?',
  ],
  'ZW140': [
    'Berapa part number fuel filter pada fuel piping?',
    'Berapa steering angle tiap arah?',
    'Apa arti fault code 11004-2 pada ZW140?',
  ],
};

module.exports = async function () {
  const { t, done } = suite('contoh pertanyaan teknis per unit: jalur router');
  const expected = {
    'Berapa part number element air cleaner?': 'parts',
    'Berapa part number element oil filter engine?': 'parts',
    'Berapa part number fuel filter pada fuel piping?': 'parts',
    'Apa saja part yang diganti saat servis 500 jam?': 'interval:500',
    'Apa arti fault code 00276-02 pada ECU?': 'fault:00276-02',
    'Apa arti fault code 11003-3?': 'fault:11003-3',
    'Bagaimana prosedur pengecekan fault code 20109-02?': 'fault:20109-02',
    'Apa arti fault code 11004-2 pada ZW140?': 'fault:11004-2',
  };

  for (const [model, questions] of Object.entries(examples)) {
    for (const q of questions) {
      t(detectForeignModel(q, model) === null, `${model}: "${q}" tidak dianggap unit lain`);
      t(!isMultiAspectQuery(q), `${model}: "${q}" tidak dipecah multi-aspek`);
      t(extractPartNumber(q) === null, `${model}: "${q}" bukan PN literal`);
      const fault = detectFaultCodeInQuery(q);
      const route = fault.isFaultCode ? `fault:${fault.faultQuery}`
        : serviceIntervalHours(q) ? `interval:${serviceIntervalHours(q)}`
        : isPartsQuery(q) ? 'parts' : 'manual';
      t(route === (expected[q] ?? 'manual'), `${model}: "${q}" -> ${route}`);
    }
  }
  return done();
};
