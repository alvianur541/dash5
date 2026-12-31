create or replace function public.akun_google_jabatan(p_user_id uuid) returns text
language sql stable security definer set search_path to '' as $$
  select a.jabatan from public.akun_google a where a.user_id = p_user_id and a.status = 'disetujui' limit 1;
$$;

revoke all on function public.akun_google_jabatan(uuid) from public, anon, authenticated, service_role;
grant execute on function public.akun_google_jabatan(uuid) to pengelola_akun;

notify pgrst, 'reload schema';
