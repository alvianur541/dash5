create extension if not exists vector with schema public;
create extension if not exists pg_trgm with schema public;

do $$
declare nama text;
begin
  foreach nama in array array['anon', 'authenticated', 'service_role', 'pengelola_akun'] loop
    if not exists (select 1 from pg_roles where rolname = nama) then execute format('create role %I nologin', nama); end if;
  end loop;
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then create role authenticator login noinherit; end if;
end $$;

grant anon, authenticated, pengelola_akun to authenticator;
alter role anon set statement_timeout = '3s';
alter role authenticated set statement_timeout = '8s';
alter role pengelola_akun set statement_timeout = '5s';
alter role authenticator set statement_timeout = '8s';
alter role authenticator set lock_timeout = '8s';
alter default privileges in schema public revoke execute on functions from public;
revoke all on schema public from public;
