const { mockDeps, tanyaKondisiUkur, bacaPertanyaan, runWithDeps, generateResponseStream, suite } = require('../helpers.cjs');

module.exports = async () => {
  const { t, done } = suite('Pump control: bedakan angka ukur dari nomor kanal');
  const ukur = 'Pilot pressure 4,3 tetapi pump control 2,8';
  const fokus = 'Hanya pump control 2';
  const user = content => ({ role: 'user', content });
  const ai = { role: 'assistant', content: 'Diduga rendah saat full stroke, cek SB.' };
  for (const model of ['ZX138MF-5G', 'ZX200-5G']) {
    for (const [pesan, history] of [[ukur, []], [`${ukur}\n${fokus}`, []], [fokus, [user(ukur), ai]]]) {
      const { d, calls } = mockDeps([['Diagnosis']]);
      let answer = '';
      await runWithDeps(d, () => generateResponseStream(model, '', history, pesan, s => { answer += s; }));
      t(d.meta.route === 'clarify_context' && !calls() && /netral/i.test(answer) && /full stroke/i.test(answer)
        && /satuan/i.test(answer) && (!pesan.includes(fokus) || /pump control 2/i.test(answer)), `${model} ${pesan} (${history.length})`);
    }
  }
  const kondisi = 'Pump control 2,8 MPa saat full stroke';
  for (const [pesan, expected] of [[fokus, 'complaint'], ['Pump control 2 sekarang 3,1 MPa', 'result']]) {
    const intent = { question: pesan, searchType: 'technical', need: 'result', optimizedQuery: 'pump control pressure', asks: [] };
    const { d } = mockDeps([], {
      generate: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(intent) }] } }] }),
    });
    const hasil = await runWithDeps(d, () => bacaPertanyaan(pesan, [user(kondisi), ai], 'ZX200-5G'));
    t(hasil?.need === expected && d.niat?.need === expected, `${pesan} → ${expected}`);
  }
  for (const pesan of [kondisi, 'Pump control 0,5 saat netral', 'Pump control 2', 'Harga sensor pump control 2', 'Full stroke, MPa']) {
    t(!tanyaKondisiUkur(pesan, [user(ukur), ai], 'id'), `tidak memotong: ${pesan}`);
  }
  t(!tanyaKondisiUkur(fokus, [user(kondisi), ai], 'id'), 'kondisi sudah jelas');
  t(!/satuan/.test(tanyaKondisiUkur('Pump control 2.8 MPa', [], 'id')), 'jangan tanya ulang satuan');
  for (const posisi of ['tuas setengah', 'half stroke']) {
    t(!tanyaKondisiUkur('Pump control 2.8 MPa', [user(posisi)], 'id'), `jangan tanya ulang posisi: ${posisi}`);
  }
  return done();
};
