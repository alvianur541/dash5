const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');

module.exports = async function testVariants() {
  const { outputFiles } = buildSync({ entryPoints: [require.resolve('../../src/variant/index.ts')],
    bundle: true, platform: 'node', format: 'esm', write: false });
  const { resolveVariant: resolve } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
  const main = 'ZX200-5G', small = 'ZX138MF-5G';
  const ask = (q, ...history) => resolve(main, q, history.map(content => ({ role: 'user', content })));
  for (const [folder, variants, generation] of [
    [main, 'ZX210F ZX210MF ZX210LC ZX210H ZX210LCH ZX210K ZX210LCK ZX200LC', '-5G'],
    [small, 'ZX110MF ZX130', '-5G'],
    ['ZX48U-5A', 'ZX33U ZX38U ZX55U', '-5A'], ['ZX65USB-5A', 'ZX33U ZX38U ZX55U', '-5A'],
    ['ZW140', 'ZW140PL ZW150 ZW150PL', ''],
  ]) for (const name of variants.split(' ')) {
    for (const q of [name, name + generation]) assert.equal(resolve(folder, q, [])?.target, name + generation, q);
    assert.equal(resolve(folder, name + '-6', []), null);
  }
  const q = 'Filter zaxis 210 F - 5 g S/N: 000123';
  assert.deepEqual(ask(q), { target: 'ZX210F-5G', context: q, serial: '000123' });
  assert.equal(ask('210F')?.target, 'ZX210F-5G');
  assert.equal(resolve(small, '110mf', [])?.target, 'ZX110MF-5G');
  for (const text of ['ZX200', 'ZX200-5G', 'ZX130-5G', 'ZX210F - 6', 'PN 210F', 'AB-210F-123', '210F12345', '210 bar'])
    assert.equal(ask(text), null, text);
  for (const text of ['ZX210F dan ZX210MF', 'ZX200 vs ZX210LC', 'ZX210F / PC200', 'ZX210'])
    assert.match(ask(text)?.clarify, /mana|pilih/i);
  assert.equal(ask('ZX210F atau 210F-5G')?.target, 'ZX210F-5G');
  const user = content => ({ role: 'user', content });
  const previous = 'ZX210F-5G SN 69650';
  for (const model of ['200-5G', '130-5G', '110-5G', '350-5G']) {
    const next = `kalau ${model} cylinder apa?`;
    assert.equal(ask(next, previous), null, next);
    assert.equal(ask('harganya?', previous, next), null, next);
    assert.equal(ask(`ZX210F PN ${model}`)?.target, 'ZX210F-5G');
  }
  assert.equal(resolve(small, '130-5G', [])?.target, 'ZX130-5G');
  assert.match(resolve(small, '110-5G', [])?.clarify, /ZX110MF/);
  const topic = 'PN filter oli ZX110-5G';
  assert.match(resolve(small, topic, [])?.clarify, /ZX110MF-5G.*ZX110-5G.*non-MF/i);
  assert.equal(resolve(small, 'CPM ZX110', [])?.target, 'ZX110-5G');
  assert.equal(resolve(small, 'MF', [user(topic)])?.target, 'ZX110MF-5G');
  assert.equal(resolve(small, 'non-MF', [user(topic)])?.target, 'ZX110-5G');
  assert.equal(resolve(small, 'CPM', [user(topic)])?.target, 'ZX110-5G');
  assert.match(resolve(small, 'ZX110MF', [user(topic)])?.context, /filter oli/);
  const prior = 'PN fuel filter ZX210F SN 001002';
  const ai = { role: 'assistant', content: 'ZX210K SN 999999' };
  const price = resolve(main, 'berapa harganya?', [user(prior), ai]);
  assert.equal(price?.target, 'ZX210F-5G');
  assert.equal(price.serial, '001002');
  assert.match(price.context, /fuel filter/);
  assert.match(price.context, /berapa harganya/);
  assert.doesNotMatch(price.context, /999999/);
  assert.equal(resolve(main, 'berapa?', [ai]), null);
  assert.equal(ask('S/N 000012', prior)?.serial, '000012');
  assert.equal(ask('harganya?', prior, 'SN 000012')?.serial, '000012');
  assert.match(ask('harganya?', prior, 'SN 000012')?.context, /fuel filter/);
  assert.equal(ask('000012', prior)?.serial, '000012');
  assert.deepEqual(ask('ZX210K harga?', prior), {target:'ZX210K-5G', context:'ZX210K harga?'});
  for (const stop of ['ZX200', 'ZX210F-6', 'ZX350', 'PC200', 'reset', 'ganti unit', 'topik baru', 'ZX210F dan ZX210K', 'berapa kapasitas oli engine']) {
    if (!stop.includes(' dan ')) assert.equal(ask(stop, prior), null, stop);
    assert.equal(ask('harganya?', prior, stop), null, stop);
  }
  assert.equal(ask('harga PN 1234567', prior), null);
  assert.match(resolve(small, 'CPM ZX110 dan ZX130', [])?.clarify, /mana/i);
  assert.equal(resolve(small, 'CPM ZX110 SN 0012', [])?.serial, '0012');
  for (const text of ['ZX210F 6G', 'ZX210F6G', 'harga PN 210F', 'harga oli engine', 'ganti topik, harga?', 'harga unit lain?'])
    assert.equal(ask(text, prior), null, text);
  assert.equal(ask('berapa harga part itu?', prior)?.target, 'ZX210F-5G');
  assert.equal(ask('kalau harga?', prior)?.target, 'ZX210F-5G');
  assert.equal(ask('ZX210F SN:000123')?.serial, '000123');
  assert.equal(ask('ZX210F sn000123')?.serial, '000123');
  assert.equal(ask('ZX210F-5G harga PN 123456')?.target, 'ZX210F-5G');
  assert.equal(resolve(small, 'ZX110MF', [user('CPM ZX110 SN 123456')])?.serial, undefined);
  console.log('variant resolver OK');
  return true;
};
if (require.main === module) module.exports();
