-- Kecepatan RPC setelah 2.114 gambar (8 dokumen ZX200-5G): versi lama menghitung word_similarity() dan ts_rank_cd()
-- untuk SEMUA baris model → ±460–820 ms per panggilan (batas backend 1.500 ms, grace 250 ms).
-- Versi ini memilih kandidat lewat index dulu, lalu hanya kandidat yang dinilai:
--   1. fts @@ query           (gin manual_figures_fts_idx)
--   2. part_numbers && PN     (gin manual_figures_part_numbers_idx)
--   3. search_text %> istilah (gin trigram, ambang bawaan pg_trgm.word_similarity_threshold = 0,6; role migration tidak
--      boleh men-SET parameter ini di fungsi) — hanya bila 1+2 menghasilkan < p_limit baris (salah ketik)
--   4. cosine — hanya bila embedding query dikirim (saat ini belum ada baris ber-embedding)
-- Bahasa plpgsql + plan_cache_mode=force_custom_plan: rencana kueri memakai nilai parameter nyata (index fts/pn).
-- Hasil & urutan sama dengan migration f (prio penanda, pn_hit, lex_rank, trgm_sim, cos_sim), ditambah urutan tetap
-- (doc_name, page_num, title) untuk nilai seri. Signature & tipe tetap.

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
  focus jsonb, legend text, pn_hit boolean, lex_rank real, trgm_sim real, cos_sim real
)
language plpgsql
stable
set search_path = public, extensions, pg_catalog
-- fungsi SQL biasa direncanakan dengan parameter generik (±330 ms); plpgsql + custom plan memakai nilai nyata (±80 ms)
set plan_cache_mode = force_custom_plan
as $$
#variable_conflict use_column
begin
  return query
  with q as (
    select
      coalesce((select array_agg(distinct lower(t)) from unnest(p_terms) t where length(t) between 2 and 40), '{}') as terms,
      -- istilah nyata untuk trigram (tanpa penanda "#workshop" dsb.)
      coalesce((select array_agg(distinct lower(t)) from unnest(p_terms) t where length(t) between 3 and 40 and t !~ '^#'), '{}') as words,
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
  hit as (
    select f.id from public.manual_figures f, tsq
    where f.model = p_model and f.enabled and tsq.query is not null and f.fts @@ tsq.query
    union
    select f.id from public.manual_figures f, q
    where f.model = p_model and f.enabled and cardinality(q.pns) > 0 and f.part_numbers && q.pns
  ),
  ids as (
    select id from hit
    union
    select f.id from q cross join lateral unnest(q.words) w
      join public.manual_figures f on f.search_text %> w
    where f.model = p_model and f.enabled and (select count(*) from hit) < p_limit
    union
    select f.id from public.manual_figures f
    where p_query_embedding is not null and f.model = p_model and f.enabled and f.embedding is not null
  ),
  cand as (
    select f.*,
           (cardinality(q.pns) > 0 and f.part_numbers && q.pns) as pn_hit,
           coalesce(ts_rank_cd(f.fts, tsq.query, 1), 0)::real as lex_rank,
           coalesce((select max(word_similarity(t, f.search_text)) from unnest(q.words) t), 0)::real as trgm_sim,
           case when p_query_embedding is not null and f.embedding is not null
                then (1 - (f.embedding <=> p_query_embedding))::real end as cos_sim,
           case when 'gambar urai' = any(q.terms) and f.kind = 'exploded' then 0
                when '#workshop' = any(q.terms) and f.kategori = 'WORKSHOP MANUAL' then 0
                when '#troubleshooting' = any(q.terms) and f.kategori = 'TROUBLESHOOTING' then 0
                when '#foto' = any(q.terms) and f.kind = 'photo' then 0
                when '#operator' = any(q.terms) and f.kategori = 'OPERATOR MANUAL' then 0
                when f.kategori = 'BROCHURE' and q.terms && array['#operator', '#workshop', '#troubleshooting', '#foto', 'gambar urai'] then 0
                when f.kategori = 'WORKSHOP MANUAL' then 2
                else 1 end as prio
    from ids join public.manual_figures f using (id), q, tsq
  )
  select id, kind, title, fig_code, doc_name, kategori, page_num, storage_path, part_numbers, keywords,
         left(caption, 400), width, height, focus, left(legend, 2000), pn_hit, lex_rank, trgm_sim, cos_sim
  from cand
  where pn_hit or lex_rank > 0 or trgm_sim >= 0.6 or coalesce(cos_sim, 0) >= 0.55
  order by pn_hit desc, prio, lex_rank desc, trgm_sim desc, cos_sim desc nulls last, doc_name, page_num, title
  limit least(greatest(p_limit, 1), 30);
end;
$$;

revoke all on function public.match_manual_figures(text, text[], text[], vector, integer) from public, anon;
grant execute on function public.match_manual_figures(text, text[], text[], vector, integer) to authenticated, service_role;
