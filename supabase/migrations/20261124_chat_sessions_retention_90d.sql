begin;

delete from public.chat_sessions
where greatest(created_at, updated_at) < now() - interval '90 days';

commit;
