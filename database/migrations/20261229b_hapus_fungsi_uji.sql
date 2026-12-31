do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'uji_gambar_v2' loop
    execute format('drop function %s', f);
  end loop;
end $$;
