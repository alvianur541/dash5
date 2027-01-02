set check_function_bodies = false;

CREATE SCHEMA auth;

CREATE SCHEMA dash_private;

CREATE FUNCTION auth.email() RETURNS text
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select auth.jwt() ->> 'email'
$$;

CREATE FUNCTION auth.jwt() RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select nullif(current_setting('request.jwt.claims', true), '')::jsonb
$$;

CREATE FUNCTION auth.uid() RETURNS uuid
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select (auth.jwt() ->> 'sub')::uuid
$$;

CREATE FUNCTION dash_private.is_legacy_staff() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from dash_private.legacy_staff l
    join auth.users u on u.id=l.user_id
    join public.user_niks n on n.auth_email=u.email
    where l.user_id = (select auth.uid()) and u.raw_app_meta_data->>'audience' is null
  );
$$;

CREATE FUNCTION public.akun_google_daftar(p_sub text, p_email text, p_nama text, p_nik text, p_jabatan text DEFAULT NULL::text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare hasil text;
begin
  if (select count(*) from public.akun_google a where a.status = 'menunggu') >= 300 then return 'penuh'; end if;
  insert into public.akun_google as a (google_sub, email, nama, nik, jabatan)
  values (p_sub, lower(p_email), p_nama, p_nik, p_jabatan)
  on conflict (google_sub) do update
    set email = excluded.email, nama = excluded.nama, nik = excluded.nik, jabatan = excluded.jabatan, dibuat = now()
    where a.status = 'menunggu';
  select a.status into hasil from public.akun_google a where a.google_sub = p_sub;
  return hasil;
end $$;

CREATE FUNCTION public.akun_google_daftar_semua() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.google_sub, 'email', a.email, 'status', a.status, 'dibuat', a.dibuat, 'diputuskan', a.diputuskan,
    'user_id', a.user_id, 'nama', a.nama, 'nik', coalesce(a.nik, milik.nik), 'jabatan', a.jabatan,
    'nik_dipakai', case when a.status <> 'disetujui' then lama.auth_email end
  ) order by (a.status = 'menunggu') desc, coalesce(a.diputuskan, a.dibuat) desc), '[]')
  from public.akun_google a
  left join public.user_niks lama on lama.nik = a.nik
  left join auth.users u on u.id = a.user_id
  left join lateral (select n.nik from public.user_niks n where lower(n.auth_email) = lower(u.email) limit 1) milik on true
$$;

CREATE FUNCTION public.akun_google_hapus(p_sub text, p_buatan uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  baris public.akun_google;
  h text;
  id_buatan uuid;
begin
  select * into baris from public.akun_google a where a.google_sub = p_sub for update;
  if not found then return 'tidak_ada'; end if;
  if baris.status <> 'ditolak' then return 'belum_dicabut'; end if;
  if baris.user_id is not null and baris.user_id is distinct from p_buatan then return 'akun_lama'; end if;
  if baris.user_id is not null then
    h := encode(sha256(convert_to('dash5-gmail:' || p_sub, 'UTF8')), 'hex');
    id_buatan := overlay(overlay(left(h, 32) placing '8' from 13) placing 'a' from 17)::uuid;
    if baris.user_id is distinct from id_buatan then return 'akun_lama'; end if;
    delete from public.bookmarks b where b.user_id = baris.user_id;
    delete from public.chat_sessions c where c.user_id = baris.user_id;
    delete from public.user_niks n using auth.users u where u.id = baris.user_id and lower(n.auth_email) = lower(u.email);
    delete from auth.users u where u.id = baris.user_id;
  end if;
  delete from public.akun_google a where a.google_sub = p_sub;
  return 'dihapus';
end $$;

CREATE FUNCTION public.akun_google_jabatan(p_user_id uuid) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select a.jabatan from public.akun_google a where a.user_id = p_user_id and a.status = 'disetujui' limit 1;
$$;

CREATE FUNCTION public.akun_google_masuk(p_sub text, p_email text, p_email_pasti boolean) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  baris public.akun_google;
  pemilik uuid;
begin
  select * into baris from public.akun_google a where a.google_sub = p_sub;
  if not found and p_email_pasti then
    select u.id into pemilik from auth.users u where lower(u.email) = lower(p_email);
    if pemilik is not null then
      insert into public.akun_google (google_sub, email, status, user_id, diputuskan)
      values (p_sub, lower(p_email), 'disetujui', pemilik, now())
      on conflict do nothing;
      select * into baris from public.akun_google a where a.google_sub = p_sub;
    end if;
  end if;
  if baris.google_sub is null then return jsonb_build_object('status', 'baru'); end if;
  return jsonb_build_object('status', baris.status, 'user_id', baris.user_id, 'jabatan', baris.jabatan);
end $$;

CREATE FUNCTION public.akun_google_periksa(p_sub text) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with asal as (
    select a.*, coalesce(a.user_id, (select u.id from public.user_niks n join auth.users u on lower(u.email) = lower(n.auth_email) where n.nik = a.nik limit 1)) as pemilik
    from public.akun_google a where a.google_sub = p_sub
  )
  select jsonb_build_object('status', s.status, 'email', s.email, 'nama', s.nama, 'user_id', s.pemilik,
    'dipakai', exists (select 1 from public.akun_google b where b.user_id = s.pemilik and b.google_sub <> p_sub))
  from asal s
$$;

CREATE FUNCTION public.akun_google_putuskan(p_sub text, p_status text, p_user_id uuid, p_oleh uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare baris public.akun_google;
begin
  if p_status not in ('disetujui', 'ditolak') then raise exception 'status tidak dikenal'; end if;
  select * into strict baris from public.akun_google a where a.google_sub = p_sub for update;
  if p_status = 'disetujui' and not exists (select 1 from auth.users u where u.id = p_user_id) then
    insert into auth.users (id, email, raw_app_meta_data, created_at) values (p_user_id, baris.email, '{"audience": "technician"}', now());
    insert into public.user_niks (nik, auth_email) values (baris.nik, baris.email);
  end if;
  update public.akun_google a
    set status = p_status, user_id = coalesce(p_user_id, a.user_id), diputuskan = now(), diputuskan_oleh = p_oleh
    where a.google_sub = p_sub;
  return p_status;
end $$;

CREATE FUNCTION public.ambil_korpus(p_sumber text, p_model text) RETURNS json
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select k.isi from public.korpus_siap k
  where k.sumber = p_sumber and k.model = p_model and k.bagian = 0 and k.jumlah = 1 and k.versi = (select public.versi_manual());
$$;

CREATE FUNCTION public.ambil_korpus(p_sumber text, p_model text, p_bagian integer) RETURNS json
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select k.isi from public.korpus_siap k
  where k.sumber = p_sumber and k.model = p_model and k.bagian = p_bagian and k.versi = (select public.versi_manual());
$$;

CREATE FUNCTION public.document_catalog() RETURNS TABLE(model text, kategori text, count integer)
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  select
    metadata->>'Model'    as model,
    metadata->>'Kategori' as kategori,
    count(*)::int         as count
  from documents
  where metadata->>'Model' is not null
    and metadata->>'Kategori' is not null
  group by 1, 2
  order by 1, 2;
$$;

CREATE FUNCTION public.documents_embedding_768() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  new.embedding_768 := case when new.embedding is null then null
                            else l2_normalize(subvector(new.embedding, 1, 768))::halfvec(768) end;
  return new;
end;
$$;

CREATE FUNCTION public.figure_catalog(p_model text) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(public.ambil_korpus('figure_catalog', p_model)::jsonb, public.figure_catalog_hitung(p_model));
$$;

CREATE FUNCTION public.figure_catalog_hitung(p_model text) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  with f as materialized (
    select id, kind, title, fig_code, doc_name, kategori, page_num, storage_path, part_numbers, keywords, width, height, focus, legend, caption
    from public.manual_figures
    where model = p_model and enabled
      and kind in ('component', 'connector')
      and kategori not in ('PARTS CATALOG', 'ENGINE PARTS CATALOG', 'FOTO PART')
  ), l as materialized (
    select k.figure_id, jsonb_agg(jsonb_build_array(k.document_id, round(k.score::numeric, 2)) order by k.score desc) as tautan
    from public.manual_figure_links k
    where k.figure_id in (select id from f)
    group by k.figure_id
  )
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'id', f.id, 'kind', f.kind, 'title', f.title, 'fig_code', f.fig_code, 'doc_name', f.doc_name, 'kategori', f.kategori,
    'page_num', f.page_num, 'storage_path', f.storage_path, 'width', f.width, 'height', f.height, 'focus', f.focus,
    'legend', left(f.legend, 2000),
    'part_numbers', case when cardinality(f.part_numbers) > 0 then to_jsonb(f.part_numbers) end,
    'keywords', (select jsonb_agg(w) from unnest(f.keywords) w where w in ('letak komponen', 'maintenance standard', 'keselamatan', 'bahaya', 'safety')),
    'label', substring(left(f.caption, 700) from '(?:Label|Label gambar): (.*?)[.] (?:[A-Z]{3}|Teks|Langkah|Shop)'),
    'tautan', l.tautan))), '[]'::jsonb)
  from f left join l on l.figure_id = f.id;
