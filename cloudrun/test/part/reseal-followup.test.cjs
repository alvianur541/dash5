const b = require('../helpers.cjs');
module.exports = async () => {
  const { t, done } = b.suite('Reseal follow-up');
  const model = 'ZX200-5G';
  const history = ['Resealing cyl bucket', 'KYB atau HENGLI?', 'Kyb', 'Daftar kit'].map((content, i) => ({ role: i % 2 ? 'assistant' : 'user', content }));
  const question = 'Klo pangkah pekerjaanny';
  for (const raw of [question, 'langkah pekerjaannya?', 'langkahnya']) {
    const topic = b.resolveQuestion(raw, history, model).manualTopic;
    t(topic?.component === 'bucket cylinder' && topic.heading === 'ARM CYLINDER - DISASSEMBLY' && topic.relatedHeading === 'ARM & BUCKET CYLINDER - ASSEMBLY', raw);
  }
  t(!b.resolveQuestion(question, history, 'ZX65USB-5A').manualTopic, 'no cross model');
  t(!b.resolveQuestion(question, [...history, { role:'user', content:'travel motor' }], model).manualTopic, 'changed subject');
  t(!b.resolveQuestion('harga seal kit', history, model).manualTopic, 'price remains parts');
  const { d, calls } = b.mockDeps([]);
  let stream = '';
  const answer = await b.runWithDeps(d, () => b.generateResponseStream(model, '', history, question, x => { stream += x; }));
  t(!calls() && stream === answer && /Workshop Manual/.test(answer) && !/N·m/.test(answer), 'missing manual stops before generation');
  return done();
};
