do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'pengelola_akun') then create role pengelola_akun nologin; end if;
end $$;
grant pengelola_akun to authenticator;
grant usage on schema public to pengelola_akun;
alter role pengelola_akun set statement_timeout = '5s';

create table if not exists public.akun_google (
  google_sub text primary key check (google_sub ~ '^[0-9]{1,255}$'),
  email text not null check (length(email) between 3 and 254),
  nama text check (length(nama) between 2 and 60),
  nik text check (nik ~ '^H[0-9]{7}$'),
  status text not null default 'menunggu' check (status in ('menunggu', 'disetujui', 'ditolak')),
  user_id uuid unique references auth.users (id) on delete cascade,
  dibuat timestamptz not null default now(),
  diputuskan timestamptz,
  diputuskan_oleh uuid,
  check (status <> 'disetujui' or user_id is not null),
  check (status <> 'menunggu' or (nama is not null and nik is not null))
);
alter table public.akun_google enable row level security;
revoke all on public.akun_google from public, anon, authenticated, service_role, pengelola_akun;

create or replace function public.akun_google_masuk(p_sub text, p_email text, p_email_pasti boolean)
returns jsonb language plpgsql security definer set search_path to '' as $$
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
  return jsonb_build_object('status', baris.status, 'user_id', baris.user_id);
end $$;

create or replace function public.akun_google_daftar(p_sub text, p_email text, p_nama text, p_nik text)
returns text language plpgsql security definer set search_path to '' as $$
declare hasil text;
begin
  if (select count(*) from public.akun_google a where a.status = 'menunggu') >= 300 then return 'penuh'; end if;
  insert into public.akun_google as a (google_sub, email, nama, nik)
  values (p_sub, lower(p_email), p_nama, p_nik)
  on conflict (google_sub) do update set email = excluded.email, nama = excluded.nama, nik = excluded.nik, dibuat = now()
    where a.status = 'menunggu';
  select a.status into hasil from public.akun_google a where a.google_sub = p_sub;
  return hasil;
end $$;

create or replace function public.akun_google_daftar_semua()
returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.google_sub, 'email', a.email, 'status', a.status, 'dibuat', a.dibuat, 'diputuskan', a.diputuskan,
    'user_id', a.user_id, 'nama', a.nama, 'nik', coalesce(a.nik, milik.nik),
    'nik_dipakai', case when a.status <> 'disetujui' then lama.auth_email end
  ) order by (a.status = 'menunggu') desc, coalesce(a.diputuskan, a.dibuat) desc), '[]')
  from public.akun_google a
  left join public.user_niks lama on lama.nik = a.nik
  left join auth.users u on u.id = a.user_id
  left join lateral (select n.nik from public.user_niks n where lower(n.auth_email) = lower(u.email) limit 1) milik on true
$$;

create or replace function public.akun_google_periksa(p_sub text)
returns jsonb language sql stable security definer set search_path to '' as $$
  with asal as (
    select a.*, coalesce(a.user_id, (select u.id from public.user_niks n join auth.users u on lower(u.email) = lower(n.auth_email) where n.nik = a.nik limit 1)) as pemilik
    from public.akun_google a where a.google_sub = p_sub
  )
  select jsonb_build_object('status', s.status, 'email', s.email, 'nama', s.nama, 'user_id', s.pemilik,
    'dipakai', exists (select 1 from public.akun_google b where b.user_id = s.pemilik and b.google_sub <> p_sub))
  from asal s
$$;

create or replace function public.akun_google_putuskan(p_sub text, p_status text, p_user_id uuid, p_oleh uuid)
returns text language plpgsql security definer set search_path to '' as $$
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

revoke all on function public.akun_google_masuk(text, text, boolean), public.akun_google_daftar(text, text, text, text),
  public.akun_google_daftar_semua(), public.akun_google_periksa(text), public.akun_google_putuskan(text, text, uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.akun_google_masuk(text, text, boolean), public.akun_google_daftar(text, text, text, text),
  public.akun_google_daftar_semua(), public.akun_google_periksa(text), public.akun_google_putuskan(text, text, uuid, uuid)
  to pengelola_akun;

notify pgrst, 'reload schema';
