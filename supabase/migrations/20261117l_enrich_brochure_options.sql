
UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(keywords || ARRAY['opsi', 'option', 'options', 'optional', 'opsional']) x),
    embedding = NULL
WHERE model = 'ZX200-5G'
  AND kategori = 'BROCHURE'
  AND kind = 'photo'
  AND page_num = 7;
