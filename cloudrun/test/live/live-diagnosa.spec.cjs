const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { EventEmitter, once } = require('node:events');
const { WebSocket } = require('ws');
const { panduanSuara } = require('../../dist/orchestrator.cjs');
const { registerLiveVoice, inputFrame, makeSetup } = require('../../server/live-voice');

const PROSEDUR = ['Engine ngedrop saat travel biasanya dari pilot pressure atau EC motor.', '', '**Persiapan:** matikan engine, key OFF.', '',
  '1. **Kondisi:** pilot pressure rendah', '   - Cara cek: pasang gauge di port pilot.', '2. **Kondisi:** EC motor', '   - Cara cek: ukur resistansi konektor.'].join('\n');
const LAPORAN = ['Hasil 60 ohm berarti coil EC motor tidak putus.', '', '**Arti hasil:**', '- Gugur: coil EC motor putus.', '',
  '**Langkah berikutnya — cek harness EC motor ke ECF**', '1. Lepas konektor ECF.'].join('\n');

test('voice guidance: procedures are read one step at a time, reports get meaning + one next step', () => {
  assert.match(panduanSuara(PROSEDUR), /^\[PANDUAN SUARA\] Ini prosedur bertahap[\s\S]*HANYA langkah pertama/);
  assert.match(panduanSuara(LAPORAN), /^\[PANDUAN SUARA\] Ini tanggapan atas hasil cek[\s\S]*HANYA satu langkah berikutnya/);
  assert.equal(panduanSuara('Kapasitas tangki solar ZX200-5G 400 L (Operator Manual — Specifications).'), '');
  assert.match(panduanSuara('Berarti pilot valve bukan penyebabnya.\n\n### Berikutnya: cek drainage swing motor\n1. Lepas hose drain.'), /arti hasilnya/);
  assert.equal(panduanSuara('1. Kapasitas tangki oli\n2. Kapasitas sistem'), '');
  assert.equal(panduanSuara('1. Controller\n2. Pressure sensor'), '');
  assert.match(panduanSuara('1. **Disconnect** the harness.\n2. Inspect the connector.'), /HANYA langkah pertama/);
  assert.match(panduanSuara('**What your result means:**\nThe condition still needs confirmation.'), /arti hasilnya/);
  assert.equal(panduanSuara('| Part Number | Nama Part | Harga |\n|---|---|---|\n| 4658521 | FILTER | Rp 250.000 |'), '');
});

test('voice prompt: step-by-step diagnosis, no borrowed numbers, session warning', () => {
  const p = makeSetup('p', 'us-central1', 'ZX200-5G').setup.systemInstruction.parts[0].text;
  assert.match(p, /DIAGNOSA LEWAT SUARA[\s\S]*HANYA langkah pertama/);
  assert.match(p, /ANGKA DARI INGATAN[\s\S]*N sensor[\s\S]*EC sensor[\s\S]*WAJIB panggil ask_technical/);
  assert.match(p, /tunggu, mau mengukur[\s\S]*diam menunggu/);
  assert.match(p, /\[STATUS SESI\]/);
  for (const text of ['[PANDUAN SUARA] baca semua', '[STATUS SESI] habis']) assert.throws(() => inputFrame({ type: 'text', text }));
});

