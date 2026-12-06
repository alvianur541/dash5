
WITH kasus(no, model, tanya, q_en, penanda) AS (VALUES
  (1 ,'ZX200-5G'  ,'berat swing motor'              ,'swing motor weight'                    ,'swing motor assembly weight'),
  (2 ,'ZX200-5G'  ,'berapa liter oli mesin'         ,'engine oil change capacity liters'     ,'ZX200-5 class:? 25 L|Engine oil +: 25.0 L'),
  (3 ,'ZX200-5G'  ,'berat swing device'             ,'swing device weight'                   ,'Swing device \(5\) weight: 220 kg'),
  (4 ,'ZX200-5G'  ,'berat counterweight'            ,'counterweight weight'                  ,'Counterweight \| 4 200 kg|[Cc]ounterweight \(4\) weight'),
  (5 ,'ZX200-5G'  ,'kapasitas tangki bahan bakar'   ,'fuel tank capacity liters'             ,'Fuel tank : 400.0 L'),
  (6 ,'ZX200-5G'  ,'kapasitas coolant'              ,'engine coolant capacity liters'        ,'Engine coolant : 23.0 L'),
  (7 ,'ZX200-5G'  ,'berat boom'                     ,'boom weight'                           ,'Boom \(with boom \+ arm cylinder\)'),
  (8 ,'ZX48U-5A'  ,'tekanan main relief berapa'     ,'main relief set pressure MPa'          ,'Main Relief Set-Pressure Normal: 24.5 MPa'),
  (9 ,'ZX48U-5A'  ,'kapasitas oli mesin berapa liter','engine oil capacity liters'           ,'Engine oil : 8.6 L'),
  (10,'ZX48U-5A'  ,'kapasitas tangki bahan bakar'   ,'fuel tank capacity liters'             ,'Fuel tank : 70.0 L'),
  (11,'ZX138MF-5G','berat swing motor'              ,'swing motor weight'                    ,'swing motor assembly weight'),
  (12,'KCM 60ZV'  ,'kapasitas oli mesin'            ,'engine oil capacity liter'             ,'Engine 14 liter'),
  (13,'KCM 60ZV'  ,'kapasitas oli transmisi'        ,'transmission oil capacity liter'       ,'Transmission 20 liter'),
  (14,'ZX200-5G'  ,'tekanan sensor high reference'  ,'pressure sensor high reference MPa'    ,'Reference: 31.5 MPa'),
  (15,'ZX200-5G'  ,'interval ganti oli mesin'       ,'engine oil change interval hours'      ,'Engine oil : every 500 hours|Change Engine Oil, Replace Engine Oil Filter --- every 500 hours'),
  (16,'ZX48U-5A'  ,'berat operasi unit'             ,'operating weight kg'                   ,'Operating Weight kg \(lb\) 4760'),
  (17,'ZX200-5G'  ,'kapasitas sistem hidrolik'      ,'hydraulic system total capacity liters','Hydraulic system total : 240'),
  (18,'ZX200-5G'  ,'kapasitas swing device'         ,'swing device oil capacity liters'      ,'Swing device : 6.2 L')
),
w AS (
  SELECT k.*, ARRAY(
    SELECT CASE
             WHEN length(x) < 6      THEN x
             WHEN x LIKE '%ies'      THEN left(x, length(x) - 3) || 'i'
             WHEN x LIKE '%y'        THEN left(x, length(x) - 1)
             WHEN x LIKE '%es'       THEN left(x, length(x) - 2)
             WHEN x LIKE '%s'        THEN left(x, length(x) - 1)
             ELSE x
           END
    FROM unnest(regexp_split_to_array(lower(k.q_en),'\s+')) x
    WHERE length(x) >= 3
      AND x NOT IN ('the','a','an','is','are','for','and','of','with','to')) AS words
  FROM kasus k
),
tt AS (
  SELECT w.*, (ARRAY[(
      SELECT string_agg(CASE
               WHEN length(y) < 6 THEN y
               WHEN y LIKE '%ies' THEN left(y, length(y) - 3) || 'i'
               WHEN y LIKE '%y'   THEN left(y, length(y) - 1)
               WHEN y LIKE '%es'  THEN left(y, length(y) - 2)
               WHEN y LIKE '%s'   THEN left(y, length(y) - 1)
               ELSE y END, ' ' ORDER BY o)
      FROM unnest(regexp_split_to_array(lower(w.q_en),'\s+')) WITH ORDINALITY AS u(y, o))]
    || ARRAY(SELECT w.words[i]||' '||w.words[i+1]
             FROM generate_subscripts(w.words,1) i
             WHERE i < array_length(w.words,1))
    || w.words)[1:7] AS terms
  FROM w
)
SELECT
  t.no,
  t.model,
  t.tanya,
  (SELECT count(*) FROM documents d
     WHERE d.metadata @> jsonb_build_object('Model', t.model)
       AND regexp_replace(d.content,'\s+',' ','g') ~ t.penanda) AS chunk_ada,
  r.peringkat,
  CASE
    WHEN (SELECT count(*) FROM documents d
            WHERE d.metadata @> jsonb_build_object('Model', t.model)
              AND regexp_replace(d.content,'\s+',' ','g') ~ t.penanda) = 0 THEN 'PENANDA SALAH'
    WHEN r.peringkat IS NULL THEN 'GAGAL — selidiki'
    WHEN r.peringkat >= 9     THEN 'lolos (mepet)'
    ELSE 'lolos'
  END AS status
FROM tt t
LEFT JOIN LATERAL (
  SELECT min(x.rn) AS peringkat FROM (
    SELECT row_number() OVER () AS rn, content
    FROM match_documents_keyword_ranked(t.terms, jsonb_build_object('Model', t.model), true, 10)
  ) x
  WHERE regexp_replace(x.content,'\s+',' ','g') ~ t.penanda
) r ON true
ORDER BY t.no;
