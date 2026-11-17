-- Manual figures: gambar resmi manual (crop PDF asli, WebP) yang bisa ditampilkan di bawah jawaban.
-- Tidak pernah dibuat oleh model generatif. Aset di bucket privat `manual-figures`, baris di sini hanya
-- referensi + metadata pencarian. Lihat docs/manual-figures.md.
--
-- Aman dijalankan ulang. Tidak mengubah public.documents.
-- Batas baca mengikuti public.documents: kalau dash5_private.is_document_reader() sudah ada (migration
-- 20261009 diterapkan), policy memakai fungsi itu; kalau belum, memakai syarat yang sama dengan documents
-- hari ini (auth.email() is not null). Jalankan ulang migration ini setelah 20261009 diterapkan.

create extension if not exists vector;
create extension if not exists pg_trgm;

create table if not exists public.manual_figures (
  id uuid primary key default gen_random_uuid(),
  model text not null,
  kategori text not null,
  doc_name text not null,
  page_num integer not null check (page_num > 0),
  fig_code text,
  kind text not null default 'component' check (kind in ('sheet', 'component', 'connector', 'tile', 'exploded')),
  title text not null check (char_length(title) between 1 and 200),
  caption text not null default '' check (char_length(caption) <= 4000),
  part_numbers text[] not null default '{}' check (cardinality(part_numbers) <= 200),
  keywords text[] not null default '{}' check (cardinality(keywords) <= 60),
  storage_path text not null unique check (storage_path ~ '^[a-z0-9-]+/[a-z0-9-]+/[a-z0-9_.-]+\.webp$'),
  width integer not null check (width between 16 and 6000),
  height integer not null check (height between 16 and 6000),
  bytes integer check (bytes > 0 and bytes <= 1048576),
  focus jsonb not null default '[]' check (jsonb_typeof(focus) = 'array'),
  source_rect real[],
  source_hash text not null check (source_hash ~ '^[0-9a-f]{64}$'),
  enabled boolean not null default true,
  embedding vector(3072),
  fts tsvector,
  search_text text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.manual_figures is
  'Gambar manual resmi (crop PDF, WebP di bucket manual-figures). Nonaktifkan dengan enabled=false, jangan hapus: riwayat chat menyimpan id/storage_path.';

-- fts & search_text diisi trigger (array_to_string tidak IMMUTABLE, jadi tidak bisa generated column).
create or replace function public.manual_figures_search_fields()
returns trigger
language plpgsql
set search_path = public, pg_catalog
as $$
begin
  new.fts :=
      setweight(to_tsvector('simple', coalesce(new.title, '')), 'A')
   || setweight(to_tsvector('simple', array_to_string(new.keywords, ' ')), 'A')
   || setweight(to_tsvector('simple', array_to_string(new.part_numbers, ' ') || ' ' || coalesce(new.fig_code, '')), 'B')
   || setweight(to_tsvector('simple', left(coalesce(new.caption, ''), 3000)), 'C');
  new.search_text := lower(concat_ws(' ', new.title, array_to_string(new.keywords, ' '), new.fig_code));
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists manual_figures_search_fields on public.manual_figures;
create trigger manual_figures_search_fields
  before insert or update of title, keywords, part_numbers, fig_code, caption on public.manual_figures
  for each row execute function public.manual_figures_search_fields();

create index if not exists manual_figures_model_kategori_idx on public.manual_figures (model, kategori) where enabled;
create index if not exists manual_figures_part_numbers_idx on public.manual_figures using gin (part_numbers);
create index if not exists manual_figures_fts_idx on public.manual_figures using gin (fts);
create index if not exists manual_figures_search_trgm_idx on public.manual_figures using gin (search_text gin_trgm_ops);
-- Tanpa index ANN untuk embedding: sama dengan public.documents (HNSW tidak bisa untuk vector(3072),
-- dan exact scan setelah filter model hanya ratusan baris).

alter table public.manual_figures enable row level security;
revoke all on public.manual_figures from anon, authenticated;
grant select on public.manual_figures to authenticated;
grant all on public.manual_figures to service_role;

do $$
declare
  reader text := case
    when to_regprocedure('dash5_private.is_document_reader()') is not null then 'dash5_private.is_document_reader()'
    else 'auth.email() is not null'
  end;
begin
  execute 'drop policy if exists manual_figures_read on public.manual_figures';
  execute format('create policy manual_figures_read on public.manual_figures for select to authenticated using (enabled and %s)', reader);
  execute 'drop policy if exists manual_figures_service_role on public.manual_figures';
  execute 'create policy manual_figures_service_role on public.manual_figures for all to service_role using (true) with check (true)';

  -- Bucket privat. Upload hanya lewat service_role (dashboard / skrip ingest); user login hanya baca.
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('manual-figures', 'manual-figures', false, 1048576, array['image/webp'])
  on conflict (id) do update set public = false, file_size_limit = 1048576, allowed_mime_types = array['image/webp'];

  execute 'drop policy if exists manual_figures_object_read on storage.objects';
  execute format(
    'create policy manual_figures_object_read on storage.objects for select to authenticated using (bucket_id = %L and %s)',
    'manual-figures', reader);
end;
$$;

-- Pencarian kandidat. Keputusan tampil/tidak ada di backend (cloudrun/src/figures.ts) supaya bisa diuji.
-- SECURITY INVOKER: RLS di atas tetap berlaku untuk pemanggil.
create or replace function public.match_manual_figures(
  p_model text,
  p_terms text[],
  p_part_numbers text[] default '{}',
  p_query_embedding vector(3072) default null,
  p_limit integer default 12
)
returns table (
  id uuid, kind text, title text, fig_code text, doc_name text, kategori text, page_num integer,
  storage_path text, part_numbers text[], keywords text[], caption text, width integer, height integer,
  focus jsonb, pn_hit boolean, lex_rank real, trgm_sim real, cos_sim real
)
language sql
stable
set search_path = public, extensions, pg_catalog
as $$
  with q as (
    select
      coalesce((select array_agg(distinct lower(t)) from unnest(p_terms) t where length(t) between 2 and 40), '{}') as terms,
      coalesce((select array_agg(distinct upper(regexp_replace(pn, '[^0-9A-Za-z]', '', 'g')))
                from unnest(p_part_numbers) pn where length(pn) between 4 and 20), '{}') as pns
  ),
  tsq as (
    select case when cardinality(q.terms) = 0 then null
                else to_tsquery('simple', array_to_string(array(
                       select quote_literal(regexp_replace(t, '[^0-9a-z]+', ' ', 'g'))
                       from unnest(q.terms) t where regexp_replace(t, '[^0-9a-z]+', '', 'g') <> ''), ' | '))
           end as query
    from q
  ),
  cand as (
    select f.*,
           (cardinality(q.pns) > 0 and f.part_numbers && q.pns) as pn_hit,
           coalesce(ts_rank_cd(f.fts, tsq.query, 1), 0)::real as lex_rank,
           coalesce((select max(word_similarity(t, f.search_text)) from unnest(q.terms) t), 0)::real as trgm_sim,
           case when p_query_embedding is not null and f.embedding is not null
                then (1 - (f.embedding <=> p_query_embedding))::real end as cos_sim
    from public.manual_figures f, q, tsq
    where f.model = p_model and f.enabled
  )
  select id, kind, title, fig_code, doc_name, kategori, page_num, storage_path, part_numbers, keywords,
         left(caption, 600), width, height, focus, pn_hit, lex_rank, trgm_sim, cos_sim
  from cand
  where pn_hit or lex_rank > 0 or trgm_sim >= 0.6 or coalesce(cos_sim, 0) >= 0.55
  order by pn_hit desc, lex_rank desc, trgm_sim desc, cos_sim desc nulls last
  limit least(greatest(p_limit, 1), 30);
$$;

revoke all on function public.match_manual_figures(text, text[], text[], vector, integer) from public, anon;
grant execute on function public.match_manual_figures(text, text[], text[], vector, integer) to authenticated, service_role;
