-- Optimasi metadata & kualitas gambar manual (26 Nov 2026) — aman dijalankan berulang di Supabase SQL Editor.
-- Tidak menggunakan DELETE (sesuai aturan tabel manual_figures; duplikat dinonaktifkan lewat enabled = false).
-- Mencakup:
-- 1. ZX48U-5A Parts Catalog MOTOR;OIL (1/4)-(4/4): tandai sebagai TRAVEL MOTOR + tambah keyword travel motor.
-- 2. ZX48U-5A Operational Principle (6 gambar): isi keywords kosong (Overload Alarm Control & Revolution Sensing Valve).
-- 3. ZX48U-5A Parts Catalog TRAVEL MOTION ALARM DEVICE (1)-(2): lengkapi keyword alarm/buzzer travel.
-- 4. ZX200-5G Engine Manual hal. 66 (dff00767): koreksi judul "Valve spring" -> "Valve seat angle (Intake & Exhaust)" + bersihkan tag pegas/per.
-- 5. ZX200-5G Circuit Diagram: bedakan 3 konektor "Konektor STARTER RELAY 2" dengan nomor part konektornya.
-- 6. ZX200-5G Operator Manual Working Ranges: sebut varian model pada judul (ZX200-5G vs ZX210K-5G) agar filter model bekerja akurat.
-- 7. Bersihkan keyword salah hasil ekstraksi brosur/foto part (spool bucket di brosur, main pump di foto pabrik/pre-cleaner, kursi/jok di foto pabrik/monitor/210H/seat screw/bucket linkage).
-- 8. Nonaktifkan duplikat FOTO PART SENSOR THERMO P/N 4436537 (simpan 1 baris aktif).

begin;

-- 1. ZX48U-5A Travel Motor (MOTOR;OIL 1/4 - 4/4, assy 4671390)
update public.manual_figures
set
  title = replace(title, 'MOTOR;OIL (', 'MOTOR;OIL (TRAVEL) ('),
  keywords = (
    select array_agg(distinct k order by k)
    from unnest(keywords || array['travel motor','motor travel','travel device','travel','seal kit motor travel']) k
  ),
  updated_at = now()
where id in (
  '91055831-45a2-4525-b975-cea782dbb18c',
  '7cd9ec8b-7f0d-44c7-bc7c-9909ad33b9b5',
  'a51438e2-4eeb-46bd-9402-0efec9a654ec',
  'f344161c-22d7-497a-8c8c-821b015d5477',
  '487ac992-a864-4bc4-8eb7-2caa9388892a'
)
  and title not like 'MOTOR;OIL (TRAVEL)%';

-- 2. ZX48U-5A: 6 gambar OPERATIONAL PRINCIPLE yang keywords-nya kosong
update public.manual_figures
set
  keywords = array[
    'overload alarm','overload alarm control','alarm beban lebih','overload','buzzer',
    'overload alarm switch','boom bottom pressure sensor','monitor controller','control system','sistem kontrol'
  ],
  updated_at = now()
where id = 'f2d78d04-4bbb-4e37-bad9-6e170e66a770';

update public.manual_figures
set
  keywords = array[
    'revolution sensing valve','katup sensing putaran','differential reducing valve',
    'variable metering valve','main pump','pompa utama','pilot pump','port pplo',
    'port pgr','port pphi','port dr','hydraulic system','sistem hidrolik'
  ],
  updated_at = now()
where id in (
  'aced115a-06f2-4d24-9768-f6060608991f',
  'b2655559-940d-49f2-a8d5-164437e4816a',
  '52dda085-14e9-4675-bacc-a2c3e0297f5b',
  '21620567-f0c7-492d-9dcb-e5089a1ed608',
  '08e7439c-8b1b-4cd1-8319-3460d73195be'
);

-- 3. ZX48U-5A: TRAVEL MOTION ALARM DEVICE (1)-(2) — lengkapi keyword alarm/buzzer
update public.manual_figures
set
  keywords = (
    select array_agg(distinct k order by k)
    from unnest(keywords || array['alarm travel','buzzer travel','travel alarm','travel motion alarm']) k
  ),
  updated_at = now()
