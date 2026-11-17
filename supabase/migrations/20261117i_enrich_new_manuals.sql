-- Enrich 137 newly ingested manual_figures rows with empty keywords (1 OP, 17 Workshop, 119 Operator Manual)
-- so both lexical FTS/keyword matching and embedding text include Indonesian & English field terms.

-- 1. Operational Principle (1 row)
UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['eco control', 'power mode', 'pwr mode', 'eco mode', 'mode tenaga', 'switch panel']) x)
WHERE model = 'ZX200-5G' AND kategori = 'OPERATIONAL PRINCIPLE'
  AND title ILIKE 'ECO Control%' AND (array_length(keywords, 1) IS NULL OR array_length(keywords, 1) = 0);

-- 2. Workshop Manual (17 rows)
UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['floating seal', 'seal apung', 'o-ring', 'cara pasang floating seal', 'lepas pasang', 'perakitan', 'bongkar']) x)
WHERE model = 'ZX200-5G' AND kategori = 'WORKSHOP MANUAL' AND title ILIKE 'Precautions for Using Floating Seal%';

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['nylon sling', 'sling', 'lifting', 'angkat komponen', 'tali angkat', 'alat angkat']) x)
WHERE model = 'ZX200-5G' AND kategori = 'WORKSHOP MANUAL' AND title ILIKE 'Precautions for Using Nylon Sling%';

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['painting', 'cat unit', 'pengecatan', 'decal', 'stiker', 'warna']) x)
WHERE model = 'ZX200-5G' AND kategori = 'WORKSHOP MANUAL' AND title ILIKE 'Painting%';

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['preparation', 'persiapan perawatan', 'do not operate tag', 'kunci pengaman', 'safety tag']) x)
WHERE model = 'ZX200-5G' AND kategori = 'WORKSHOP MANUAL' AND title ILIKE 'Preparation before Inspection and Maintenance%';

-- 3. Operator's Manual (119 rows)
UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['product identification number', 'pin unit', 'serial number', 'nomor seri', 'nameplate', 'plat unit']) x)
WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND (title ILIKE 'Product Identification Number%' OR title ILIKE 'Machine Numbers%');

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['nama komponen', 'components name', 'komponen utama', 'bucket', 'arm', 'boom', 'tangki solar', 'tangki hidrolik', 'engine']) x)
WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND title ILIKE 'Components Name%';

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['naik kabin', 'handrail', 'pegangan tangan', 'pijakan', 'keselamatan naik turun']) x)
WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND title ILIKE 'Getting ON/OFF%';

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['basic screen', 'layar utama', 'layar monitor', 'monitor', 'hour meter', 'jam kerja', 'fuel gauge', 'work mode', 'power mode', 'auto idle']) x)
WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND (title ILIKE 'Basic Screen%' OR title ILIKE 'Displaying Basic Screen%' OR title ILIKE 'Operating Status Icon%');

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['fuel gauge', 'indikator solar', 'meteran solar', 'layar monitor', 'monitor']) x)
WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND title ILIKE 'Fuel Gauge%';

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['clock', 'jam monitor', 'setting jam', 'layar monitor', 'monitor']) x)
WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND title ILIKE 'Clock%';

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['password', 'kata sandi', 'pin security', 'keamanan monitor', 'ubah password', 'layar monitor']) x)
WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND (title ILIKE '%Password%');

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['alarm', 'alarm screen', 'layar alarm', 'warning monitor', 'indikator alarm', 'monitor']) x)
WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND title ILIKE 'Alarm Occurrence Screen%';

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['main menu', 'menu utama', 'setting menu', 'menu monitor', 'layar monitor', 'selector knob']) x)
WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND (title ILIKE 'Main Menu%' OR title ILIKE 'Setting Menu%' OR title ILIKE 'Information Menu%');

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['mail', 'pesan satelit', 'komunikasi', 'menu monitor', 'monitor']) x)
WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND title ILIKE 'Mail%';

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['tanggal', 'jam', 'date and time', 'setting tanggal', 'menu monitor', 'monitor']) x)
WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND title ILIKE 'Display Mode Setting (Date and Time)%';

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['attachment adjust', 'setting attachment', 'nama attachment', 'breaker', 'menu monitor', 'monitor']) x)
WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND (title ILIKE '%Attachment Adjust%' OR title ILIKE 'Attachment Name Input%');

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['sub meter', 'breaker hour meter', 'jam kerja breaker', 'menu monitor', 'monitor']) x)
WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND title ILIKE 'Sub Meter%';

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['bahasa monitor', 'language setting', 'pengaturan bahasa', 'satuan monitor', 'unit selection', 'menu monitor']) x)
WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND (title ILIKE 'Language Settings%' OR title ILIKE 'Lists of Display Language%' OR title ILIKE 'Unit Selection%');

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['operation screen', 'breaker operation', 'attachment operation', 'actual operation', 'jam operasi', 'menu monitor']) x)
WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND (title ILIKE 'Breaker Operation%' OR title ILIKE 'Attachment Operation%' OR title ILIKE 'Actual Operation%' OR title = 'Operation');

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['maintenance notice', 'jadwal perawatan', 'sisa jam servis', 'interval servis', 'menu maintenance', 'monitor']) x)
WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND (title ILIKE 'Maintenance%' OR title ILIKE 'Time Remains and Maintenance Interval%');

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['switch panel', 'panel saklar', 'tombol panel', 'keypad', 'numeric keypad', 'saklar lampu', 'rear light switch', 'tombol']) x)
WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND (title ILIKE 'Switch Panel%' OR title ILIKE 'Numeric Keypad%' OR title ILIKE 'Rear Light Switch%');

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['apar', 'fire extinguisher', 'pemadam api', 'pemadam kebakaran', 'kabin']) x)
WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND title ILIKE 'Installing Fire Extinguisher%';

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['gate lock', 'lock lever', 'tuas pengaman', 'pilot control shut-off lever', 'shut-off lever']) x)
WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND title ILIKE 'Pilot Control Shut-Off Lever%';

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['audio input', 'aux audio', 'radio', 'musik kabin', 'kabin']) x)
WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND title ILIKE 'Connecting Audio Device%';

UPDATE public.manual_figures
SET keywords = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(keywords, '{}') || ARRAY['kaca kabin', 'jendela kabin', 'kaca depan', 'kaca samping', 'kaca atas', 'pintu darurat', 'emergency exit', 'kabin']) x)
WHERE model = 'ZX200-5G' AND kategori = 'OPERATOR MANUAL' AND (title ILIKE '%Window%' OR title ILIKE 'Emergency Exit%');
