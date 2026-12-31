const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const ts = require('typescript');

const kode = ts.transpileModule(readFileSync(join(__dirname, 'gmail.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function muat() {
  const isi = new Map();
  const localStorage = { getItem: k => isi.get(k) ?? null, setItem: (k, v) => isi.set(k, v), removeItem: k => isi.delete(k) };
  const mod = { exports: {} };
  new Function('module', 'exports', 'localStorage', kode)(mod, mod.exports, localStorage);
  return { ...mod.exports, isi };
}

const token = klaim => `a.${Buffer.from(JSON.stringify(klaim)).toString('base64url')}.c`;

async function pergi(g) {
  const alamat = new URL(await g.alamatGmail('id-klien', 'https://dash5.my.id'));
  return { alamat, state: alamat.searchParams.get('state') };
}

test('alamat Google hanya membawa sidik nonce, bukan nonce aslinya', async () => {
  const g = muat();
  const { alamat, state } = await pergi(g);
  const simpanan = JSON.parse(g.isi.get('dash-gmail-login'));
  assert.equal(alamat.origin, 'https://accounts.google.com');
  assert.equal(alamat.searchParams.get('redirect_uri'), 'https://dash5.my.id/');
  assert.equal(alamat.searchParams.get('response_type'), 'id_token');
  assert.equal(alamat.searchParams.get('nonce'), createHash('sha256').update(simpanan.nonce).digest('hex'));
  assert.equal(state, simpanan.state);
  assert.ok(!alamat.href.includes(simpanan.nonce));
});

test('hasil dari Google dibaca sekali, alamat dibersihkan, nama beraksen utuh', async () => {
  const g = muat();
  const { state } = await pergi(g);
  const { nonce } = JSON.parse(g.isi.get('dash-gmail-login'));
  let bersih = 0;
  const hash = `#state=${state}&id_token=${token({ email: 'a@gmail.com', name: 'José Ñandú' })}`;
  const hasil = g.bacaHasilGmail(hash, () => { bersih += 1; });
  assert.equal(hasil.nonce, nonce);
  assert.equal(hasil.email, 'a@gmail.com');
  assert.equal(hasil.nama, 'José Ñandú');
  assert.equal(bersih, 1);
  assert.equal(g.bacaHasilGmail(hash, () => {}), 'gagal');
});

test('state yang tidak cocok, kedaluwarsa, atau tanpa permintaan awal ditolak', async () => {
  const g = muat();
  assert.equal(g.bacaHasilGmail(`#state=x&id_token=${token({})}`, () => {}), 'gagal');
  await pergi(g);
  assert.equal(g.bacaHasilGmail(`#state=palsu&id_token=${token({})}`, () => {}), 'gagal');
  const { state } = await pergi(g);
  const lama = JSON.parse(g.isi.get('dash-gmail-login'));
  g.isi.set('dash-gmail-login', JSON.stringify({ ...lama, sampai: Date.now() - 1 }));
  assert.equal(g.bacaHasilGmail(`#state=${state}&id_token=${token({})}`, () => {}), 'gagal');
});

test('batal memilih akun bukan galat, dan alamat biasa dibiarkan', async () => {
  const g = muat();
  const { state } = await pergi(g);
  assert.equal(g.bacaHasilGmail(`#state=${state}&error=access_denied`, () => {}), 'batal');
  let bersih = 0;
  for (const hash of ['', '#', '#bagian', '#state=1']) assert.equal(g.bacaHasilGmail(hash, () => { bersih += 1; }), null);
  assert.equal(bersih, 0);
});