$$;

CREATE FUNCTION public.get_dashboard_snapshot() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  with
  logs as (select * from usage_logs),
  totals as (
    select
      count(*)::int                                                          as questions,
      count(distinct coalesce(nullif(trim(user_name),''), user_nik))::int    as technicians,
      coalesce(sum(input_tokens + output_tokens),0)::bigint                   as tokens,
      coalesce(sum(input_tokens),0)::bigint                                   as input_tokens,
      coalesce(sum(output_tokens),0)::bigint                                  as output_tokens,
      coalesce(sum(cost_idr),0)::numeric                                      as idr,
      coalesce(sum(cost_usd),0)::numeric                                      as usd,
      max(created_at)                                                         as last_at
    from logs
  ),
  today as (
    select
      count(*)::int                                          as questions,
      coalesce(sum(cost_idr),0)::numeric                     as idr,
      coalesce(sum(input_tokens + output_tokens),0)::bigint  as tokens
    from logs
    where (created_at at time zone 'Asia/Jakarta')::date
        = (now() at time zone 'Asia/Jakarta')::date
  ),
  hourly as (
    select
      g.jam,
      count(l.id)::int                                          as query,
      coalesce(sum(l.input_tokens + l.output_tokens),0)::bigint as tokens,
      coalesce(sum(l.cost_idr),0)::numeric                      as idr
    from generate_series(0,23) as g(jam)
    left join logs l
      on extract(hour from l.created_at at time zone 'Asia/Jakarta')::int = g.jam
     and (l.created_at at time zone 'Asia/Jakarta')::date = (now() at time zone 'Asia/Jakarta')::date
    group by g.jam
  ),
  per_user as (
    select
      coalesce(nullif(trim(user_name),''), user_nik, '(tanpa nama)') as teknisi,
      count(*)::int                                as pertanyaan,
      sum(input_tokens + output_tokens)::bigint    as tokens,
      sum(cost_idr)::numeric                        as idr,
      max(created_at)                              as last_at
    from logs group by 1 order by idr desc
  ),
  per_model as (
    select model,
      count(*)::int                              as pertanyaan,
      sum(input_tokens + output_tokens)::bigint  as tokens,
      sum(cost_idr)::numeric                      as idr
    from logs group by 1 order by idr desc
  ),
  per_tool as (
    select tool,
      count(*)::int          as kali,
      sum(cost_idr)::numeric as idr
    from logs,
         unnest(case when tools_used is null or array_length(tools_used,1) is null
                     then array['(tanpa tool)'] else tools_used end) as tool
    group by 1 order by kali desc
  ),
  daily as (
    select
      to_char((created_at at time zone 'Asia/Jakarta')::date, 'YYYY-MM-DD') as hari,
      count(*)::int                              as pertanyaan,
      sum(input_tokens + output_tokens)::bigint  as tokens,
      sum(cost_idr)::numeric                      as idr
    from logs
    group by (created_at at time zone 'Asia/Jakarta')::date
    order by (created_at at time zone 'Asia/Jakarta')::date desc
    limit 30
  ),
  recent as (
    select
      created_at,
      coalesce(nullif(trim(user_name),''), user_nik, '(tanpa nama)') as teknisi,
      model,
      (input_tokens + output_tokens)::int as tokens,
      llm_calls,
      tools_used,
      cost_idr::numeric as idr
    from logs order by created_at desc limit 15
  ),
  census as (
    select
      (select count(*) from documents)::int                              as docs,
      (select count(distinct metadata->>'Model') from documents)::int    as models,
      (select count(*) from chat_sessions)::int                          as sessions,
      (select count(distinct user_id) from chat_sessions)::int           as session_users,
      (select count(*) from user_niks)::int                              as niks
  )
  select jsonb_build_object(
    'generated_at', now(),
    'totals',    (select row_to_json(t) from totals t),
    'today',     (select row_to_json(t) from today t),
    'hourly',    coalesce((select jsonb_agg(row_to_json(h) order by h.jam) from hourly h), '[]'::jsonb),
    'per_user',  coalesce((select jsonb_agg(row_to_json(p)) from per_user  p), '[]'::jsonb),
    'per_model', coalesce((select jsonb_agg(row_to_json(p)) from per_model p), '[]'::jsonb),
    'per_tool',  coalesce((select jsonb_agg(row_to_json(p)) from per_tool  p), '[]'::jsonb),
    'daily',     coalesce((select jsonb_agg(row_to_json(d) order by d.hari) from daily d), '[]'::jsonb),
    'recent',    coalesce((select jsonb_agg(row_to_json(r)) from recent    r), '[]'::jsonb),
    'census',    (select row_to_json(c) from census c)
  );
$$;

CREATE FUNCTION public.is_customer() RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select case
    when (select auth.jwt()) -> 'app_metadata' ->> 'audience' = 'technician' then false
    when (select auth.jwt()) -> 'app_metadata' ->> 'audience' is null then not (select dash_private.is_legacy_staff())
    else true end;
$$;

