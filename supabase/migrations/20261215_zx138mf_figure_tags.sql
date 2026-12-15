with aturan(rx, tambah) as (
  values
    ('main pump', array['main pump', 'pompa utama', 'pompa hidrolik']),
    ('p-q (diagram|line)', array['p-q diagram', 'kurva p-q', 'diagram pq']),
    ('swing', array['swing']),
    ('pilot', array['pilot']),
    ('relief|pressure', array['tekanan']),
    ('engine', array['engine', 'mesin'])
),
baru as (
  select f.id, array_agg(distinct t) as tags
  from manual_figures f
  join aturan a on f.title ~* a.rx
  cross join lateral unnest(a.tambah) t
  where (f.model = 'ZX138MF-5G' and f.kategori in ('OPERATIONAL PRINCIPLE', 'TROUBLESHOOTING'))
     or (f.title ~* 'p-q (diagram|line)' and a.rx = 'p-q (diagram|line)')
  group by f.id
)
update manual_figures f
set keywords = f.keywords || array(select t from unnest(b.tags) t where not (t = any(f.keywords)) order by t)
from baru b
where f.id = b.id
  and exists (select 1 from unnest(b.tags) t where not (t = any(f.keywords)));
