
alter table public.chat_sessions
  add column if not exists deleted_at timestamptz;

create index if not exists chat_sessions_active_idx
  on public.chat_sessions (user_id, updated_at desc)
  where deleted_at is null;

drop policy if exists allow_delete on public.chat_sessions;

alter policy allow_update on public.chat_sessions
  with check ((auth.uid())::text = (user_id)::text);

