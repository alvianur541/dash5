

create or replace function public.resolve_auth_email(p_nik text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select auth_email
  from public.user_niks
  where nik = upper(trim(p_nik))
  limit 1;
$$;

comment on function public.resolve_auth_email(text) is
  'Login NIK: terjemahkan satu NIK jadi auth_email. Sengaja SECURITY DEFINER + '
  'akses tabel langsung dicabut, supaya anon bisa me-resolve NIK yang sudah '
  'diketahuinya tapi tidak bisa meng-enumerasi seluruh daftar.';

revoke all on function public.resolve_auth_email(text) from public;
grant execute on function public.resolve_auth_email(text) to anon, authenticated;

