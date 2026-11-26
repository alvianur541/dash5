-- Optimasi RPC RAG & perbaikan data dokumen (26 Nov 2026) — aman dijalankan berulang di Supabase SQL Editor.
-- Mencakup:
-- 1. Upgrade match_documents_keyword_ranked: mengembalikan id & metadata langsung (menggantikan
--    20261126_rag_rpc_optimization.sql), menghilangkan penalti -4 pada BROSUR MANUAL / SALES MANUAL
--    saat pertanyaan meminta spesifikasi umum/dimensi/berat operasi unit, serta memberi boost pada
--    chunk SPECIFICATIONS dan menurunkan boilerplate GENERAL INFORMATION Engine Manual.
-- 2. ZX48U-5A Parts Catalog (id 11321-11323): beri label TRAVEL pada MOTOR;OIL (1/4)-(4/4) agar
--    tidak tertukar dengan MOTOR;OIL (SWING) dan seal kit-nya (risiko salah order Rp 14,95 jt).
-- 3. PROMO Q3 FY2026 (6 model): koreksi label LLC CST50D dari 20L menjadi 200L (Drum).
-- 4. ZX200-5G Workshop Manual (id 7560-7561): koreksi header DISASSEMBLY -> ASSEMBLY.
-- 5. ZX200-5G Operator Manual (id 7508-7515): tandai varian ZX210K-5G & ZX330-5G/350H-5G di baris Topic.
-- 6. ZX200-5G Engine Manual (id 8377): tambahkan catatan bahwa angka torsi mengikuti diagram hal. 22-25.
-- 7. KCM 60ZV Parts Catalog (id 8560-8684, 125 chunk): perbaiki seluruh header Section yang bergeser.
--
-- Catatan opsional: setelah migrasi ini dijalankan, jalankan ulang script embedding untuk chunk
-- dokumen yang teks header-nya diperbarui (id 11321-11323, 7560-7561, 7508-7515, 8560-8684) agar
-- pencarian vektor ikut mencerminkan judul Section baru (pencarian keyword/ilike langsung aktif).

begin;

drop function if exists public.match_documents_keyword_ranked(text[], jsonb, boolean, integer);

create or replace function public.match_documents_keyword_ranked(
  p_terms       text[],
  p_filter      jsonb,
  p_numeric     boolean default false,
  p_match_count integer default 6
)
returns table(id bigint, content text, metadata jsonb, score integer)
language sql
stable
set search_path to 'public'
as $function$
  with cfg as (
    select exists (
      select 1
      from unnest(p_terms) as t(term)
      where t.term ~* '(specification|spec|operating weight|ground pressure|working range|dimension|digging force|lifting capacit|bucket capacit|engine power|brochure|brosur|feature|advantage)'
    ) as wants_spec
  ),
  cocok as (
    select
      d.id, d.content, d.metadata,
      count(*)::int as hits,
      count(*) filter (where position(' ' in t.term) > 0)::int as frasa_hits
    from unnest(p_terms) as t(term)
    join public.documents d on d.content ilike '%' || t.term || '%'
    where d.metadata @> p_filter
    group by d.id, d.content, d.metadata
  ),
  dinilai as (
    select c.id, c.content, c.metadata,
      ( c.hits * 3
        + c.frasa_hits * 5
        + case when p_numeric and c.content ~ '\d+(\.\d+)?\s*(MPa|kPa|kgf|bar|psi|N·m|L/min|min-1|rpm|mm|cm3|kg|°C|Ah|V|Ω|kW|m3)'
               then 5 else 0 end
        + case when c.content ~* '(performance standard|allowable limit|nominal value|reference value|standard value|service limit)'
               then case when p_numeric then 4 else 2 end else 0 end
        + case when cfg.wants_spec and c.content ~* '^(?:Section|Chapter):\s*(?:BROSUR - Technical Specifications|SPECIFICATIONS|GENERAL - SPECIFICATIONS|PRODUCT OVERVIEW|OPERATING WEIGHT|MACHINE DIMENSIONS|WORKING RANGES|ENGINE SPECIFICATIONS|HYDRAULIC SYSTEM SPECIFICATIONS)'
               then 5 else 0 end
        - case when cfg.wants_spec and c.metadata->>'Kategori' = 'ENGINE MANUAL' and c.content ~* '^Section:\s*GENERAL INFORMATION - (?:REPAIR INSTRUCTIONS|WORKSHOP MANUAL USAGE)'
               then 4 else 0 end
        - case when c.metadata->>'Model' = 'ZX200-5G' and c.content ~* E'\nTopic:[^\n]*(?:ZX210K|ZX330|ZX350)'
               then 6 else 0 end
        - case when not cfg.wants_spec and c.metadata->>'Kategori' in ('BROSUR MANUAL','SALES MANUAL')
               then 4 else 0 end
      )::int as score
    from cocok c, cfg
  )
  select d.id, d.content, d.metadata, d.score
  from dinilai d
  where d.score > 0
  order by d.score desc, d.id asc
  limit p_match_count;
