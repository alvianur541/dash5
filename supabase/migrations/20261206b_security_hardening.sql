begin;

alter function public.document_catalog() security invoker;
revoke execute on function public.document_catalog() from public, anon;
grant execute on function public.document_catalog() to authenticated, service_role;

drop function if exists public.ingest_field_note_document(text, text, text);

revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;

commit;
