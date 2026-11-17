UPDATE public.manual_figures
SET keywords = array_remove(array_remove(keywords, 'main pump'), 'pompa utama')
WHERE model = 'ZX200-5G' AND fig_code = '011' AND kind = 'exploded';
