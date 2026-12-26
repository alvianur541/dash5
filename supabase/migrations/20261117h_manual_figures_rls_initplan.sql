alter policy manual_figures_read on public.manual_figures
  using (enabled and (select auth.email()) is not null);
alter policy manual_figures_object_read on storage.objects
  using (bucket_id = 'manual-figures' and (select auth.email()) is not null);
