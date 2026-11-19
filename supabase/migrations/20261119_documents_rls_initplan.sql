drop policy if exists "Allow read for email-authenticated users only" on public.documents;

create policy "Allow read for email-authenticated users only" on public.documents
  for select to authenticated
  using ((select auth.email()) is not null);