CREATE FUNCTION public.manual_figures_embedding_768() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  new.embedding_768 := case when new.embedding is null then null
                            else l2_normalize(subvector(new.embedding, 1, 768))::halfvec(768) end;
  return new;
end;
$$;

CREATE FUNCTION public.manual_figures_search_fields() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_catalog'
    AS $$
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

CREATE FUNCTION public.match_documents(query_embedding public.vector, match_count integer, filter jsonb) RETURNS TABLE(id bigint, content text, metadata jsonb, similarity double precision)
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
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

CREATE FUNCTION public.match_documents_hybrid(query_text text, query_embedding public.vector, match_count integer, filter jsonb, similarity_threshold double precision) RETURNS TABLE(id bigint, content text, metadata jsonb, similarity double precision, match_type text)
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $_$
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
$_$;

CREATE FUNCTION public.match_documents_keyword_ranked(p_terms text[], p_filter jsonb, p_numeric boolean DEFAULT false, p_match_count integer DEFAULT 6) RETURNS TABLE(id bigint, content text, metadata jsonb, score integer)
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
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
$$;

CREATE FUNCTION public.match_manual_figures(p_model text, p_terms text[], p_part_numbers text[] DEFAULT '{}'::text[], p_query_embedding public.vector DEFAULT NULL::public.vector, p_limit integer DEFAULT 12) RETURNS TABLE(id uuid, kind text, title text, fig_code text, doc_name text, kategori text, page_num integer, storage_path text, part_numbers text[], keywords text[], caption text, width integer, height integer, focus jsonb, legend text, pn_hit boolean, lex_rank real, trgm_sim real, cos_sim real)
    LANGUAGE plpgsql STABLE
    SET search_path TO 'public', 'extensions', 'pg_catalog'
    SET plan_cache_mode TO 'force_custom_plan'
    AS $$
#variable_conflict use_column
declare
  e7 halfvec(768);
  e3 halfvec(3072);
  batas integer := least(greatest(p_limit, 1), 30);
begin
  if p_query_embedding is not null then
    e7 := l2_normalize(subvector(p_query_embedding, 1, 768))::halfvec(768);
    e3 := p_query_embedding::halfvec(3072);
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
    order by f.embedding <=> e3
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
  murah as materialized (
    select f.id,
           (cardinality(q.pns) > 0 and f.part_numbers && q.pns) as pn_hit,
           coalesce(ts_rank_cd(f.fts, tsq.query, 1), 0)::real as lex_rank,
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
  ),
  calon as materialized (
    select id, pn_hit, lex_rank, prio
    from (select m.*, rank() over (partition by (m.pn_hit or m.lex_rank > 0) order by m.pn_hit desc, m.prio, m.lex_rank desc) as urutan from murah m) m
    where urutan <= batas or not (m.pn_hit or m.lex_rank > 0)
  ),
  cand as (
    select f.*, c.pn_hit, c.lex_rank, c.prio,
           coalesce((select max(word_similarity(t, f.search_text)) from unnest(q.words) t), 0)::real as trgm_sim,
           case when e3 is not null and f.embedding is not null
                then (1 - (f.embedding <=> e3))::real end as cos_sim
    from calon c join public.manual_figures f using (id), q
  )
  select id, kind, title, fig_code, doc_name, kategori, page_num, storage_path, part_numbers, keywords,
         left(caption, 400), width, height, focus, left(legend, 2000), pn_hit, lex_rank, trgm_sim, cos_sim
  from cand
  where pn_hit or lex_rank > 0 or trgm_sim >= 0.6 or coalesce(cos_sim, 0) >= 0.55
  order by pn_hit desc, prio, lex_rank desc, trgm_sim desc, cos_sim desc nulls last, doc_name, page_num, title
  limit batas;
end;
$$;

CREATE FUNCTION public.resolve_auth_email(p_nik text) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  select auth_email
  from public.user_niks
  where nik = upper(trim(p_nik))
  limit 1;
$$;

CREATE PROCEDURE public.segarkan_korpus()
    LANGUAGE plpgsql
    AS $$
declare
  v text := public.versi_manual();
  unit text;
  jenis text;
begin
  if not exists (select 1 from public.korpus_siap where sumber = 'pantau' and versi = v) then
    insert into public.korpus_siap (sumber, model, jumlah, versi) values ('pantau', '-', 0, v)
      on conflict (sumber, model, bagian) do update set versi = excluded.versi, dibuat = now();
    return;
  end if;
  if exists (select 1 from public.korpus_siap where sumber = 'selesai' and versi = v) then return; end if;
  foreach jenis in array array['documents', 'manual_figures', 'figure_catalog'] loop
    for unit in
      select distinct g.model from public.manual_figures g
      where g.enabled and not exists (select 1 from public.korpus_siap k where k.sumber = jenis and k.model = g.model and k.versi = v)
    loop
      delete from public.korpus_siap k where k.sumber = jenis and k.model = unit;
      if jenis = 'documents' then
        insert into public.korpus_siap (sumber, model, bagian, jumlah, versi, isi)
        select jenis, unit, b.bagian, max(b.jumlah), v, json_build_object('versi', v, 'jumlah', max(b.jumlah), 'baris', json_agg(json_build_object('id', b.id, 'content', b.content, 'metadata', b.metadata) order by b.id))
        from (select d.id, d.content, d.metadata, ((row_number() over (order by d.id) - 1) / 400)::integer as bagian, ceil(count(*) over () / 400.0)::integer as jumlah
              from public.documents d where d.metadata @> jsonb_build_object('Model', unit)) b
        group by b.bagian;
      elsif jenis = 'manual_figures' then
        insert into public.korpus_siap (sumber, model, bagian, jumlah, versi, isi)
        select jenis, unit, b.bagian, max(b.jumlah), v, json_build_object('versi', v, 'jumlah', max(b.jumlah), 'baris', json_agg(b.baris order by b.id))
        from (select g.id, ((row_number() over (order by g.id) - 1) / 350)::integer as bagian, ceil(count(*) over () / 350.0)::integer as jumlah,
                json_build_object('id', g.id, 'kind', g.kind, 'title', g.title, 'fig_code', g.fig_code, 'doc_name', g.doc_name, 'kategori', g.kategori,
                  'page_num', g.page_num, 'storage_path', g.storage_path, 'part_numbers', g.part_numbers, 'keywords', g.keywords, 'caption', g.caption,
                  'width', g.width, 'height', g.height, 'focus', g.focus, 'legend', g.legend, 'model', g.model, 'enabled', g.enabled,
                  'created_at', g.created_at, 'fts', g.fts::text, 'search_text', g.search_text) as baris
              from public.manual_figures g where g.enabled and g.model = unit) b
        group by b.bagian;
      else
        insert into public.korpus_siap (sumber, model, versi, isi) values (jenis, unit, v, public.figure_catalog_hitung(unit)::json);
      end if;
      commit;
      if public.versi_manual() <> v then return; end if;
    end loop;
  end loop;
  insert into public.korpus_siap (sumber, model, jumlah, versi) values ('selesai', '-', 0, v)
    on conflict (sumber, model, bagian) do update set versi = excluded.versi, dibuat = now();
