import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';

const db = new PGlite();
const migrasi = ['20261229_login_gmail', '20261229c_jabatan', '20261229d_hapus_akun', '20261229e_jabatan_sesi', '20270101_hapus_riwayat_akun'].map(n => readFileSync(new URL(`../migrations/${n}.sql`, import.meta.url), 'utf8'));
const LAMA = '11111111-1111-4111-8111-111111111111', BARU = '4bbe9037-427b-8bf9-aed6-6be9f3cfca0d', BOSS = '99999999-9999-4999-8999-999999999999';

await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin; create role authenticator noinherit login;
  create schema auth;
  create table auth.users (id uuid primary key, email text not null unique, raw_app_meta_data jsonb not null, created_at timestamptz not null);
  create table public.user_niks (nik text primary key, auth_email text not null);
  create table public.bookmarks (user_id uuid, message_id text, primary key(user_id, message_id));
  create table public.chat_sessions (id text primary key, user_id uuid, deleted_at timestamptz);
  revoke usage on schema public from public; grant usage on schema public to anon, authenticated;
  insert into auth.users values ('${LAMA}', 'lama@gmail.com', '{}', now()), ('${BOSS}', 'h0000009@dash5.internal', '{}', now());
  insert into public.user_niks values ('H0000001', 'lama@gmail.com'), ('H0000009', 'h0000009@dash5.internal');
`);
for (const isi of migrasi) { await db.exec(isi); await db.exec(isi); }

const panggil = async (nama, isi = []) => (await db.query(`select public.${nama}(${isi.map((_, i) => `$${i + 1}`).join(',')}) as h`, isi)).rows[0].h;
const gagal = (kerja, kode) => assert.rejects(kerja, err => err.code === kode, kode);

await db.exec('set role authenticated');
await gagal(() => panggil('akun_google_daftar_semua'), '42501');
await gagal(() => db.query('select * from public.akun_google'), '42501');
await db.exec('reset role; set role anon');
await gagal(() => panggil('akun_google_masuk', ['1', 'lama@gmail.com', true]), '42501');
await db.exec('reset role; set role pengelola_akun');
await gagal(() => db.query('select * from public.akun_google'), '42501');
await gagal(() => db.query('select * from auth.users'), '42501');

assert.deepEqual(await panggil('akun_google_masuk', ['1', 'LAMA@gmail.com', false]), { status: 'baru' });
assert.deepEqual(await panggil('akun_google_masuk', ['1', 'LAMA@gmail.com', true]), { status: 'disetujui', user_id: LAMA, jabatan: null });
assert.deepEqual(await panggil('akun_google_masuk', ['1', 'ganti@gmail.com', true]), { status: 'disetujui', user_id: LAMA, jabatan: null });
assert.deepEqual(await panggil('akun_google_masuk', ['2', 'lama@gmail.com', true]), { status: 'baru' });

assert.equal(await panggil('akun_google_daftar', ['3', 'Baru@gmail.com', 'Baru', 'H0000003']), 'menunggu');
assert.equal(await panggil('akun_google_daftar', ['3', 'Baru@gmail.com', 'Baru Sekali', 'H0000003', 'Unit Head']), 'menunggu');
assert.equal((await panggil('akun_google_masuk', ['3', 'baru@gmail.com', true])).status, 'menunggu');
assert.deepEqual(await panggil('akun_google_periksa', ['3']), { status: 'menunggu', email: 'baru@gmail.com', nama: 'Baru Sekali', user_id: null, dipakai: false });
assert.equal(await panggil('akun_google_putuskan', ['3', 'disetujui', BARU, BOSS]), 'disetujui');
assert.deepEqual(await panggil('akun_google_masuk', ['3', 'baru@gmail.com', true]), { status: 'disetujui', user_id: BARU, jabatan: 'Unit Head' });
assert.equal(await panggil('akun_google_daftar', ['3', 'baru@gmail.com', 'Ganti Nama', 'H0000009']), 'disetujui');

assert.equal(await panggil('akun_google_daftar', ['4', 'kembar@gmail.com', 'Kembar', 'H0000003']), 'menunggu');
assert.deepEqual(await panggil('akun_google_periksa', ['4']), { status: 'menunggu', email: 'kembar@gmail.com', nama: 'Kembar', user_id: BARU, dipakai: true });
await gagal(() => panggil('akun_google_putuskan', ['4', 'disetujui', BARU, BOSS]), '23505');
assert.equal(await panggil('akun_google_putuskan', ['4', 'ditolak', null, BOSS]), 'ditolak');
assert.equal(await panggil('akun_google_daftar', ['4', 'kembar@gmail.com', 'Kembar', 'H0000005']), 'ditolak');

await gagal(() => panggil('akun_google_daftar', ['5', 'salah@gmail.com', 'Salah', 'H0000006', 'Direktur']), '23514');

const semua = await panggil('akun_google_daftar_semua');
assert.deepEqual(semua.map(a => [a.id, a.status, a.nik, a.jabatan, a.nik_dipakai]).sort(), [
  ['1', 'disetujui', 'H0000001', null, null], ['3', 'disetujui', 'H0000003', 'Unit Head', null], ['4', 'ditolak', 'H0000003', null, 'baru@gmail.com'],
]);
const hitung = async kueri => Number((await db.query(`select count(*) as n from ${kueri}`)).rows[0].n);
const hapus = (sub, buatan) => panggil('akun_google_hapus', [sub, buatan]);
assert.equal(await hapus('404', BARU), 'tidak_ada');
assert.equal(await hapus('3', BARU), 'belum_dicabut');
await panggil('akun_google_putuskan', ['1', 'ditolak', LAMA, BOSS]);
assert.equal(await hapus('1', null), 'akun_lama');
assert.equal(await hapus('1', BARU), 'akun_lama');
assert.equal(await hapus('1', LAMA), 'akun_lama');
assert.equal(await hapus('4', BOSS), 'dihapus');
await db.exec('reset role');
assert.equal((await db.query("select auth_email from public.user_niks where nik = 'H0000003'")).rows[0].auth_email, 'baru@gmail.com');
await db.exec(`insert into public.chat_sessions values ('a', '${BARU}', null), ('b', '${LAMA}', null), ('c', '${BARU}', now());
  insert into public.bookmarks values ('${BARU}', 'same'), ('${LAMA}', 'same')`);
await db.exec('set role pengelola_akun');
await panggil('akun_google_putuskan', ['3', 'ditolak', BARU, BOSS]);
assert.equal(await hapus('3', BARU), 'dihapus');
assert.deepEqual(await panggil('akun_google_masuk', ['3', 'baru@gmail.com', true]), { status: 'baru' });
await db.exec('reset role; set role authenticated');
await gagal(() => hapus('1', LAMA), '42501');
await db.exec('reset role');
assert.equal(await hitung("public.user_niks where nik = 'H0000003'"), 0);
assert.equal(await hitung('auth.users'), 2);
assert.equal(await hitung('public.akun_google'), 1);
assert.deepEqual((await db.query('select id, deleted_at is not null as mati from public.chat_sessions order by id')).rows, [{ id: 'b', mati: false }]);
assert.deepEqual((await db.query('select user_id from public.bookmarks')).rows, [{ user_id: LAMA }]);
console.log('lolos');
await db.close();
