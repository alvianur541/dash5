begin;

alter table public.manual_figures add column if not exists embedding_768 halfvec(768);
alter table public.manual_figures alter column embedding_768 set storage plain;

update public.manual_figures
set embedding_768 = l2_normalize(subvector(embedding, 1, 768))::halfvec(768)
where embedding is not null and embedding_768 is null;

create or replace function public.manual_figures_embedding_768()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  new.embedding_768 := case when new.embedding is null then null
                            else l2_normalize(subvector(new.embedding, 1, 768))::halfvec(768) end;
  return new;
end;
$$;

drop trigger if exists manual_figures_embedding_768 on public.manual_figures;
create trigger manual_figures_embedding_768
before insert or update of embedding on public.manual_figures
for each row execute function public.manual_figures_embedding_768();

create or replace function public.match_manual_figures(p_model text, p_terms text[], p_part_numbers text[] default '{}'::text[], p_query_embedding vector default null::vector, p_limit integer default 12)
returns table(id uuid, kind text, title text, fig_code text, doc_name text, kategori text, page_num integer, storage_path text, part_numbers text[], keywords text[], caption text, width integer, height integer, focus jsonb, legend text, pn_hit boolean, lex_rank real, trgm_sim real, cos_sim real)
language plpgsql
stable
set search_path to 'public', 'extensions', 'pg_catalog'
set plan_cache_mode to 'force_custom_plan'
as $function$
#variable_conflict use_column
declare
  e7 halfvec(768);
begin
  if p_query_embedding is not null then
    e7 := l2_normalize(subvector(p_query_embedding, 1, 768))::halfvec(768);
  end if;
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
  emb_pre as materialized (
    select f.id
    from public.manual_figures f
    where e7 is not null and f.model = p_model and f.enabled and f.embedding_768 is not null
    order by f.embedding_768 <=> e7
    limit 90
  ),
  emb_top as (
    select f.id
    from emb_pre p join public.manual_figures f using (id)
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
                when f.kategori = 'ENGINE MANUAL' and q.terms && array['#engine', '#workshop', '#troubleshooting'] then 0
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
$function$;

create or replace function public.match_documents_keyword_ranked(p_terms text[], p_filter jsonb, p_numeric boolean default false, p_match_count integer default 6)
returns table(id bigint, content text, metadata jsonb, score integer)
language sql
stable
set search_path to 'public'
as $function$
  with cfg as (
    select exists (
      select 1
      from unnest(p_terms) as t(term)
      where t.term ~* '(specification|spec|operating weight|ground pressure|working range|dimension|digging force|lifting capacit|bucket capacit|engine power|brochure|brosur|feature|advantage)'
    ) as wants_spec,
    array(select distinct lower(t.term) from unnest(p_terms) as t(term) where length(t.term) > 0) as lterms
  ),
  cocok as (
    select d.id, d.metadata, x.c, m.hits, m.frasa_hits
    from public.documents d
    cross join cfg
    cross join lateral (select y.c, lower(y.c) as lc from (select d.content || '' as c offset 0) y offset 0) x
    cross join lateral (
      select count(*)::int as hits,
             count(*) filter (where position(' ' in t) > 0)::int as frasa_hits
      from unnest(cfg.lterms) t
      where strpos(x.lc, t) > 0
    ) m
    where d.metadata @> p_filter and m.hits > 0
  ),
  dinilai as (
    select c.id, c.metadata,
      ( c.hits * 3
        + c.frasa_hits * 5
        + case when p_numeric and c.c ~ '\d+(\.\d+)?\s*(MPa|kPa|kgf|bar|psi|N·m|L/min|min-1|rpm|mm|cm3|kg|°C|Ah|V|Ω|kW|m3)'
               then 5 else 0 end
        + case when c.c ~* '(performance standard|allowable limit|nominal value|reference value|standard value|service limit)'
               then case when p_numeric then 4 else 2 end else 0 end
        + case when cfg.wants_spec and c.c ~* '^(?:Section|Chapter):\s*(?:BROSUR - Technical Specifications|SPECIFICATIONS|GENERAL - SPECIFICATIONS|PRODUCT OVERVIEW|OPERATING WEIGHT|MACHINE DIMENSIONS|WORKING RANGES|ENGINE SPECIFICATIONS|HYDRAULIC SYSTEM SPECIFICATIONS)'
               then 5 else 0 end
        - case when cfg.wants_spec and c.metadata->>'Kategori' = 'ENGINE MANUAL' and c.c ~* '^Section:\s*GENERAL INFORMATION - (?:REPAIR INSTRUCTIONS|WORKSHOP MANUAL USAGE)'
               then 4 else 0 end
        - case when c.metadata->>'Model' = 'ZX200-5G' and c.c ~* E'\nTopic:[^\n]*(?:ZX210K|ZX330|ZX350)'
               then 6 else 0 end
        - case when not cfg.wants_spec and c.metadata->>'Kategori' in ('BROSUR MANUAL','SALES MANUAL')
               then 4 else 0 end
      )::int as score
    from cocok c, cfg
  ),
  teratas as (
    select d.id, d.metadata, d.score
    from dinilai d
    where d.score > 0
    order by d.score desc, d.id asc
    limit p_match_count
  )
  select t.id, doc.content, t.metadata, t.score
  from teratas t join public.documents doc on doc.id = t.id
  order by t.score desc, t.id asc;
$function$;

create or replace function public.warm_search_cache()
returns void
language sql
set search_path to 'public'
as $$
  select max(l2_norm(embedding_768)) from public.documents;
  select max(l2_norm(embedding_768)) from public.manual_figures where enabled;
  select max(length(search_text)) + count(fts) from public.manual_figures where enabled;
  select max(octet_length(lower(content))) from public.documents;
$$;

select cron.unschedule(jobid) from cron.job where command = 'select max(l2_norm(embedding_768)) from public.documents';
select cron.unschedule(jobid) from cron.job where jobname in ('warm_search_cache', 'purge_cron_history');
select cron.schedule('warm_search_cache', '* * * * *', 'select public.warm_search_cache()');
select cron.schedule('purge_cron_history', '17 3 * * *', $$delete from cron.job_run_details where end_time < now() - interval '3 days'$$);

commit;
