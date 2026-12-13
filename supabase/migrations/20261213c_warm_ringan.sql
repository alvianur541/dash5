create or replace function public.warm_search_cache()
returns void
language sql
set search_path to 'public'
as $$
  select max(l2_norm(embedding_768)) from public.documents;
  select max(l2_norm(embedding_768)) from public.manual_figures where enabled;
  select max(length(search_text)) from public.manual_figures where enabled;
$$;
