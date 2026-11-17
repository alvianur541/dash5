import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite/vector';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';

const here = path.dirname(fileURLToPath(import.meta.url));
const migration = readFileSync(path.join(here, '..', 'migrations', '20261117_manual_figures.sql'), 'utf8');
const manifest = JSON.parse(readFileSync(process.argv[2], 'utf8'));

const db = new PGlite({ extensions: { vector, pg_trgm } });
let ok = 0, fail = 0;
const t = (pass, label, extra = '') => { pass ? ok++ : fail++; console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${label}${extra ? ` — ${extra}` : ''}`); };

await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth; create schema storage; create schema extensions;
  create function auth.email() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.email', true), '') $$;
  grant usage on schema auth, public, storage, extensions to anon, authenticated, service_role;
  grant execute on function auth.email() to anon, authenticated;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  grant select on storage.objects to anon, authenticated;
`);

await db.exec(migration);
await db.exec(migration);
t(true, 'migration jalan dua kali tanpa error');

const cols = ['model', 'kategori', 'doc_name', 'page_num', 'fig_code', 'kind', 'title', 'caption', 'part_numbers', 'keywords',
  'storage_path', 'width', 'height', 'bytes', 'focus', 'source_rect', 'source_hash'];
for (const r of manifest) {
  await db.query(`insert into public.manual_figures (${cols.join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')})`,
    cols.map(c => (c === 'focus' ? JSON.stringify(r[c]) : r[c])));
  await db.query(`insert into storage.objects (bucket_id, name) values ('manual-figures', $1)`, [r.storage_path]);
}
await db.query(`insert into public.manual_figures (model,kategori,doc_name,page_num,kind,title,part_numbers,keywords,storage_path,width,height,source_hash)
  values ('ZX48U-5A','Circuit Diagram','x',1,'component','Fuse Box ZX48U', '{4436534}', '{"kotak sekring","fuse box"}','zx48u-5a/x/p0001_fuse_00000000.webp',100,100,repeat('a',64))`);
t((await db.query('select count(*)::int n from public.manual_figures')).rows[0].n === manifest.length + 1, `insert ${manifest.length} baris manifest`);

const asRole = async (role, email, sql, params = []) => {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.email', '${email}', false);`);
  try { return await db.query(sql, params); } finally { await db.exec('reset role;'); }
};

let anonErr = '';
try { await asRole('anon', '', 'select count(*) from public.manual_figures'); } catch (e) { anonErr = e.message; }
t(/permission denied/.test(anonErr), 'anon tidak bisa membaca manual_figures', anonErr.slice(0, 60));
t((await asRole('authenticated', '', 'select count(*)::int n from public.manual_figures')).rows[0].n === 0, 'authenticated tanpa email: 0 baris');
t((await asRole('authenticated', 'h1234567@dash5.internal', 'select count(*)::int n from public.manual_figures')).rows[0].n > 0, 'authenticated dengan email: bisa baca');
t((await asRole('authenticated', '', "select count(*)::int n from storage.objects where bucket_id='manual-figures'")).rows[0].n === 0, 'storage: tanpa email tidak bisa baca objek');
t((await asRole('authenticated', 'a@b.c', "select count(*)::int n from storage.objects where bucket_id='manual-figures'")).rows[0].n === manifest.length, 'storage: user login bisa baca objek bucket');
let anonFn = '';
try { await asRole('anon', '', "select * from public.match_manual_figures('ZX200-5G', '{fuse}')"); } catch (e) { anonFn = e.message; }
t(/permission denied/.test(anonFn), 'anon tidak bisa memanggil RPC');
const bucket = (await db.query("select public, allowed_mime_types from storage.buckets where id='manual-figures'")).rows[0];
t(bucket && bucket.public === false && bucket.allowed_mime_types[0] === 'image/webp', 'bucket privat, hanya image/webp');

await db.exec(`update public.manual_figures set enabled=false where title='Konektor QOS'`);
const rpc = (model, terms, pns = []) => asRole('authenticated', 'a@b.c',
  'select * from public.match_manual_figures($1, $2, $3)', [model, terms, pns]).then(r => r.rows);
t(!(await rpc('ZX200-5G', ['qos'])).some(r => r.title === 'Konektor QOS'), 'figure enabled=false tidak ikut hasil');

const golden = [
  [['fuse', 'box'], /FUSE BOX/],
  [['kotak sekring'], /FUSE BOX/],
  [['kunci kontak'], /KEY SW/],
  [['monitor', 'controller'], /MONITOR CONTROLLER/],
  [['pompa hidrolik'], /Pompa Utama/],
  [['silinder boom'], /Silinder Boom/],
  [['motor swing'], /Motor Swing/],
  [['starter relay'], /STARTER RELAY/],
];
for (const [terms, re] of golden) {
  const rows = await rpc('ZX200-5G', terms);
  t(rows.slice(0, 3).some(r => re.test(r.title)), `RPC ${JSON.stringify(terms)} → ${re}`, rows.slice(0, 3).map(r => r.title).join(' | '));
}
const pnRows = await rpc('ZX200-5G', [], ['4255762']);
t(pnRows[0]?.pn_hit && /BATTERY RELAY/.test(pnRows[0].title), 'PN #4255762 → Battery Relay (pn_hit)');
const pnDash = await rpc('ZX200-5G', [], ['MX34028-SF1']);
t(pnDash[0]?.pn_hit && /MONITOR CONTROLLER A/.test(pnDash[0].title), 'PN dinormalisasi (tanda hubung diabaikan)');
const iso = await rpc('ZX48U-5A', ['fuse', 'box']);
t(iso.length === 1 && iso[0].title === 'Fuse Box ZX48U', 'isolasi model: ZX48U hanya melihat baris ZX48U');
const none = await rpc('ZX200-5G', ['kompas', 'gergaji']);
t(none.length === 0, 'istilah tak dikenal → 0 kandidat');

console.log(`\n  ${ok}/${ok + fail} ${fail ? 'GAGAL' : 'LOLOS'}`);
process.exit(fail ? 1 : 0);
