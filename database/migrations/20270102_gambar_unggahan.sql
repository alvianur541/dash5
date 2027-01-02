BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '4s';
GRANT mc_doc_owner TO postgres;
GRANT SELECT (id, model, kategori, storage_path, source_hash, enabled),
      INSERT (id, model, kategori, doc_name, page_num, fig_code, kind, title, caption, legend, part_numbers, keywords,
              storage_path, width, height, bytes, source_rect, source_hash, embedding),
      UPDATE (enabled) ON public.manual_figures TO mc_doc_owner;
GRANT INSERT (figure_id, document_id, score), SELECT (figure_id) ON public.manual_figure_links TO mc_doc_owner;

SET LOCAL ROLE mc_doc_owner;
CREATE TABLE mc_publish.figures (
  figure uuid PRIMARY KEY,
  batch text NOT NULL REFERENCES mc_publish.batches (batch),
  path text NOT NULL UNIQUE,
  row_sha bytea
);
CREATE INDEX ON mc_publish.figures (batch);
REVOKE ALL ON mc_publish.figures FROM PUBLIC, mc_doc_publisher;
RESET ROLE;

CREATE POLICY mc_fig_insert ON public.manual_figures FOR INSERT TO mc_doc_owner
  WITH CHECK (EXISTS (SELECT FROM mc_publish.figures WHERE figure = id AND path = storage_path));
CREATE POLICY mc_fig_select ON public.manual_figures FOR SELECT TO mc_doc_owner
  USING (EXISTS (SELECT FROM mc_publish.figures WHERE figure = id));
CREATE POLICY mc_fig_hide ON public.manual_figures FOR UPDATE TO mc_doc_owner
  USING (EXISTS (SELECT FROM mc_publish.figures WHERE figure = id)) WITH CHECK (NOT enabled);
CREATE POLICY mc_fig_links ON public.manual_figure_links FOR INSERT TO mc_doc_owner
  WITH CHECK (EXISTS (SELECT FROM mc_publish.figures f JOIN mc_publish.items i USING (batch)
                      WHERE f.figure = figure_id AND i.doc = document_id));

SET LOCAL ROLE mc_doc_owner;
CREATE FUNCTION mc_publish.attach(p jsonb) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  k text := p ->> 'id';
  rec mc_publish.batches%ROWTYPE;
  docs bigint[];
  unit text;
  jenis text;
  c jsonb;
  known mc_publish.figures%ROWTYPE;
  digest bytea;
  fid uuid;
  total int;
