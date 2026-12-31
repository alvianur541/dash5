create or replace function public.akun_google_hapus(p_sub text, p_buatan uuid)
returns text language plpgsql security definer set search_path to '' as $$
declare baris public.akun_google;
begin
  select * into baris from public.akun_google a where a.google_sub = p_sub for update;
  if not found then return 'tidak_ada'; end if;
  if baris.status <> 'ditolak' then return 'belum_dicabut'; end if;
  if baris.user_id <> p_buatan then return 'akun_lama'; end if;
  if baris.user_id is not null then
    update public.chat_sessions c set deleted_at = now() where c.user_id = baris.user_id and c.deleted_at is null;
    delete from public.user_niks n using auth.users u where u.id = baris.user_id and lower(n.auth_email) = lower(u.email);
    delete from auth.users u where u.id = baris.user_id;
  end if;
  delete from public.akun_google a where a.google_sub = p_sub;
  return 'dihapus';
end $$;

revoke all on function public.akun_google_hapus(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.akun_google_hapus(text, uuid) to pengelola_akun;

notify pgrst, 'reload schema';
