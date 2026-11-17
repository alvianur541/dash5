-- Enrich PDCD-1-1 (Machine Parts Catalog) rows with Indonesian field keywords
-- so technicians searching in Indonesian ("kuku bucket", "track adjuster", "filter oli", "selang hidrolik", "ac") hit directly.

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(keywords || ARRAY['filter oli', 'filter oli mesin', 'oil filter']) x)
WHERE model = 'ZX200-5G' AND kategori = 'PARTS CATALOG' AND title ILIKE 'OIL FILTER PIPING%';

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(keywords || ARRAY['track adjuster', 'penyetel track', 'adjuster track', 'kekencangan track']) x)
WHERE model = 'ZX200-5G' AND kategori = 'PARTS CATALOG' AND title ILIKE 'ADJUSTER —%';

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(keywords || ARRAY['kuku bucket', 'gigi bucket', 'bucket teeth', 'side cutter', 'tooth']) x)
WHERE model = 'ZX200-5G' AND kategori = 'PARTS CATALOG' AND legend ~* 'TOOTH|CUTTER';

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(keywords || ARRAY['ac', 'air conditioner', 'kompresor ac', 'kondensor ac']) x)
WHERE model = 'ZX200-5G' AND kategori = 'PARTS CATALOG' AND title ~* '^AIR-CONDITIONER|^CONDENSER UNIT|^COMPRESSOR';

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(keywords || ARRAY['selang hidrolik', 'hose hidrolik', 'pipa hidrolik', 'selang', 'hose']) x)
WHERE model = 'ZX200-5G' AND kategori = 'PARTS CATALOG' AND title ~* 'PIPING';

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(keywords || ARRAY['tangki hidrolik', 'hydraulic oil tank']) x)
WHERE model = 'ZX200-5G' AND kategori = 'PARTS CATALOG' AND title ILIKE 'OIL TANK%';

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(keywords || ARRAY['arm', 'lengan']) x)
WHERE model = 'ZX200-5G' AND kategori = 'PARTS CATALOG' AND title ~* '^ARM ';

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(keywords || ARRAY['boom']) x)
WHERE model = 'ZX200-5G' AND kategori = 'PARTS CATALOG' AND title ~* '^BOOM ';