end;
$$;

CREATE FUNCTION public.strip_metadata_extras() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
BEGIN
  IF NEW.metadata->>'Kategori' = 'PARTS CATALOG' THEN
    NEW.metadata := jsonb_strip_nulls(jsonb_build_object(
      'Model',          NEW.metadata->>'Model',
      'Kategori',       NEW.metadata->>'Kategori',
      'part_no',        NEW.metadata->>'part_no',
      'part_name',      NEW.metadata->>'part_name',
      'section',        NEW.metadata->>'section',
      'item_no',        NEW.metadata->>'item_no',
      'qty',            NEW.metadata->>'qty',
      'service_code',   NEW.metadata->>'service_code',
      'replaceable_by', NEW.metadata->>'replaceable_by',
      'source_page',    NEW.metadata->>'source_page'
    ));
  ELSE
    NEW.metadata := jsonb_strip_nulls(jsonb_build_object(
      'Model',       NEW.metadata->>'Model',
      'Kategori',    NEW.metadata->>'Kategori',
      'source_page', NEW.metadata->>'source_page'
    ));
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION public.technician_only_kategori() RETURNS text[]
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select array[
    'WORKSHOP MANUAL',
    'TECHNICAL MANUAL',
    'TROUBLESHOOTING',
    'OPERATIONAL PRINCIPLE',
    'ENGINE MANUAL',
    'Circuit Diagram'
  ]::text[];
$$;

CREATE FUNCTION public.versi_manual() RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select string_agg(s.relname || ':' || (s.n_tup_ins + s.n_tup_upd + s.n_tup_del), ',' order by s.relname)
  from pg_catalog.pg_stat_user_tables s
  where s.schemaname = 'public' and s.relname in ('documents', 'manual_figures', 'manual_figure_links');
$$;

CREATE FUNCTION public.warm_search_cache() RETURNS void
    LANGUAGE sql
    SET search_path TO 'public'
    AS $$
  select max(l2_norm(embedding_768)) from public.documents;
  select max(l2_norm(embedding_768)) from public.manual_figures where enabled;
$$;

CREATE TABLE auth.users (
    id uuid NOT NULL,
    email text NOT NULL,
    raw_app_meta_data jsonb NOT NULL,
    created_at timestamp with time zone NOT NULL
);

CREATE TABLE dash_private.legacy_staff (
    user_id uuid NOT NULL
);

CREATE TABLE public.message_feedback (
    id bigint NOT NULL,
    user_id uuid NOT NULL,
    message_id text NOT NULL,
    rating text NOT NULL,
    question text,
    answer text,
    model text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT message_feedback_rating_check CHECK ((rating = ANY (ARRAY['up'::text, 'down'::text]))),
    CONSTRAINT message_feedback_size_check CHECK (((char_length(message_id) <= 100) AND (COALESCE(char_length(model), 0) <= 50) AND (COALESCE(char_length(question), 0) <= 10000) AND (COALESCE(char_length(answer), 0) <= 100000)))
);

CREATE TABLE public.manual_figures (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    model text NOT NULL,
    kategori text NOT NULL,
    doc_name text NOT NULL,
    page_num integer NOT NULL,
    fig_code text,
    kind text DEFAULT 'component'::text NOT NULL,
    title text NOT NULL,
    caption text DEFAULT ''::text NOT NULL,
    part_numbers text[] DEFAULT '{}'::text[] NOT NULL,
    keywords text[] DEFAULT '{}'::text[] NOT NULL,
    storage_path text NOT NULL,
    width integer NOT NULL,
    height integer NOT NULL,
    bytes integer,
    focus jsonb DEFAULT '[]'::jsonb NOT NULL,
    source_rect real[],
    source_hash text NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    embedding public.halfvec(3072),
    fts tsvector,
    search_text text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    legend text,
    embedding_768 public.halfvec(768),
    CONSTRAINT manual_figures_bytes_check CHECK (((bytes > 0) AND (bytes <= 1048576))),
    CONSTRAINT manual_figures_caption_check CHECK ((char_length(caption) <= 4000)),
    CONSTRAINT manual_figures_focus_check CHECK ((jsonb_typeof(focus) = 'array'::text)),
    CONSTRAINT manual_figures_height_check CHECK (((height >= 16) AND (height <= 6000))),
    CONSTRAINT manual_figures_keywords_check CHECK ((cardinality(keywords) <= 60)),
    CONSTRAINT manual_figures_kind_check CHECK ((kind = ANY (ARRAY['sheet'::text, 'component'::text, 'connector'::text, 'tile'::text, 'exploded'::text, 'photo'::text]))),
    CONSTRAINT manual_figures_legend_check CHECK ((char_length(legend) <= 2000)),
    CONSTRAINT manual_figures_page_num_check CHECK ((page_num > 0)),
    CONSTRAINT manual_figures_part_numbers_check CHECK ((cardinality(part_numbers) <= 200)),
    CONSTRAINT manual_figures_source_hash_check CHECK ((source_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT manual_figures_storage_path_check CHECK ((storage_path ~ '^[a-z0-9-]+/[a-z0-9-]+/[a-z0-9_.-]+\.webp$'::text)),
    CONSTRAINT manual_figures_title_check CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200))),
    CONSTRAINT manual_figures_width_check CHECK (((width >= 16) AND (width <= 6000)))
);
ALTER TABLE ONLY public.manual_figures ALTER COLUMN embedding_768 SET STORAGE PLAIN;

CREATE TABLE public.manual_figure_links (
    figure_id uuid NOT NULL,
    document_id bigint NOT NULL,
    score real NOT NULL,
    CONSTRAINT manual_figure_links_score_check CHECK (((score > (0)::double precision) AND (score <= (1)::double precision)))
);

CREATE TABLE public.documents (
    id bigint NOT NULL,
    content text,
    metadata jsonb,
    embedding public.vector(3072),
    embedding_768 public.halfvec(768)
);
ALTER TABLE ONLY public.documents ALTER COLUMN embedding_768 SET STORAGE PLAIN;