$function$;

revoke all on function public.match_documents_keyword_ranked(text[], jsonb, boolean, integer) from public, anon;
grant execute on function public.match_documents_keyword_ranked(text[], jsonb, boolean, integer) to authenticated, service_role;

-- 2. ZX48U-5A Travel Motor (MOTOR;OIL 1/4 - 4/4, assy 4671390)
update public.documents
set content = replace(
  replace(
    replace(content, 'Section: MOTOR;OIL (1/4)', 'Section: MOTOR;OIL (TRAVEL) (1/4)'),
    'GRUP: MOTOR;OIL (1/4)', 'GRUP: MOTOR;OIL (TRAVEL) (1/4)'
  ),
  'Istilah: seal kit, kit seal', 'Istilah: travel motor, motor travel, travel device, seal kit, kit seal'
)
where id = 11321
  and metadata @> '{"Model":"ZX48U-5A","Kategori":"PARTS CATALOG"}'
  and content like 'Section: MOTOR;OIL (1/4)%';

update public.documents
set content = replace(
  replace(
    replace(
      replace(content, 'Section: MOTOR;OIL (2/4) + MOTOR;OIL (3/4)', 'Section: MOTOR;OIL (TRAVEL) (2/4) + MOTOR;OIL (TRAVEL) (3/4)'),
      'GRUP: MOTOR;OIL (2/4)', 'GRUP: MOTOR;OIL (TRAVEL) (2/4)'
    ),
    'GRUP: MOTOR;OIL (3/4)', 'GRUP: MOTOR;OIL (TRAVEL) (3/4)'
  ),
  'Istilah: seal kit, kit seal', 'Istilah: travel motor, motor travel, travel device, seal kit, kit seal'
)
where id = 11322
  and metadata @> '{"Model":"ZX48U-5A","Kategori":"PARTS CATALOG"}'
  and content like 'Section: MOTOR;OIL (2/4)%';

update public.documents
set content = replace(
  replace(
    replace(content, 'Section: MOTOR;OIL (4/4) + SPOOL SECTION (UNLORD BLOCK)', 'Section: MOTOR;OIL (TRAVEL) (4/4) + SPOOL SECTION (UNLORD BLOCK)'),
    'GRUP: MOTOR;OIL (4/4)', 'GRUP: MOTOR;OIL (TRAVEL) (4/4)'
  ),
  'Istilah: seal kit, kit seal', 'Istilah: travel motor, motor travel, travel device, seal kit, kit seal'
)
where id = 11323
  and metadata @> '{"Model":"ZX48U-5A","Kategori":"PARTS CATALOG"}'
  and content like 'Section: MOTOR;OIL (4/4)%';

-- 3. PROMO Q3 FY2026: LLC CST50D = 200L (Drum), bukan 20L
update public.documents
set content = replace(
  content,
  'LLC CST50D             | ConSite Coolant L415-50% 20L             |',
  'LLC CST50D             | ConSite Coolant L415-50% 200L (Drum)     |'
)
where id in (11206, 11223, 11232, 11241, 11257, 11262)
  and content like '%LLC CST50D             | ConSite Coolant L415-50% 20L%';

-- 4. ZX200-5G Workshop Manual: koreksi header DISASSEMBLY -> ASSEMBLY
update public.documents
set content = replace(
  content,
  'Section: PUMP DEVICE - DISASSEMBLY Steps 14-38 (Plungers & Casing) (Part 2)',
  'Section: PUMP DEVICE - ASSEMBLY Steps 11-39 (Shafts, Bearings, Plungers & Regulator) (Part 2)'
)
where id = 7560
  and content like 'Section: PUMP DEVICE - DISASSEMBLY Steps 14-38 (Plungers & Casing) (Part 2)%';

