begin;

drop policy if exists usage_logs_select_own on public.usage_logs;
drop policy if exists usage_logs_insert_own on public.usage_logs;
create policy usage_logs_insert_own on public.usage_logs
  for insert to authenticated
  with check (user_nik = split_part(auth.email(), '@', 1));

alter view public.v_usage_daily set (security_invoker = on);
alter view public.v_usage_by_model set (security_invoker = on);
alter view public.v_usage_by_user set (security_invoker = on);

revoke truncate, trigger, references on all tables in schema public from anon, authenticated;

do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('match_documents_exact', 'match_documents_keyword_ranked')
  loop
    execute format('revoke execute on function %s from anon, public', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

commit;
