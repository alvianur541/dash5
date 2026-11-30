const { test } = require('node:test');
const assert = require('node:assert/strict');
const { tidyStreamingTail } = require('./streamPacer.ts');

test('judul dan nomor langkah tampil saat teksnya mulai terbaca', () => {
  for (const marker of ['###', '1. ', '   - **']) {
    assert.equal(tidyStreamingTail('Awal.\n\n' + marker), 'Awal.\n\n');
  }
  assert.equal(tidyStreamingTail('1. **Periksa'), '1. **Periksa**');
  assert.equal(tidyStreamingTail('Nilai 1.'), 'Nilai 1.');
});

test('isi blok kode tetap utuh selama token tabel atau daftar sedang masuk', () => {
  for (const tail of ['|isi', '1.', '###', '**']) {
    const input = '~~~~text\n~~~\n' + tail;
    assert.equal(tidyStreamingTail(input), input);
  }
  assert.equal(tidyStreamingTail('~~~\n|x\n~~~\n1. '), '~~~\n|x\n~~~\n');
});
