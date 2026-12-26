
CREATE OR REPLACE FUNCTION public.match_documents_keyword_ranked(
  p_terms       text[],
  p_filter      jsonb,
  p_numeric     boolean DEFAULT false,
  p_match_count integer DEFAULT 6
)
RETURNS TABLE(content text, score integer)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
  WITH cocok AS (
    SELECT
      d.id, d.content, d.metadata,
      count(*)::int AS hits,
      count(*) FILTER (WHERE position(' ' IN t.term) > 0)::int AS frasa_hits
    FROM unnest(p_terms) AS t(term)
    JOIN documents d ON d.content ILIKE '%' || t.term || '%'
    WHERE d.metadata @> p_filter
    GROUP BY d.id, d.content, d.metadata
  ),
  dinilai AS (
    SELECT c.id, c.content,
      ( c.hits * 3
        + c.frasa_hits * 5
        + CASE WHEN p_numeric AND c.content ~ '\d+(\.\d+)?\s*(MPa|kPa|kgf|bar|psi|N·m|L/min|min-1|rpm|mm|cm3|kg|°C|L\y|liter)'
               THEN 5 ELSE 0 END
        + CASE WHEN c.content ~* '(performance standard|allowable limit|nominal value|reference value|standard value|service limit)'
               THEN CASE WHEN p_numeric THEN 4 ELSE 2 END ELSE 0 END
        - CASE WHEN c.metadata->>'Kategori' IN ('BROSUR MANUAL','SALES MANUAL')
                AND c.content !~* '(refill capacit|component weight)'
               THEN 4 ELSE 0 END
      )::int AS score
    FROM cocok c
  )
  SELECT d.content, d.score
  FROM dinilai d
  WHERE d.score > 0
  ORDER BY d.score DESC, d.id ASC
  LIMIT p_match_count;
$function$;
