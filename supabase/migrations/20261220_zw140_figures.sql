with f as (
  select id, upper(btrim(regexp_replace(title, '\s+\S\s+gambar urai.*$', ''))) g,
         substring(doc_name from '\((P4FC-[^)]+)\)') kode
  from public.manual_figures
  where model = 'ZW140' and kategori = 'PARTS CATALOG' and kind = 'exploded'
),
c as (
  select upper(btrim(substring(content from 'Section: ([^\r\n]*)'))) s,
         substring(content from 'Document: [^\n]*\((P4FC-[^)]+)\)') kode,
         content
  from public.documents
  where metadata->>'Model' = 'ZW140' and metadata->>'Kategori' = 'PARTS CATALOG'
),
p as (
  select f.id, array_agg(distinct upper(replace(m[1], '-', ''))) pns
  from f
  join c on c.s = f.g and c.kode = f.kode
  cross join lateral regexp_matches(c.content, '^[ \t]*[0-9A-Z]{1,5}[ \t]*\|[ \t]*([A-Z0-9][A-Z0-9-]{3,15})[ \t]*\|', 'gn') m
  group by f.id
)
update public.manual_figures mf
set part_numbers = (select array_agg(distinct x order by x) from unnest(coalesce(mf.part_numbers, '{}') || p.pns) x),
    updated_at = now()
from p
where mf.id = p.id;

update public.manual_figures
set keywords = array(select k from unnest(keywords) k where k not in ('engine', 'overhaul engine')),
    updated_at = now()
where model = 'ZW140' and kategori = 'PARTS CATALOG'
  and keywords && array['engine', 'overhaul engine']
  and title !~* '(ENGINE|RADIATOR|COOLING|FUEL|MUFFLER|EXHAUST|INLET|INTAKE|TURBO|CLEANER|FAN)';

update public.manual_figures
set keywords = array(select k from unnest(keywords) k where k not in ('intake', 'exhaust')),
    updated_at = now()
where model = 'ZW140'
  and keywords && array['intake', 'exhaust']
  and title !~* '(INLET|INTAKE|EXHAUST|MUFFLER|CLEANER|TURBO)';

update public.manual_figures
set keywords = array(select k from unnest(keywords) k where k <> 'arm'),
    updated_at = now()
where model = 'ZW140' and 'arm' = any(keywords)
  and (title !~* '\mARM\M|FRONT ATTACHMENT' or title ~* 'ARM\s*REST');

update public.manual_figures
set keywords = array(select k from unnest(keywords) k where k <> 'blade'),
    updated_at = now()
where model = 'ZW140' and 'blade' = any(keywords) and title !~* 'BLADE';

update public.manual_figures
set keywords = array(select k from unnest(keywords) k where k not in ('main pump', 'pompa hidrolik')),
    updated_at = now()
where model = 'ZW140'
  and keywords && array['main pump', 'pompa hidrolik']
  and title ~* '(FAN|EMERGENCY|TRANSMISSION|CHARGING)';