update public.documents
set content = replace(
  content,
  'Section: PUMP DEVICE - DISASSEMBLY Steps 14-38 (Plungers & Casing) (Part 3)',
  'Section: PUMP DEVICE - ASSEMBLY Steps 37-61 (Regulator, Selector Head & Sensors) (Part 3)'
)
where id = 7561
  and content like 'Section: PUMP DEVICE - DISASSEMBLY Steps 14-38 (Plungers & Casing) (Part 3)%';

-- 5. ZX200-5G Operator Manual: tandai jelas varian ZX210K-5G & ZX330-5G/350H-5G di baris Topic
update public.documents
set content = regexp_replace(content, E'\nTopic: ([^\n]+)', E'\nTopic: \\1 (ZX210K-5G, 210LCK-5G)')
where id between 7508 and 7511
  and metadata @> '{"Model":"ZX200-5G","Kategori":"OPERATOR MANUAL"}'
  and content !~ E'\nTopic: [^\n]*ZX210K';

update public.documents
set content = regexp_replace(content, E'\nTopic: ([^\n]+)', E'\nTopic: \\1 (ZX330-5G, 330LC-5G, 350H-5G, 350LCH-5G)')
where id between 7512 and 7515
  and metadata @> '{"Model":"ZX200-5G","Kategori":"OPERATOR MANUAL"}'
  and content !~ E'\nTopic: [^\n]*ZX330';

-- 6. ZX200-5G Engine Manual id 8377: catatan tabel torsi tanpa label ukuran baut
update public.documents
set content = replace(
  content,
  E'Document: EDCD-EN-00 Engine Manual (Isuzu 6BG1T Workshop Service Manual)\n\n',
  E'Document: EDCD-EN-00 Engine Manual (Isuzu 6BG1T Workshop Service Manual)\n\nCATATAN DIAGRAM TORSI: Nilai torsi di bawah ini mengikuti posisi masing-masing baut pada gambar diagram Engine Manual hal. 22-25. Sumber teks tidak mencantumkan ukuran diameter baut (M8/M10/dll.) — cocokkan tiap angka dengan gambar diagram asli dan jangan menebak ukuran baut.\n\n'
)
where id = 8377
  and content not like '%CATATAN DIAGRAM TORSI%';