CREATE TABLE public.usage_logs (
    id bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    user_name text,
    user_nik text,
    session_id text,
    model text DEFAULT 'gemini-2.5-flash'::text NOT NULL,
    input_tokens integer DEFAULT 0 NOT NULL,
    output_tokens integer DEFAULT 0 NOT NULL,
    total_tokens integer GENERATED ALWAYS AS ((input_tokens + output_tokens)) STORED,
    llm_calls integer DEFAULT 1 NOT NULL,
    tools_used text[],
    cost_usd numeric(12,8) DEFAULT 0 NOT NULL,
    cost_idr numeric(12,2) DEFAULT 0 NOT NULL,
    ttft_ms integer,
    total_ms integer,
    route text,
    model_ai text,
    confidence text,
    fallback_to text,
    fallback_sebab text,
    degraded boolean,
    request_id text,
    CONSTRAINT usage_logs_range_check CHECK (((COALESCE(cost_idr, (0)::numeric) >= (0)::numeric) AND (COALESCE(cost_idr, (0)::numeric) <= (1000000)::numeric) AND ((COALESCE(cost_usd, (0)::numeric) >= (0)::numeric) AND (COALESCE(cost_usd, (0)::numeric) <= (100)::numeric)) AND ((COALESCE(input_tokens, 0) >= 0) AND (COALESCE(input_tokens, 0) <= 2000000)) AND ((COALESCE(output_tokens, 0) >= 0) AND (COALESCE(output_tokens, 0) <= 200000)) AND ((COALESCE(total_tokens, 0) >= 0) AND (COALESCE(total_tokens, 0) <= 2200000)) AND ((COALESCE(llm_calls, 0) >= 0) AND (COALESCE(llm_calls, 0) <= 100)) AND ((COALESCE(ttft_ms, 0) >= 0) AND (COALESCE(ttft_ms, 0) <= 600000)) AND ((COALESCE(total_ms, 0) >= 0) AND (COALESCE(total_ms, 0) <= 600000)))),
    CONSTRAINT usage_logs_size_check CHECK (((COALESCE(char_length(user_name), 0) <= 80) AND (COALESCE(char_length(user_nik), 0) <= 100) AND (COALESCE(char_length(session_id), 0) <= 100) AND (COALESCE(char_length(request_id), 0) <= 100) AND (COALESCE(char_length(model), 0) <= 50) AND (COALESCE(char_length(route), 0) <= 50) AND (COALESCE(char_length(model_ai), 0) <= 80) AND (COALESCE(char_length(confidence), 0) <= 20) AND (COALESCE(char_length(fallback_to), 0) <= 80) AND (COALESCE(char_length(fallback_sebab), 0) <= 40) AND (COALESCE(cardinality(tools_used), 0) <= 40)))
);

CREATE TABLE public.chat_sessions (
    id text NOT NULL,
    user_name text NOT NULL,
    model text NOT NULL,
    title text,
    messages jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    user_id uuid,
    deleted_at timestamp with time zone,
    CONSTRAINT chat_sessions_size_check CHECK (((pg_column_size(messages) <= 2000000) AND (char_length(id) <= 100) AND (COALESCE(char_length(title), 0) <= 300) AND (COALESCE(char_length(model), 0) <= 50) AND (COALESCE(char_length(user_name), 0) <= 120)))
);

CREATE TABLE public.live_sessions (
    id bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    session_id uuid NOT NULL,
    user_nik text NOT NULL,
    model text,
    unit text,
    duration_ms integer,
    ready boolean,
    tools integer,
    reason text,
    billed_turns integer,
    prompt_tokens integer,
    response_tokens integer,
    thoughts_tokens integer,
    input_tokens jsonb,
    output_tokens jsonb,
    cost_idr numeric(14,4),
    cost_complete boolean,
    CONSTRAINT live_sessions_duration_ms_check CHECK ((duration_ms >= 0)),
    CONSTRAINT live_sessions_range_check CHECK (((COALESCE(cost_idr, (0)::numeric) >= (0)::numeric) AND (COALESCE(cost_idr, (0)::numeric) <= (1000000)::numeric) AND (COALESCE(duration_ms, 0) <= 3600000) AND (COALESCE(tools, 0) <= 100) AND ((COALESCE(billed_turns, 0) >= 0) AND (COALESCE(billed_turns, 0) <= 10000)) AND (COALESCE(char_length(user_nik), 0) <= 100))),
    CONSTRAINT live_sessions_tools_check CHECK ((tools >= 0))
);

CREATE TABLE public.akun_google (
    google_sub text NOT NULL,
    email text NOT NULL,
    nama text,
    nik text,
    status text DEFAULT 'menunggu'::text NOT NULL,
    user_id uuid,
    dibuat timestamp with time zone DEFAULT now() NOT NULL,
    diputuskan timestamp with time zone,
    diputuskan_oleh uuid,
    jabatan text,
    CONSTRAINT akun_google_check CHECK (((status <> 'disetujui'::text) OR (user_id IS NOT NULL))),
    CONSTRAINT akun_google_check1 CHECK (((status <> 'menunggu'::text) OR ((nama IS NOT NULL) AND (nik IS NOT NULL)))),
    CONSTRAINT akun_google_email_check CHECK (((length(email) >= 3) AND (length(email) <= 254))),
    CONSTRAINT akun_google_google_sub_check CHECK ((google_sub ~ '^[0-9]{1,255}$'::text)),
    CONSTRAINT akun_google_jabatan_check CHECK ((jabatan = ANY (ARRAY['Teknisi'::text, 'Section Head'::text, 'Unit Head'::text, 'Manager'::text]))),
    CONSTRAINT akun_google_nama_check CHECK (((length(nama) >= 2) AND (length(nama) <= 60))),
    CONSTRAINT akun_google_nik_check CHECK ((nik ~ '^H[0-9]{7}$'::text)),
    CONSTRAINT akun_google_status_check CHECK ((status = ANY (ARRAY['menunggu'::text, 'disetujui'::text, 'ditolak'::text])))
);

CREATE TABLE public.bookmarks (
    user_id uuid NOT NULL,
    message_id text NOT NULL,
    model text DEFAULT ''::text NOT NULL,
    question text DEFAULT ''::text NOT NULL,
    answer text NOT NULL,
    saved_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT bookmarks_size_check CHECK (((char_length(message_id) <= 100) AND (COALESCE(char_length(model), 0) <= 50) AND (COALESCE(char_length(question), 0) <= 10000) AND (COALESCE(char_length(answer), 0) <= 100000)))
);

CREATE SEQUENCE public.documents_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.documents_id_seq OWNED BY public.documents.id;

