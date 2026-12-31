alter table public.akun_google add column if not exists jabatan text
  check (jabatan in ('Teknisi', 'Section Head', 'Unit Head', 'Manager'));

drop function if exists public.akun_google_daftar(text, text, text, text);
create or replace function public.akun_google_daftar(p_sub text, p_email text, p_nama text, p_nik text, p_jabatan text default null)
returns text language plpgsql security definer set search_path to '' as $$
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

create or replace function public.akun_google_daftar_semua()
returns jsonb language sql stable security definer set search_path to '' as $$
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

revoke all on function public.akun_google_daftar(text, text, text, text, text), public.akun_google_daftar_semua()
  from public, anon, authenticated, service_role;
grant execute on function public.akun_google_daftar(text, text, text, text, text), public.akun_google_daftar_semua()
  to pengelola_akun;

notify pgrst, 'reload schema';
