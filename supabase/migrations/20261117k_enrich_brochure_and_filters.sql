-- Enrich Brochure design/overview rows, Operator Manual filter/oil/maintenance rows,
-- and Troubleshooting Swing rows with Indonesian field queries from production audit.

WITH updated AS (
  UPDATE public.manual_figures
  SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(keywords || ARRAY['desain', 'design', 'keunggulan', 'kelebihan', 'fitur unit', 'bentuk unit']) x)
  WHERE model = 'ZX200-5G' AND kategori = 'BROCHURE'
    AND (
      (kind = 'photo' AND page_num IN (1, 2) AND title ~* 'tampak samping|sampul brosur|pembuka brosur')
      OR (kind = 'sheet' AND title ~* 'ZAXIS 200|More Production|Durability|Operator Comfort|Simplified Maintenance|Various Options')
    )
  RETURNING id
),
op_pilot AS (
  UPDATE public.manual_figures
  SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(array_remove(keywords, 'filter oli hidrolik') || ARRAY['filter pilot', 'filter oli pilot', 'pilot oil filter', 'filter hidrolik']) x)
  WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND title ILIKE 'Replace Pilot Oil Filter%'
  RETURNING id
),
op_fuel AS (
  UPDATE public.manual_figures
  SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(keywords || ARRAY['filter solar', 'fuel filter', 'saringan solar', 'filter bahan bakar', 'ganti filter solar']) x)
  WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND title ILIKE 'Replace Fuel Cartridge Filter%'
  RETURNING id
),
op_breather AS (
  UPDATE public.manual_figures
  SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(keywords || ARRAY['air breather', 'breather tangki hidrolik', 'filter udara tangki']) x)
  WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND title ILIKE 'Replace Air Breather Element%'
  RETURNING id
),
op_hose AS (
  UPDATE public.manual_figures
  SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(keywords || ARRAY['cek selang', 'selang hidrolik', 'hose hidrolik', 'pipa hidrolik']) x)
  WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND title ILIKE 'Check Hoses and Lines%'
  RETURNING id
),
op_bleed AS (
  UPDATE public.manual_figures
  SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(keywords || ARRAY['bleed air', 'buang angin', 'masuk angin', 'sistem bahan bakar']) x)
  WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND title ILIKE 'Main Points to Bleed Air%'
  RETURNING id
),
op_fuse AS (
  UPDATE public.manual_figures
  SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(keywords || ARRAY['ganti sekring', 'sekring', 'fuse']) x)
  WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND title ILIKE 'Replacing Fuses%'
  RETURNING id
),
op_oil AS (
  UPDATE public.manual_figures
  SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(keywords || ARRAY['jenis oli', 'viskositas oli', 'kekentalan oli', 'oli mesin', 'oli hidrolik']) x)
  WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND (title ILIKE 'Kind of Oils%' OR title ILIKE 'Recommended Oil Viscosity%')
  RETURNING id
),
op_wiper AS (
  UPDATE public.manual_figures
  SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(keywords || ARRAY['air wiper', 'wiper fluid']) x)
  WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND title ILIKE 'Check Windshield Fluid Level%'
  RETURNING id
),
op_hood AS (
  UPDATE public.manual_figures
  SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(keywords || ARRAY['kap mesin', 'cover servis', 'pintu samping']) x)
  WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND title ILIKE 'Hood and Access Covers%'
  RETURNING id
),
ts_swing AS (
  UPDATE public.manual_figures
  SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(keywords || ARRAY['tidak mau swing', 'swing lambat', 'pengecekan swing', 'cek swing']) x)
  WHERE model = 'ZX200-5G' AND kategori = 'TROUBLESHOOTING'
    AND (title ILIKE 'Swing System Troubleshooting%' OR title ILIKE 'Swing Function Drift Check%' OR title ILIKE 'Swing Motor Leakage%' OR title ILIKE 'Swing Speed%')
  RETURNING id
)
SELECT COUNT(*) FROM ts_swing;

UPDATE public.manual_figures
SET embedding = NULL
WHERE model = 'ZX200-5G' AND (
  (kategori = 'BROCHURE' AND (
    (kind = 'photo' AND page_num IN (1, 2) AND title ~* 'tampak samping|sampul brosur|pembuka brosur')
    OR (kind = 'sheet' AND title ~* 'ZAXIS 200|More Production|Durability|Operator Comfort|Simplified Maintenance|Various Options')
  ))
  OR (kategori = 'OPERATOR MANUAL' AND (
    title ILIKE 'Replace Pilot Oil Filter%'
    OR title ILIKE 'Replace Fuel Cartridge Filter%'
    OR title ILIKE 'Replace Air Breather Element%'
    OR title ILIKE 'Check Hoses and Lines%'
    OR title ILIKE 'Main Points to Bleed Air%'
    OR title ILIKE 'Replacing Fuses%'
    OR title ILIKE 'Kind of Oils%'
    OR title ILIKE 'Recommended Oil Viscosity%'
    OR title ILIKE 'Check Windshield Fluid Level%'
    OR title ILIKE 'Hood and Access Covers%'
  ))
  OR (kategori = 'TROUBLESHOOTING' AND (
    title ILIKE 'Swing System Troubleshooting%'
    OR title ILIKE 'Swing Function Drift Check%'
    OR title ILIKE 'Swing Motor Leakage%'
    OR title ILIKE 'Swing Speed%'
  ))
);
