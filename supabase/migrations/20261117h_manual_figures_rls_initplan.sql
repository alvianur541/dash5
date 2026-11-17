-- Advisor auth_rls_initplan: auth.email() di policy dievaluasi ulang per baris. RPC match_manual_figures adalah
-- SECURITY INVOKER, jadi untuk user login policy ini ikut dinilai pada setiap baris kandidat (2.000+ baris).
-- (select auth.email()) dievaluasi sekali per kueri (initplan). Aturan akses tidak berubah.
alter policy manual_figures_read on public.manual_figures
  using (enabled and (select auth.email()) is not null);
alter policy manual_figures_object_read on storage.objects
  using (bucket_id = 'manual-figures' and (select auth.email()) is not null);
