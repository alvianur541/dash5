import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite/vector';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';

const baca = nama => readFileSync(new URL(`../${nama}`, import.meta.url), 'utf8');
const db = new PGlite({ extensions: { vector, pg_trgm } });
await db.exec(baca('awal.sql'));
await db.exec(baca('skema.sql'));

const acak = () => { const v = Array.from({ length: 3072 }, () => Math.random() - 0.5); const n = Math.hypot(...v); return `[${v.map(x => (x / n).toFixed(6)).join(',')}]`; };
const baris = async (sql, isi) => (await db.query(sql, isi)).rows;
const sebagai = async (peran, klaim, kerja) => {
  await db.query("select set_config('request.jwt.claims', $1, false)", [klaim ? JSON.stringify(klaim) : '']);
  await db.exec(`set role ${peran}`);
  try { return await kerja(); } finally { await db.exec('reset role'); }
};
const ID = '11111111-1111-4111-8111-111111111111', LAIN = '22222222-2222-4222-8222-222222222222';
const teknisi = { sub: ID, email: 'h0000001@uji.test', app_metadata: { audience: 'technician' } };
const pelanggan = { sub: LAIN, email: 'pelanggan@uji.test', app_metadata: { audience: 'customer' } };

await db.query('insert into auth.users values ($1, $2, $3, now()), ($4, $5, $6, now())', [ID, teknisi.email, teknisi.app_metadata, LAIN, pelanggan.email, pelanggan.app_metadata]);
const vektor = acak();
for (const [model, kategori, isi] of [
  ['ZX200-5G', 'OPERATOR MANUAL', 'Engine oil capacity 25 L'], ['ZX200-5G', 'WORKSHOP MANUAL', 'swing motor assembly weight 47 kg'],
  ['ZX200-5G', 'PARTS CATALOG', 'Part Number: 4610138 SWING MOTOR'], ['ZW140', 'WORKSHOP MANUAL', 'swing motor tidak ada di unit ini'],
]) await db.query('insert into public.documents (content, metadata, embedding) values ($1, $2, $3)', [isi, { Model: model, Kategori: kategori }, vektor]);
for (const [model, judul, pn, aktif] of [
  ['ZX200-5G', 'FUSE BOX', ['MX34028SF1'], true], ['ZX200-5G', 'FUSE BOX LAMA', [], false], ['ZX48U-5A', 'FUSE BOX ZX48U', [], true],
]) await db.query(`insert into public.manual_figures (model, kategori, doc_name, page_num, kind, title, part_numbers, keywords, storage_path, width, height, source_hash, enabled)
  values ($1, 'CIRCUIT DIAGRAM', 'uji', 1, 'component', $2, $3, '{"kotak sekring"}', $4, 100, 100, repeat('a', 64), $5)`, [model, judul, pn, `uji/contoh/${judul.toLowerCase().replaceAll(" ", "-")}.webp`, aktif]);

assert.equal((await baris('select vector_dims(embedding_768) d from public.documents limit 1'))[0].d, 768);

for (const tabel of ['documents', 'manual_figures', 'chat_sessions', 'usage_logs', 'user_niks', 'akun_google']) {
  await assert.rejects(sebagai('anon', null, () => baris(`select count(*) from public.${tabel}`)), /permission denied/, tabel);
}
await assert.rejects(sebagai('authenticated', teknisi, () => baris('select * from public.akun_google')), /permission denied/);
await assert.rejects(sebagai('authenticated', teknisi, () => baris('select public.akun_google_daftar_semua()')), /permission denied/);

const kategori = klaim => sebagai('authenticated', klaim, async () => (await baris("select distinct metadata->>'Kategori' k from public.documents order by 1")).map(r => r.k));
assert.deepEqual(await kategori(teknisi), ['OPERATOR MANUAL', 'PARTS CATALOG', 'WORKSHOP MANUAL']);
assert.ok(!(await kategori(pelanggan)).includes('WORKSHOP MANUAL'));

const kata = await sebagai('authenticated', teknisi, () => baris("select content from public.match_documents_keyword_ranked('{swing motor,swing,motor}', '{\"Model\":\"ZX200-5G\"}', false, 10)"));
assert.equal(kata.length, 2);
assert.ok(kata.every(r => !/tidak ada di unit ini/.test(r.content)));
const makna = await sebagai('authenticated', teknisi, () => baris('select content from public.match_documents_hybrid($1, $2, 20, $3, 0)', ['4610138', vektor, { Model: 'ZW140' }]));
assert.deepEqual(makna.map(r => r.content), ['swing motor tidak ada di unit ini']);

const gambar = (model, istilah, pn = []) => sebagai('authenticated', teknisi, async () => (await baris('select title, pn_hit from public.match_manual_figures($1, $2, $3, null, 30)', [model, istilah, pn])));
assert.deepEqual((await gambar('ZX200-5G', ['kotak sekring'])).map(r => r.title), ['FUSE BOX']);
assert.deepEqual((await gambar('ZX48U-5A', ['fuse', 'box'])).map(r => r.title), ['FUSE BOX ZX48U']);
assert.equal((await gambar('ZX200-5G', [], ['MX34028-SF1']))[0]?.pn_hit, true);

const simpan = (klaim, pemilik) => sebagai('authenticated', klaim, () => db.query("insert into public.chat_sessions (id, user_id, user_name, model, title, messages) values ($1, $2, 'uji', 'ZX200-5G', 'uji', '[]')", [`sesi-${klaim.sub}-${pemilik}`, pemilik]));
await simpan(teknisi, ID);
await assert.rejects(simpan(teknisi, LAIN), /row-level security/);
assert.equal((await sebagai('authenticated', pelanggan, () => baris('select id from public.chat_sessions'))).length, 0);
assert.equal((await sebagai('authenticated', teknisi, () => baris('select id from public.chat_sessions'))).length, 1);

console.log('lolos');
