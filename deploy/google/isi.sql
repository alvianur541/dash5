set timezone = 'UTC';
set extra_float_digits = 1;
select 'documents ' || count(*) || ' ' || coalesce(sum(hashtextextended(t::text, 0)), 0) from public.documents t;
select 'manual_figures ' || count(*) || ' ' || coalesce(sum(hashtextextended(t::text, 0)), 0) from public.manual_figures t;
select 'manual_figure_links ' || count(*) || ' ' || coalesce(sum(hashtextextended(t::text, 0)), 0) from public.manual_figure_links t;
