// Uji lokal migration manual_figures di PGlite (Postgres WASM) — tanpa menyentuh Supabase.
// Pemakaian: node supabase/tests/manual_figures.pglite.mjs <manifest.json>
//   (butuh `npm i @electric-sql/pglite` di folder mana pun yang ada di NODE_PATH)
// Menguji: migration bisa jalan 2x, RLS (anon ditolak, authenticated tanpa email ditolak),
// isolasi model, pencocokan PN, dan RPC match_manual_figures untuk query golden.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite/vector';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';

const here = path.dirname(fileURLToPath(import.meta.url));
const migration = readFileSync(path.join(here, '..', 'migrations', '20261117_manual_figures.sql'), 'utf8')
  + '\n' + readFileSync(path.join(here, '..', 'migrations', '20261117b_manual_figures_legend.sql'), 'utf8')
  + '\n' + readFileSync(path.join(here, '..', 'migrations', '20261117c_manual_figures_legend_full.sql'), 'utf8')
  + '\n' + readFileSync(path.join(here, '..', 'migrations', '20261117d_manual_figures_priority.sql'), 'utf8')
  + '\n' + readFileSync(path.join(here, '..', 'migrations', '20261117e_manual_figures_photo.sql'), 'utf8')
  + '\n' + readFileSync(path.join(here, '..', 'migrations', '20261117f_manual_figures_brochure_prio.sql'), 'utf8')
  + '\n' + readFileSync(path.join(here, '..', 'migrations', '20261117g_manual_figures_rpc_speed.sql'), 'utf8')
  + '\n' + readFileSync(path.join(here, '..', 'migrations', '20261117h_manual_figures_rls_initplan.sql'), 'utf8');
const manifest = process.argv.slice(2).flatMap(f => JSON.parse(readFileSync(f, 'utf8')));

const db = new PGlite({ extensions: { vector, pg_trgm } });
let ok = 0, fail = 0;
const t = (pass, label, extra = '') => { pass ? ok++ : fail++; console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${label}${extra ? ` — ${extra}` : ''}`); };

// Stub minimal lingkungan Supabase: role, auth.email(), schema storage.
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
await db.exec(migration); // harus aman dijalankan ulang
t(true, 'migration jalan dua kali tanpa error');

const cols = ['model', 'kategori', 'doc_name', 'page_num', 'fig_code', 'kind', 'title', 'caption', 'part_numbers', 'keywords',
  'storage_path', 'width', 'height', 'bytes', 'focus', 'source_rect', 'source_hash', 'legend'];
for (const r of manifest) {
  await db.query(`insert into public.manual_figures (${cols.join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')})`,
    cols.map(c => (c === 'focus' ? JSON.stringify(r[c]) : r[c] ?? null)));
  await db.query(`insert into storage.objects (bucket_id, name) values ('manual-figures', $1)`, [r.storage_path]);
}
// baris model lain untuk uji isolasi
await db.query(`insert into public.manual_figures (model,kategori,doc_name,page_num,kind,title,part_numbers,keywords,storage_path,width,height,source_hash)
  values ('ZX48U-5A','Circuit Diagram','x',1,'component','Fuse Box ZX48U', '{4436534}', '{"kotak sekring","fuse box"}','zx48u-5a/x/p0001_fuse_00000000.webp',100,100,repeat('a',64))`);
t((await db.query('select count(*)::int n from public.manual_figures')).rows[0].n === manifest.length + 1, `insert ${manifest.length} baris manifest`);

const asRole = async (role, email, sql, params = []) => {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.email', '${email}', false);`);
  try { return await db.query(sql, params); } finally { await db.exec('reset role;'); }
};

// RLS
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

// Disabled figure tidak tampil
await db.exec(`update public.manual_figures set enabled=false where title='Konektor QOS'`);
const rpc = (model, terms, pns = []) => asRole('authenticated', 'a@b.c',
  'select * from public.match_manual_figures($1, $2, $3)', [model, terms, pns]).then(r => r.rows);
t(!(await rpc('ZX200-5G', ['qos'])).some(r => r.title === 'Konektor QOS'), 'figure enabled=false tidak ikut hasil');

// Golden: kandidat teratas harus memuat judul yang diharapkan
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
  t(rows.slice(0, 24).some(r => re.test(r.title)), `RPC ${JSON.stringify(terms)} → ${re} (dalam 24 kandidat, batas backend)`, rows.slice(0, 3).map(r => r.title).join(' | '));
}
const pnRows = await rpc('ZX200-5G', [], ['4255762']);
t(pnRows[0]?.pn_hit && /BATTERY RELAY/.test(pnRows[0].title), 'PN #4255762 → Battery Relay (pn_hit)');
const pnDash = await rpc('ZX200-5G', [], ['MX34028-SF1']);
t(pnDash[0]?.pn_hit && /MONITOR CONTROLLER A/.test(pnDash[0].title), 'PN dinormalisasi (tanda hubung diabaikan)');
const iso = await rpc('ZX48U-5A', ['fuse', 'box']);
t(iso.length === 1 && iso[0].title === 'Fuse Box ZX48U', 'isolasi model: ZX48U hanya melihat baris ZX48U');
const none = await rpc('ZX200-5G', ['kompas', 'gergaji']);
t(none.length === 0, 'istilah tak dikenal → 0 kandidat');

