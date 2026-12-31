create extension if not exists pg_cron;
select cron.schedule('purge_cron_history', '17 3 * * *', $$delete from cron.job_run_details where end_time < now() - interval '3 days'$$);
select cron.schedule('warm_search_cache', '*/10 * * * *', 'select public.warm_search_cache()');
select cron.schedule('segarkan_korpus', '3-59/5 * * * *', 'call public.segarkan_korpus()');