BEGIN
  PERFORM mc_publish.apply('status', NULL);
  IF (SELECT count(*) FROM pg_policy
      WHERE (polrelid, polname) IN (('public.manual_figures'::regclass, 'mc_fig_insert'), ('public.manual_figures'::regclass, 'mc_fig_select'),
        ('public.manual_figures'::regclass, 'mc_fig_hide'), ('public.manual_figure_links'::regclass, 'mc_fig_links'))) <> 4
    OR has_table_privilege(session_user, 'mc_publish.figures', 'select,insert,update,delete,truncate')
  THEN RAISE EXCEPTION 'Invalid picture scope'; END IF;
  IF k IS NULL OR k !~ '^[0-9a-f]{32}$' OR jsonb_typeof(p -> 'figures') IS DISTINCT FROM 'array' OR jsonb_array_length(p -> 'figures') > 200
  THEN RAISE EXCEPTION 'Invalid pictures'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('mc_publish:' || k, 0));
  SELECT * INTO rec FROM mc_publish.batches WHERE batch = k FOR UPDATE;
  IF rec.batch IS NULL OR (rec.withdrawn AND jsonb_array_length(p -> 'figures') > 0) THEN RAISE EXCEPTION 'Unknown or withdrawn batch'; END IF;
  IF jsonb_array_length(p -> 'figures') > 0 THEN
    SELECT array_agg(i.doc ORDER BY i.doc) INTO docs FROM mc_publish.items i WHERE i.batch = k;
    SELECT d.metadata ->> 'Model', CASE d.metadata ->> 'Kategori' WHEN 'BROSUR MANUAL' THEN 'BROCHURE' ELSE d.metadata ->> 'Kategori' END
      INTO STRICT unit, jenis FROM public.documents d WHERE d.id = docs[1];
  END IF;
  FOR c IN SELECT value FROM jsonb_array_elements(p -> 'figures') LOOP
    IF c ->> 'storage_path' IS NULL OR c ->> 'kind' NOT IN ('component', 'exploded', 'sheet')
      OR NOT starts_with(c ->> 'storage_path', lower(regexp_replace(unit, '[^A-Za-z0-9]+', '-', 'g')) || '/mc-' || k || '/')
      OR jsonb_typeof(c -> 'links') IS DISTINCT FROM 'array' OR jsonb_array_length(c -> 'links') > 12
      OR EXISTS (SELECT FROM jsonb_array_elements(c -> 'links') l WHERE (l ->> 0)::int NOT BETWEEN 1 AND rec.n)
      OR jsonb_typeof(c -> 'embedding') IS DISTINCT FROM 'array' OR jsonb_array_length(c -> 'embedding') <> 3072
    THEN RAISE EXCEPTION 'Invalid picture'; END IF;
    digest := sha256(convert_to(c::text, 'UTF8'));
    SELECT * INTO known FROM mc_publish.figures WHERE path = c ->> 'storage_path';
    IF FOUND THEN
      IF known.batch <> k OR known.row_sha IS DISTINCT FROM digest THEN RAISE EXCEPTION 'Picture conflict'; END IF;
      CONTINUE;
    END IF;
    fid := gen_random_uuid();
    INSERT INTO mc_publish.figures (figure, batch, path, row_sha) VALUES (fid, k, c ->> 'storage_path', digest);
    INSERT INTO public.manual_figures (id, model, kategori, doc_name, page_num, fig_code, kind, title, caption, legend, part_numbers, keywords,
                                       storage_path, width, height, bytes, source_rect, source_hash, embedding)
    VALUES (fid, unit, jenis, c ->> 'doc_name', (c ->> 'page_num')::int, nullif(c ->> 'fig_code', ''), c ->> 'kind', c ->> 'title', c ->> 'caption',
            nullif(c ->> 'legend', ''), ARRAY(SELECT jsonb_array_elements_text(c -> 'part_numbers')), ARRAY(SELECT jsonb_array_elements_text(c -> 'keywords')),
            c ->> 'storage_path', (c ->> 'width')::int, (c ->> 'height')::int, (c ->> 'bytes')::int,
            ARRAY(SELECT jsonb_array_elements_text(c -> 'source_rect')::real), c ->> 'source_hash', (c ->> 'embedding')::public.halfvec(3072));
    INSERT INTO public.manual_figure_links (figure_id, document_id, score)
      SELECT fid, docs[(l ->> 0)::int], (l ->> 1)::real FROM jsonb_array_elements(c -> 'links') l;
  END LOOP;
  SELECT count(*) INTO total FROM mc_publish.figures f JOIN public.manual_figures g ON g.id = f.figure
    WHERE f.batch = k AND g.enabled AND g.storage_path = f.path;
  RETURN total;
END $$;
REVOKE ALL ON FUNCTION mc_publish.attach(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mc_publish.attach(jsonb) TO mc_doc_publisher;
DO $do$
DECLARE
  lama text := pg_get_functiondef('mc_publish.apply(text,jsonb)'::regprocedure);
  tolak text := $q$   IF EXISTS(SELECT FROM public.manual_figure_links f JOIN mc_publish.items i ON i.doc=f.document_id WHERE i.batch=k) THEN RAISE EXCEPTION 'Batch has links'; END IF;$q$;
  ganti text := $q$   UPDATE public.manual_figures g SET enabled=false FROM mc_publish.figures f WHERE f.batch=k AND f.figure=g.id AND g.enabled;$q$;
BEGIN
  IF array_length(string_to_array(lama, tolak), 1) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'Unexpected publisher function'; END IF;
  EXECUTE replace(lama, tolak, ganti);
END $do$;
RESET ROLE;
REVOKE mc_doc_owner FROM postgres;
COMMIT;
