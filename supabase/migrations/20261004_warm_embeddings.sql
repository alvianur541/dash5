create extension if not exists pg_cron;

select cron.schedule(
  'warm_embeddings',
  '*/5 * * * *',
  $$select count(*) filter (where vector_dims(embedding) > 0) from public.documents$$
);
