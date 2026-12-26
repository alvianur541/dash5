begin;
create schema if not exists dash_private;
revoke all on schema dash_private from public, anon;
grant usage on schema dash_private to authenticated;

create table dash_private.legacy_staff (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table dash_private.legacy_staff enable row level security;
revoke all on dash_private.legacy_staff from public, anon, authenticated;

insert into dash_private.legacy_staff(user_id)
select u.id from auth.users u
where u.created_at < timestamptz '2026-12-13 00:00:00+00'
  and u.email_confirmed_at is not null
  and u.raw_app_meta_data->>'audience' is null
  and exists (select 1 from public.user_niks n where n.auth_email = u.email);

do $$ begin
  if (select count(*) from dash_private.legacy_staff) <> 17 then
    raise exception 'Verify legacy account roster before applying';
  end if;
end $$;

create function dash_private.is_legacy_staff() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from dash_private.legacy_staff l
    join auth.users u on u.id=l.user_id
    join public.user_niks n on n.auth_email=u.email
    where l.user_id = (select auth.uid()) and u.raw_app_meta_data->>'audience' is null
  );
$$;
revoke all on function dash_private.is_legacy_staff() from public, anon;
grant execute on function dash_private.is_legacy_staff() to authenticated;

create or replace function public.is_customer() returns boolean
language sql stable security invoker set search_path = ''
as $$
  select case
    when (select auth.jwt()) -> 'app_metadata' ->> 'audience' = 'technician' then false
    when (select auth.jwt()) -> 'app_metadata' ->> 'audience' is null then not (select dash_private.is_legacy_staff())
    else true end;
$$;
revoke execute on function public.is_customer() from public, anon;
grant execute on function public.is_customer() to authenticated, service_role;
grant usage on schema dash_private to service_role;
grant execute on function dash_private.is_legacy_staff() to service_role;
alter function public.technician_only_kategori() set search_path = '';
alter function public.document_catalog() security invoker;
alter function public.document_catalog() set search_path = pg_catalog, public;
revoke execute on function public.document_catalog() from public, anon;
grant execute on function public.document_catalog() to authenticated, service_role;
alter function public.resolve_auth_email(text) set search_path = pg_catalog, public;
revoke execute on function public.resolve_auth_email(text) from public, authenticated;
grant execute on function public.resolve_auth_email(text) to anon;
commit;
