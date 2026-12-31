begin;
set local role authenticated;
do $$ begin
  perform set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000000","email":"qa@example.invalid","app_metadata":{}}',true);
  if not public.is_customer() or exists(select 1 from public.document_catalog() where kategori=any(public.technician_only_kategori())) then raise exception 'Unassigned scope mismatch'; end if;
  perform set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000000","email":"qa@example.invalid","app_metadata":{"audience":"customer"}}',true);
  if not public.is_customer() or exists(select 1 from public.manual_figures where kategori=any(public.technician_only_kategori())) then raise exception 'Customer scope mismatch'; end if;
  perform set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000000","email":"qa@example.invalid","app_metadata":{"audience":"technician"}}',true);
  if public.is_customer() or not exists(select 1 from public.document_catalog() where kategori=any(public.technician_only_kategori())) then raise exception 'Staff scope mismatch'; end if;
end $$;
reset role;
rollback;
