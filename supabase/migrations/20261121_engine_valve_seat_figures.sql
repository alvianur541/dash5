with perbaikan(id, bagian, tag) as (values
  ('89474bac-5889-4ad3-bb72-c027256f197e'::uuid, 'Valve depression', array['valve depression', 'kedalaman klep', 'ketinggian klep', 'valve seat insert']),
  ('c84b3ffe-1eaf-4a10-a1c8-f0f8a545c859'::uuid, 'Valve contact width', array['valve contact width', 'lebar kontak klep', 'valve seat insert']),
  ('dd207b3e-5472-4cba-96e5-eb29dc6fc585'::uuid, 'Valve seat insert removal', array['valve seat insert', 'seat insert', 'lepas valve seat insert']),
  ('febb6e65-8e4b-4543-aaf5-1215ee08c8f6'::uuid, 'Valve seat insert installation', array['valve seat insert', 'seat insert', 'pasang valve seat insert', 'press']),
  ('9abf2d82-41f6-4896-af13-d17993f7c1f4'::uuid, 'Valve seat insert correction', array['valve seat insert', 'seat insert', 'valve cutter', 'skir klep']),
  ('f4a13279-d154-4396-b96a-7027b54bbfff'::uuid, 'Valve seat insert correction', array['valve seat insert', 'seat insert', 'lapping', 'skir klep']),
  ('d04a49b6-e154-4bef-a0bb-5aa41f014a02'::uuid, 'Valve seat insert correction', array['valve seat insert', 'seat insert', 'lapping', 'valve contact width']),
  ('8865cd1e-8acc-4c63-8faa-27c46baa57b7'::uuid, 'Valve seat insert correction', array['valve seat insert', 'seat insert', 'lapping', 'valve contact width']),
  ('06cfcd6d-5836-44b9-9d8b-0b3ba6cab586'::uuid, 'Valve seat insert correction', array['valve seat insert', 'seat insert', 'lapping', 'valve contact width'])
)
update public.manual_figures f
set title = regexp_replace(f.title, '^Mesin 6BG1: Valve (guide|spring) — ', 'Mesin 6BG1: ' || p.bagian || ' — '),
    keywords = array(select distinct k from unnest(f.keywords || p.tag) k)
from perbaikan p
where f.id = p.id
  and f.title ~ '^Mesin 6BG1: Valve (guide|spring) — ';