const leg = await rpc('ZX200-5G', ['center', 'joint', 'center joint']);
t(leg.some(r => r.kategori === 'OPERATIONAL PRINCIPLE' && typeof r.legend === 'string' && r.legend.length > 5), 'RPC mengembalikan kolom legend (migration b)');

// Parts Catalog (gambar urai) — hanya bila manifest parts ikut dimuat
if (manifest.some(r => r.kind === 'exploded')) {
  const reg = await rpc('ZX200-5G', ['regulator', 'pompa', 'regulator pompa']);
  t(reg.slice(0, 24).some(r => r.kind === 'exploded' && /REGULATOR;PUMP/.test(r.title)), 'RPC regulator pompa → gambar urai REGULATOR;PUMP dalam 24 kandidat');
  const pn = await rpc('ZX200-5G', [], ['4179155']);
  t(pn[0]?.pn_hit && /REGULATOR;PUMP — gambar urai \(hal\. 007\)/.test(pn[0].title), 'PN 4179155 → REGULATOR;PUMP hal. 007', pn[0]?.title);
  const pn0 = await rpc('ZX200-5G', [], ['0998901']);
  t(pn0.filter(r => r.pn_hit).map(r => r.fig_code).sort().join() === '063A,063B', 'PN berawalan 0 (0998901) → 2 halaman CYL.;BOOM (R)', pn0.filter(r => r.pn_hit).map(r => r.fig_code).join(','));
  const full = pn.find(r => r.pn_hit);
  const src = manifest.find(r => r.storage_path === full?.storage_path);
  t(full && src && full.legend === src.legend && src.legend.length > 900, 'legenda panjang (>900) dikembalikan utuh (migration c)', `${full?.legend?.length}`);
  const cv = await rpc('ZX200-5G', ['control', 'valve', 'control valve', 'gambar urai']);
  t(cv[0]?.kind === 'exploded' && /^(VALVE;CONTROL|CONTROL VALVE)/.test(cv[0]?.title ?? ''), "'gambar urai' mendahulukan gambar urai (tidak terdesak gambar prinsip kerja control valve)", cv[0]?.title);
  const sleeve = await rpc('ZX200-5G', ['sleeve', 'regulator', 'pompa']);
  t(sleeve.slice(0, 24).some(r => r.kind === 'exploded' && /REGULATOR;PUMP/.test(r.title)), 'nama part di legenda (sleeve) ikut mencari lewat caption');
}

// Workshop Manual & Troubleshooting — hanya bila manifest-nya ikut dimuat
if (manifest.some(r => r.kategori === 'WORKSHOP MANUAL')) {
  const plain = await rpc('ZX200-5G', ['regulator', 'pompa', 'regulator pompa']);
  const firstWs = plain.findIndex(r => r.kategori === 'WORKSHOP MANUAL');
  t(plain.slice(0, 24).some(r => r.kategori === 'OPERATIONAL PRINCIPLE') && (firstWs === -1 || plain.slice(0, firstWs).length >= Math.min(plain.length, 6)),
    'tanpa penanda #workshop: langkah Workshop Manual di belakang skema/prinsip kerja', `firstWs=${firstWs}`);
  const ws = await rpc('ZX200-5G', ['pompa', 'hidrolik', 'pompa hidrolik', '#workshop']);
  t(ws.slice(0, 5).every(r => r.kategori === 'WORKSHOP MANUAL'), "'#workshop' mendahulukan gambar langkah Workshop Manual", ws.slice(0, 3).map(r => r.title).join(' | '));
}
if (manifest.some(r => r.kategori === 'TROUBLESHOOTING')) {
  const fc = await rpc('ZX200-5G', ['11200', '#troubleshooting']);
  t(/11200/.test(fc[0]?.title ?? ''), 'kode error 11200 → gambar Troubleshooting A', fc[0]?.title);
  const ts = await rpc('ZX200-5G', ['main', 'relief', 'main relief', '#troubleshooting']);
  t(ts[0]?.kategori === 'TROUBLESHOOTING', "'#troubleshooting' mendahulukan gambar Troubleshooting", ts[0]?.title);
}

// Operator's Manual & brosur (foto) — hanya bila manifest-nya ikut dimuat
if (manifest.some(r => r.kind === 'photo')) {
  const ph = await rpc('ZX200-5G', ['kabin', '#foto']);
  t(ph[0]?.kind === 'photo', "'#foto' mendahulukan foto brosur (kind photo lolos constraint)", ph[0]?.title);
}
if (manifest.some(r => r.kategori === 'OPERATOR MANUAL')) {
  const om = await rpc('ZX200-5G', ['grease', '#operator']);
  t(om[0]?.kategori === 'OPERATOR MANUAL', "'#operator' mendahulukan Operator's Manual", om[0]?.title);
  const iv = await rpc('ZX200-5G', ['interval', 'perawatan', 'interval perawatan', '#operator']);
  t(iv.some(r => r.kind === 'photo' && /Interval perawatan/.test(r.title)), 'foto brosur "interval perawatan" tetap jadi kandidat walau #operator', iv.slice(0, 2).map(r => r.title).join(' | '));
}

console.log(`\n  ${ok}/${ok + fail} ${fail ? 'GAGAL' : 'LOLOS'}`);
process.exit(fail ? 1 : 0);
