create table if not exists public.manual_figure_links (
  figure_id uuid not null references public.manual_figures(id) on delete cascade,
  document_id bigint not null references public.documents(id) on delete cascade,
  score real not null check (score > 0 and score <= 1),
  primary key (figure_id, document_id)
);
create index if not exists manual_figure_links_document_idx on public.manual_figure_links (document_id);

alter table public.manual_figure_links enable row level security;
drop policy if exists manual_figure_links_read on public.manual_figure_links;
create policy manual_figure_links_read on public.manual_figure_links for select to authenticated
  using ((select auth.email()) is not null);
revoke all on public.manual_figure_links from public, anon, authenticated;
grant select on public.manual_figure_links to authenticated;
grant all on public.manual_figure_links to service_role;

create or replace function public.figure_catalog(p_model text)
returns jsonb
language sql
stable
set search_path to ''
as $function$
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
$function$;
revoke all on function public.figure_catalog(text) from public, anon;
grant execute on function public.figure_catalog(text) to authenticated, service_role;
