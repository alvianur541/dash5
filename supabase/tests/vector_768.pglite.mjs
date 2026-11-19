import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite/vector';

const migrasi = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations', '20261119c_vector_768_prefilter.sql'), 'utf8').replace(/select cron\.alter_job[\s\S]*$/, '');
const db = new PGlite({ extensions: { vector } });
let ok = 0, gagal = 0;
const t = (lolos, label, x = '') => { lolos ? ok++ : gagal++; console.log(`  ${lolos ? 'PASS' : 'FAIL'}  ${label}${x ? ` — ${x}` : ''}`); };

const acak = () => { const v = Array.from({ length: 3072 }, () => Math.random() - 0.5); const n = Math.hypot(...v); return v.map(x => x / n); };
const vek = v => `[${v.join(',')}]`;

await db.exec(`
  create extension if not exists vector;
  create table documents (id bigserial primary key, content text, metadata jsonb, embedding vector(3072));
  create function match_documents_lama(query_embedding vector, match_count integer, filter jsonb)
  returns table(id bigint, content text, metadata jsonb, similarity double precision) language sql stable as $$
    select d.id, d.content, d.metadata, (1 - (d.embedding <=> query_embedding))::double precision
    from documents d where d.metadata @> filter order by d.embedding <=> query_embedding limit match_count; $$;
  create function hybrid_lama(query_embedding vector, match_count integer, filter jsonb, th double precision)
  returns table(id bigint, similarity double precision) language sql stable as $$
    select d.id, (1 - (d.embedding <=> query_embedding))::double precision from documents d
    where d.metadata @> filter and (1 - (d.embedding <=> query_embedding)) >= th
    order by d.embedding <=> query_embedding limit match_count; $$;
`);
const unit = ['ZX200-5G', 'ZW140'], kat = ['PARTS CATALOG', 'WORKSHOP MANUAL'];
for (let i = 0; i < 100; i++) {
  await db.query('insert into documents (content, metadata, embedding) values ($1, $2, $3)',
    [`Part Number: X${i}\nisi ${i}`, JSON.stringify({ Model: unit[i % 2], Kategori: kat[Math.floor(i / 2) % 2] }), vek(acak())]);
}
await db.query("insert into documents (content, metadata, embedding) values ('Part Number: X12345 seal', '{\"Model\":\"ZX200-5G\",\"Kategori\":\"PARTS CATALOG\"}', null)");
await db.query("insert into documents (content, metadata, embedding) values ('tanpa embedding', '{\"Model\":\"ZX200-5G\"}', null)");

await db.exec(migrasi);
t(true, 'migration jalan tanpa error (tanpa bagian pg_cron)');
await db.exec(migrasi);
t(true, 'migration aman dijalankan 2x');

const r1 = await db.query("select count(*)::int n, count(embedding_768)::int e from documents");
t(r1.rows[0].e === 100 && r1.rows[0].n === 102, 'kolom embedding_768 terisi untuk semua baris ber-embedding, baris tanpa embedding tetap null', JSON.stringify(r1.rows[0]));
const st = await db.query("select attstorage from pg_attribute where attrelid='documents'::regclass and attname='embedding_768'");
t(st.rows[0].attstorage === 'p', 'embedding_768 disimpan PLAIN (di baris, tidak di-TOAST)');

let sama = 0, samaH = 0;
for (let i = 0; i < 20; i++) {
  const q = vek(acak()), f = JSON.stringify(i % 2 ? { Model: 'ZX200-5G' } : { Model: 'ZW140', Kategori: 'PARTS CATALOG' });
  const a = await db.query('select id, similarity from match_documents_lama($1, 20, $2)', [q, f]);
  const b = await db.query('select id, similarity from match_documents($1, 20, $2)', [q, f]);
  if (JSON.stringify(a.rows) === JSON.stringify(b.rows)) sama++;
  const c = await db.query('select id, similarity from hybrid_lama($1, 7, $2, -0.01)', [q, f]);
  const d = await db.query("select id, similarity from match_documents_hybrid('seal kit', $1, 7, $2, -0.01)", [q, f]);
  if (JSON.stringify(c.rows) === JSON.stringify(d.rows)) samaH++;
}
t(sama === 20, `match_documents baru = lama (id, urutan, skor) ${sama}/20`);
t(samaH === 20, `match_documents_hybrid baru = lama ${samaH}/20`);
const pn = await db.query("select match_type from match_documents_hybrid('X12345', $1, 5, '{}'::jsonb, 0.9)", [vek(acak())]);
t(pn.rows.length === 1 && pn.rows[0].match_type === 'exact_part_no', 'cabang PN persis di hybrid tetap jalan');

await db.query("insert into documents (content, metadata, embedding) values ('baru', '{\"Model\":\"ZW140\"}', $1)", [vek(acak())]);
const tr = await db.query("select embedding_768 is not null ada, vector_dims(embedding_768) dim from documents where content='baru'");
t(tr.rows[0].ada && tr.rows[0].dim === 768, 'trigger: baris baru otomatis dapat embedding_768');
await db.query("update documents set embedding = null where content='baru'");
const tr2 = await db.query("select embedding_768 is null kosong from documents where content='baru'");
t(tr2.rows[0].kosong, 'trigger: embedding dihapus → embedding_768 ikut kosong');
console.log(`\n${ok}/${ok + gagal} ${gagal ? 'GAGAL' : 'LOLOS'}`);
process.exit(gagal ? 1 : 0);
