const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { buildSync } = require('esbuild');

const out = buildSync({ entryPoints: [path.join(__dirname, 'fotoLalu.ts')], bundle: true, format: 'cjs', write: false }).outputFiles[0].text;
const mod = { exports: {} };
new Function('module', 'exports', out)(mod, mod.exports);
const { fotoLalu } = mod.exports;

const FOTO = 'data:image/jpeg;base64,/9j/AAAA';
const user = (content, attachments) => ({ id: content, role: 'user', content, timestamp: 1, attachments });

test('foto terakhir ikut dikirim, server yang menilai apakah dipakai', () => {
  const pesan = [user('lama', ['data:image/png;base64,iVBOR']), user('harga ini', [FOTO]), { ...user('jawab'), role: 'assistant' }];
  assert.deepEqual(fotoLalu(pesan), { mimeType: 'image/jpeg', data: '/9j/AAAA' });
});

test('tanpa foto, foto lama sekali, atau foto terlalu besar tidak dikirim', () => {
  assert.equal(fotoLalu([user('a', [FOTO]), ...'bcdef'.split('').map(c => user(c))]), undefined);
  assert.equal(fotoLalu([user('a', [`data:image/jpeg;base64,${'A'.repeat(700_000)}`])]), undefined);
  assert.equal(fotoLalu([user('a')]), undefined);
});
