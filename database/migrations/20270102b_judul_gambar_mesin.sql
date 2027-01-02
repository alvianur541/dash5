begin;

update public.manual_figures
set title = regexp_replace(title, '^(Mesin 4BG1: Engine Assembly I) — ', '\1 (Disassembly) — ')
where model = 'ZX138MF-5G' and title ~ '^Mesin 4BG1: Engine Assembly I — ';

update public.manual_figures
set title = regexp_replace(title, '^(Mesin 4BG1: Engine Assembly II) — ', '\1 (Inspection and Repair) — ')
where model = 'ZX138MF-5G' and title ~ '^Mesin 4BG1: Engine Assembly II — ';

update public.manual_figures
set title = regexp_replace(title, '^(Mesin 4BG1: Engine Assembly III) — ', '\1 (Reassembly) — ')
where model = 'ZX138MF-5G' and title ~ '^Mesin 4BG1: Engine Assembly III — ';

update public.manual_figures f
set title = v.judul
from (values
  ('b820c7a1-4abe-4d9d-908f-51e73b708948'::uuid, 'Mesin 4BG1: Engine Assembly I (Disassembly) — Cylinder Head Bolt Loosening Sequence'),
  ('2107eb68-a9c2-465b-b9e7-6684bb8e70f0', 'Mesin 4BG1: Engine Assembly III (Reassembly) — Cylinder Head Bolt Tightening Sequence'),
  ('f7be515f-ba7c-4a13-860c-1e795a1457bb', 'Mesin 4BG1: Engine Assembly I (Disassembly) — Injection Pump'),
  ('41dd3d58-4bf4-4fc4-aa77-a3cf6d518bde', 'Mesin 4BG1: Repair Standards — Valve Seat Depression and Contact Width'),
  ('07c913c7-2934-464b-bf7e-f14bdd3b6ee6', 'Mesin 4BG1: Repair Standards — Camshaft Cam Height'),
  ('6e49dd0e-40d6-4aaa-bf50-ac075bf92e0e', 'Mesin 4BG1: Repair Standards — Injection Pump Adjustment Conditions'),
  ('716578bf-f795-4566-bafc-0e5679b3d958', 'Mesin 4BG1: Repair Standards — Injection Pump Governor Adjustment'),
  ('62d7b289-40c1-4ef3-b7f5-869f8ff79bd1', 'Mesin 4BG1: Special Tool List · hal. 192 [1]'),
  ('fc316c2b-328d-448b-91c3-80a5f69efa3f', 'Mesin 4BG1: Special Tool List · hal. 192 [2]'),
  ('36e1cfb8-fec3-4d95-b0ce-8486dd146135', 'Mesin 4BG1: Special Tool List · hal. 193')
) as v(id, judul)
where f.id = v.id;

update public.manual_figures f
set title = v.judul
from (values
  ('%/p0053_mesin-6bg1-major-components-important-operations_ae23e189.webp', 'Mesin 6BG1: Major components (Disassembly) — Cylinder Head Bolt Loosening Sequence'),
  ('%/p0106_mesin-6bg1-major-component-reassembly-steps-ii-l_2e3ed7ab.webp', 'Mesin 6BG1: Major component reassembly steps II — Cylinder Head Bolt Tightening Sequence'),
  ('%/p0200_mesin-6bg1-repair-standards-general-rules_62f282f5.webp', 'Mesin 6BG1: Repair Standards — Cylinder Liner Projection'),
  ('%/p0200_mesin-6bg1-repair-standards-general-rules_8de3328f.webp', 'Mesin 6BG1: Repair Standards — Cylinder Liner Bore Wear Measurement'),
  ('%/p0201_mesin-6bg1-repair-standards-general-rules_2c72b8fa.webp', 'Mesin 6BG1: Repair Standards — Valve Seat Depression and Contact Width'),
  ('%/p0207_mesin-6bg1-repair-standards-general-rules_0225598b.webp', 'Mesin 6BG1: Repair Standards — Camshaft Cam Height'),
  ('%/p0211_mesin-6bg1-repair-standards-general-rules_a8bb83a0.webp', 'Mesin 6BG1: Repair Standards — Fan Belt Deflection')
) as v(berkas, judul)
where f.model = 'ZX200-5G' and f.storage_path like v.berkas;

update public.manual_figures
set enabled = false
where id in ('8cc7bde4-a993-4817-8538-75277d1fae81', '0d5d92d7-4a1b-4bab-9d34-a5f726346e7a', 'a165a1fc-9809-4805-8442-63f6b48c2708');

commit;
