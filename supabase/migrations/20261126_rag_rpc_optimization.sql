-- Optimasi RPC RAG & Figure (26 Nov 2026) — aman dijalankan berulang di Supabase SQL Editor.
-- 1. match_documents_keyword_ranked mengembalikan id & metadata langsung (hilangkan 1 round-trip
--    lookup .in('content', ...) di retrieve.ts dan cegah HTTP 414 pada chunk panjang).
-- 2. match_manual_figures membatasi kandidat cabang embedding (ORDER BY <=> LIMIT 30) agar saat
--    embedding di-backfill penuh (2.000+ baris/model) tidak mengevaluasi cosine + trigram seluruh tabel.

begin;

drop function if exists public.match_documents_keyword_ranked(text[], jsonb, boolean, integer);

create or replace function public.match_documents_keyword_ranked(
  p_terms       text[],
  p_filter      jsonb,
  p_numeric     boolean default false,
  p_match_count integer default 6
)
returns table(id bigint, content text, metadata jsonb, score integer)
language sql
stable
set search_path to 'public'
as $function$
  with cocok as (
    select
      d.id, d.content, d.metadata,
      count(*)::int as hits,
      count(*) filter (where position(' ' in t.term) > 0)::int as frasa_hits
    from unnest(p_terms) as t(term)
    join public.documents d on d.content ilike '%' || t.term || '%'
    where d.metadata @> p_filter
    group by d.id, d.content, d.metadata
  ),
  dinilai as (
    select c.id, c.content, c.metadata,
      ( c.hits * 3
        + c.frasa_hits * 5
        + case when p_numeric and c.content ~ '\d+(\.\d+)?\s*(MPa|kPa|kgf|bar|psi|N·m|L/min|min-1|rpm|mm|cm3|kg|°C|Ah|V|Ω)'
               then 5 else 0 end
        + case when c.content ~* '(performance standard|allowable limit|nominal value|reference value|standard value|service limit)'
               then case when p_numeric then 4 else 2 end else 0 end
        - case when c.metadata->>'Kategori' in ('BROSUR MANUAL','SALES MANUAL')
               then 4 else 0 end
      )::int as score
    from cocok c
  )
  select d.id, d.content, d.metadata, d.score
  from dinilai d
  where d.score > 0
  order by d.score desc, d.id asc
  limit p_match_count;
$function$;

revoke all on function public.match_documents_keyword_ranked(text[], jsonb, boolean, integer) from public, anon;
grant execute on function public.match_documents_keyword_ranked(text[], jsonb, boolean, integer) to authenticated, service_role;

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
set plan_cache_mode = force_custom_plan
as $$
#variable_conflict use_column
begin
  return query
  with q as (
    select
      coalesce((select array_agg(distinct lower(t)) from unnest(p_terms) t where length(t) between 2 and 40), '{}') as terms,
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
  emb_top as (
    select f.id
    from public.manual_figures f
    where p_query_embedding is not null and f.model = p_model and f.enabled and f.embedding is not null
    order by f.embedding <=> p_query_embedding
    limit 30
  ),
  ids as (
    select id from hit
    union
    select f.id from q cross join lateral unnest(q.words) w
      join public.manual_figures f on f.search_text %> w
    where f.model = p_model and f.enabled and (select count(*) from hit) < p_limit
    union
    select id from emb_top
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

commit;
