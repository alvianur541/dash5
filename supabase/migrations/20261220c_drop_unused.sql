drop view if exists public.parts_catalog_view;
drop view if exists public.documents_summary;

drop function if exists public.search_parts_by_name(text, text, integer);
drop function if exists public.search_parts_exact(text, text);
drop function if exists public.extract_part_field(text, text);
drop function if exists public.match_documents_exact(vector, integer, jsonb);
drop function if exists public.match_documents_v2(vector, integer, jsonb, double precision);
drop function if exists public.get_auth_email_by_real_email(text);

drop index if exists public.idx_documents_part_no;

drop schema if exists backup;
