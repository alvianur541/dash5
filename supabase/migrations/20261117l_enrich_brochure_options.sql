-- Ensure all 5 Brochure page-7 option/attachment photos carry 'opsi', 'option', 'optional' keywords
-- so queries like "foto opsi" / "foto yg opsi" return the full set of option photos.

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(keywords || ARRAY['opsi', 'option', 'options', 'optional', 'opsional']) x),
    embedding = NULL
WHERE model = 'ZX200-5G'
  AND kategori = 'BROCHURE'
  AND kind = 'photo'
  AND page_num = 7;
