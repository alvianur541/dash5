with a as (
  select u.*, case
      when u.raw_app_meta_data ->> 'audience' = 'technician' then 'technician'
      when u.raw_app_meta_data ->> 'audience' is null
        and exists (select 1 from dash_private.legacy_staff l where l.user_id = u.id)
        and exists (select 1 from public.user_niks n where n.auth_email = u.email) then 'technician'
      else 'customer' end as peran
  from auth.users u
  where u.deleted_at is null and u.email is not null and u.encrypted_password like '$2%'
)
select jsonb_build_object('hashAlgorithm', 'BCRYPT', 'allowOverwrite', true, 'users', jsonb_agg(jsonb_build_object(
  'localId', id,
  'email', lower(email),
  'emailVerified', true,
  'createdAt', (extract(epoch from created_at) * 1000)::bigint::text,
  'disabled', coalesce(banned_until > now(), false),
  'passwordHash', translate(encode(convert_to(encrypted_password, 'UTF8'), 'base64'), E'+/\n', '-_'),
  'customAttributes', jsonb_build_object(
    'app_metadata', jsonb_strip_nulls(jsonb_build_object('audience', peran, 'demo', raw_app_meta_data -> 'demo')),
    'user_metadata', coalesce(raw_user_meta_data, '{}') - 'email_verified' - 'real_email')::text)))
from a;
