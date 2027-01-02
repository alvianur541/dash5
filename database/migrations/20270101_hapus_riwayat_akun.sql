create or replace function public.akun_google_hapus(p_sub text, p_buatan uuid)
returns text language plpgsql security definer set search_path to '' as $$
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

revoke all on function public.akun_google_hapus(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.akun_google_hapus(text, uuid) to pengelola_akun;

notify pgrst, 'reload schema';