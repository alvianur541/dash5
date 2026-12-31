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
  return jsonb_build_object('status', baris.status, 'user_id', baris.user_id, 'jabatan', baris.jabatan);
end $$;

revoke all on function public.akun_google_masuk(text, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.akun_google_masuk(text, text, boolean) to pengelola_akun;
