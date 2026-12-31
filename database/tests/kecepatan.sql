create temp table soal as
with isi(no, model, istilah, pn) as (values
  (1, 'ZX200-5G', array['swing motor', 'swing', 'motor'], array[]::text[]),
  (2, 'ZX200-5G', array['13006', 'engine speed'], array[]::text[]),
  (3, 'ZX200-5G', array['tightening torque', 'travel device', 'bolt'], array[]::text[]),
  (4, 'ZX200-5G', array['main pump', 'pump'], array['9262320']),
  (5, 'ZX138MF-5G', array['boom cylinder', 'cylinder', 'seal'], array[]::text[]),
  (6, 'ZX138MF-5G', array['relief pressure', 'main relief', 'pressure'], array[]::text[]),
  (7, 'ZX138MF-5G', array['air conditioner', 'compressor'], array[]::text[]),
  (8, 'ZX48U-5A', array['blade', 'blade cylinder'], array[]::text[]),
  (9, 'ZX48U-5A', array['fuel filter', 'filter'], array[]::text[]),
  (10, 'ZX48U-5A', array['circuit diagram', 'starter', 'relay'], array[]::text[]),
  (11, 'ZX65USB-5A', array['track link', 'track'], array[]::text[]),
  (12, 'ZX65USB-5A', array['pilot valve', 'pilot'], array[]::text[]),
  (13, 'ZW140', array['hst pump', 'charging pressure'], array[]::text[]),
  (14, 'ZW140', array['steering', 'steering valve'], array[]::text[]),
  (15, 'ZW140', array['brake', 'parking brake'], array[]::text[]),
  (16, 'KCM 60ZV', array['transmission', 'clutch oil pressure'], array[]::text[]),
  (17, 'KCM 60ZV', array['engine oil', 'capacity'], array[]::text[]),
  (18, 'KCM 60ZV', array['tidak ada istilah ini'], array[]::text[]))
select i.no, i.model, i.istilah, i.pn, jsonb_build_object('Model', i.model) as saring, v.embedding
from isi i cross join lateral (
  select d.embedding from public.documents d
  where d.metadata @> jsonb_build_object('Model', i.model) and d.embedding is not null
  order by d.id offset i.no * 7 limit 1) v;
grant select on soal to authenticated;
create temp table waktu (jenis text, putaran integer, md numeric);
grant insert on waktu to authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","email":"uji@dash5.internal","app_metadata":{"audience":"technician"}}', false) is not null as siap;
set role authenticated;
do $$
declare s record; t timestamptz; putar integer;
begin
  for putar in 1..coalesce(nullif(current_setting('uji.putaran', true), '')::integer, 3) loop
    for s in select * from soal order by md5(no::text || putar::text || coalesce(current_setting('uji.nomor', true), '')) loop
      t := clock_timestamp();
      perform count(*) from public.match_documents_keyword_ranked(s.istilah, s.saring, false, 10);
      insert into waktu values ('kata', putar, extract(epoch from clock_timestamp() - t) * 1000);
      t := clock_timestamp();
      perform count(*) from public.match_documents(s.embedding, 20, s.saring);
      insert into waktu values ('makna', putar, extract(epoch from clock_timestamp() - t) * 1000);
      t := clock_timestamp();
      perform count(*) from public.match_manual_figures(s.model, s.istilah, s.pn, s.embedding, 12);
      insert into waktu values ('gambar', putar, extract(epoch from clock_timestamp() - t) * 1000);
    end loop;
  end loop;
end $$;
reset role;
select jenis, putaran, round(percentile_cont(0.5) within group (order by md)::numeric, 1) as tengah_md, round(max(md), 1) as terlama_md from waktu group by 1, 2 order by 1, 2;
