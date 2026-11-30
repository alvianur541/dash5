alter table public.documents add column if not exists embedding_768 halfvec(768);
alter table public.documents alter column embedding_768 set storage plain;

update public.documents
set embedding_768 = l2_normalize(subvector(embedding, 1, 768))::halfvec(768)
where embedding is not null and embedding_768 is null;

create or replace function public.documents_embedding_768()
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

drop trigger if exists documents_embedding_768 on public.documents;
create trigger documents_embedding_768
  before insert or update of embedding on public.documents
  for each row execute function public.documents_embedding_768();

create or replace function public.match_documents(query_embedding vector, match_count integer, filter jsonb)
returns table(id bigint, content text, metadata jsonb, similarity double precision)
language sql
stable
set search_path to 'public'
as $$
  with q as materialized (
    select l2_normalize(subvector(query_embedding, 1, 768))::halfvec(768) as e7
  ),
  kandidat as materialized (
    select d.id
    from documents d, q
    where d.metadata @> filter and d.embedding_768 is not null
    order by d.embedding_768 <=> q.e7
    limit greatest(match_count * 3, 60)
  )
  select d.id, d.content, d.metadata,
         (1 - (d.embedding <=> query_embedding))::double precision
  from documents d
  join kandidat k on k.id = d.id
  order by d.embedding <=> query_embedding
  limit match_count;
$$;

create or replace function public.match_documents_hybrid(query_text text, query_embedding vector, match_count integer, filter jsonb, similarity_threshold double precision)
returns table(id bigint, content text, metadata jsonb, similarity double precision, match_type text)
language plpgsql
set search_path to 'public'
as $$
declare
  exact_count integer;
  clean_query text;
  e7 halfvec(768);
begin
  clean_query := upper(trim(query_text));
  if clean_query ~ '^[A-Z]{0,2}[0-9]{5,10}$' then
    return query
    select d.id, d.content, d.metadata,
      1.0::double precision, 'exact_part_no'::text
    from documents d
    where d.metadata->>'Kategori' = 'PARTS CATALOG'
      and d.content like 'Part Number: ' || clean_query || '%'
      and d.metadata @> filter
    limit match_count;
    get diagnostics exact_count = row_count;
    if exact_count > 0 then return; end if;
  end if;
  e7 := l2_normalize(subvector(query_embedding, 1, 768))::halfvec(768);
  return query
  with kandidat as materialized (
    select d.id
    from documents d
    where d.metadata @> filter and d.embedding_768 is not null
    order by d.embedding_768 <=> e7
    limit greatest(match_count * 3, 60)
  )
  select d.id, d.content, d.metadata,
    (1 - (d.embedding <=> query_embedding))::double precision,
    case when d.metadata->>'Kategori' = 'PARTS CATALOG' then 'semantic_parts' else 'semantic_manual' end::text
  from documents d
  join kandidat k on k.id = d.id
  where (1 - (d.embedding <=> query_embedding)) >= similarity_threshold
  order by d.embedding <=> query_embedding
  limit match_count;
end;
$$;

select cron.alter_job(
  (select jobid from cron.job where jobname = 'warm_embeddings'),
  command := 'select max(l2_norm(embedding_768)) from public.documents'
);
