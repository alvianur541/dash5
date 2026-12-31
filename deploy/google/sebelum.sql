set client_min_messages = warning;
create extension if not exists vector with schema public;
create extension if not exists pg_trgm with schema public;

do $$
declare nama text;
begin
  foreach nama in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = nama) then execute format('create role %I nologin', nama); end if;
    execute format('grant %I to current_user', nama);
  end loop;
end $$;

create schema auth;
create table auth.users (
  id uuid primary key,
  email text not null unique,
  raw_app_meta_data jsonb not null,
  created_at timestamptz not null
);
revoke all on auth.users from public;

create function auth.jwt() returns jsonb language sql stable set search_path to '' as $$
  select nullif(current_setting('request.jwt.claims', true), '')::jsonb
$$;
create function auth.email() returns text language sql stable set search_path to '' as $$
  select auth.jwt() ->> 'email'
$$;
create function auth.uid() returns uuid language sql stable set search_path to '' as $$
  select (auth.jwt() ->> 'sub')::uuid
$$;
