set timezone = 'UTC';
select 'user_niks ' || count(*) || ' ' || coalesce(sum(hashtextextended(t::text, 0)), 0) from public.user_niks t;
select 'legacy_staff ' || count(*) || ' ' || coalesce(sum(hashtextextended(t::text, 0)), 0) from dash_private.legacy_staff t;
select 'chat_sessions ' || count(*) || ' ' || coalesce(sum(hashtextextended(t::text, 0)), 0) from public.chat_sessions t;
select 'usage_logs ' || count(*) || ' ' || coalesce(sum(hashtextextended(t::text, 0)), 0) from public.usage_logs t;
select 'live_sessions ' || count(*) || ' ' || coalesce(sum(hashtextextended(t::text, 0)), 0) from public.live_sessions t;
select 'message_feedback ' || count(*) || ' ' || coalesce(sum(hashtextextended(t::text, 0)), 0) from public.message_feedback t;
select 'bookmarks ' || count(*) || ' ' || coalesce(sum(hashtextextended(t::text, 0)), 0) from public.bookmarks t;