where id in (
  '192f5a3e-f92a-45ee-8d1d-85a5db5abf00',
  '18121c95-4bca-4f0f-8df6-2c3e5ec33a34'
);

-- 4. ZX200-5G Engine Manual hal. 66: koreksi judul "Valve spring" -> "Valve seat angle (Intake & Exhaust)"
update public.manual_figures
set
  title = 'Mesin 6BG1: Valve seat angle (Intake & Exhaust)',
  keywords = (
    select array_agg(distinct k order by k)
    from unnest(array_remove(array_remove(keywords, 'per'), 'pegas') || array['valve seat angle','sudut dudukan klep','intake valve seat','exhaust valve seat']) k
  ),
  updated_at = now()
where id = 'dff00767-92b8-4bf6-818a-bfadb8f85fe1';

-- 5. ZX200-5G Circuit Diagram: bedakan 3 konektor STARTER RELAY 2 dengan P/N konektor
update public.manual_figures
set title = 'Konektor STARTER RELAY 2 (PH065-03010)', updated_at = now()
where id = 'e9fd2ecf-ad19-4d40-b27e-32e712807b40';

update public.manual_figures
set title = 'Konektor STARTER RELAY 2 (7323-3010)', updated_at = now()
where id = '8bbe0e5a-706b-442b-ab04-797ca9c0e360';

update public.manual_figures
set title = 'Konektor STARTER RELAY 2 (7322-3010)', updated_at = now()
where id = 'c7717c2a-c0e4-4997-9a42-a498d276b077';

-- 6. ZX200-5G Operator Manual Working Ranges: sebut model di judul agar varian ZX210K tersaring akurat
update public.manual_figures
set title = 'ZX200-5G, 200LC-5G, 210H-5G, 210LCH-5G — Working Ranges (Grouser shoe) · MDCD-12-002', updated_at = now()
where id = '73dca40a-a6ce-4662-988b-1d394b346dd7';

update public.manual_figures
set title = 'ZX210K-5G, 210LCK-5G — Working Ranges (Grouser shoe) · MDCD-12-003', updated_at = now()
where id = '04ccd2ae-41d3-4af2-8ccf-a826bae7c96d';

-- 7. Bersihkan keyword salah pada BROCHURE, FOTO PART, dan OPERATOR MANUAL
update public.manual_figures
set keywords = array_remove(keywords, 'spool bucket'), updated_at = now()
where kategori = 'BROCHURE'
  and 'spool bucket' = any(keywords);

update public.manual_figures
set
  keywords = array(
    select k from unnest(keywords) k
    where k not in ('pompa utama','pompa hidrolik','main pump')
  ),
  updated_at = now()
where id in (
  'ce5bd067-8c6b-4829-95eb-4bbc4f82456c',
  'f56c4e01-8e67-453a-9662-ec8d2541f880'
)
  and keywords && array['pompa utama','pompa hidrolik','main pump'];

update public.manual_figures
set
  keywords = array(
    select k from unnest(keywords) k
    where k not in ('kursi','jok','Mechanial suspension seat','Comfort-Designed Operator Seat')
  ),
  updated_at = now()
where id in (
  'cbc2a1c3-9103-4df1-a762-a62e80f87feb',
  '3b022c7e-36b4-489f-a9f5-05003bbd52c3',
  'cd5d1329-6f92-4e94-a905-7e6b74c73080',
  '91e264f3-f7b9-4187-942d-9c2b9af3f452',
  '2baaae60-64c0-4513-aa32-07356b503cc9',
  '57e44390-1e76-4b6c-a7a3-a242b144b44e'
)
  and keywords && array['kursi','jok','Mechanial suspension seat','Comfort-Designed Operator Seat'];

-- 8. Nonaktifkan duplikat FOTO PART SENSOR THERMO P/N 4436537 (baris 0acbb86d tetap aktif)
update public.manual_figures
set enabled = false, updated_at = now()
where id = '6bf3f31d-c8fe-4f75-b6d3-cae63bcb4769'
  and enabled = true;

commit;
