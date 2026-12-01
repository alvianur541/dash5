begin;

create or replace function public.technician_only_kategori()
returns text[]
language sql
immutable
as $$
  select array[
    'WORKSHOP MANUAL',
    'TECHNICAL MANUAL',
    'TROUBLESHOOTING',
    'OPERATIONAL PRINCIPLE',
    'ENGINE MANUAL',
    'Circuit Diagram'
  ]::text[];
$$;

create or replace function public.is_customer()
returns boolean
language sql
stable
as $$
  select coalesce((select auth.jwt()) -> 'app_metadata' ->> 'audience', '') = 'customer';
$$;

grant execute on function public.technician_only_kategori() to authenticated;
grant execute on function public.is_customer() to authenticated;

drop policy if exists "Allow read for email-authenticated users only" on public.documents;
create policy "Allow read for email-authenticated users only"
  on public.documents
  for select
  to authenticated
  using (
    (select auth.email()) is not null
    and (
      not (select public.is_customer())
      or coalesce(metadata->>'Kategori', '') <> all ((select public.technician_only_kategori())::text[])
    )
  );

drop policy if exists manual_figures_read on public.manual_figures;
create policy manual_figures_read
  on public.manual_figures
  for select
  to authenticated
  using (
    enabled
    and (select auth.email()) is not null
    and (
      not (select public.is_customer())
      or coalesce(kategori, '') <> all ((select public.technician_only_kategori())::text[])
    )
  );

drop policy if exists manual_figures_object_read on storage.objects;
create policy manual_figures_object_read
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'manual-figures'
    and (select auth.email()) is not null
    and (
      not (select public.is_customer())
      or exists (select 1 from public.manual_figures f where f.storage_path = storage.objects.name)
    )
  );

update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"audience":"customer"}'::jsonb
where email = 'hsa-pilot@dash5.internal';

commit;
