const fs = require('fs');
const path = require('path');
const { detectForeignModel, detectFaultCodeInQuery, extractPartNumber, serviceIntervalHours, isMultiAspectQuery, isPartsQuery, suite } = require('./helpers.cjs');

const MODELS = ['ZX48U-5A', 'ZX65USB-5A', 'ZX138MF-5G', 'ZX200-5G', 'KCM 60ZV', 'ZW140'];

function readStarters() {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'lib', 'starterQuestions.ts'), 'utf8');
  const byModel = {};
  let model = null;
  for (const line of src.split('\n')) {
    const head = line.match(/^\s*'([^']+)': \[/);
    if (head) { model = head[1]; byModel[model] = []; continue; }
    const q = line.match(/label: '([^']+)'.*question: '([^']+)'/);
    if (q && model) byModel[model].push({ label: q[1], question: q[2] });
  }
  return byModel;
}

module.exports = async function () {
  const { t, done } = suite('chip contoh per unit: jalur router aman');
  const starters = readStarters();

  t(MODELS.every(m => starters[m]?.length === 3), 'tiap unit punya 3 chip');
  t(Object.keys(starters).length === MODELS.length, 'tidak ada unit di luar 6 unit');

  const all = Object.values(starters).flat().map(s => s.question);
  t(new Set(all).size === all.length, 'tidak ada pertanyaan kembar antar unit');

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

  for (const [model, list] of Object.entries(starters)) {
    const labels = list.map(s => s.label);
    t(new Set(labels).size === labels.length, `${model}: label chip unik`);
    for (const { question: q } of list) {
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