CREATE TABLE public.korpus_siap (
    sumber text NOT NULL,
    model text NOT NULL,
    bagian integer DEFAULT 0 NOT NULL,
    jumlah integer DEFAULT 1 NOT NULL,
    versi text NOT NULL,
    isi json,
    dibuat timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.live_sessions ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.live_sessions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE public.message_feedback ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.message_feedback_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE public.usage_logs ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.usage_logs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.user_niks (
    nik text NOT NULL,
    auth_email text NOT NULL
);

CREATE VIEW public.v_message_feedback WITH (security_invoker='true') AS
 SELECT mf.id,
    COALESCE(cs.user_name, n.nik, (mf.user_id)::text) AS nama,
    n.nik,
    to_char((mf.created_at AT TIME ZONE 'Asia/Jakarta'::text), 'DD Mon YYYY, HH24:MI'::text) AS tanggal,
    mf.rating,
    mf.question,
    mf.answer,
    mf.model,
    mf.user_id,
    mf.message_id,
    mf.created_at
   FROM (((public.message_feedback mf
     LEFT JOIN auth.users u ON ((u.id = mf.user_id)))
     LEFT JOIN public.user_niks n ON ((n.auth_email = u.email)))
     LEFT JOIN LATERAL ( SELECT cs2.user_name
           FROM public.chat_sessions cs2
          WHERE (cs2.user_id = mf.user_id)
          ORDER BY cs2.updated_at DESC
         LIMIT 1) cs ON (true))
  ORDER BY mf.created_at DESC;

CREATE VIEW public.v_usage_by_model WITH (security_invoker='on') AS
 SELECT model,
    count(*) AS pertanyaan,
    sum(total_tokens) AS total_tokens,
    round(sum(cost_idr), 2) AS cost_idr
   FROM public.usage_logs
  GROUP BY model
  ORDER BY (round(sum(cost_idr), 2)) DESC;

CREATE VIEW public.v_usage_by_user WITH (security_invoker='on') AS
 SELECT COALESCE(NULLIF(TRIM(BOTH FROM user_name), ''::text), user_nik, '(unknown)'::text) AS teknisi,
    count(*) AS pertanyaan,
    sum(total_tokens) AS total_tokens,
    round(sum(cost_idr), 2) AS biaya_rp,
    round(sum(cost_usd), 6) AS biaya_usd,
    to_char((max(created_at) AT TIME ZONE 'Asia/Jakarta'::text), 'DD-Mon HH24:MI'::text) AS terakhir_pakai
   FROM public.usage_logs
  GROUP BY COALESCE(NULLIF(TRIM(BOTH FROM user_name), ''::text), user_nik, '(unknown)'::text)
  ORDER BY (round(sum(cost_idr), 2)) DESC;

CREATE VIEW public.v_usage_daily WITH (security_invoker='on') AS
 SELECT ((created_at AT TIME ZONE 'Asia/Jakarta'::text))::date AS tanggal,
    count(*) AS pertanyaan,
    sum(llm_calls) AS llm_calls,
    sum(input_tokens) AS input_tokens,
    sum(output_tokens) AS output_tokens,
    sum(total_tokens) AS total_tokens,
    round(sum(cost_usd), 6) AS cost_usd,
    round(sum(cost_idr), 2) AS cost_idr
   FROM public.usage_logs
  GROUP BY (((created_at AT TIME ZONE 'Asia/Jakarta'::text))::date)
  ORDER BY (((created_at AT TIME ZONE 'Asia/Jakarta'::text))::date) DESC;

ALTER TABLE ONLY public.documents ALTER COLUMN id SET DEFAULT nextval('public.documents_id_seq'::regclass);

ALTER TABLE ONLY auth.users
    ADD CONSTRAINT users_email_key UNIQUE (email);

ALTER TABLE ONLY auth.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

ALTER TABLE ONLY dash_private.legacy_staff
    ADD CONSTRAINT legacy_staff_pkey PRIMARY KEY (user_id);

ALTER TABLE ONLY public.akun_google
    ADD CONSTRAINT akun_google_pkey PRIMARY KEY (google_sub);

ALTER TABLE ONLY public.akun_google
    ADD CONSTRAINT akun_google_user_id_key UNIQUE (user_id);

ALTER TABLE ONLY public.bookmarks
    ADD CONSTRAINT bookmarks_pkey PRIMARY KEY (user_id, message_id);

ALTER TABLE ONLY public.chat_sessions
    ADD CONSTRAINT chat_sessions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.korpus_siap
    ADD CONSTRAINT korpus_siap_pkey PRIMARY KEY (sumber, model, bagian);

ALTER TABLE ONLY public.live_sessions
    ADD CONSTRAINT live_sessions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.live_sessions
    ADD CONSTRAINT live_sessions_session_id_key UNIQUE (session_id);

ALTER TABLE ONLY public.manual_figure_links
    ADD CONSTRAINT manual_figure_links_pkey PRIMARY KEY (figure_id, document_id);

ALTER TABLE ONLY public.manual_figures
    ADD CONSTRAINT manual_figures_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.manual_figures
    ADD CONSTRAINT manual_figures_storage_path_key UNIQUE (storage_path);

ALTER TABLE ONLY public.message_feedback
    ADD CONSTRAINT message_feedback_message_id_key UNIQUE (message_id);

ALTER TABLE ONLY public.message_feedback
    ADD CONSTRAINT message_feedback_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.usage_logs
    ADD CONSTRAINT usage_logs_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.user_niks
    ADD CONSTRAINT user_niks_pkey PRIMARY KEY (nik);

CREATE INDEX chat_sessions_active_idx ON public.chat_sessions USING btree (user_id, updated_at DESC) WHERE (deleted_at IS NULL);

CREATE INDEX idx_chat_sessions_updated_at ON public.chat_sessions USING btree (updated_at DESC);

CREATE INDEX idx_chat_sessions_user_id ON public.chat_sessions USING btree (user_id);

CREATE INDEX idx_chat_sessions_user_id_text_created ON public.chat_sessions USING btree (((user_id)::text), created_at DESC);

CREATE INDEX idx_chat_sessions_user_name ON public.chat_sessions USING btree (user_name);

CREATE INDEX idx_documents_content_trgm ON public.documents USING gin (content public.gin_trgm_ops);

CREATE INDEX idx_documents_metadata ON public.documents USING gin (metadata);

CREATE INDEX idx_documents_model_kategori ON public.documents USING btree (((metadata ->> 'Model'::text)), ((metadata ->> 'Kategori'::text)));

CREATE INDEX idx_usage_logs_route_created ON public.usage_logs USING btree (route, created_at DESC) WHERE (route IS NOT NULL);

CREATE INDEX idx_usage_logs_session_id ON public.usage_logs USING btree (session_id) WHERE (session_id IS NOT NULL);

CREATE INDEX live_sessions_created_at_idx ON public.live_sessions USING btree (created_at);

CREATE INDEX live_sessions_user_nik_idx ON public.live_sessions USING btree (user_nik);

CREATE INDEX manual_figure_links_document_idx ON public.manual_figure_links USING btree (document_id);

CREATE INDEX manual_figures_fts_idx ON public.manual_figures USING gin (fts);

CREATE INDEX manual_figures_model_kategori_idx ON public.manual_figures USING btree (model, kategori) WHERE enabled;

CREATE INDEX manual_figures_part_numbers_idx ON public.manual_figures USING gin (part_numbers);

CREATE INDEX manual_figures_search_trgm_idx ON public.manual_figures USING gin (search_text public.gin_trgm_ops);

CREATE INDEX usage_logs_created_idx ON public.usage_logs USING btree (created_at DESC);

CREATE INDEX usage_logs_user_idx ON public.usage_logs USING btree (user_name, created_at DESC);

CREATE TRIGGER documents_embedding_768 BEFORE INSERT OR UPDATE OF embedding ON public.documents FOR EACH ROW EXECUTE FUNCTION public.documents_embedding_768();

CREATE TRIGGER documents_strip_metadata BEFORE INSERT OR UPDATE ON public.documents FOR EACH ROW EXECUTE FUNCTION public.strip_metadata_extras();

CREATE TRIGGER manual_figures_embedding_768 BEFORE INSERT OR UPDATE OF embedding ON public.manual_figures FOR EACH ROW EXECUTE FUNCTION public.manual_figures_embedding_768();

CREATE TRIGGER manual_figures_search_fields BEFORE INSERT OR UPDATE OF title, keywords, part_numbers, fig_code, caption ON public.manual_figures FOR EACH ROW EXECUTE FUNCTION public.manual_figures_search_fields();

ALTER TABLE ONLY dash_private.legacy_staff
    ADD CONSTRAINT legacy_staff_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.akun_google
    ADD CONSTRAINT akun_google_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.bookmarks
    ADD CONSTRAINT bookmarks_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.manual_figure_links
    ADD CONSTRAINT manual_figure_links_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.documents(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.manual_figure_links
    ADD CONSTRAINT manual_figure_links_figure_id_fkey FOREIGN KEY (figure_id) REFERENCES public.manual_figures(id) ON DELETE CASCADE;

ALTER TABLE dash_private.legacy_staff ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow read for email-authenticated users only" ON public.documents FOR SELECT TO authenticated USING (((( SELECT auth.email() AS email) IS NOT NULL) AND ((NOT ( SELECT public.is_customer() AS is_customer)) OR (COALESCE((metadata ->> 'Kategori'::text), ''::text) <> ALL (( SELECT public.technician_only_kategori() AS technician_only_kategori)::text[])))));

ALTER TABLE public.akun_google ENABLE ROW LEVEL SECURITY;

CREATE POLICY allow_insert ON public.chat_sessions FOR INSERT TO authenticated WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY allow_select ON public.chat_sessions FOR SELECT TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY allow_update ON public.chat_sessions FOR UPDATE TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid))) WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));