-- 7. KCM 60ZV Parts Catalog (id 8560-8684): perbaiki seluruh 125 header Section yang bergeser
with kcm_fix(id, new_section) as (
  values
    (8560, 'INDEX - Serial Number & How To Use Catalog'),
    (8561, 'INDEX - Table of Contents (Part 1/8: Chassis)'),
    (8562, 'INDEX - Table of Contents (Part 2/8: Electrical)'),
    (8563, 'INDEX - Table of Contents (Part 3/8: Engine & Powertrain)'),
    (8564, 'INDEX - Table of Contents (Part 4/8: Axle & Brake)'),
    (8565, 'INDEX - Table of Contents (Part 5/8: Hydraulics)'),
    (8566, 'INDEX - Table of Contents (Part 6/8: Cab)'),
    (8567, 'INDEX - Table of Contents (Part 7/8: Air Conditioner)'),
    (8568, 'INDEX - Table of Contents (Part 8/8: Options & ROPS)'),
    (8569, 'INDEX - Parts Name Index (Part 1/4)'),
    (8570, 'INDEX - Parts Name Index (Part 2/4)'),
    (8571, 'INDEX - Parts Name Index (Part 3/4)'),
    (8572, 'INDEX - Parts Name Index (Part 4/4)'),
    (8573, 'CHASSIS - NB6-101 FRONT CHASSIS GROUP'),
    (8574, 'CHASSIS - NB6-102 LIFT ARM GROUP'),
    (8575, 'CHASSIS - NB6-103 PIN MOUNT'),
    (8576, 'CHASSIS - NB6-105 REAR CHASSIS GROUP'),
    (8577, 'CHASSIS - NB6-107 CENTER PIN GROUP + NB6-111 FUEL TANK GROUP'),
    (8578, 'CHASSIS - NB6-113 OIL TANK GROUP'),
    (8579, 'CHASSIS - NB6-115 FLOOR BOARD GROUP'),
    (8580, 'CHASSIS - NB6-116 SEAT STAND & CONTROL BOX MOUNT'),
    (8581, 'CHASSIS - NB6-121 OPERATION STAND GROUP'),
    (8582, 'CHASSIS - NB6-123 DECK & FENDER GROUP'),
    (8583, 'CHASSIS - NB6-125 STEP & HANDRAIL GROUP + NB6-128 ENGINE ROOM MOUNT'),
    (8584, 'CHASSIS - NB6-131 REAR GRILLE GROUP'),
    (8585, 'CHASSIS - NB6-132 SPONGE MOUNT'),
    (8586, 'CHASSIS - NB6-133 WIND SHIELD GROUP + NB6-135 COVER MOUNT'),
    (8587, 'CHASSIS - NB6-141 SEAT GROUP'),
    (8588, 'CHASSIS - NB6-143 SEAT + NB6-145 SUSPENSION'),
    (8589, 'CHASSIS - NB6-149 GREASE PIPING + NB6-151 GAUGE GROUP'),
    (8590, 'ELECTRICAL - NB6-153 ELECTRICAL PARTS MOUNT'),
    (8591, 'ELECTRICAL - NB6-155 FRONT LAMP MOUNT'),
    (8592, 'ELECTRICAL - NB6-157 REAR LAMP MOUNT'),
    (8593, 'ELECTRICAL - NB6-159 BATTERY MOUNT'),
    (8594, 'ELECTRICAL - NB6-163 INSTRUMENT PANEL & SWITCH MOUNT'),
    (8595, 'ELECTRICAL - NB6-171 ELECTRICAL WIRING - FRONT CHASSIS'),
    (8596, 'ELECTRICAL - NB6-173 ELECTRICAL WIRING - REAR CHASSIS'),
    (8597, 'ELECTRICAL - NB6-175 ELECTRICAL WIRING - FLOOR BOARD'),
    (8598, 'ENGINE - NB6-201 POWER GROUP'),
    (8599, 'ENGINE - NB6-211 DRAIN LINE + NB6-223 2ND PROPELLER SHAFT'),
    (8600, 'ENGINE - NB6-225 3RD PROPELLER SHAFT + NB6-231 RADIATOR MOUNT + NB6-235 RADIATOR'),
    (8601, 'ENGINE - NB6-237 WATER LINE'),
    (8602, 'ENGINE - NB6-241 AIR CLEANER GROUP'),
    (8603, 'ENGINE - NB6-243 EXHAUST GROUP'),
    (8604, 'ENGINE - NB6-251 FUEL LINE'),
    (8605, 'POWERTRAIN - NB6-301 TRANSMISSION HYDRAULIC LINE (Part 1/2)'),
    (8606, 'POWERTRAIN - NB6-301 TRANSMISSION HYDRAULIC LINE (Part 2/2) + NB6-311 TORQUE CONVERTER & TRANSMISSION'),
    (8607, 'POWERTRAIN - NB6-321 TORQUE CONVERTER (Part 1/2)'),
    (8608, 'POWERTRAIN - NB6-321 TORQUE CONVERTER (Part 2/2)'),
    (8609, 'POWERTRAIN - NB6-331 TRANSMISSION (Part 1/2)'),
    (8610, 'POWERTRAIN - NB6-331 TRANSMISSION (Part 2/2) + NB6-345 REVERSE & CLUTCH (Part 1/2)'),
    (8611, 'POWERTRAIN - NB6-345 REVERSE & CLUTCH (Part 2/2)'),
    (8612, 'POWERTRAIN - NB6-346 FORWARD & 2ND CLUTCH + NB6-347 3RD CLUTCH'),
    (8613, 'POWERTRAIN - NB6-351 TRANSMISSION CONTROL VALVE'),
    (8614, 'POWERTRAIN - NB6-391 TRANSMISSION REPAIR KIT'),
    (8615, 'POWERTRAIN - NB6-401 FRONT AXLE GROUP (Part 1/2)'),
    (8616, 'POWERTRAIN - NB6-401 FRONT AXLE GROUP (Part 2/2) + NB6-411 REAR AXLE GROUP'),
    (8617, 'POWERTRAIN - NB6-421 AXLE SUPPORT GROUP + NB6-431 FRONT DIFFERENTIAL (Part 1/2)'),
    (8618, 'POWERTRAIN - NB6-431 FRONT DIFFERENTIAL (Part 2/2)'),
    (8619, 'POWERTRAIN - NB6-441 REAR DIFFERENTIAL (Part 1/2)'),
    (8620, 'POWERTRAIN - NB6-441 REAR DIFFERENTIAL (Part 2/2)'),
    (8621, 'BRAKE & AXLE - NB6-451 TIRE & DISC WHEEL GROUP + NB6-501 BRAKE LINE'),
    (8622, 'BRAKE - NB6-517 AIR BREATHER MOUNT + NB6-523 PARKING BRAKE GROUP'),
    (8623, 'BRAKE - NB6-543 MASTER CYLINDER GROUP (Part 1/2)'),
    (8624, 'BRAKE - NB6-543 MASTER CYLINDER GROUP (Part 2/2)'),
    (8625, 'BRAKE - NB6-565 MASTER CYLINDER (Part 1/2)'),
    (8626, 'BRAKE - NB6-565 MASTER CYLINDER (Part 2/2)'),
    (8627, 'STEERING - NB6-601 STEERING WHEEL MOUNT'),
    (8628, 'STEERING - NB6-605 SHIFT LEVER GROUP + NB6-621 STEERING SHAFT'),
    (8629, 'STEERING - NB6-631 VALVE CONTROL GROUP'),
    (8630, 'STEERING - NB6-641 FUEL CONTROL GROUP (Part 1/2)'),
    (8631, 'STEERING - NB6-641 FUEL CONTROL GROUP (Part 2/2)'),
    (8632, 'STEERING - NB6-645 STEERING CYLINDER GROUP + NB6-662 ORBITROLL'),
    (8633, 'STEERING - NB6-663 STEERING CYLINDER'),
    (8634, 'STEERING - NB6-664 BUCKET POSITIONER GROUP'),
    (8635, 'HYDRAULICS - NB6-701 LOADING HYDRAULIC LINE - FRONT CHASSIS'),
    (8636, 'HYDRAULICS - NB6-713 LOADING HYDRAULIC LINE - REAR CHASSIS (FOR SUCTION)'),
    (8637, 'HYDRAULICS - NB6-715 LOADING HYDRAULIC LINE - REAR CHASSIS (FOR PUMP)'),
    (8638, 'HYDRAULICS - NB6-721 LOADING HYDRAULIC LINE - STEERING CYLINDER (Part 1/2)'),
    (8639, 'HYDRAULICS - NB6-721 LOADING HYDRAULIC LINE - STEERING CYLINDER (Part 2/2)'),
    (8640, 'HYDRAULICS - NB6-731 LOADING HYDRAULIC LINE - OIL COOLER'),
    (8641, 'HYDRAULICS - NB6-751 OIL PUMP'),
    (8642, 'HYDRAULICS - NB6-761 CONTROL VALVE (Part 1/2)'),
    (8643, 'HYDRAULICS - NB6-761 CONTROL VALVE (Part 2/2) + NB6-771 LIFT CYLINDER'),
    (8644, 'HYDRAULICS & BUCKET - NB6-773 TILT CYLINDER + NB6-801 BUCKET (GENERAL PURPOSE) + NB6-804 BUCKET (LIGHT MATERIALS)'),
    (8645, 'BUCKET - NB6-808 BUCKET OPTION PARTS + NB6-811 MARKING GROUP (Part 1/2)'),
    (8646, 'BUCKET - NB6-811 MARKING GROUP (Part 2/2)'),
    (8647, 'BUCKET - NB6-865 AWNING & COVER GROUP (WITHOUT CAB)'),
    (8648, 'BUCKET - NB6-891 REPAIR & MAINTENANCE PARTS'),
    (8649, 'CAB OPTION - NB6-901 CAB MOUNT + NB6-903 CAB (Part 1/3)'),
    (8650, 'CAB OPTION - NB6-903 CAB (Part 2/3)'),
    (8651, 'CAB OPTION - NB6-903 CAB (Part 3/3)'),
    (8652, 'CAB OPTION - NB6-905 DOOR GROUP (Part 1/3)'),
    (8653, 'CAB OPTION - NB6-905 DOOR GROUP (Part 2/3)'),
    (8654, 'CAB OPTION - NB6-905 DOOR GROUP (Part 3/3) + NB6-911 FRONT WIPER & WINDOW WASHER GROUP'),
    (8655, 'CAB OPTION - NB6-912 BOX MOUNT'),
    (8656, 'CAB OPTION - NB6-915 ELECTRICAL WIRING - CAB + NB6-921 MIRROR GROUP & STOPPER MOUNT'),
    (8657, 'CAB OPTION - NB6-931 CAB OPTION PARTS'),
    (8658, 'CAB OPTION - NB6-941 COVER GROUP - CAB'),
    (8659, 'CAB OPTION - NB6-943 AIR DUCT GROUP'),
    (8660, 'CAB OPTION - NB6-945 AIR DUCT GROUP - FLOOR BOARD'),
    (8661, 'CAB OPTION - NB6-951 AIR CONDITIONER MOUNT'),
    (8662, 'CAB OPTION - NB6-953 AIR CONDITIONER COVER GROUP (Part 1/2)'),
    (8663, 'CAB OPTION - NB6-953 AIR CONDITIONER COVER GROUP (Part 2/2)'),
    (8664, 'CAB OPTION - NB6-955 AIR CONDITIONER LINE - REAR CHASSIS'),
    (8665, 'CAB OPTION - NB6-961 CONDENSER & COVER MOUNT + NB6-963 COMPRESSOR MOUNT'),
    (8666, 'CAB OPTION - NB6-971 AIR CONDITIONER UNIT (Part 1/2)'),
    (8667, 'CAB OPTION - NB6-971 AIR CONDITIONER UNIT (Part 2/2)'),
    (8668, 'CAB OPTION - NB6-973 AIR DAMPER + NB6-975 CONDENSER'),
    (8669, 'CAB OPTION - NB6-977 ELECTRICAL PARTS GROUP (FOR AIR CONDITIONER)'),
    (8670, 'OPTION - VB4-130 RADIATOR MOUNT - 4MM PITCH FIN'),
    (8671, 'OPTION - VB4-131 RADIATOR - 4MM PITCH FIN + VB4-210 PRECLEANER MOUNT'),
    (8672, 'OPTION - VB4-300 HYDRAULIC LINE-ATTACHMENT (FOR 3-WAY PIPING)'),
    (8673, 'OPTION - VB4-307 VALVE CONTROL GROUP (FOR 3-WAY PIPING)'),
    (8674, 'OPTION - VB4-308 CONTROL VALVE (FOR 3-WAY PIPING) (Part 1/2)'),
    (8675, 'OPTION - VB4-308 CONTROL VALVE (FOR 3-WAY PIPING) (Part 2/2)'),
    (8676, 'OPTION - VB4-450 KICKOUT GROUP'),
    (8677, 'OPTION - VB4-452 CONTROL VALVE MOUNT (FOR KICKOUT)'),
    (8678, 'OPTION - VB4-453 CONTROL VALVE (FOR KICKOUT)'),
    (8679, 'OPTION - VB4-753 SPONGE MOUNT (DUST PROTECTION SPEC.) + VB4-811 BACK BUZZER MOUNT + VB4-814 FRONT LAMP MOUNT'),
    (8680, 'OPTION - VB4-821 ROPS MOUNT'),
    (8681, 'OPTION - VB4-860 SEAT GROUP (CLOTH TENSION WITH SUSPENSION)'),
    (8682, 'OPTION - VB4-861 SEAT'),
    (8683, 'OPTION - VB4-862 SUSPENSION + VB4-902 SEAT BELT (FOR ONE OPERATOR)'),
    (8684, 'CAB OR86 - OB1-901 CAB MOUNT + OB1-903 CAB (OR86)')
)
update public.documents d
set content = regexp_replace(d.content, E'^Section:[^\n]*', 'Section: ' || f.new_section)
from kcm_fix f
where d.id = f.id
  and d.metadata @> '{"Model":"KCM 60ZV","Kategori":"PARTS CATALOG"}';

commit;
