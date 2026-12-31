set search_path = '';
set timezone = 'UTC';
with ruang as (select oid, nspname from pg_catalog.pg_namespace where nspname in ('public', 'dash_private')),
milik as (select objid, classid from pg_catalog.pg_depend where deptype = 'e'),
peran as (select oid, rolname::text from pg_catalog.pg_roles where rolname in ('anon', 'authenticated', 'service_role')
  union all select 0::oid, 'public')
select isi from (
  select 'kolom ' || c.oid::regclass || '.' || a.attname || ' ' || pg_catalog.format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull || a.attidentity::text || a.attgenerated::text || ' ' || coalesce(pg_catalog.pg_get_expr(d.adbin, d.adrelid), '')
  from pg_catalog.pg_class c join ruang r on r.oid = c.relnamespace join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
  left join pg_catalog.pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum where c.relkind in ('r', 'v')
  union all
  select 'aturan ' || conrelid::regclass || ' ' || conname || ' ' || pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c join ruang r on r.oid = c.connamespace where conrelid <> 0 and contype <> 'n'
  union all
  select 'indeks ' || pg_catalog.pg_get_indexdef(i.indexrelid) from pg_catalog.pg_index i join pg_catalog.pg_class c on c.oid = i.indrelid join ruang r on r.oid = c.relnamespace where c.relkind = 'r'
  union all
  select 'pemicu ' || pg_catalog.pg_get_triggerdef(t.oid) from pg_catalog.pg_trigger t join pg_catalog.pg_class c on c.oid = t.tgrelid join ruang r on r.oid = c.relnamespace where not t.tgisinternal
  union all
  select 'tampilan ' || c.oid::regclass || ' ' || coalesce(c.reloptions::text, '') || ' ' || pg_catalog.md5(pg_catalog.pg_get_viewdef(c.oid)) from pg_catalog.pg_class c join ruang r on r.oid = c.relnamespace where c.relkind = 'v'
  union all
  select 'fungsi ' || p.oid::regprocedure || ' ' || pg_catalog.md5(pg_catalog.pg_get_functiondef(p.oid)) from pg_catalog.pg_proc p join ruang r on r.oid = p.pronamespace
  where not exists (select 1 from milik m where m.objid = p.oid and m.classid = 'pg_catalog.pg_proc'::regclass)
  union all
  select 'pagar ' || c.oid::regclass || ' ' || c.relrowsecurity from pg_catalog.pg_class c join ruang r on r.oid = c.relnamespace where c.relkind = 'r'
  union all
  select 'izin ' || p.schemaname || '.' || p.tablename || ' ' || p.policyname || ' ' || p.cmd || ' ' || p.roles::text || ' ' || coalesce(p.qual, '') || ' | ' || coalesce(p.with_check, '') from pg_catalog.pg_policies p join ruang r on r.nspname = p.schemaname
  union all
  select 'hak ' || c.oid::regclass || ' ' || q.rolname || ' ' || a.privilege_type from pg_catalog.pg_class c join ruang r on r.oid = c.relnamespace
  cross join lateral pg_catalog.aclexplode(c.relacl) a join peran q on q.oid = a.grantee where c.relkind in ('r', 'v', 'S')
  union all
  select 'hak ' || p.oid::regprocedure || ' ' || q.rolname from pg_catalog.pg_proc p join ruang r on r.oid = p.pronamespace
  cross join lateral pg_catalog.aclexplode(coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))) a join peran q on q.oid = a.grantee
  where not exists (select 1 from milik m where m.objid = p.oid and m.classid = 'pg_catalog.pg_proc'::regclass)
) x(isi) order by isi collate pg_catalog."C";