ALTER TABLE public.bookmarks ENABLE ROW LEVEL SECURITY;

CREATE POLICY bookmarks_delete_own ON public.bookmarks FOR DELETE TO authenticated USING ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY bookmarks_insert_own ON public.bookmarks FOR INSERT TO authenticated WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY bookmarks_select_own ON public.bookmarks FOR SELECT TO authenticated USING ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY bookmarks_update_own ON public.bookmarks FOR UPDATE TO authenticated USING ((( SELECT auth.uid() AS uid) = user_id)) WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER TABLE public.chat_sessions ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;

CREATE POLICY "feedback insert own" ON public.message_feedback FOR INSERT TO authenticated WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "feedback select own" ON public.message_feedback FOR SELECT TO authenticated USING ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "feedback update own" ON public.message_feedback FOR UPDATE TO authenticated USING ((( SELECT auth.uid() AS uid) = user_id)) WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

ALTER TABLE public.korpus_siap ENABLE ROW LEVEL SECURITY;

CREATE POLICY korpus_siap_teknisi ON public.korpus_siap FOR SELECT TO authenticated USING (((( SELECT auth.email() AS email) IS NOT NULL) AND (NOT ( SELECT public.is_customer() AS is_customer))));

ALTER TABLE public.live_sessions ENABLE ROW LEVEL SECURITY;

CREATE POLICY live_sessions_insert_own ON public.live_sessions FOR INSERT TO authenticated WITH CHECK ((user_nik = split_part(( SELECT auth.email() AS email), '@'::text, 1)));

ALTER TABLE public.manual_figure_links ENABLE ROW LEVEL SECURITY;

CREATE POLICY manual_figure_links_read ON public.manual_figure_links FOR SELECT TO authenticated USING ((( SELECT auth.email() AS email) IS NOT NULL));

ALTER TABLE public.manual_figures ENABLE ROW LEVEL SECURITY;

CREATE POLICY manual_figures_read ON public.manual_figures FOR SELECT TO authenticated USING ((enabled AND (( SELECT auth.email() AS email) IS NOT NULL) AND ((NOT ( SELECT public.is_customer() AS is_customer)) OR (COALESCE(kategori, ''::text) <> ALL (( SELECT public.technician_only_kategori() AS technician_only_kategori)::text[])))));

CREATE POLICY manual_figures_service_role ON public.manual_figures TO service_role USING (true) WITH CHECK (true);

ALTER TABLE public.message_feedback ENABLE ROW LEVEL SECURITY;

CREATE POLICY service_role_all_live_sessions ON public.live_sessions TO service_role USING (true) WITH CHECK (true);

CREATE POLICY service_role_insert_usage ON public.usage_logs FOR INSERT TO service_role WITH CHECK (true);

CREATE POLICY service_role_select_usage ON public.usage_logs FOR SELECT TO service_role USING (true);

ALTER TABLE public.usage_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY usage_logs_insert_own ON public.usage_logs FOR INSERT TO authenticated WITH CHECK ((user_nik = split_part(( SELECT auth.email() AS email), '@'::text, 1)));

ALTER TABLE public.user_niks ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA auth TO anon;
GRANT USAGE ON SCHEMA auth TO authenticated;
GRANT USAGE ON SCHEMA auth TO service_role;

GRANT USAGE ON SCHEMA dash_private TO authenticated;
GRANT USAGE ON SCHEMA dash_private TO service_role;

REVOKE USAGE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO anon;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT USAGE ON SCHEMA public TO service_role;
GRANT USAGE ON SCHEMA public TO pengelola_akun;

REVOKE ALL ON FUNCTION dash_private.is_legacy_staff() FROM PUBLIC;
GRANT ALL ON FUNCTION dash_private.is_legacy_staff() TO authenticated;
GRANT ALL ON FUNCTION dash_private.is_legacy_staff() TO service_role;

