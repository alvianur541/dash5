const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { transformSync } = require('esbuild');
const read = f => readFileSync(`${__dirname}/${f}`, 'utf8');
function fixture(row, fail = '') {
  const calls = [];
  const api = {};
  const fetch = async (_, opts) => {
    const body = opts.body && JSON.parse(opts.body);
    const op = body?.tindakan ?? 'list';
    calls.push(body ?? 'list');
    return { ok: op !== fail, status: 409, json: async () => op === 'list' ? [
      { id: 'other', status: 'ditolak', bisa_dihapus: true }, ...row ? [row] : [],
    ] : { status: op === 'hapus' ? 'dihapus' : 'ditolak' } };
  };
  const { code } = transformSync(read('akun.ts'), { loader: 'ts', format: 'cjs' });
  require('node:vm').runInNewContext(code, { module: api, require: () => ({ getAuthToken: async () => null }), fetch, AbortController, setTimeout, clearTimeout });
  return { calls, act: action => api.exports.putuskanAkun('target', action) };
}
const row = { id: 'target', status: 'ditolak', bisa_dihapus: true };
test('cabut revokes then removes only the eligible target', async () => {
  const { calls, act } = fixture(row);
  assert.equal((await act('cabut')).status, 'dihapus');
  assert.deepEqual(calls, [{ id: 'target', tindakan: 'tolak' }, 'list', { id: 'target', tindakan: 'hapus' }]);
});
test('cabut never deletes legacy, absent or reapproved accounts', async () => {
  for (const r of [null, { ...row, bisa_dihapus: false }, { ...row, status: 'disetujui' }]) {
    const { calls, act } = fixture(r);
    await act('cabut').catch(() => {});
    assert.equal(calls.some(c => c.tindakan === 'hapus'), false);
  }
});
test('rejecting an applicant does not remove the registration', async () => {
  const { calls, act } = fixture(row);
  await act('tolak');
  assert.deepEqual(calls, [{ id: 'target', tindakan: 'tolak' }]);
});
test('failed revocation stops; failed cleanup is reported', async () => {
  for (const fail of ['tolak', 'list', 'hapus']) {
    const { calls, act } = fixture(row, fail);
    await assert.rejects(act('cabut'));
    if (fail !== 'hapus') assert.equal(calls.some(c => c.tindakan === 'hapus'), false);
  }
});
test('Daftar Account opens from sidebar and asks before revoking', () => {
  const dialog = read('../components/AccountsDialog.tsx');
  assert.ok(dialog.includes('<h2>Daftar Account</h2>') && read('../components/Sidebar.tsx').includes('Daftar Account'));
  assert.ok(dialog.includes('Ya, cabut') && dialog.includes('Ya, hapus'));
  assert.ok(dialog.includes('semua riwayat chatnya akan dihapus permanen') && dialog.includes('akun.hapus_permanen === false'));
});
