do $$
declare n int;
begin
  delete from public.documents
  where id between 10449 and 10580
    and metadata->>'Model' = 'KCM 60ZV'
    and metadata->>'Kategori' = 'WORKSHOP MANUAL'
    and content like '%Document: Shop Manual KCM 60ZV Edisi US (93206-00040%';
  get diagnostics n = row_count;
  if n not in (0, 132) then
    raise exception 'jumlah baris tidak sesuai: %', n;
  end if;
end $$;