REVOKE ALL ON FUNCTION public.akun_google_daftar(p_sub text, p_email text, p_nama text, p_nik text, p_jabatan text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.akun_google_daftar(p_sub text, p_email text, p_nama text, p_nik text, p_jabatan text) TO pengelola_akun;

REVOKE ALL ON FUNCTION public.akun_google_daftar_semua() FROM PUBLIC;
GRANT ALL ON FUNCTION public.akun_google_daftar_semua() TO pengelola_akun;

REVOKE ALL ON FUNCTION public.akun_google_hapus(p_sub text, p_buatan uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.akun_google_hapus(p_sub text, p_buatan uuid) TO pengelola_akun;

REVOKE ALL ON FUNCTION public.akun_google_jabatan(p_user_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.akun_google_jabatan(p_user_id uuid) TO pengelola_akun;

REVOKE ALL ON FUNCTION public.akun_google_masuk(p_sub text, p_email text, p_email_pasti boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.akun_google_masuk(p_sub text, p_email text, p_email_pasti boolean) TO pengelola_akun;

REVOKE ALL ON FUNCTION public.akun_google_periksa(p_sub text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.akun_google_periksa(p_sub text) TO pengelola_akun;

REVOKE ALL ON FUNCTION public.akun_google_putuskan(p_sub text, p_status text, p_user_id uuid, p_oleh uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.akun_google_putuskan(p_sub text, p_status text, p_user_id uuid, p_oleh uuid) TO pengelola_akun;

REVOKE ALL ON FUNCTION public.ambil_korpus(p_sumber text, p_model text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ambil_korpus(p_sumber text, p_model text) TO service_role;
GRANT ALL ON FUNCTION public.ambil_korpus(p_sumber text, p_model text) TO authenticated;

REVOKE ALL ON FUNCTION public.ambil_korpus(p_sumber text, p_model text, p_bagian integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ambil_korpus(p_sumber text, p_model text, p_bagian integer) TO service_role;
GRANT ALL ON FUNCTION public.ambil_korpus(p_sumber text, p_model text, p_bagian integer) TO authenticated;

REVOKE ALL ON FUNCTION public.document_catalog() FROM PUBLIC;
GRANT ALL ON FUNCTION public.document_catalog() TO authenticated;
GRANT ALL ON FUNCTION public.document_catalog() TO service_role;

REVOKE ALL ON FUNCTION public.documents_embedding_768() FROM PUBLIC;
GRANT ALL ON FUNCTION public.documents_embedding_768() TO service_role;

REVOKE ALL ON FUNCTION public.figure_catalog(p_model text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.figure_catalog(p_model text) TO service_role;
GRANT ALL ON FUNCTION public.figure_catalog(p_model text) TO authenticated;

REVOKE ALL ON FUNCTION public.figure_catalog_hitung(p_model text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.figure_catalog_hitung(p_model text) TO service_role;
GRANT ALL ON FUNCTION public.figure_catalog_hitung(p_model text) TO authenticated;

REVOKE ALL ON FUNCTION public.get_dashboard_snapshot() FROM PUBLIC;
GRANT ALL ON FUNCTION public.get_dashboard_snapshot() TO service_role;

REVOKE ALL ON FUNCTION public.is_customer() FROM PUBLIC;
GRANT ALL ON FUNCTION public.is_customer() TO authenticated;
GRANT ALL ON FUNCTION public.is_customer() TO service_role;

REVOKE ALL ON FUNCTION public.manual_figures_embedding_768() FROM PUBLIC;
GRANT ALL ON FUNCTION public.manual_figures_embedding_768() TO service_role;

REVOKE ALL ON FUNCTION public.manual_figures_search_fields() FROM PUBLIC;
GRANT ALL ON FUNCTION public.manual_figures_search_fields() TO service_role;

REVOKE ALL ON FUNCTION public.match_documents(query_embedding public.vector, match_count integer, filter jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.match_documents(query_embedding public.vector, match_count integer, filter jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.match_documents(query_embedding public.vector, match_count integer, filter jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.match_documents_hybrid(query_text text, query_embedding public.vector, match_count integer, filter jsonb, similarity_threshold double precision) FROM PUBLIC;
GRANT ALL ON FUNCTION public.match_documents_hybrid(query_text text, query_embedding public.vector, match_count integer, filter jsonb, similarity_threshold double precision) TO authenticated;
GRANT ALL ON FUNCTION public.match_documents_hybrid(query_text text, query_embedding public.vector, match_count integer, filter jsonb, similarity_threshold double precision) TO service_role;

REVOKE ALL ON FUNCTION public.match_documents_keyword_ranked(p_terms text[], p_filter jsonb, p_numeric boolean, p_match_count integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.match_documents_keyword_ranked(p_terms text[], p_filter jsonb, p_numeric boolean, p_match_count integer) TO authenticated;
GRANT ALL ON FUNCTION public.match_documents_keyword_ranked(p_terms text[], p_filter jsonb, p_numeric boolean, p_match_count integer) TO service_role;

REVOKE ALL ON FUNCTION public.match_manual_figures(p_model text, p_terms text[], p_part_numbers text[], p_query_embedding public.vector, p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.match_manual_figures(p_model text, p_terms text[], p_part_numbers text[], p_query_embedding public.vector, p_limit integer) TO authenticated;
GRANT ALL ON FUNCTION public.match_manual_figures(p_model text, p_terms text[], p_part_numbers text[], p_query_embedding public.vector, p_limit integer) TO service_role;

REVOKE ALL ON FUNCTION public.resolve_auth_email(p_nik text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.resolve_auth_email(p_nik text) TO anon;
GRANT ALL ON FUNCTION public.resolve_auth_email(p_nik text) TO service_role;

REVOKE ALL ON PROCEDURE public.segarkan_korpus() FROM PUBLIC;
GRANT ALL ON PROCEDURE public.segarkan_korpus() TO service_role;

REVOKE ALL ON FUNCTION public.strip_metadata_extras() FROM PUBLIC;
GRANT ALL ON FUNCTION public.strip_metadata_extras() TO service_role;

GRANT ALL ON FUNCTION public.technician_only_kategori() TO anon;
GRANT ALL ON FUNCTION public.technician_only_kategori() TO authenticated;
GRANT ALL ON FUNCTION public.technician_only_kategori() TO service_role;

REVOKE ALL ON FUNCTION public.versi_manual() FROM PUBLIC;
GRANT ALL ON FUNCTION public.versi_manual() TO service_role;
GRANT ALL ON FUNCTION public.versi_manual() TO authenticated;

REVOKE ALL ON FUNCTION public.warm_search_cache() FROM PUBLIC;
GRANT ALL ON FUNCTION public.warm_search_cache() TO service_role;

GRANT SELECT,INSERT,DELETE,MAINTAIN,UPDATE ON TABLE public.message_feedback TO authenticated;
GRANT ALL ON TABLE public.message_feedback TO service_role;

GRANT ALL ON TABLE public.manual_figures TO service_role;
GRANT SELECT ON TABLE public.manual_figures TO authenticated;

GRANT ALL ON TABLE public.manual_figure_links TO service_role;
GRANT SELECT ON TABLE public.manual_figure_links TO authenticated;

GRANT SELECT,MAINTAIN ON TABLE public.documents TO authenticated;
GRANT ALL ON TABLE public.documents TO service_role;

GRANT SELECT,INSERT,MAINTAIN ON TABLE public.usage_logs TO authenticated;
GRANT ALL ON TABLE public.usage_logs TO service_role;

GRANT SELECT,INSERT,DELETE,MAINTAIN,UPDATE ON TABLE public.chat_sessions TO authenticated;
GRANT ALL ON TABLE public.chat_sessions TO service_role;

GRANT ALL ON TABLE public.live_sessions TO service_role;
GRANT INSERT ON TABLE public.live_sessions TO authenticated;

GRANT SELECT,INSERT,DELETE,MAINTAIN,UPDATE ON TABLE public.bookmarks TO authenticated;
GRANT ALL ON TABLE public.bookmarks TO service_role;

GRANT ALL ON SEQUENCE public.documents_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.documents_id_seq TO service_role;

GRANT ALL ON TABLE public.korpus_siap TO service_role;
GRANT SELECT ON TABLE public.korpus_siap TO authenticated;

GRANT ALL ON SEQUENCE public.live_sessions_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.live_sessions_id_seq TO service_role;

GRANT ALL ON SEQUENCE public.message_feedback_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.message_feedback_id_seq TO service_role;

GRANT ALL ON SEQUENCE public.usage_logs_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.usage_logs_id_seq TO service_role;

GRANT MAINTAIN ON TABLE public.user_niks TO authenticated;
GRANT ALL ON TABLE public.user_niks TO service_role;

GRANT MAINTAIN ON TABLE public.v_message_feedback TO authenticated;
GRANT ALL ON TABLE public.v_message_feedback TO service_role;

GRANT ALL ON TABLE public.v_usage_by_model TO service_role;

GRANT ALL ON TABLE public.v_usage_by_user TO service_role;

GRANT ALL ON TABLE public.v_usage_daily TO service_role;

