
alter table public.usage_logs
  add column if not exists ttft_ms        integer,
  add column if not exists total_ms       integer,
  add column if not exists route          text,
  add column if not exists model_ai       text,
  add column if not exists confidence     text,
  add column if not exists fallback_to    text,
  add column if not exists fallback_sebab text,
  add column if not exists degraded       boolean,
  add column if not exists request_id     text;

comment on column public.usage_logs.ttft_ms        is 'Milidetik sampai huruf pertama sampai ke teknisi.';
comment on column public.usage_logs.total_ms       is 'Milidetik total request /v1/ask.';
comment on column public.usage_logs.route          is 'rag_found | google_casual | image | null (canned/off-topic).';
comment on column public.usage_logs.model_ai       is 'Model Gemini yang BENAR-BENAR menjawab (bukan model unit).';
comment on column public.usage_logs.fallback_to    is 'Model cadangan yang dipakai; null = tidak ada fallback.';
comment on column public.usage_logs.fallback_sebab is '429 | hang | error | sepotong | finish — sebab PERTAMA model utama gagal.';
comment on column public.usage_logs.degraded       is 'true = rerank Cohere gagal, urutan hasil tidak tersaring.';
comment on column public.usage_logs.request_id     is 'rid yang sama dengan baris [ask] di log Cloud Run.';

create index if not exists idx_usage_logs_session_id
  on public.usage_logs (session_id) where session_id is not null;

create index if not exists idx_usage_logs_route_created
  on public.usage_logs (route, created_at desc) where route is not null;