async function sesi(opts) {
  const provider = new EventEmitter(); provider.readyState = 1; provider.bufferedAmount = 0;
  const sent = []; provider.send = x => sent.push(JSON.parse(x)); provider.terminate = () => { provider.readyState = 3; };
  const server = http.createServer();
  registerLiveVoice(server, {
    enabled: true, allowed: new Set(['*']), units: new Set(['ZX200-5G']), origins: ['http://localhost'], nudgeMs: 5000, greet: false,
    verifyToken: (req, _res, next) => { req.authUser = { id: 'u1', user_metadata: {} }; req.authToken = 'jwt'; next(); },
    connect: async () => { setTimeout(() => provider.emit('message', Buffer.from('{"setupComplete":{}}')), 5); return provider; },
    usageLog: () => {}, ...opts,
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const ws = new WebSocket(`ws://127.0.0.1:${server.address().port}/v1/live`, { origin: 'http://localhost' });
  await once(ws, 'open'); const ready = once(ws, 'message');
  ws.send(JSON.stringify({ type: 'auth', token: 'jwt', unit: 'ZX200-5G' }));
  assert.equal(JSON.parse((await ready)[0]).type, 'ready');
  const text = x => x.clientContent?.turns?.[0]?.parts?.[0]?.text || '';
  const tunggu = async re => { for (let n = 0; n < 200 && !sent.some(x => re.test(text(x))); n++) await new Promise(r => setTimeout(r, 10)); return sent.map(text).filter(t => re.test(t)); };
  const tutup = async () => { ws.close(); await new Promise(r => server.close(r)); };
  return { provider, sent, tunggu, tutup };
}

test('tool result for a diagnosis carries the one-step guidance to the voice model', async () => {
  const s = await sesi({ ask: async () => PROSEDUR });
  try {
    s.provider.emit('message', Buffer.from(JSON.stringify({ toolCall: { functionCalls: [{ id: 't1', name: 'ask_technical', args: { question: 'engine ngedrop saat travel' } }] } })));
    const [hasil] = await s.tunggu(/HASIL ALAT/);
    assert.match(hasil, /Pertanyaan: engine ngedrop saat travel/);
    assert.match(hasil, /\[PANDUAN SUARA\] Ini prosedur bertahap/);
  } finally { await s.tutup(); }
});

test('slow search keeps the originating utterance and preserves a new measurement for the next lookup', async () => {
  const contexts = [];
  let finish;
  const s = await sesi({ ask: async (_t, _u, _q, _signal, history) => {
    contexts.push(history);
    if (contexts.length === 1) return new Promise(resolve => { finish = resolve; });
    return 'Hasil kedua';
  } });
  const emit = event => s.provider.emit('message', Buffer.from(JSON.stringify(event)));
  const speech = text => emit({ serverContent: { inputTranscription: { text } } });
  const ask = (id, question) => emit({ toolCall: { functionCalls: [{ id, name: 'ask_technical', args: { question } }] } });
  try {
    speech('swing lambat');
    emit({ serverContent: { turnComplete: true } });
    ask('first', 'cari prosedur swing lambat');
    speech('hasil ukur saya 12 V');
    finish('Cek di konektor.');
    await s.tunggu(/HASIL ALAT/);
    ask('second', 'apa arti hasil ukur di konektor?');
    assert.deepEqual(contexts[1], [
      { role: 'user', content: 'swing lambat' },
      { role: 'assistant', content: 'Cek di konektor.' },
      { role: 'user', content: 'hasil ukur saya 12 V' },
    ]);
  } finally { await s.tutup(); }
});

test('the actual lookup preserves named sensors and numbered test points from speech', async () => {
  const questions = [];
  const s = await sesi({ ask: async (_t, _u, q) => { questions.push(q); return 'Jawaban dari manual.'; } });
  try {
    for (const [spoken, proposed, expected] of [
      ['berapa resistansi EC sensor?', 'resistansi N sensor', 'berapa resistansi EC sensor?'],
      ['cek tekanan pompa 2', 'tekanan pump 1', 'cek tekanan pompa 2'],
      ['ukur di pin 3', 'tegangan di pin 3', 'tegangan di pin 3'],
      ['berapa standarnya?', 'berapa standar EC sensor di pin 3?', 'berapa standar EC sensor di pin 3?'],
    ]) {
      s.provider.emit('message', Buffer.from(JSON.stringify({ serverContent: { inputTranscription: { text: spoken }, turnComplete: true } })));
      s.provider.emit('message', Buffer.from(JSON.stringify({ toolCall: { functionCalls: [{ id: String(questions.length), name: 'ask_technical', args: { question: proposed } }] } })));
      assert.equal(questions.at(-1), expected);
      await new Promise(setImmediate);
    }
  } finally { await s.tutup(); }
});

test('an older result finishing after a newer answer is not relayed back to the voice model', async () => {
  let finish;
  const s = await sesi({ ask: async (_t, _u, question) => question === 'cek N sensor'
    ? new Promise(resolve => { finish = resolve; }) : 'Hasil untuk EC sensor' });
  const ask = (id, question) => s.provider.emit('message', Buffer.from(JSON.stringify({
    toolCall: { functionCalls: [{ id, name: 'ask_technical', args: { question } }] },
  })));
  try {
    ask('old', 'cek N sensor');
    ask('new', 'cek EC sensor');
    assert.equal((await s.tunggu(/Hasil untuk EC sensor/)).length, 1);
    finish('Hasil untuk N sensor');
    await new Promise(setImmediate);
    assert.doesNotMatch(JSON.stringify(s.sent), /Hasil untuk N sensor/);
  } finally { await s.tutup(); }
});

test('price answer: no guidance line added', async () => {
  const s = await sesi({ ask: async () => '| Part Number | Nama Part | Harga |\n|---|---|---|\n| 4658521 | FILTER | Rp 250.000 |' });
  try {
    s.provider.emit('message', Buffer.from(JSON.stringify({ toolCall: { functionCalls: [{ id: 't1', name: 'ask_technical', args: { question: 'harga filter oli' } }] } })));
    const [hasil] = await s.tunggu(/HASIL ALAT/);
    assert.doesNotMatch(hasil, /PANDUAN SUARA/);
  } finally { await s.tutup(); }
});

test('session warns the voice model once before the hard limit, without forcing a turn', async () => {
  const s = await sesi({ ask: async () => '', maxMs: 600, warnBeforeMs: 250 });
  try {
    const status = await s.tunggu(/STATUS SESI/);
    assert.equal(status.length, 1);
    assert.equal(s.sent.find(x => /STATUS SESI/.test(x.clientContent?.turns?.[0]?.parts?.[0]?.text || '')).clientContent.turnComplete, false);
  } finally { await s.tutup(); }
});

test('a diagnosis session can use more than eight searches', async () => {
  let n = 0;
  const s = await sesi({ ask: async () => { n++; return 'ok'; } });
  try {
    for (let i = 0; i < 10; i++) {
      s.provider.emit('message', Buffer.from(JSON.stringify({ toolCall: { functionCalls: [{ id: `t${i}`, name: 'ask_technical', args: { question: `cek ${i}` } }] } })));
      await s.tunggu(new RegExp(`Pertanyaan: cek ${i}\\b`));
      s.provider.emit('message', Buffer.from(JSON.stringify({ serverContent: { turnComplete: true } })));
    }
    assert.equal(n, 10);
  } finally { await s.tutup(); }
});
