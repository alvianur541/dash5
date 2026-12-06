
BEGIN;

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n
  FROM documents
  WHERE metadata->>'Model' = 'ZX200-5G'
    AND metadata->>'Kategori' = 'OPERATOR MANUAL'
    AND content LIKE '%Change ZX200-5 class' || chr(10) || '25 L%';

  IF n <> 1 THEN
    RAISE EXCEPTION 'Dibatalkan: menemukan % baris sasaran, harusnya tepat 1. Chunk mungkin sudah diperbaiki atau berubah.', n;
  END IF;
END $$;

UPDATE documents
SET content = replace(
      replace(
        content,
        'Change ZX200-5 class' || chr(10) || '25 L',
        'Change ZX200-5 class: 25 L'
      ),
      'ZX330-5 class' || chr(10) || '36 L',
      'ZX330-5 class: 36 L'
    )
WHERE metadata->>'Model' = 'ZX200-5G'
  AND metadata->>'Kategori' = 'OPERATOR MANUAL'
  AND content LIKE '%Change ZX200-5 class' || chr(10) || '25 L%';

DO $$
DECLARE ok_baru int; sisa_lama int;
BEGIN
  SELECT count(*) INTO ok_baru
  FROM documents
  WHERE metadata->>'Model' = 'ZX200-5G'
    AND content LIKE '%Change ZX200-5 class: 25 L%'
    AND content LIKE '%ZX330-5 class: 36 L%';

  SELECT count(*) INTO sisa_lama
  FROM documents
  WHERE metadata->>'Model' = 'ZX200-5G'
    AND content LIKE '%Change ZX200-5 class' || chr(10) || '25 L%';

  IF ok_baru <> 1 OR sisa_lama <> 0 THEN
    RAISE EXCEPTION 'Verifikasi gagal: hasil_baru=% sisa_lama=%', ok_baru, sisa_lama;
  END IF;
  RAISE NOTICE 'OK — chunk kapasitas oli mesin ZX200-5G diperbaiki.';
END $$;

COMMIT;
