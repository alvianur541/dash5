const b = require('../helpers.cjs');
module.exports = async () => {
  const { t, done } = b.suite('Smart clarification');
  for (const unit of ['ZX200-5G','ZX138MF-5G','ZX65USB-5A','ZX48U-5A','KCM 60ZV','ZW140']) {
    const { d, calls } = b.mockDeps([[{ text: 'unexpected generation', live: true, finishReason: 'STOP' }]]);
    let streamed = '';
    const answer = await b.runWithDeps(d, () => b.generateResponseStream(unit, '', [], 'saya perlu pin bucket berapa harganya', x => { streamed += x; }));
    t(d.meta.route === 'clarify_component' && !calls() && streamed === answer && !/[|0-9]/.test(answer) && answer.includes('kuku bucket'), unit + ' clarifies before generation or price table');
  }
  const ask = (q, h = []) => b.componentQuestion(q, 'ZX200-5G', 'id', h);
  for (const q of ['harga pin bucket 4364125', 'harga pin pengunci kuku bucket', 'harga filter solar', 'kode 11101-3', 'semua harga pin bucket', 'diameter pin bucket', 'harga pin bucket dan filter']) {
    t(!ask(q), 'bypass: ' + q);
  }
  for (const q of ['harga pin bucket ZX200-5G', 'harga pin bucket berapa ya', 'tolong cek harga pin bucket dong pak', 'PN filter', 'harga seal kit']) {
    const content = ask(q);
    const options = b.readChoices(content).options;
    t(options.every(o => !ask(o)), 'all choices narrow the query: ' + q);
    t(b.selectedRequest('2', [{ role: 'assistant', content }]) === options[1], 'typed choice resolves: ' + q);
  }
  t(!ask('harga pin bucket', [{ role: 'user', content: 'pin pengunci kuku bucket' }]), 'respect previous position');
  t(!b.readChoices('Klarifikasi: Posisi mana?\n- A1\n- A1') && !b.readChoices('Klarifikasi: Pilih?\n- A1\n- <img>') && !b.readChoices('Apa masalahnya?\n- Oli\n- Filter'), 'ordinary answers, duplicate and malformed choices stay text');
  t(b.rapikanFormat('Klarifikasi: Dua arah atau satu arah?\n- Cek keduanya') === 'Dua arah atau satu arah?\n- Cek keduanya' && b.rapikanFormat('Klarifikasi: Posisi mana?\n- Kiri saja\n- Kanan saja').startsWith('Klarifikasi:'), 'label Klarifikasi dibuang bila bukan pilihan yang sah');
  t(/^Part apa/.test(ask('Cek untuk harga.')) && !ask('saya butuh bantuan') && !ask('harganya berapa', [{ role: 'user', content: 'main pump' }]), 'minta harga tanpa menyebut part langsung ditanya balik, susulan tidak');
  const reply = 'Klarifikasi: Travel lambat di sisi mana?\n\n- Travel kiri lambat\n- Travel kanan lambat';
  let policy = '';
  const { d } = b.mockDeps([], { stream: async (body, _, emit) => {
    policy = body.systemInstruction.parts[0].text;
    emit({ text: reply, usageMetadata: b.USAGE, live: true, finishReason: 'STOP' });
  } });
  const result = await b.runWithDeps(d, () => b.generateResponseStream('ZX200-5G', '', [], 'travel lambat', () => {}));
  t(policy.includes('Klarifikasi:') && d.meta.route === 'clarify_context' && result === reply && !d.meta.cacheable, 'dynamic clarification response preserved without caching');
  return done();
};
